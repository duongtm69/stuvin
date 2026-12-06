/**
 * Customer success briefing derived from tenant data.
 * Opportunities are evidence-based review prompts, not predicted purchases.
 */
import { withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from '@stuvin/analytics'
import { formatMoney } from './money'

export interface AICustomerSuccessSummary {
  generatedAt: Date
  organizationName: string
  executiveHeadline: string
  keyMetrics: {
    activeMembers: number
    revenueLast24Hours: string | null
    currency: string
    cashReportBasis: 'RECORDED_CASH_V1'
    cashReportReviewCount: number
    excludedCurrencyPaymentCount: number
    excludedNonCashPaymentCount: number
    classesNext24Hours: number
    atRiskCustomersCount: number
    salesOpportunitiesCount: number
  }
  atRiskCustomers: Array<{
    customerId: string
    customerName: string
    riskLevel: 'HIGH' | 'MEDIUM'
    reason: string
    recommendedAction: string
  }>
  salesOpportunities: Array<{
    id: string
    customerId: string
    customerName: string
    type: 'TRIAL_CONVERSION' | 'PASS_UPSELL'
    triggerReason: string
    suggestedPitch: string
    ctaText: string
  }>
  dailyActionChecklist: Array<{
    id: string
    priority: 'P0' | 'P1'
    title: string
    detail: string
    assignedRole: string
  }>
}

export async function getDailyAICustomerSuccessSummary(
  organizationId: string,
): Promise<AICustomerSuccessSummary> {
  return withTenantContext(organizationId, async (tx) => {
    const now = new Date()
    const previous24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const next24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    const recentScoreCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    const [organization, activeMembers, classesNext24Hours, atRiskScores, nearlyExhaustedPasses, trialEnrollments] = await Promise.all([
      tx.organization.findUnique({ where: { id: organizationId }, select: { name: true, currency: true } }),
      tx.customerProfile.count({ where: activeMemberCustomerWhere(organizationId, now) }),
      tx.classSession.count({ where: { organizationId, deletedAt: null, status: { in: ['SCHEDULED', 'ONGOING'] }, startsAt: { gte: now, lt: next24Hours } } }),
      tx.customerHealthScore.findMany({
        where: { organizationId, segment: { in: ['CHURN_RISK', 'AT_RISK'] }, calculatedAt: { gte: recentScoreCutoff, lte: now }, customerProfile: { organizationId, deletedAt: null } },
        include: { customerProfile: { select: { fullName: true } } },
        orderBy: { calculatedAt: 'desc' },
        take: 10,
      }),
      tx.entitlement.findMany({
        where: { organizationId, status: 'ACTIVE', remainingCredits: { lte: 3, gt: 0 }, deletedAt: null,
          customer: { organizationId, deletedAt: null },
          offering: { organizationId, deletedAt: null, status: 'ACTIVE' },
          AND: [
            { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
            { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
          ],
        },
        include: { offering: { select: { name: true } }, customer: { select: { id: true, fullName: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
      tx.enrollment.findMany({
        where: { organizationId, isTrial: true, status: 'ATTENDED', deletedAt: null, updatedAt: { gte: recentScoreCutoff, lte: now },
          customerProfile: { organizationId, deletedAt: null },
        },
        include: { customerProfile: { select: { id: true, fullName: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
    ])
    if (!organization) throw new Error('Studio not found')
    const cash = await readRecordedCashReport(tx, { organizationId, currency: organization.currency, from: previous24Hours, to: now })

    const atRiskCustomers: AICustomerSuccessSummary['atRiskCustomers'] = atRiskScores.map((score) => ({
      customerId: score.customerId,
      customerName: score.customerProfile.fullName,
      riskLevel: score.segment === 'CHURN_RISK' ? 'HIGH' : 'MEDIUM',
      reason: `${score.daysSinceLastVisit} ngày kể từ lần đến lớp gần nhất`,
      recommendedAction: 'Liên hệ để tìm hiểu nhu cầu hỗ trợ của học viên.',
    }))

    const salesOpportunities: AICustomerSuccessSummary['salesOpportunities'] = [
      ...nearlyExhaustedPasses.map((pass) => ({
        id: `opp_upsell_${pass.id}`,
        customerId: pass.customer.id,
        customerName: pass.customer.fullName,
        type: 'PASS_UPSELL' as const,
        triggerReason: `${pass.offering.name} còn ${pass.remainingCredits} lượt`,
        suggestedPitch: `Trao đổi về nhu cầu gia hạn ${pass.offering.name}.`,
        ctaText: 'Xem hồ sơ',
      })),
      ...trialEnrollments.map((trial) => ({
        id: `opp_trial_${trial.id}`,
        customerId: trial.customerProfile.id,
        customerName: trial.customerProfile.fullName,
        type: 'TRIAL_CONVERSION' as const,
        triggerReason: 'Đã tham gia buổi tập thử',
        suggestedPitch: 'Tìm hiểu nhu cầu trước khi tư vấn gói phù hợp.',
        ctaText: 'Xem hồ sơ',
      })),
    ]

    const dailyActionChecklist: AICustomerSuccessSummary['dailyActionChecklist'] = []
    if (atRiskCustomers.length > 0) {
      dailyActionChecklist.push({
        id: 'review_risk', priority: 'P0',
        title: `Xem lại ${atRiskCustomers.length} hồ sơ cần chăm sóc`,
        detail: 'Kiểm tra lịch sử tập và liên hệ khi phù hợp.',
        assignedRole: 'CSKH',
      })
    }
    if (salesOpportunities.length > 0) {
      dailyActionChecklist.push({
        id: 'review_opportunities', priority: 'P1',
        title: `Xem lại ${salesOpportunities.length} cơ hội tư vấn`,
        detail: 'Kiểm tra quyền lợi còn lại và nhu cầu của học viên trước khi đề xuất gói.',
        assignedRole: 'Tư vấn viên',
      })
    }

    const revenueLast24Hours = cash.net === null ? null : cash.net.toFixed()
    const cashHeadline = revenueLast24Hours === null
      ? `24 giờ qua có ${cash.reviewCount} bản ghi thu/hoàn cần đối soát`
      : `24 giờ qua ghi nhận thu ròng ${formatMoney(revenueLast24Hours, organization.currency, 'vi')}`
    return {
      generatedAt: now,
      organizationName: organization.name,
      executiveHeadline: `${cashHeadline}; hiện có ${activeMembers} hội viên, ${atRiskCustomers.length} hồ sơ cần chăm sóc và ${salesOpportunities.length} cơ hội tư vấn.`,
      keyMetrics: {
        activeMembers,
        revenueLast24Hours,
        currency: organization.currency,
        cashReportBasis: cash.basis,
        cashReportReviewCount: cash.reviewCount,
        excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount,
        excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
        classesNext24Hours,
        atRiskCustomersCount: atRiskCustomers.length,
        salesOpportunitiesCount: salesOpportunities.length,
      },
      atRiskCustomers,
      salesOpportunities,
      dailyActionChecklist,
    }
  }, undefined, { isolationLevel: 'RepeatableRead' })
}
