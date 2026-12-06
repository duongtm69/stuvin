/**
 * GET  /api/finance/provider-accounts  — list payment provider accounts (metadata only)
 * POST /api/finance/provider-accounts  — create a new provider account
 *
 * Security: never return encryptedSecret or raw credentials.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createFinanceService } from '@/lib/service-factory'
import { z } from 'zod'
import type { CreateProviderAccountInput } from '@stuvin/finance'

const createProviderAccountSchema = z.object({
  provider: z.enum(['SEPAY', 'MANUAL']),
  bankAccount: z.string().optional(),
  bankCode: z.string().optional(),
  webhookSecret: z.string().optional(),
})

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    await requirePermission(ctx.userId, ctx.organizationId, 'org.settings.read')
    const service = createFinanceService(ctx.organizationId)
    const accounts = await service.listProviderAccounts(ctx)
    // listProviderAccounts already returns ProviderAccountSafeView (no encryptedSecret)
    return Response.json({ data: accounts })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    await requirePermission(ctx.userId, ctx.organizationId, 'org.settings.write')
    const body = await req.json() as unknown
    const parsed = createProviderAccountSchema.parse(body)
    const input = stripUndefined(parsed) as CreateProviderAccountInput
    const service = createFinanceService(ctx.organizationId)
    const result = await service.createProviderAccount(ctx, input)
    return Response.json(result, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
