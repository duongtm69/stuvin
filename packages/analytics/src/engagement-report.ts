import { Prisma } from '@stuvin/db'

export interface EngagementReport {
  timezone: string
  evaluatedAt: string
  cohortBasis: 'REGISTERED_CUSTOMERS_MONTHLY_ATTENDANCE'
  summary: { totalAttendance: number; newCustomers: number; activeMembers: number }
  comparison: { previousAttendance: number; previousNewCustomers: number }
  retention: { previousCustomers: number; currentCustomers: number; returningCustomers: number; ratePct: number | null }
  dailyAttendance: Array<{ date: string; attendance: number; newCustomers: number }>
  heatmap: Array<{ weekday: number; hour: number; sessions: number; capacity: number | null; booked: number; attended: number; fillRatePct: number | null }>
  cohorts: Array<{ month: string; newUsers: number; months: Array<{ offset: number; attendees: number | null; ratePct: number | null; complete: boolean }> }>
}

/** Current customer rights, never a count of staff Membership records. */
export function activeMemberCustomerWhere(organizationId: string, at: Date): Prisma.CustomerProfileWhereInput {
  return { organizationId, deletedAt: null, OR: [
    { entitlements: { some: { organizationId, status: 'ACTIVE', deletedAt: null, AND: [
      { OR: [{ validFrom: null }, { validFrom: { lte: at } }] },
      { OR: [{ validUntil: null }, { validUntil: { gt: at } }] },
      { OR: [{ remainingCredits: null }, { remainingCredits: { gt: 0 } }] },
    ] } } },
    { memberSubscriptions: { some: { organizationId, status: 'ACTIVE', pausedAt: null,
      currentPeriodStart: { lte: at }, currentPeriodEnd: { gt: at } } } },
  ] }
}

