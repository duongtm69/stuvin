/** Stored customer health and retention insights for the current studio. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'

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
      checkPermission(session.user.id, webCtx.organizationId, 'analytics.read'),
      checkPermission(session.user.id, webCtx.organizationId, 'customer.read'),
    ])
    if (permissions.some((allowed) => !allowed)) {
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }

    return await withTenantContext(webCtx.organizationId, async (tx) => {
      const scores = await tx.customerHealthScore.findMany({
        where: {
          organizationId: webCtx.organizationId,
          customerProfile: { organizationId: webCtx.organizationId, deletedAt: null },
        },
        include: {
          customerProfile: { select: { fullName: true, email: true, phone: true } },
          insights: { where: { status: 'OPEN' }, orderBy: { createdAt: 'desc' }, take: 3 },
        },
        orderBy: { score: 'asc' },
      })
      const totalAssessed = scores.length
      const champions = scores.filter((score) => score.segment === 'CHAMPION').length
      const healthy = scores.filter((score) => score.segment === 'HEALTHY').length
      const atRisk = scores.filter((score) => score.segment === 'AT_RISK').length
      const churnRisk = scores.filter((score) => score.segment === 'CHURN_RISK').length

      return Response.json({
        success: true,
        summary: {
          totalAssessed,
          avgScore: totalAssessed > 0
            ? Math.round(scores.reduce((sum, score) => sum + score.score, 0) / totalAssessed)
            : null,
          champions,
          healthy,
          atRisk,
          churnRisk,
          churnRiskRate: totalAssessed > 0 ? Math.round((churnRisk / totalAssessed) * 100) : null,
        },
        atRiskCustomers: scores
          .filter((score) => score.segment === 'AT_RISK' || score.segment === 'CHURN_RISK')
          .map((score) => ({
            id: score.id,
            customerId: score.customerId,
            name: score.customerProfile.fullName,
            email: score.customerProfile.email,
            phone: score.customerProfile.phone,
            score: score.score,
            segment: score.segment,
            attendanceFrequency: score.attendanceFrequency,
            daysSinceLastVisit: score.daysSinceLastVisit,
            calculatedAt: score.calculatedAt,
            insights: score.insights.map((insight) => ({
              id: insight.id,
              riskLevel: insight.riskLevel,
              reason: insight.reason,
              recommendation: insight.recommendation,
              suggestedAction: insight.suggestedAction,
              createdAt: insight.createdAt,
            })),
          })),
      })
    })
  } catch (error) {
    console.error('[GET /api/retention/insights] error:', error)
    return Response.json({ error: 'Failed to load retention insights' }, { status: 500 })
  }
}
