import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { platformPrisma } from '@stuvin/db'
import { MemberSubscriptionService, MemberSubscriptionDomainError } from '@stuvin/finance'
import { handleApiError } from '@/lib/api-response'

const schema = z.object({ entitlementId: z.string().trim().min(1), autoRenew: z.boolean() }).strict()

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const input = schema.parse(await req.json().catch(() => null))
    // Only discover the target tenant here. Ownership and every mutation are checked under RLS.
    const target = await platformPrisma.entitlement.findFirst({
      where: { id: input.entitlementId, deletedAt: null }, select: { organizationId: true },
    })
    if (!target) return Response.json({ error: 'Entitlement not found', code: 'ENTITLEMENT_NOT_FOUND' }, { status: 404 })
    const result = await new MemberSubscriptionService().updateCustomerAutoRenewPreference({
      ...input, organizationId: target.organizationId, userId: session.user.id,
    })
    return Response.json({
      success: true, autoRenew: result.autoRenew,
      message: result.autoRenew ? `Đã bật gia hạn cho gói ${result.offeringName}` : `Đã tắt gia hạn cho gói ${result.offeringName}`,
      reconciliationInvoiceIds: result.reconciliationInvoiceIds,
    })
  } catch (err) {
    if (err instanceof MemberSubscriptionDomainError) return Response.json({ error: err.message, code: err.code }, { status: err.statusCode })
    return handleApiError(err)
  }
}
