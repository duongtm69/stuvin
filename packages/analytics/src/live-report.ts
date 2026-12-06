import { Prisma } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { readEngagementReport, type EngagementReport } from './engagement-report'

export interface LiveAnalyticsReport {
  currency: string
  timezone: string
  from: string
  to: string
  generatedAt: string
  cashReportBasis: 'RECORDED_CASH_V1'
  cashReportReviewCount: number
  comparisonCashReportReviewCount: number
  excludedCurrencyPaymentCount: number
  excludedNonCashPaymentCount: number
  summary: {
    totalRevenue: string | null
    totalAttendance: number
    newCustomers: number
    activeMemberships: number
    revenueGrowthPct: number | null
    attendanceGrowthPct: number | null
    newCustomerGrowthPct: number | null
    retentionRatePct: number | null
    retentionGrowthPct: null
  }
  trends: Array<{ date: string; revenue: string | null; gross: string; refunded: string; returned: string; cashReportReviewCount: number; attendance: number; newCustomers: number }>
  engagement: EngagementReport
}

const growth = (current: number, previous: number) => previous > 0 ? Math.round((current - previous) / previous * 1000) / 10 : null

/** Caller owns the tenant transaction; use RepeatableRead for one report snapshot. */
export async function readLiveAnalyticsReport(tx: Prisma.TransactionClient, input: {
  organizationId: string; from: Date; to: Date
}): Promise<LiveAnalyticsReport> {
  const { organizationId, from, to } = input
  const generatedAt = new Date()
  if (!organizationId?.trim() || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())
    || from >= to || to > generatedAt || to.getTime() - from.getTime() > 365 * 86400_000) throw new Error('Invalid live analytics period')
  const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true, timezone: true } })
  const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()))
  const [cash, previousCash, engagement] = await Promise.all([
    readRecordedCashReport(tx, { organizationId, currency: organization.currency, from, to, toExclusive: true, dailyTimeZone: organization.timezone }),
    readRecordedCashReport(tx, { organizationId, currency: organization.currency, from: previousFrom, to: from, toExclusive: true }),
    readEngagementReport(tx, { organizationId, from, to, timezone: organization.timezone, evaluatedAt: generatedAt }),
  ])
  const activityByDay = new Map(engagement.dailyAttendance.map(day => [day.date, day]))
  if (cash.daily.length !== engagement.dailyAttendance.length) throw new Error('Analytics day boundaries disagree')
  const trends = cash.daily.map(day => {
    const activity = activityByDay.get(day.date)
    if (activity === undefined) throw new Error('Analytics daily activity is unavailable')
    return { date: day.date, revenue: day.net === null ? null : day.net.toString(), gross: day.gross.toString(), refunded: day.refunded.toString(), returned: day.returned.toString(), cashReportReviewCount: day.reviewCount,
      attendance: activity.attendance, newCustomers: activity.newCustomers }
  })
  return {
    currency: organization.currency, timezone: engagement.timezone, from: from.toISOString(), to: to.toISOString(), generatedAt: generatedAt.toISOString(),
    cashReportBasis: cash.basis, cashReportReviewCount: cash.reviewCount, comparisonCashReportReviewCount: previousCash.reviewCount,
    excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount, excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
    summary: {
      totalRevenue: cash.net === null ? null : cash.net.toString(), totalAttendance: engagement.summary.totalAttendance,
      newCustomers: engagement.summary.newCustomers, activeMemberships: engagement.summary.activeMembers,
      revenueGrowthPct: cash.net !== null && previousCash.net !== null && previousCash.net.gt(0)
        ? Number(cash.net.sub(previousCash.net).div(previousCash.net).mul(100).toDecimalPlaces(1)) : null,
      attendanceGrowthPct: growth(engagement.summary.totalAttendance, engagement.comparison.previousAttendance),
      newCustomerGrowthPct: growth(engagement.summary.newCustomers, engagement.comparison.previousNewCustomers),
      retentionRatePct: engagement.retention.ratePct, retentionGrowthPct: null,
    }, trends, engagement,
  }
}
