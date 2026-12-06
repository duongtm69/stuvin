import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

const retrySchema = z.object({ entitlementId: z.string().trim().min(1) }).strict()

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'finance.write')

    const { entitlementId } = retrySchema.parse(await req.json().catch(() => null))
    const entitlement = await withTenantContext(tenant.organizationId, (tx) => tx.entitlement.findFirst({
      where: { id: entitlementId, organizationId: tenant.organizationId, deletedAt: null },
      select: { id: true, invoiceId: true, memberSubscriptionId: true },
    }))
    if (!entitlement) {
      return Response.json({ error: 'Entitlement not found', code: 'ENTITLEMENT_NOT_FOUND' }, { status: 404 })
    }

    return Response.json({
      error: 'No verified payment retry provider is connected to this endpoint. Review the invoice and use its supported payment flow.',
      code: 'RETRY_PROVIDER_UNAVAILABLE',
      invoiceId: entitlement.invoiceId,
    }, { status: 501 })
  } catch (err) {
    return handleApiError(err)
  }
}
