import { Prisma, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from './engagement-report'
import type { ComputeSnapshotData } from './analytics.types'

const snapshotError = (code: string, message: string) => Object.assign(new Error(message), { code })
const reservedMetrics = new Set(['cashReport', 'legacyCashSnapshot', 'legacyMetricSnapshot', 'activeMembershipsObservedAt', 'unverifiedInputMetrics', 'metricAvailability'])

function verifySnapshotInput(input: ComputeSnapshotData | undefined, facts: {
  totalRevenue: Prisma.Decimal; attendanceCount: number; newCustomers: number; activeMemberships: number
}): Record<string, Prisma.InputJsonValue> {
  if (!input) return {}
  const mismatch = () => snapshotError('ANALYTICS_SNAPSHOT_INPUT_MISMATCH', 'Snapshot input disagrees with verified tenant events')
  try {
    if (String(input.totalRevenue).length > 1000) throw mismatch()
    const revenue = new Prisma.Decimal(input.totalRevenue)
    if (!revenue.isFinite() || !revenue.eq(facts.totalRevenue)) throw mismatch()
  } catch { throw mismatch() }
  for (const field of ['attendanceCount', 'newCustomers', 'activeMemberships'] as const) {
    if (!Number.isSafeInteger(input[field]) || input[field] !== facts[field]) throw mismatch()
  }
  if (!Number.isSafeInteger(input.churnedCustomers) || input.churnedCustomers < 0
    || !Number.isFinite(input.conversionRate) || input.conversionRate < 0 || input.conversionRate > 100) throw mismatch()
  const extra = input.extraMetrics ?? {}
  if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) throw mismatch()
  if (Object.keys(extra).some(key => reservedMetrics.has(key))) {
    throw snapshotError('ANALYTICS_SNAPSHOT_RESERVED_METRICS', 'Caller metadata cannot replace verified snapshot provenance')
  }
  let copied: Record<string, Prisma.InputJsonValue>
  try { copied = JSON.parse(JSON.stringify(extra)) as Record<string, Prisma.InputJsonValue> } catch { throw mismatch() }
  return { ...copied, unverifiedInputMetrics: { verification: 'UNVERIFIED', churnedCustomers: input.churnedCustomers, conversionRate: input.conversionRate } }
}

/** Observation timestamps may advance without changing the measured snapshot content. */
function stableSnapshotMetrics(value: Prisma.JsonValue | Prisma.InputJsonValue | null) {
  const copy: Record<string, unknown> = value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}
  delete copy.activeMembershipsObservedAt
  const cash = copy.cashReport
  if (cash && typeof cash === 'object' && !Array.isArray(cash)) {
    const report = { ...cash } as Record<string, unknown>
    delete report.computedAt; delete report.observedUntil; copy.cashReport = report
  }
  return JSON.stringify(copy, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right))) : item)
}

function retryable(error: unknown) {
  if (!error || typeof error !== 'object' || !('code' in error)) return false
  if (error.code === 'P2034') return true
  return error.code === 'P2010' && 'meta' in error && error.meta && typeof error.meta === 'object'
    && 'code' in error.meta && ['40001', '40P01'].includes(String(error.meta.code))
}

