/**
 * GET    /api/finance/stripe-merchant — Read Studio's Stripe Connected Merchant status (safe metadata)
 * POST   /api/finance/stripe-merchant — Connect / sync a Studio Stripe Connected Account (`acct_...`)
 * DELETE /api/finance/stripe-merchant — Disconnect Studio's Stripe Connected Account
 *
 * Security invariants:
 * - Domain A (Studio -> Member) merchant boundary strictly enforced via `assertDomainAMerchantBoundary`.
 * - STUVIN Platform Stripe account IDs (Domain B) are always rejected.
 * - Cross-tenant account hijacking prevented via uniqueness check across organizations.
 * - Live Stripe verification sets authoritative `chargesEnabled`, `payoutsEnabled`, `stripeAccountStatus`.
 * - Zero raw card numbers or secret keys are ever stored or returned.
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { platformPrisma, withTenantContext, Prisma } from '@stuvin/db'
import {
  assertDomainAMerchantBoundary,
  getStripeClient,
  MerchantBoundaryViolationError,
} from '@stuvin/finance'
import { invalidateTenantCache } from '@stuvin/redis'

export const dynamic = 'force-dynamic'

const STRIPE_ACCOUNT_ID_REGEX = /^acct_[A-Za-z0-9]+$/

const connectStripeMerchantSchema = z.object({
  stripeConnectedAccountId: z
    .string()
    .trim()
    .min(6, 'Stripe Account ID không hợp lệ')
    .max(64, 'Stripe Account ID quá dài')
    .regex(STRIPE_ACCOUNT_ID_REGEX, 'Stripe Account ID phải bắt đầu bằng acct_ (ví dụ: acct_1AbCdEfGhIjKlMnO)'),
})

function isPlatformStripeConfigured(): boolean {
  const key = process.env.STRIPE_SECRET_KEY?.trim()
  if (!key || key.includes('placeholder')) return false
  return (
    key.startsWith('sk_test_') ||
    key.startsWith('sk_live_') ||
    key.startsWith('rk_test_') ||
    key.startsWith('rk_live_')
  )
}

interface FinanceStripeSettings {
  stripeConnectedAccountId?: string
  stripeAccountStatus?: 'active' | 'pending' | 'restricted'
  chargesEnabled?: boolean
  payoutsEnabled?: boolean
  stripeDisplayName?: string | null
  stripeDefaultCurrency?: string | null
  stripeVerifiedAt?: string | null
}

function readFinanceSettings(settings: unknown): FinanceStripeSettings {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return {}
  }
  const finance = (settings as Record<string, unknown>).finance
  if (!finance || typeof finance !== 'object' || Array.isArray(finance)) {
    return {}
  }
  const f = finance as Record<string, unknown>
  const status =
    f.stripeAccountStatus === 'active' ||
    f.stripeAccountStatus === 'pending' ||
    f.stripeAccountStatus === 'restricted'
      ? f.stripeAccountStatus
      : undefined
  return {
    ...(typeof f.stripeConnectedAccountId === 'string' && STRIPE_ACCOUNT_ID_REGEX.test(f.stripeConnectedAccountId)
      ? { stripeConnectedAccountId: f.stripeConnectedAccountId }
      : {}),
    ...(status ? { stripeAccountStatus: status } : {}),
    chargesEnabled: f.chargesEnabled === true,
    payoutsEnabled: f.payoutsEnabled === true,
    stripeDisplayName: typeof f.stripeDisplayName === 'string' ? f.stripeDisplayName : null,
    stripeDefaultCurrency: typeof f.stripeDefaultCurrency === 'string' ? f.stripeDefaultCurrency : null,
    stripeVerifiedAt: typeof f.stripeVerifiedAt === 'string' ? f.stripeVerifiedAt : null,
  }
}

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.read')

    const org = await withTenantContext(webCtx.organizationId, (tx) =>
      tx.organization.findUnique({
        where: { id: webCtx.organizationId },
        select: { settings: true, currency: true },
      }),
    )

    if (!org) {
      return Response.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    const finance = readFinanceSettings(org.settings)

    return Response.json(
      {
        data: {
          connected: Boolean(finance.stripeConnectedAccountId),
          stripeConnectedAccountId: finance.stripeConnectedAccountId ?? null,
          stripeAccountStatus: finance.stripeAccountStatus ?? null,
          chargesEnabled: Boolean(finance.chargesEnabled),
          payoutsEnabled: Boolean(finance.payoutsEnabled),
          displayName: finance.stripeDisplayName ?? null,
          defaultCurrency: finance.stripeDefaultCurrency ?? org.currency ?? null,
          verifiedAt: finance.stripeVerifiedAt ?? null,
          platformStripeReady: isPlatformStripeConfigured(),
          webhookEndpointPath: '/api/webhooks/stripe/member',
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    const body = (await req.json()) as unknown
    const parsed = connectStripeMerchantSchema.safeParse(body)
    if (!parsed.success) {
      return Response.json(
        {
          error: parsed.error.issues[0]?.message || 'Stripe Account ID không hợp lệ',
          code: 'INVALID_STRIPE_ACCOUNT_ID',
        },
        { status: 400 },
      )
    }

    const { stripeConnectedAccountId } = parsed.data

    // 1. Enforce Domain A vs Domain B merchant boundary (forbids STUVIN platform account IDs)
    try {
      assertDomainAMerchantBoundary({
        organizationId: webCtx.organizationId,
        merchantDomain: 'MEMBER_COMMERCE',
        stripeAccountId: stripeConnectedAccountId,
      })
    } catch (boundaryErr) {
      if (boundaryErr instanceof MerchantBoundaryViolationError) {
        return Response.json(
          {
            error:
              'Không thể sử dụng tài khoản Stripe của nền tảng STUVIN cho giao dịch học viên của studio. Vui lòng nhập Stripe Connected Account ID (acct_...) riêng của studio.',
            code: 'MERCHANT_BOUNDARY_VIOLATION',
          },
          { status: 400 },
        )
      }
      throw boundaryErr
    }

    // 2. Prevent cross-tenant Stripe account hijacking
    const conflictingOrg = await platformPrisma.organization.findFirst({
      where: {
        id: { not: webCtx.organizationId },
        settings: {
          path: ['finance', 'stripeConnectedAccountId'],
          equals: stripeConnectedAccountId,
        },
      },
      select: { id: true },
    })

    if (conflictingOrg) {
      return Response.json(
        {
          error: 'Tài khoản Stripe này đã được liên kết với một studio khác trên STUVIN.',
          code: 'STRIPE_ACCOUNT_ALREADY_LINKED',
        },
        { status: 409 },
      )
    }

    // 3. Authoritative live verification against Stripe API
    if (!isPlatformStripeConfigured()) {
      return Response.json(
        {
          error: 'Hệ thống chưa cấu hình STRIPE_SECRET_KEY để xác minh tài khoản Stripe Connect.',
          code: 'STRIPE_PLATFORM_NOT_CONFIGURED',
        },
        { status: 503 },
      )
    }

    let stripeAccountStatus: 'active' | 'pending' | 'restricted' = 'pending'
    let chargesEnabled = false
    let payoutsEnabled = false
    let stripeDisplayName: string | null = null
    let stripeDefaultCurrency: string | null = null

    try {
      const stripe = getStripeClient()
      const account = await stripe.accounts.retrieve(stripeConnectedAccountId)
      chargesEnabled = Boolean(account.charges_enabled)
      payoutsEnabled = Boolean(account.payouts_enabled)
      stripeAccountStatus = account.charges_enabled
        ? 'active'
        : account.requirements?.disabled_reason
        ? 'restricted'
        : 'pending'
      stripeDisplayName =
        account.business_profile?.name ||
        account.settings?.dashboard?.display_name ||
        account.email ||
        null
      stripeDefaultCurrency = account.default_currency ? account.default_currency.toUpperCase() : null
    } catch (stripeErr) {
      console.error('[StripeMerchant] Failed to verify connected account:', stripeErr)
      const message =
        stripeErr instanceof Error ? stripeErr.message : 'Unable to verify Stripe account'
      return Response.json(
        {
          error: `Không thể xác minh tài khoản Stripe (${stripeConnectedAccountId}) trên Stripe API: ${message}`,
          code: 'STRIPE_ACCOUNT_VERIFICATION_FAILED',
        },
        { status: 422 },
      )
    }

    const verifiedAt = new Date().toISOString()

    // 4. Persist into Organization.settings.finance (canonical contract for MemberStripeCommands & StudioMerchantService)
    await withTenantContext(webCtx.organizationId, async (tx) => {
      const currentOrg = await tx.organization.findUnique({
        where: { id: webCtx.organizationId },
        select: { settings: true },
      })

      const currentSettings =
        currentOrg?.settings && typeof currentOrg.settings === 'object' && !Array.isArray(currentOrg.settings)
          ? (currentOrg.settings as Record<string, unknown>)
          : {}
      const currentFinance =
        currentSettings.finance &&
        typeof currentSettings.finance === 'object' &&
        !Array.isArray(currentSettings.finance)
          ? (currentSettings.finance as Record<string, unknown>)
          : {}

      const nextSettings: Record<string, unknown> = {
        ...currentSettings,
        finance: {
          ...currentFinance,
          stripeConnectedAccountId,
          stripeAccountStatus,
          chargesEnabled,
          payoutsEnabled,
          stripeDisplayName,
          stripeDefaultCurrency,
          stripeVerifiedAt: verifiedAt,
        },
      }

      await tx.organization.update({
        where: { id: webCtx.organizationId },
        data: {
          settings: nextSettings as Prisma.InputJsonValue,
        },
      })
    })

    await invalidateTenantCache({ slug: webCtx.slug }).catch(() => undefined)

    return Response.json(
      {
        success: true,
        data: {
          connected: true,
          stripeConnectedAccountId,
          stripeAccountStatus,
          chargesEnabled,
          payoutsEnabled,
          displayName: stripeDisplayName,
          defaultCurrency: stripeDefaultCurrency,
          verifiedAt,
          platformStripeReady: true,
          webhookEndpointPath: '/api/webhooks/stripe/member',
        },
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    await withTenantContext(webCtx.organizationId, async (tx) => {
      const currentOrg = await tx.organization.findUnique({
        where: { id: webCtx.organizationId },
        select: { settings: true },
      })

      const currentSettings =
        currentOrg?.settings && typeof currentOrg.settings === 'object' && !Array.isArray(currentOrg.settings)
          ? (currentOrg.settings as Record<string, unknown>)
          : {}
      const currentFinance =
        currentSettings.finance &&
        typeof currentSettings.finance === 'object' &&
        !Array.isArray(currentSettings.finance)
          ? { ...(currentSettings.finance as Record<string, unknown>) }
          : {}

      delete currentFinance.stripeConnectedAccountId
      delete currentFinance.stripeAccountStatus
      delete currentFinance.chargesEnabled
      delete currentFinance.payoutsEnabled
      delete currentFinance.stripeDisplayName
      delete currentFinance.stripeDefaultCurrency
      delete currentFinance.stripeVerifiedAt

      const nextSettings: Record<string, unknown> = {
        ...currentSettings,
        finance: currentFinance,
      }

      await tx.organization.update({
        where: { id: webCtx.organizationId },
        data: {
          settings: nextSettings as Prisma.InputJsonValue,
        },
      })
    })

    await invalidateTenantCache({ slug: webCtx.slug }).catch(() => undefined)

    return Response.json(
      {
        success: true,
        data: {
          connected: false,
          stripeConnectedAccountId: null,
          stripeAccountStatus: null,
          chargesEnabled: false,
          payoutsEnabled: false,
          displayName: null,
          defaultCurrency: null,
          verifiedAt: null,
          platformStripeReady: isPlatformStripeConfigured(),
          webhookEndpointPath: '/api/webhooks/stripe/member',
        },
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    return handleApiError(err)
  }
}
