import { Prisma, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from './engagement-report'
import { readLiveAnalyticsReport, type LiveAnalyticsReport } from './live-report'
import { computeVerifiedDailySnapshot } from './snapshot-report'
import type { ComputeSnapshotData } from './analytics.types'

function validPeriod(from: Date, to: Date, observed = false, inclusiveDay = false) {
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to
    || (!inclusiveDay && from.getTime() === to.getTime()) || (observed && to > new Date())) {
    throw new Error('Invalid analytics repository period')
  }
}

export class AnalyticsRepository {
  private inTenant<T>(organizationId: string, read: (tx: Prisma.TransactionClient) => Promise<T>) {
    if (!organizationId?.trim()) throw new Error('Analytics repository requires an organization')
    return withTenantContext(organizationId, read, undefined, { isolationLevel: 'RepeatableRead' })
  }

  /** Cache identities/custom metadata remain available; money and daily events come from tenant facts. */
  async findSnapshots(organizationId: string, from: Date, to: Date) {
    validPeriod(from, to, false, true)
    return this.inTenant(organizationId, async tx => {
      const [rows, organization] = await Promise.all([
        tx.dailyMetricSnapshot.findMany({ where: { organizationId, date: { gte: from, lte: to } }, orderBy: { date: 'asc' } }),
        tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true, timezone: true } }),
      ])
      if (!rows.length) return []
      const timezone = new Intl.DateTimeFormat('en', { timeZone: organization.timezone }).resolvedOptions().timeZone
      const evaluatedAt = new Date(), labels = rows.map(row => row.date.toISOString().slice(0, 10))
      const periods = await tx.$queryRaw<Array<{ day: string; today: string; start: Date; end: Date }>>(Prisma.sql`
        WITH days(day) AS (VALUES ${Prisma.join(labels.map(label => Prisma.sql`(${label}::date)`))})
        SELECT to_char(day,'YYYY-MM-DD') AS day,
          to_char(((${evaluatedAt}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date,'YYYY-MM-DD') AS today,
          ((day::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC') AS start,
          (((day + 1)::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC') AS end FROM days ORDER BY day
      `)
      type Point = { report: LiveAnalyticsReport; trend: LiveAnalyticsReport['trends'][number] }
      const points = new Map<string, Point>(), observed = periods.filter(period => period.start < evaluatedAt)
      // Bound each canonical daily query while preserving longer/sparse history and DST boundaries.
      for (let first = 0; first < observed.length;) {
        let last = first
        while (last + 1 < observed.length && Date.parse(observed[last + 1]!.day) - Date.parse(observed[first]!.day) < 360 * 86400_000) last++
        const periodTo = new Date(Math.min(observed[last]!.end.getTime(), evaluatedAt.getTime()))
        const report = await readLiveAnalyticsReport(tx, { organizationId, from: observed[first]!.start, to: periodTo })
        for (const trend of report.trends) points.set(trend.date, { report, trend })
        first = last + 1
      }
      const calendar = new Map(periods.map(period => [period.day, period]))
      return rows.map(row => {
        const label = row.date.toISOString().slice(0, 10), period = calendar.get(label)!, point = points.get(label)
        const currentDay = label === period.today && point !== undefined
        const cachedMetrics = row.extraMetrics && typeof row.extraMetrics === 'object' && !Array.isArray(row.extraMetrics) ? row.extraMetrics : {}
        return {
          ...row, totalRevenue: point?.trend.revenue ?? null, attendanceCount: point?.trend.attendance ?? null,
          newCustomers: point?.trend.newCustomers ?? null, activeMemberships: currentDay ? point.report.summary.activeMemberships : null,
          churnedCustomers: null, conversionRate: null, currency: organization.currency, timezone, evaluatedAt: evaluatedAt.toISOString(),
          cashReportBasis: 'RECORDED_CASH_V1' as const, cashReportReviewCount: point?.trend.cashReportReviewCount ?? 0,
          verification: !point ? 'UNOBSERVED' : point.trend.revenue === null ? 'RECONCILIATION_REQUIRED' : 'RECORDED_EVENTS',
          legacySnapshot: { verification: 'UNVERIFIED_CACHE', totalRevenue: String(row.totalRevenue),
            attendanceCount: row.attendanceCount, newCustomers: row.newCustomers, activeMemberships: row.activeMemberships,
            churnedCustomers: row.churnedCustomers, conversionRate: row.conversionRate, extraMetrics: row.extraMetrics },
          extraMetrics: { ...cachedMetrics,
            cashReport: { version: 1, basis: 'RECORDED_CASH_V1', currency: organization.currency, timezone,
              periodStart: period.start.toISOString(), periodEnd: period.end.toISOString(),
              observedUntil: point ? new Date(Math.min(period.end.getTime(), evaluatedAt.getTime())).toISOString() : null,
              computedAt: evaluatedAt.toISOString(), complete: period.end <= evaluatedAt,
              net: point?.trend.revenue ?? null, gross: point?.trend.gross ?? null, refunded: point?.trend.refunded ?? null, returned: point?.trend.returned ?? null },
            activeMembershipsObservedAt: currentDay ? point.report.generatedAt : null,
          },
          metricAvailability: { activeMemberships: currentDay ? 'CURRENT_CUSTOMER_RIGHTS' : 'HISTORICAL_EVIDENCE_REQUIRED',
            churnedCustomers: 'HISTORICAL_EVIDENCE_REQUIRED', conversionRate: 'COHORT_EVIDENCE_REQUIRED' },
        }
      })
    })
  }

  /** Caller projections are assertions; the shared writer verifies all source facts in the same transaction. */
  async upsertSnapshot(organizationId: string, date: Date, data: ComputeSnapshotData) {
    if (!Number.isFinite(date.getTime())) throw new Error('Invalid analytics snapshot date')
    return computeVerifiedDailySnapshot(organizationId, date.toISOString().slice(0, 10), 0, data)
  }

  async aggregateLiveRevenue(organizationId: string, from: Date, to: Date): Promise<string | null> {
    validPeriod(from, to, true)
    return this.inTenant(organizationId, async tx => {
      const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true } })
      const cash = await readRecordedCashReport(tx, { organizationId, currency: organization.currency, from, to, toExclusive: true })
      return cash.net?.toString() ?? null
    })
  }

  async aggregateLiveAttendance(organizationId: string, from: Date, to: Date): Promise<number> {
    validPeriod(from, to, true)
    return this.inTenant(organizationId, tx => tx.attendanceRecord.count({ where: {
      organizationId, deletedAt: null, status: { in: ['PRESENT', 'LATE'] },
      classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { gte: from, lt: to } },
    } }))
  }

  async aggregateLiveNewCustomers(organizationId: string, from: Date, to: Date): Promise<number> {
    validPeriod(from, to, true)
    return this.inTenant(organizationId, tx => tx.customerProfile.count({
      where: { organizationId, deletedAt: null, createdAt: { gte: from, lt: to } },
    }))
  }

  async countActiveMemberships(organizationId: string): Promise<number> {
    return this.inTenant(organizationId, tx => tx.customerProfile.count({ where: activeMemberCustomerWhere(organizationId, new Date()) }))
  }
}