/** Source facts and the write share one tenant RepeatableRead transaction; caller projections never become money authority. */
export async function computeVerifiedDailySnapshot(organizationId: string, date: Date | string = new Date(), dayOffset = 0, expected?: ComputeSnapshotData) {
  const isLabel = typeof date === 'string'
  if (!organizationId?.trim() || (isLabel && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date))
    || (!isLabel && !Number.isFinite(date.getTime())) || !Number.isInteger(dayOffset) || Math.abs(dayOffset) > 366) throw new Error('Invalid analytics snapshot day')
  for (let attempt = 0; ; attempt++) {
    try {
      return await withTenantContext(organizationId, async tx => {
        const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true, timezone: true } })
        const timezone = new Intl.DateTimeFormat('en', { timeZone: org.timezone }).resolvedOptions().timeZone
        const rows = await tx.$queryRaw<Array<{ day: string; start: Date; end: Date }>>(Prisma.sql`
          WITH base AS (SELECT CASE WHEN ${isLabel} THEN ${isLabel ? date : '1970-01-01'}::date
            ELSE ((${isLabel ? new Date() : date}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date END AS day),
          target AS (SELECT day + ${dayOffset}::integer AS day FROM base)
          SELECT to_char(day,'YYYY-MM-DD') AS day,
            ((day::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC') AS start,
            (((day + 1)::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC') AS end FROM target
        `)
        const period = rows[0], computedAt = new Date()
        if (!period || period.start >= computedAt) {
          const error = new Error('Cannot compute an unobserved future analytics day') as Error & { code: string }
          error.code = 'ANALYTICS_FUTURE_DAY'; throw error
        }
        const observedTo = new Date(Math.min(period.end.getTime(), computedAt.getTime()))
        const [cash, attendanceCount, newCustomers, activeMemberships, previous] = await Promise.all([
          readRecordedCashReport(tx, { organizationId, currency: org.currency, from: period.start, to: observedTo, toExclusive: true }),
          tx.attendanceRecord.count({ where: { organizationId, deletedAt: null, status: { in: ['PRESENT', 'LATE'] },
            classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { gte: period.start, lt: observedTo } } } }),
          tx.customerProfile.count({ where: { organizationId, deletedAt: null, createdAt: { gte: period.start, lt: observedTo } } }),
          tx.customerProfile.count({ where: activeMemberCustomerWhere(organizationId, computedAt) }),
          tx.dailyMetricSnapshot.findUnique({ where: { organizationId_date: { organizationId, date: new Date(period.day + 'T00:00:00Z') } } }),
        ])
        if (cash.net === null) {
          const error = new Error('Reconcile recorded receipts and refunds before computing a money snapshot') as Error & { code: string; reviewCount: number }
          error.code = 'CASH_REPORT_RECONCILIATION_REQUIRED'; error.reviewCount = cash.reviewCount; throw error
        }
        const extensions = verifySnapshotInput(expected, { totalRevenue: cash.net, attendanceCount, newCustomers, activeMemberships })
        const previousMetrics = previous?.extraMetrics && typeof previous.extraMetrics === 'object' && !Array.isArray(previous.extraMetrics) ? previous.extraMetrics : {}
        const previousCash = 'cashReport' in previousMetrics ? previousMetrics.cashReport : null
        const hasCanonicalBasis = previousCash && typeof previousCash === 'object' && !Array.isArray(previousCash)
          && previousCash.version === 1 && previousCash.basis === cash.basis && typeof previousCash.net === 'string'
        const previousArchive = 'legacyCashSnapshot' in previousMetrics ? previousMetrics.legacyCashSnapshot : null
        const alreadyArchived = previousArchive && typeof previousArchive === 'object' && !Array.isArray(previousArchive)
          && typeof previousArchive.value === 'string'
        const legacyArchive = previous && !hasCanonicalBasis && !alreadyArchived
          ? { legacyCashSnapshot: { value: String(previous.totalRevenue), verification: 'UNVERIFIED',
            previousUpdatedAt: previous.updatedAt.toISOString(), archivedAt: computedAt.toISOString() } } : {}
        const priorMetricArchive = 'legacyMetricSnapshot' in previousMetrics ? previousMetrics.legacyMetricSnapshot : null
        const hasMetricArchive = priorMetricArchive && typeof priorMetricArchive === 'object' && !Array.isArray(priorMetricArchive)
          && typeof priorMetricArchive.totalRevenue === 'string'
        const legacyMetricArchive = previous && !hasCanonicalBasis && !hasMetricArchive
          ? { legacyMetricSnapshot: { verification: 'UNVERIFIED', totalRevenue: String(previous.totalRevenue),
            attendanceCount: previous.attendanceCount, newCustomers: previous.newCustomers,
            activeMemberships: previous.activeMemberships, churnedCustomers: previous.churnedCustomers,
            conversionRate: previous.conversionRate, date: previous.date.toISOString(),
            previousUpdatedAt: previous.updatedAt.toISOString(), archivedAt: computedAt.toISOString() } } : {}
        const extraMetrics = { ...previousMetrics, ...extensions, ...legacyArchive, ...legacyMetricArchive, cashReport: {
          version: 1, basis: cash.basis, currency: org.currency, timezone,
          periodStart: period.start.toISOString(), periodEnd: period.end.toISOString(), observedUntil: observedTo.toISOString(),
          computedAt: computedAt.toISOString(), complete: period.end <= computedAt,
          gross: cash.gross.toString(), refunded: cash.refunded.toString(), returned: cash.returned.toString(), net: cash.net.toString(),
        }, activeMembershipsObservedAt: computedAt.toISOString() } as Prisma.InputJsonObject
        const data = { totalRevenue: cash.net, newCustomers, attendanceCount, activeMemberships, extraMetrics }
        const unchanged = previous && previous.newCustomers === newCustomers && previous.attendanceCount === attendanceCount
          && previous.activeMemberships === activeMemberships && previous.totalRevenue.eq(data.totalRevenue)
          && stableSnapshotMetrics(previous.extraMetrics) === stableSnapshotMetrics(extraMetrics)
        const snapshot = unchanged ? previous : await tx.dailyMetricSnapshot.upsert({
          where: { organizationId_date: { organizationId, date: new Date(period.day + 'T00:00:00Z') } },
          create: { organizationId, date: new Date(period.day + 'T00:00:00Z'), ...data }, update: data,
        })
        return { ...snapshot, totalRevenue: cash.net.toString(), churnedCustomers: null, conversionRate: null,
          evaluatedAt: computedAt.toISOString(),
          currency: org.currency, cashReportBasis: cash.basis, cashReportReviewCount: 0,
          excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount, excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
          metricAvailability: { churnedCustomers: 'HISTORICAL_EVIDENCE_REQUIRED', conversionRate: 'COHORT_EVIDENCE_REQUIRED' } }
      }, undefined, { isolationLevel: 'RepeatableRead' })
    } catch (error) {
      if (!retryable(error) || attempt >= 3) throw error
      await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 5))
    }
  }
}
