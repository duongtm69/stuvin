import { withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from '@stuvin/analytics'
import type { ReportInsightRequest } from '@stuvin/ai'

/** Server-owned prompt metrics. An incomplete cash journal must not become an AI claim. */
export async function getReportInsightMetrics(organizationId: string, days: number, now = new Date()): Promise<{
  metrics: Omit<ReportInsightRequest, 'organizationId'> | null
  currentReviewCount: number
  previousReviewCount: number
}> {
  if (!Number.isInteger(days) || days < 1 || days > 90 || !Number.isFinite(now.getTime())) throw new Error('Invalid report period')
  const from = new Date(now.getTime() - days * 86400_000)
  const previousFrom = new Date(from.getTime() - days * 86400_000)
  return withTenantContext(organizationId, async tx => {
    const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true } })
    const [current, previous, currentAttendance, previousAttendance, newCustomers, activeMemberships] = await Promise.all([
      readRecordedCashReport(tx, { organizationId, currency: organization.currency, from, to: now, toExclusive: true }),
      readRecordedCashReport(tx, { organizationId, currency: organization.currency, from: previousFrom, to: from, toExclusive: true }),
      tx.attendanceRecord.count({ where: { organizationId, deletedAt: null, status: { in: ['PRESENT', 'LATE'] }, classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { gte: from, lt: now } } } }),
      tx.attendanceRecord.count({ where: { organizationId, deletedAt: null, status: { in: ['PRESENT', 'LATE'] }, classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { gte: previousFrom, lt: from } } } }),
      tx.customerProfile.count({ where: { organizationId, deletedAt: null, createdAt: { gte: from, lt: now } } }),
      tx.customerProfile.count({ where: activeMemberCustomerWhere(organizationId, now) }),
    ])
    return {
      currentReviewCount: current.reviewCount, previousReviewCount: previous.reviewCount,
      metrics: current.net === null || previous.net === null ? null : {
        period: `${days} ngày gần nhất`, currency: organization.currency,
        totalRevenue: current.net.toFixed(), totalAttendance: currentAttendance, newCustomers, activeMemberships,
        revenueGrowthPct: previous.net.gt(0)
          ? Number(current.net.sub(previous.net).div(previous.net).mul(100).toDecimalPlaces(1)) : null,
        attendanceGrowthPct: previousAttendance > 0 ? Math.round((currentAttendance - previousAttendance) / previousAttendance * 1000) / 10 : null,
      },
    }
  }, undefined, { isolationLevel: 'RepeatableRead' })
}
