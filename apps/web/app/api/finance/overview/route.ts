import { type NextRequest } from 'next/server'
import { auth, requirePermission } from '@stuvin/auth'
import { prisma, Prisma } from '@stuvin/db'
import { readFinanceOverview } from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
    const { organizationId } = await requireTenant()
    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`
      await requirePermission(session.user.id, organizationId, 'finance.read', tx)
      return readFinanceOverview(tx, organizationId)
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10000, timeout: 20000 })
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response }
}
