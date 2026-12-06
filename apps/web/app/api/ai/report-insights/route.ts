import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createAiService } from '@/lib/service-factory'
import { generateReportInsightSchema } from '@stuvin/ai'
import { getReportInsightMetrics } from '@/lib/report-insight-metrics'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'analytics.read')

    const body = await req.json().catch(() => ({}))
    const { days } = generateReportInsightSchema.parse(body)
    const organizationId = webCtx.organizationId
    const { metrics, currentReviewCount, previousReviewCount } = await getReportInsightMetrics(organizationId, days)
    if (!metrics) return Response.json({
      error: 'Cần đối soát thu/hoàn trước khi tạo phân tích AI.', code: 'CASH_REPORT_RECONCILIATION_REQUIRED',
      currentReviewCount, previousReviewCount,
    }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } })

    const service = createAiService()
    const insights = await service.generateReportInsights(organizationId, metrics)

    return Response.json({ data: insights }, { status: 200, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return handleApiError(err)
  }
}
