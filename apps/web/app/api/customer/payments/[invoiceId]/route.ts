import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma, withTenantContext } from '@stuvin/db'
import { getClassInvoiceFulfillmentProjection } from '@stuvin/class'
import { getTenantContext } from '@/lib/tenant'

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ invoiceId: string }> },
): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const { invoiceId } = await props.params
    const requestedOrgId = req.headers.get('x-tenant-id') || req.headers.get('x-organization-id')
    const tenant = await getTenantContext()
    if (tenant && requestedOrgId && tenant.organizationId !== requestedOrgId) return Response.json({ error: 'Bạn không có quyền truy cập studio này' }, { status: 403 })
    const scopeOrgId = tenant?.organizationId ?? requestedOrgId
    const profiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, organizationId: true },
    })
    const allowed = profiles.filter((profile) => !scopeOrgId || profile.organizationId === scopeOrgId)
    if (scopeOrgId && allowed.length === 0) {
      return Response.json({ error: 'Bạn không có quyền truy cập studio này' }, { status: 403 })
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        customerProfileId: { in: allowed.map((profile) => profile.id) },
        organizationId: { in: allowed.map((profile) => profile.organizationId) },
      },
      select: { id: true, organizationId: true, customerProfileId: true },
    })
    if (!invoice?.customerProfileId) return Response.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 })
    const customerProfileId = invoice.customerProfileId

    const projection = await withTenantContext(invoice.organizationId, async tx => {
      const owner = await tx.customerProfile.findFirst({ where: { id: customerProfileId, organizationId: invoice.organizationId, userId: session.user.id, status: 'ACTIVE', deletedAt: null }, select: { id: true } })
      return owner ? getClassInvoiceFulfillmentProjection(tx, { organizationId: invoice.organizationId, customerProfileId: owner.id, invoiceId }) : null
    })
    if (!projection) return Response.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 })
    return Response.json({ success: true, ...projection, invoice: { ...projection.invoice, amount: Number(projection.invoice.amountExact) } }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    console.error('[Customer payment status] Could not read payment status')
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
