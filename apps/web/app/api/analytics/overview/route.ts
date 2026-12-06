import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createAnalyticsService } from '@/lib/service-factory'
import { dateRangeSchema } from '@stuvin/analytics'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'analytics.read')

    const fromParam = req.nextUrl.searchParams.get('from') || undefined
    const toParam = req.nextUrl.searchParams.get('to') || undefined

    const validated = dateRangeSchema.parse({ from: fromParam, to: toParam })
    const service = createAnalyticsService()
    const metrics = await service.getDashboardMetrics(webCtx.organizationId, {
      from: validated.from,
      to: validated.to,
    })

    return Response.json({ data: metrics }, { status: 200, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return handleApiError(err)
  }
}
