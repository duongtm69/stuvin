import { NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { Prisma, withTenantContext } from '@stuvin/db'
import { readInvoiceBankReconciliation } from '@stuvin/finance'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organizationId } = await requireTenant()
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
    const { id } = await params
    const data = await withTenantContext(organizationId, async tx => {
      await requirePermission(session.user.id, organizationId, 'finance.read', tx)
      const invoice = await tx.invoice.findFirst({ where: { id, organizationId } })
      if (!invoice) return null
      const customer = invoice.customerProfileId ? await tx.customerProfile.findFirst({ where: { id: invoice.customerProfileId, organizationId, deletedAt: null }, select: { fullName: true, phone: true } }) : null
      return { ...invoice, studentName: customer?.fullName ?? undefined, studentPhone: customer?.phone ?? null,
        bankReconciliation: await readInvoiceBankReconciliation(tx, organizationId, invoice.id, invoice.paymentCode) }
    }, undefined, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
    return Response.json(data ?? { error: 'Not found' }, { status: data ? 200 : 404, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response }
}
