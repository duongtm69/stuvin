/**
 * apps/web/lib/health-score.ts
 *
 * STUVIN P1.6 — Quantitative Customer Health Score & AI Retention Engine
 */
import { withTenantContext } from '@stuvin/db'

export interface HealthScoreResult {
  score: number
  segment: 'CHAMPION' | 'HEALTHY' | 'AT_RISK' | 'CHURN_RISK'
  attendanceFrequency: number
  daysSinceLastVisit: number
  paymentHealthRatio: number
  engagementScore: number
  insights: Array<{
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
    reason: string
    recommendation: string
    suggestedAction: string
  }>
}

export async function calculateAndPersistHealthScore(
  customerId: string,
  organizationId: string,
): Promise<HealthScoreResult> {
  return withTenantContext(organizationId, async (tx) => {
    const customer = await tx.customerProfile.findFirst({
      where: {
        id: customerId,
        organizationId,
        deletedAt: null,
      },
    })

    if (!customer) {
      throw new Error('CustomerProfile not found in organization')
    }

    const profileId = customer.id

  // 1. Attendance Analysis (Last 30 days)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  let attendedCount = 0
  let latestVisitDate: Date | null = null

    const enrollments = await tx.enrollment.findMany({
      where: {
        organizationId,
        customerProfileId: profileId,
        createdAt: { gte: thirtyDaysAgo },
        status: { in: ['ATTENDED', 'BOOKED'] },
        deletedAt: null,
      },
      include: { classSchedule: true },
      orderBy: { createdAt: 'desc' },
    })

    attendedCount = enrollments.filter((e) => e.status === 'ATTENDED').length
    if (enrollments.length > 0) {
      latestVisitDate = enrollments[0]?.classSchedule?.startAt || enrollments[0]?.createdAt || null
    }

    const attendanceFrequency = parseFloat((attendedCount / 4.28).toFixed(2)) // sessions per week
    const attendanceScore = Math.min(40, (attendanceFrequency / 3.0) * 40) // up to 40 pts

    // 2. Recency Analysis
    let daysSinceLastVisit = 30
    if (latestVisitDate) {
      const diffMs = Date.now() - new Date(latestVisitDate).getTime()
      daysSinceLastVisit = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)))
    }

    let recencyScore = 0
    if (daysSinceLastVisit <= 5) recencyScore = 30
    else if (daysSinceLastVisit <= 10) recencyScore = 22
    else if (daysSinceLastVisit <= 20) recencyScore = 12
    else recencyScore = 0

    // 3. Payment Health Analysis
    let paymentHealthRatio = 1.0
    const invoices = await tx.invoice.findMany({
      where: {
        organizationId,
        customerProfileId: profileId,
      },
      select: { status: true },
      take: 10,
    })

    if (invoices.length > 0) {
      const paid = invoices.filter((i) => i.status === 'PAID').length
      paymentHealthRatio = parseFloat((paid / invoices.length).toFixed(2))
    }
    const paymentScore = Math.round(paymentHealthRatio * 20) // up to 20 pts

    // 4. Engagement Score
    const engagementScore = 10.0 // Base engagement

    // Total Score Calculation (0 to 100)
    const totalScore = Math.min(100, Math.max(0, Math.round(attendanceScore + recencyScore + paymentScore + engagementScore)))

    // Segment Mapping
    let segment: 'CHAMPION' | 'HEALTHY' | 'AT_RISK' | 'CHURN_RISK' = 'HEALTHY'
    if (totalScore >= 80) segment = 'CHAMPION'
    else if (totalScore >= 60) segment = 'HEALTHY'
    else if (totalScore >= 40) segment = 'AT_RISK'
    else segment = 'CHURN_RISK'

    // 5. AI Retention Insights Generation
    const insights: HealthScoreResult['insights'] = []

    if (daysSinceLastVisit >= 21 || segment === 'CHURN_RISK') {
      insights.push({
        riskLevel: 'HIGH',
        reason: `Không có lịch tập trong ${daysSinceLastVisit} ngày qua (Nguy cơ rời bỏ cao)`,
        recommendation: 'Gửi voucher ưu đãi comeback giảm 20% và tặng 1 buổi tập giãn cơ phục hồi.',
        suggestedAction: 'SEND_VOUCHER',
      })
    } else if (daysSinceLastVisit >= 14 || segment === 'AT_RISK') {
      insights.push({
        riskLevel: 'MEDIUM',
        reason: `Tần suất tập luyện giảm đột ngột (${daysSinceLastVisit} ngày chưa đặt lớp)`,
        recommendation: 'Huấn luyện viên phụ trách hoặc Lễ tân gọi điện thăm hỏi, hỗ trợ điều chỉnh lịch tập phù hợp.',
        suggestedAction: 'CALL_CUSTOMER',
      })
    }

    // Check upcoming pass exhaustion for upsell recommendation
    const activePass = await tx.entitlement.findFirst({
      where: {
        organizationId,
        customerId,
        status: 'ACTIVE',
        deletedAt: null,
      },
    })

    if (activePass && activePass.remainingCredits !== null && activePass.remainingCredits <= 2) {
      insights.push({
        riskLevel: 'LOW',
        reason: `Gói tập sắp hết (chỉ còn ${activePass.remainingCredits} lượt)`,
        recommendation: 'Đề xuất nâng cấp gói Unlimited tháng hoặc gói 20 buổi với ưu đãi gia hạn sớm 10%.',
        suggestedAction: 'UPGRADE_OFFER',
      })
    }

    // 6. Persist to DB
    const healthRecord = await tx.customerHealthScore.upsert({
      where: {
        organizationId_customerId: {
          organizationId,
          customerId,
        },
      },
      create: {
        organizationId,
        customerId,
        score: totalScore,
        segment,
        attendanceFrequency,
        daysSinceLastVisit,
        paymentHealthRatio,
        engagementScore,
        calculatedAt: new Date(),
      },
      update: {
        score: totalScore,
        segment,
        attendanceFrequency,
        daysSinceLastVisit,
        paymentHealthRatio,
        engagementScore,
        calculatedAt: new Date(),
      },
    })

    // Sync Insights
    for (const ins of insights) {
      await tx.customerRetentionInsight.create({
        data: {
          organizationId,
          customerId,
          healthScoreId: healthRecord.id,
          riskLevel: ins.riskLevel,
          reason: ins.reason,
          recommendation: ins.recommendation,
          suggestedAction: ins.suggestedAction,
          status: 'OPEN',
        },
      })
    }

    return {
      score: totalScore,
      segment,
      attendanceFrequency,
      daysSinceLastVisit,
      paymentHealthRatio,
      engagementScore,
      insights,
    }
  })
}
