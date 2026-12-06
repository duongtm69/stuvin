import type { NextRequest } from 'next/server'
import { auth, requirePermission } from '@stuvin/auth'
import { BankReceiptReadService, bankReceiptListSchema } from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
    const { organizationId } = await requireTenant()
    const input = bankReceiptListSchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const result = await new BankReceiptReadService().list(organizationId, session.user.id, input, tx => requirePermission(session.user.id, organizationId, 'finance.read', tx))
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response }
}
