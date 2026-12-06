import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createFinanceService } from '@/lib/service-factory'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
    
    
    const { id } = await params
    const payments = await withTenantContext(ctx.organizationId, async tx => {
      await requirePermission(ctx.userId, ctx.organizationId, 'finance.read', tx)
      return createFinanceService(ctx.organizationId, tx).listPaymentsByInvoice(ctx, id)
    })
    return Response.json({ data: payments }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    const response = handleApiError(err)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
}

// Both entry points use the same server-owned collection protocol and durable command identity.
export { POST } from '../confirm-payment/route'
