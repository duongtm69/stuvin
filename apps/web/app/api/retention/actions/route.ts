/** Retention actions must not claim a voucher or call was delivered without an actual integration. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'

const actionSchema = z.object({
  customerId: z.string().min(1),
  insightId: z.string().min(1).optional(),
  actionType: z.enum(['SEND_VOUCHER', 'CALL_CUSTOMER', 'UPGRADE_OFFER']),
}).strict()

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const webCtx = await requireTenant()
    const parsed = actionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Invalid retention action' }, { status: 400 })

    const { customerId } = parsed.data
    const customer = await withTenantContext(webCtx.organizationId, (tx) =>
      tx.customerProfile.findFirst({
        where: { id: customerId, organizationId: webCtx.organizationId, deletedAt: null },
        select: { id: true },
      }),
    )
    if (!customer) return Response.json({ error: 'Forbidden' }, { status: 403 })

    const permissions = await Promise.all([
      checkPermission(session.user.id, webCtx.organizationId, 'customer.manage'),
      checkPermission(session.user.id, webCtx.organizationId, 'marketing.manage'),
    ])
    if (permissions.every((allowed) => !allowed)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }

    // No Discount or delivery record is created here, and a requested call is not represented as a completed call.
    return Response.json({
      error: 'Retention action unavailable',
      code: 'RETENTION_ACTION_NOT_CONFIGURED',
      message: 'Configure a real voucher campaign or outreach workflow before using this action.',
    }, { status: 501 })
  } catch (error) {
    console.error('[POST /api/retention/actions] error:', error)
    return Response.json({ error: 'Failed to process retention action' }, { status: 500 })
  }
}
