import { Prisma } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'

/** Calendar boundaries are computed by PostgreSQL using the studio zone, including DST. */
export async function readDashboardCalendar(tx: Prisma.TransactionClient, timezone: string, now: Date) {
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid dashboard observation time')
  const zone = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone
  const days = await tx.$queryRaw<Array<{ date: string; start: Date; end: Date }>>(Prisma.sql`
    WITH local AS (SELECT ((${now}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::date AS today)
    SELECT to_char(today - n, 'YYYY-MM-DD') AS date,
      (((today - n)::timestamp AT TIME ZONE ${zone}) AT TIME ZONE 'UTC') AS start,
      (((today - n + 1)::timestamp AT TIME ZONE ${zone}) AT TIME ZONE 'UTC') AS end
    FROM local CROSS JOIN generate_series(6, 0, -1) AS n ORDER BY date
  `)
  if (days.length !== 7) throw new Error('Dashboard calendar unavailable')
  return { timezone, days }
}

/** Caller owns the tenant RepeatableRead transaction and permission check. Money stays Decimal/string. */
export async function readDashboardKpis(tx: Prisma.TransactionClient, organizationId: string) {
  const now = new Date()
  const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true, timezone: true } })
  const { timezone, days } = await readDashboardCalendar(tx, org.timezone, now)
  const first = days[0]!, today = days[6]!, yesterday = days[5]!
  const validBooking = {
    organizationId, deletedAt: null, createdAt: { lte: now },
    status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW', 'COMPLETED'] as Array<'BOOKED' | 'ACTIVE' | 'ATTENDED' | 'NO_SHOW' | 'COMPLETED'> },
    customerProfile: { organizationId, deletedAt: null }, classSchedule: { organizationId, deletedAt: null },
    OR: [{ classSessionId: null }, { classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' as const } } }],
  }
  const [cash, bookings, weekNewCustomers, classCount, enrollments, staffTasks,
    underpaidTransactionsCount, overdueInvoicesCount, pausedEntitlementsCount, unmatchedTransactionsCount] = await Promise.all([
    readRecordedCashReport(tx, { organizationId, currency: org.currency, from: first.start, to: now, toExclusive: true, dailyTimeZone: timezone }),
    tx.$queryRaw<Array<{ date: string; count: bigint }>>(Prisma.sql`
      SELECT to_char((e."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS date, count(*) AS count
      FROM enrollments e JOIN customer_profiles cp ON cp.id = e."customerProfileId" AND cp."organizationId" = ${organizationId} AND cp."deletedAt" IS NULL
      JOIN class_schedules cs ON cs.id = e."classScheduleId" AND cs."organizationId" = ${organizationId} AND cs."deletedAt" IS NULL
      WHERE e."organizationId" = ${organizationId} AND e."deletedAt" IS NULL
        AND e.status IN ('BOOKED','ACTIVE','ATTENDED','NO_SHOW','COMPLETED')
        AND e."createdAt" >= ${first.start} AND e."createdAt" <= ${now}
        AND (e."classSessionId" IS NULL OR EXISTS(SELECT 1 FROM class_sessions s WHERE s.id=e."classSessionId"
          AND s."organizationId" = ${organizationId} AND s."deletedAt" IS NULL AND s.status <> 'CANCELLED'))
      GROUP BY date
    `),
    tx.customerProfile.count({ where: { organizationId, deletedAt: null, createdAt: { gte: first.start, lte: now } } }),
    tx.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      SELECT count(*) AS count FROM class_sessions s JOIN class_schedules c ON c.id=s."classScheduleId"
        AND c."organizationId"=${organizationId} AND c."deletedAt" IS NULL
      WHERE s."organizationId"=${organizationId} AND s."deletedAt" IS NULL AND s.status <> 'CANCELLED'
        AND s."startsAt" >= ${today.start} AND s."startsAt" < ${today.end}
    `),
    tx.enrollment.findMany({ where: validBooking, take: 5, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, createdAt: true, status: true, customerProfile: { select: { fullName: true } }, classSchedule: { select: { name: true } } } }),
    tx.staffTask.findMany({ where: { organizationId, deletedAt: null, createdAt: { lte: now } }, take: 5,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, title: true, description: true, status: true, dueDate: true } }),
    tx.paymentTransaction.count({ where: { organizationId, outcome: 'UNDERPAID', receivedAt: { lte: now } } }),
    tx.invoice.count({ where: { organizationId, status: 'PENDING', dueAt: { lt: now } } }),
    tx.entitlement.count({ where: { organizationId, status: 'PAUSED', deletedAt: null } }),
    tx.paymentTransaction.count({ where: { organizationId, outcome: 'UNMATCHED', receivedAt: { lte: now } } }),
  ])
  const cashByDay = new Map(cash.daily.map(day => [day.date, day]))
  const bookingByDay = new Map(bookings.map(day => [day.date, Number(day.count)]))
  const sevenDaysRevenue = days.map(day => {
    const money = cashByDay.get(day.date)
    if (!money) throw new Error('Dashboard cash calendar disagrees')
    const labelDate = new Date(day.date + 'T12:00:00Z')
    return { date: day.date, dateLabel: `${labelDate.getUTCDate()}/${labelDate.getUTCMonth() + 1}`,
      dayName: ['CN', 'Th 2', 'Th 3', 'Th 4', 'Th 5', 'Th 6', 'Th 7'][labelDate.getUTCDay()]!,
      amount: money.net?.toString() ?? null, gross: money.gross.toString(), refunded: money.refunded.toString(), returned: money.returned.toString(),
      cashReportReviewCount: money.reviewCount, bookingsCount: bookingByDay.get(day.date) ?? 0 }
  })
  const todayCash = cashByDay.get(today.date)!, yesterdayCash = cashByDay.get(yesterday.date)!
  return {
    timezone, generatedAt: now.toISOString(), cashReportBasis: cash.basis, cashReportReviewCount: cash.reviewCount,
    excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount, excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
    revenueComparison: { basis: 'TODAY_OBSERVED_VS_PREVIOUS_CALENDAR_DAY' as const,
      currentFrom: today.start.toISOString(), currentTo: now.toISOString(), previousFrom: yesterday.start.toISOString(), previousTo: yesterday.end.toISOString() },
    bookingCountBasis: 'NON_CANCELLED_BOOKING_CREATION' as const,
    kpis: { todayRevenue: todayCash.net?.toString() ?? null, yesterdayRevenue: yesterdayCash.net?.toString() ?? null,
      revenueGrowthPercent: todayCash.net !== null && yesterdayCash.net !== null && yesterdayCash.net.gt(0)
        ? Number(todayCash.net.sub(yesterdayCash.net).div(yesterdayCash.net).mul(100).toDecimalPlaces(1)) : null,
      todayBookings: bookingByDay.get(today.date) ?? 0, weekNewCustomers, todayClasses: Number(classCount[0]!.count), currency: org.currency },
    sevenDaysRevenue,
    recentActivities: enrollments.map(enrollment => ({ id: enrollment.id, type: 'BOOKING' as const,
      studentName: enrollment.customerProfile.fullName, className: enrollment.classSchedule.name,
      title: `${enrollment.customerProfile.fullName} đặt chỗ lớp ${enrollment.classSchedule.name}`,
      titleEn: `${enrollment.customerProfile.fullName} booked ${enrollment.classSchedule.name}`,
      timestamp: enrollment.createdAt.toISOString(), status: enrollment.status })),
    staffTasks,
    dunning: { failedPaymentsCount: underpaidTransactionsCount, overdueInvoicesCount,
      pastDueMembershipsCount: pausedEntitlementsCount, unmatchedTransfersCount: unmatchedTransactionsCount,
      totalActionRequired: underpaidTransactionsCount + overdueInvoicesCount + pausedEntitlementsCount + unmatchedTransactionsCount },
  }
}