/** Tenant PostgreSQL aggregates; no benchmark heatmap, cohort or retention percentages. */
export async function readEngagementReport(tx: Prisma.TransactionClient, input: {
  organizationId: string; from: Date; to: Date; timezone: string; evaluatedAt?: Date
}): Promise<EngagementReport> {
  const { organizationId: org, from, to } = input, evaluatedAt = input.evaluatedAt ?? new Date()
  const timezone = new Intl.DateTimeFormat('en', { timeZone: input.timezone }).resolvedOptions().timeZone
  if (!org?.trim() || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || !Number.isFinite(evaluatedAt.getTime())
    || from >= to || to > evaluatedAt || to.getTime() - from.getTime() > 366 * 86400_000) throw new Error('Invalid engagement report scope')
  const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()))
  type Aggregate = Pick<EngagementReport, 'comparison' | 'retention' | 'dailyAttendance' | 'heatmap' | 'cohorts'> & {
    summary: { totalAttendance: number; newCustomers: number }
  }
  const [rows, activeMembers] = await Promise.all([
    tx.$queryRaw<Array<{ data: Aggregate }>>(Prisma.sql`
      WITH clock AS (
        SELECT ((${to}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) AS local_to,
          ((${from}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) AS local_from
      ), visits AS (
        SELECT r."customerProfileId" AS customer, s.id AS session, s."startsAt" AS at,
          (s."startsAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone} AS local_at
        FROM attendance_records r JOIN class_sessions s ON s.id = r."classSessionId" AND s."organizationId" = ${org}
        WHERE r."organizationId" = ${org} AND r."deletedAt" IS NULL AND r.status IN ('PRESENT','LATE')
          AND s."deletedAt" IS NULL AND s.status <> 'CANCELLED' AND s."startsAt" < ${to}
          AND s."startsAt" >= LEAST(${previousFrom},
            ((date_trunc('month',(SELECT local_to FROM clock)) - interval '5 months') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')
      ), sessions AS (
        SELECT s.id, c."maxCapacity" AS capacity,
          extract(isodow FROM (s."startsAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::integer AS weekday,
          extract(hour FROM (s."startsAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::integer AS hour
        FROM class_sessions s JOIN class_schedules c ON c.id = s."classScheduleId" AND c."organizationId" = ${org}
        WHERE s."organizationId" = ${org} AND s."deletedAt" IS NULL AND c."deletedAt" IS NULL
          AND s.status <> 'CANCELLED' AND s."startsAt" >= ${from} AND s."startsAt" < ${to}
      ), bookings AS (
        SELECT e."classSessionId" AS session, count(DISTINCT e."customerProfileId") AS count
        FROM enrollments e JOIN sessions s ON s.id = e."classSessionId"
        WHERE e."organizationId" = ${org} AND e."deletedAt" IS NULL
          AND e.status IN ('BOOKED','ACTIVE','ATTENDED','NO_SHOW','COMPLETED') GROUP BY e."classSessionId"
      ), session_visits AS (
        SELECT session, count(*) AS count FROM visits GROUP BY session
      ), heatmap AS (
        SELECT s.weekday, s.hour, count(*) AS sessions,
          CASE WHEN bool_or(s.capacity IS NULL OR s.capacity <= 0) THEN NULL ELSE sum(s.capacity) END AS capacity,
          sum(COALESCE(b.count,0)) AS booked, sum(COALESCE(v.count,0)) AS attended,
          CASE WHEN bool_or(s.capacity IS NULL OR s.capacity <= 0) THEN NULL
            ELSE round(100.0 * sum(COALESCE(b.count,0)) / NULLIF(sum(s.capacity),0),1) END AS "fillRatePct"
        FROM sessions s LEFT JOIN bookings b ON b.session = s.id LEFT JOIN session_visits v ON v.session = s.id
        GROUP BY s.weekday,s.hour
      ), current_people AS (
        SELECT DISTINCT customer FROM visits WHERE at >= ${from} AND at < ${to}
      ), previous_people AS (
        SELECT DISTINCT customer FROM visits WHERE at >= ${previousFrom} AND at < ${from}
      ), retention AS (
        SELECT (SELECT count(*) FROM previous_people) AS previous_count, (SELECT count(*) FROM current_people) AS current_count,
          (SELECT count(*) FROM previous_people p JOIN current_people c ON c.customer = p.customer) AS returning_count
      ), day_keys AS (
        SELECT day::date AS day FROM clock, generate_series(date_trunc('day',local_from),date_trunc('day',local_to),interval '1 day') days(day)
        WHERE ((day AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC') < ${to}
      ), new_daily AS (
        SELECT ((cp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date AS day, count(*) AS count
        FROM customer_profiles cp WHERE cp."organizationId" = ${org} AND cp."deletedAt" IS NULL
          AND cp."createdAt" >= ${from} AND cp."createdAt" < ${to} GROUP BY day
      ), daily AS (
        SELECT to_char(d.day,'YYYY-MM-DD') AS date, count(v.session) AS attendance, COALESCE(max(n.count),0) AS "newCustomers"
        FROM day_keys d LEFT JOIN visits v ON v.at >= ${from} AND v.at < ${to} AND v.local_at::date = d.day
        LEFT JOIN new_daily n ON n.day = d.day GROUP BY d.day
      ), cohort_people AS (
        SELECT cp.id, cp."createdAt" AS joined_at,
          date_trunc('month',(cp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) AS month
        FROM customer_profiles cp WHERE cp."organizationId" = ${org} AND cp."deletedAt" IS NULL AND cp."createdAt" < ${to}
          AND ((cp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}) >=
            date_trunc('month',(SELECT local_to FROM clock)) - interval '5 months'
      ), cohort_sizes AS (
        SELECT month, count(*) AS size FROM cohort_people GROUP BY month
      ), cohort_cells AS (
        SELECT c.month, c.size, month_offset,
          c.month + month_offset * interval '1 month' AS activity_month,
          count(DISTINCT p.id) FILTER(WHERE v.customer IS NOT NULL) AS attendees
        FROM cohort_sizes c CROSS JOIN generate_series(0,4) offsets(month_offset)
        LEFT JOIN cohort_people p ON p.month = c.month
        LEFT JOIN visits v ON v.customer = p.id AND v.at >= p.joined_at
          AND date_trunc('month',v.local_at) = c.month + month_offset * interval '1 month'
        GROUP BY c.month,c.size,month_offset
      ), cohorts AS (
        SELECT to_char(month,'YYYY-MM') AS month, size AS "newUsers", jsonb_agg(jsonb_build_object(
          'offset',month_offset, 'attendees',CASE WHEN activity_month > (SELECT local_to FROM clock) THEN NULL ELSE attendees END,
          'ratePct',CASE WHEN activity_month > (SELECT local_to FROM clock) THEN NULL ELSE round(100.0*attendees/NULLIF(size,0),1) END,
          'complete', activity_month + interval '1 month' <= (SELECT local_to FROM clock)
        ) ORDER BY month_offset) AS months FROM cohort_cells GROUP BY month,size
      )
      SELECT jsonb_build_object(
        'summary',jsonb_build_object('totalAttendance',(SELECT count(*) FROM visits WHERE at >= ${from} AND at < ${to}),
          'newCustomers',(SELECT count(*) FROM customer_profiles WHERE "organizationId" = ${org} AND "deletedAt" IS NULL AND "createdAt" >= ${from} AND "createdAt" < ${to})),
        'comparison',jsonb_build_object('previousAttendance',(SELECT count(*) FROM visits WHERE at >= ${previousFrom} AND at < ${from}),
          'previousNewCustomers',(SELECT count(*) FROM customer_profiles WHERE "organizationId" = ${org} AND "deletedAt" IS NULL AND "createdAt" >= ${previousFrom} AND "createdAt" < ${from})),
        'retention',jsonb_build_object('previousCustomers',r.previous_count,'currentCustomers',r.current_count,'returningCustomers',r.returning_count,
          'ratePct',round(100.0*r.returning_count/NULLIF(r.previous_count,0),1)),
        'dailyAttendance',COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY date) FROM daily d),'[]'::jsonb),
        'heatmap',COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY weekday,hour) FROM heatmap h),'[]'::jsonb),
        'cohorts',COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY month) FROM cohorts c),'[]'::jsonb)
      ) AS data FROM retention r
    `),
    tx.customerProfile.count({ where: activeMemberCustomerWhere(org, evaluatedAt) }),
  ])
  if (!rows[0]?.data) throw new Error('Engagement report is unavailable')
  return { ...rows[0].data, summary: { ...rows[0].data.summary, activeMembers }, timezone,
    evaluatedAt: evaluatedAt.toISOString(), cohortBasis: 'REGISTERED_CUSTOMERS_MONTHLY_ATTENDANCE' }
}
