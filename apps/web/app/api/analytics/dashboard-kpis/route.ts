import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createAnalyticsService } from '@/lib/service-factory'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  void _req // The period and tenant are server-owned; query parameters do not change KPI scope.
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'analytics.read')

    const analyticsService = createAnalyticsService()
    const data = await analyticsService.getDashboardKpis(organizationId,
      tx => requirePermission(session.user.id, organizationId, 'analytics.read', tx))

    return Response.json({
      success: true,
      data,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return handleApiError(err)
  }
}

