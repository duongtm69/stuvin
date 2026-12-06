import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { MemberSubscriptionService, MemberSubscriptionDomainError } from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

const renewalSchema = z.object({
  entitlementId: z.string().trim().min(1).optional(),
  memberSubscriptionId: z.string().trim().min(1).optional(),
  force: z.boolean().optional().default(false),
}).strict().refine((body) => !(body.entitlementId && body.memberSubscriptionId), {
  message: 'Specify one renewal target',
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'finance.write')
    const body = renewalSchema.parse(await req.json().catch(() => null))
    const asOf = new Date()

    const targets = await withTenantContext(tenant.organizationId, async (tx) => {
      if (body.entitlementId) {
        const entitlement = await tx.entitlement.findFirst({
          where: { id: body.entitlementId, organizationId: tenant.organizationId, deletedAt: null },
          select: { id: true, memberSubscriptionId: true },
        })
        if (!entitlement) return { error: 'ENTITLEMENT_NOT_FOUND' as const }
        if (!entitlement.memberSubscriptionId) return { error: 'SUBSCRIPTION_MIGRATION_REQUIRED' as const }
        return { subscriptions: [{ id: entitlement.memberSubscriptionId, entitlementId: entitlement.id }] }
      }
      if (body.memberSubscriptionId) {
        const subscription = await tx.memberSubscription.findFirst({
          where: { id: body.memberSubscriptionId, organizationId: tenant.organizationId },
          select: { id: true },
        })
        if (!subscription) return { error: 'SUBSCRIPTION_NOT_FOUND' as const }
        return { subscriptions: [{ id: subscription.id, entitlementId: null }] }
      }
      const subscriptions = await tx.memberSubscription.findMany({
        where: {
          organizationId: tenant.organizationId,
          billingExecutionMode: 'MANUAL',
          collectionMode: { in: ['BANK_TRANSFER', 'MANUAL_INVOICE'] },
          status: { in: ['ACTIVE', 'PAST_DUE'] },
          ...(body.force ? {} : { nextBillingAt: { lte: new Date(asOf.getTime() + 2 * 24 * 60 * 60 * 1000) } }),
        },
        orderBy: { nextBillingAt: 'asc' },
        take: 20,
        select: { id: true },
      })
      return { subscriptions: subscriptions.map((subscription) => ({ id: subscription.id, entitlementId: null })) }
    })

    if ('error' in targets) {
      const migrationRequired = targets.error === 'SUBSCRIPTION_MIGRATION_REQUIRED'
      return Response.json({
        error: migrationRequired
          ? 'This legacy entitlement needs a reviewed subscription migration before renewal.'
          : 'Renewal target not found',
        code: targets.error,
      }, { status: migrationRequired ? 409 : 404 })
    }

    const service = new MemberSubscriptionService()
    const renewals = []
    for (const target of targets.subscriptions) {
      const result = await service.processManualRenewal({
        organizationId: tenant.organizationId,
        memberSubscriptionId: target.id,
        asOf,
      })
      renewals.push({
        entitlementId: target.entitlementId,
        memberSubscriptionId: target.id,
        invoiceId: result.invoice?.id ?? null,
        periodId: result.period?.id ?? null,
        paymentCode: result.invoice?.paymentCode ?? null,
        status: result.invoice?.status ?? null,
        outcome: result.outcome,
      })
    }
    return Response.json({ success: true, count: renewals.length, renewals })
  } catch (err) {
    if (err instanceof MemberSubscriptionDomainError) {
      return Response.json({ error: err.message, code: err.code }, { status: err.statusCode })
    }
    return handleApiError(err)
  }
}
