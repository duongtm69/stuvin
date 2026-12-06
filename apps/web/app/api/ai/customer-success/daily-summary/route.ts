/** Customer success briefing built from tenant PostgreSQL data. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, checkPermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { getDailyAICustomerSuccessSummary } from '@/lib/ai-customer-success'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const webCtx = await requireTenant()

    const requestedIds = [new URL(req.url).searchParams.get('organizationId'), req.headers.get('x-organization-id')]
    if (requestedIds.some((id) => id && id !== webCtx.organizationId)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }
    const permissions = await Promise.all([
      checkPermission(session.user.id, webCtx.organizationId, 'marketing.read'),
      checkPermission(session.user.id, webCtx.organizationId, 'analytics.read'),
      checkPermission(session.user.id, webCtx.organizationId, 'customer.read'),
    ])
    if (permissions.some((allowed) => !allowed)) return Response.json({ error: 'Forbidden' }, { status: 403 })

    const summary = await getDailyAICustomerSuccessSummary(webCtx.organizationId)
    return Response.json({ success: true, organizationId: webCtx.organizationId, ...summary })
  } catch (error) {
    console.error('[GET /api/ai/customer-success/daily-summary] error:', error)
    return Response.json({ error: 'Failed to load customer success summary' }, { status: 500 })
  }
}
