import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { readLiveAnalyticsReport } from '@stuvin/analytics'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const tenant = await requireTenant(), session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    const days = Number(req.nextUrl.searchParams.get('days') ?? '30')
    if (!Number.isInteger(days) || days < 1 || days > 365) return Response.json({ error: 'days phải từ 1 đến 365' }, { status: 400 })
    const to = new Date(), from = new Date(to.getTime() - days * 86400_000)
    const data = await withTenantContext(tenant.organizationId, async tx => {
      await requirePermission(session.user.id, tenant.organizationId, 'analytics.read', tx)
      return readLiveAnalyticsReport(tx, { organizationId: tenant.organizationId, from, to })
    }, undefined, { isolationLevel: 'RepeatableRead' })
    return Response.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return handleApiError(error) }
}
