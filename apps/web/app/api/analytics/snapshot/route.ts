import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createAnalyticsService } from '@/lib/service-factory'
import { computeSnapshotSchema } from '@stuvin/analytics'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'analytics.read')

    const body = await req.json().catch(() => ({}))
    const validated = computeSnapshotSchema.parse(body)

    const service = createAnalyticsService()
    const snapshot = await service.computeDailySnapshot(webCtx.organizationId, validated.date)

    return Response.json({ data: snapshot }, { status: 201 })
  } catch (err) {
    if (err instanceof Error && 'code' in err && ['CASH_REPORT_RECONCILIATION_REQUIRED', 'ANALYTICS_FUTURE_DAY'].includes(String(err.code))) {
      return Response.json({ error: err.message, code: err.code, ...('reviewCount' in err ? { reviewCount: err.reviewCount } : {}) },
        { status: err.code === 'ANALYTICS_FUTURE_DAY' ? 400 : 409, headers: { 'Cache-Control': 'private, no-store' } })
    }
    return handleApiError(err)
  }
}
