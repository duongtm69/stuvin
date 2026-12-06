/** Real PostgreSQL/RLS/RBAC and repeatable-read snapshots. Only HTTP session/tenant resolution are declared fixtures. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma, PrismaClient, withTenantContext } from '@stuvin/db'
import { AnalyticsService, readDashboardCalendar, readEngagementReport } from '@stuvin/analytics'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

const requestState = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: requestState.org }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => requestState.authenticated ? { user: { id: requestState.actor } } : null } },
}))
import { GET } from '../app/api/analytics/live/route'
import { POST as snapshotPost } from '../app/api/analytics/snapshot/route'
import { GET as dashboardGet } from '../app/api/analytics/dashboard-kpis/route'
import { GET as reportsGet } from '../app/api/analytics/reports/route'

describe('Live analytics uses recorded money and observed engagement', () => {
  const { it, track, drain } = drainedTest(), prefix = `analytics_live_${randomUUID().replaceAll('-', '')}`
  const orgs: string[] = [], users: string[] = []
  let db: PrismaClient, fixtureAllowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [owned] = await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(owned?.ownership).toMatch(/^STUVIN isolated /); fixtureAllowed = true
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      if (fixtureAllowed) await db.$transaction(async tx => {
        const where = { organizationId: { in: orgs } }
        await tx.attendanceRecord.deleteMany({ where }); await tx.enrollment.deleteMany({ where })
        await tx.classSession.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
        await tx.entitlement.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.dailyMetricSnapshot.deleteMany({ where })
        await tx.refund.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
      })
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  async function fixture() {
    expect(fixtureAllowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`, outsider = `${org}_outsider`, now = Date.now(), at = new Date(now - 60_000)
    orgs.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN live analytics fixture', currency: 'USD', timezone: 'Asia/Ho_Chi_Minh' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN analytics actor fixture' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.createMany({ data: ['a', 'b', 'c'].map(id => ({ id: `${org}_${id}`, organizationId: org, fullName: 'STUVIN analytics customer fixture', createdAt: new Date(now - 2 * 86400_000) })) })
      await tx.invoice.create({ data: { id: org, organizationId: org, customerProfileId: `${org}_a`, sourceType: 'MANUAL', sourceId: org, sourceKey: org,
        pricingSourceType: 'MANUAL', pricingSourceId: org, paymentCode: org, description: 'STUVIN analytics invoice fixture', amount: '100', currency: 'USD', status: 'PAID' } })
      await tx.payment.create({ data: { id: org, organizationId: org, invoiceId: org, amount: '100', provider: 'CASH', externalTransactionId: org, receivedAt: at } })
      await tx.refund.create({ data: { organizationId: org, paymentId: org, amount: '40', currency: 'USD', status: 'SUCCEEDED', provider: 'CASH', idempotencyKey: org } })
      await tx.offering.create({ data: { id: org, organizationId: org, name: 'STUVIN analytics entitlement fixture', type: 'MEMBERSHIP' } })
      await tx.entitlement.createMany({ data: [
        { customerId: `${org}_a`, validFrom: new Date(now - 86400_000), validUntil: new Date(now + 86400_000) },
        { customerId: `${org}_a`, validFrom: null, validUntil: null },
        { customerId: `${org}_b`, validFrom: new Date(now + 86400_000), validUntil: null },
        { customerId: `${org}_c`, validFrom: null, validUntil: new Date(now - 86400_000) },
      ].map(row => ({ ...row, organizationId: org, offeringId: org, status: 'ACTIVE' as const })) })
      await tx.classSchedule.create({ data: { id: org, organizationId: org, name: 'STUVIN observed class fixture', maxCapacity: 5, startAt: at, endAt: at } })
      await tx.classSession.create({ data: { id: org, organizationId: org, classScheduleId: org, startsAt: at, endsAt: at, status: 'COMPLETED' } })
      await tx.enrollment.createMany({ data: ['a', 'b', 'c'].map((id, i) => ({ organizationId: org, classScheduleId: org, classSessionId: org, customerProfileId: `${org}_${id}`,
        status: (['ATTENDED', 'BOOKED', 'CANCELLED_EARLY'] as const)[i]! })) })
      await tx.attendanceRecord.createMany({ data: ['a', 'b', 'c'].map((id, i) => ({ organizationId: org, classSessionId: org, customerProfileId: `${org}_${id}`,
        status: (['PRESENT', 'LATE', 'ABSENT'] as const)[i]!, recordedBy: actor })) })
      await tx.dailyMetricSnapshot.create({ data: { organizationId: org, date: at, totalRevenue: 999_999, activeMemberships: 700, attendanceCount: 800 } })
    })
    Object.assign(requestState, { org, actor, authenticated: true }); return { org, actor, outsider }
  }
  const request = (query = '') => GET(new NextRequest('http://localhost/api/analytics/live?days=30' + query))
  const dashboard = () => dashboardGet(new NextRequest('http://localhost/api/analytics/dashboard-kpis?currency=VND&organizationId=foreign'))
  const reports = (query = '') => reportsGet(new NextRequest('http://localhost/api/analytics/reports?days=30' + query))
  async function reportsLargeCapture() {
    const f = await fixture(), id = `${f.org}_reports_large`, amount = '999999999999999.99'
    await db.$transaction([
      db.invoice.create({ data: { id, organizationId: f.org, customerProfileId: `${f.org}_a`, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
        pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN exact report cash fixture', amount, currency: 'USD', status: 'PAID' } }),
      db.payment.create({ data: { organizationId: f.org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } }),
    ])
    return f
  }
  it('class report fill measures three booked places out of five separately from two attendees', async () => {
    const f = await fixture()
    await db.enrollment.updateMany({ where: { organizationId: f.org, customerProfileId: `${f.org}_c` }, data: { status: 'BOOKED' } })
    const response = await reports(); expect(response.status).toBe(200)
    expect((await response.json()).data.classAttendance).toEqual([
      { id: f.org, name: 'STUVIN observed class fixture', capacity: 5, booked: 3, attended: 2, fillRatePct: 60 },
    ])
  })
  it('class report and CSV keep an unknown capacity and fill rate unknown', async () => {
    const f = await fixture()
    await db.classSchedule.update({ where: { id: f.org }, data: { maxCapacity: null } })
    const response = await reports(); expect(response.status).toBe(200)
    expect((await response.json()).data.classAttendance).toEqual([
      { id: f.org, name: 'STUVIN observed class fixture', capacity: null, booked: 2, attended: 2, fillRatePct: null },
    ])
    const csv = await reports('&type=classes&format=csv'); expect(csv.status).toBe(200)
    expect(await csv.text()).toContain('"STUVIN observed class fixture",,2,2,')
  })
  it('class report uses the observed session start period even when the class is still in progress', async () => {
    const f = await fixture()
    await db.classSession.update({ where: { id: f.org }, data: { status: 'SCHEDULED', endsAt: new Date(Date.now() + 3600_000) } })
    const response = await reports(); expect(response.status).toBe(200)
    expect((await response.json()).data.classAttendance).toEqual([
      { id: f.org, name: 'STUVIN observed class fixture', capacity: 5, booked: 2, attended: 2, fillRatePct: 40 },
    ])
  })
  it('business report JSON retains exact Decimal totals and category amounts beyond Number precision', async () => {
    await reportsLargeCapture()
    const response = await reports(); expect(response.status).toBe(200)
    const data = (await response.json()).data
    expect(data.totalRevenue).toBe('1000000000000059.99')
    expect(data.revenueBreakdown).toHaveLength(1)
    expect(data.revenueBreakdown[0]).toMatchObject({ amount: '1000000000000059.99', grossAmount: '1000000000000099.99', refundedAmount: '40' })
  })
  it('business report CSV exports the exact recorded amount without Number rounding', async () => {
    await reportsLargeCapture()
    const response = await reports('&type=revenue&format=csv'); expect(response.status).toBe(200)
    expect(await response.text()).toContain(',1000000000000059.99,')
  })

  it('dashboard calendar includes seven local dates and preserves 23/25-hour DST days', async () => {
    const f = await fixture()
    for (const [now, start, end, hours] of [
      ['2026-03-09T06:00:00Z', '2026-03-08T08:00:00.000Z', '2026-03-09T07:00:00.000Z', 23],
      ['2025-11-03T07:00:00Z', '2025-11-02T07:00:00.000Z', '2025-11-03T08:00:00.000Z', 25],
    ] as const) {
      const calendar = await withTenantContext(f.org, tx => readDashboardCalendar(tx, 'America/Los_Angeles', new Date(now)))
      expect(calendar.days).toHaveLength(7)
      const today = calendar.days[6]!
      expect(today.start.toISOString()).toBe(start); expect(today.end.toISOString()).toBe(end)
      expect(today.end.getTime() - today.start.getTime()).toBe(hours * 3600_000)
      expect(new Set(calendar.days.map(day => day.date)).size).toBe(7)
    }
  })
  it('dashboard uses recorded net cash, database currency and actual booking counts on seven studio days', async () => {
    const f = await fixture()
    await db.payment.update({ where: { id: f.org }, data: { createdAt: new Date(Date.now() - 40 * 86400_000) } })
    const response = await dashboard(), data = (await response.json()).data
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(data.kpis).toMatchObject({ todayRevenue: '60', yesterdayRevenue: '0', revenueGrowthPercent: null, todayBookings: 2, todayClasses: 1, currency: 'USD' })
    expect(data).toMatchObject({ timezone: 'Asia/Ho_Chi_Minh', cashReportBasis: 'RECORDED_CASH_V1', cashReportReviewCount: 0 })
    expect(data.sevenDaysRevenue).toHaveLength(7)
    expect(data.sevenDaysRevenue.reduce((sum: Prisma.Decimal, day: { amount: string }) => sum.add(day.amount), new Prisma.Decimal(0)).toString()).toBe('60')
    expect(data.sevenDaysRevenue.reduce((sum: number, day: { bookingsCount: number }) => sum + day.bookingsCount, 0)).toBe(2)
  })
  it('dashboard leaves unresolved money and growth unknown while retaining observed counts', async () => {
    const f = await fixture()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '-10', provider: 'CASH', externalTransactionId: `${f.org}_kpi_opaque`, receivedAt: new Date() } })
    const response = await dashboard(), data = (await response.json()).data
    expect(response.status).toBe(200)
    expect(data.kpis).toMatchObject({ todayRevenue: null, revenueGrowthPercent: null, todayBookings: 2 })
    expect(data.cashReportReviewCount).toBe(1)
    expect(data.sevenDaysRevenue.some((day: { amount: string | null; cashReportReviewCount: number }) => day.amount === null && day.cashReportReviewCount === 1)).toBe(true)
  })
  it('dashboard excludes all cancelled, waitlisted, archived and future booking records', async () => {
    const f = await fixture()
    await db.enrollment.createMany({ data: [
      ...(['CANCELLED', 'CANCELLED_LATE', 'CANCELLED_BY_STUDIO', 'WAITLISTED'] as const).map(status => ({ status })),
      { status: 'BOOKED' as const, deletedAt: new Date() }, { status: 'BOOKED' as const, createdAt: new Date(Date.now() + 86400_000) },
    ].map(row => ({ organizationId: f.org, classScheduleId: f.org, classSessionId: null, customerProfileId: `${f.org}_a`, ...row })) })
    const data = (await (await dashboard()).json()).data
    expect(data.kpis.todayBookings).toBe(2)
    expect(data.recentActivities).toHaveLength(2)
  })
  it('dashboard enforces the actual tenant permission and denies anonymous requests', async () => {
    const f = await fixture(); requestState.actor = f.outsider; expect((await dashboard()).status).toBe(403)
    requestState.actor = f.actor; expect((await dashboard()).status).toBe(200)
    requestState.authenticated = false; expect((await dashboard()).status).toBe(401)
  })
  it('uses canonical cash/currency and live counts rather than stale snapshot numbers', async () => {
    await fixture(); const response = await request(), data = (await response.json()).data
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(data).toMatchObject({ currency: 'USD', cashReportBasis: 'RECORDED_CASH_V1', cashReportReviewCount: 0,
      summary: { totalRevenue: '60', totalAttendance: 2, newCustomers: 3, activeMemberships: 1, revenueGrowthPct: null } })
    expect(data.trends.every((day: { revenue: string | null }) => day.revenue !== null)).toBe(true)
    expect(data.trends.reduce((sum: Prisma.Decimal, day: { revenue: string }) => sum.add(day.revenue), new Prisma.Decimal(0)).toString()).toBe('60')
  })
  it('measures booking capacity and actual attendance without a fixed heatmap', async () => {
    await fixture(); const data = (await (await request()).json()).data
    expect(data.engagement.heatmap).toHaveLength(1)
    expect(data.engagement.heatmap[0]).toMatchObject({ sessions: 1, capacity: 5, booked: 2, attended: 2, fillRatePct: 40 })
    expect(data.engagement.retention).toMatchObject({ previousCustomers: 0, currentCustomers: 2, returningCustomers: 0, ratePct: null })
  })
  it('keeps an unknown cash total and affected day unknown while still returning measured attendance', async () => {
    const f = await fixture()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '-10', provider: 'CASH', externalTransactionId: `${f.org}_opaque`, receivedAt: new Date() } })
    const data = (await (await request()).json()).data
    expect(data.summary.totalRevenue).toBeNull(); expect(data.summary.totalAttendance).toBe(2); expect(data.cashReportReviewCount).toBe(1)
    expect(data.trends.some((day: { revenue: string | null; cashReportReviewCount: number }) => day.revenue === null && day.cashReportReviewCount === 1)).toBe(true)
  })
  it('derives cohort month zero and later months from distinct attendance, leaving future cells unobserved', async () => {
    const f = await fixture()
    await db.$transaction(async tx => {
      await tx.customerProfile.createMany({ data: ['cohort_a', 'cohort_b', 'cohort_quiet'].map(id => ({ id: `${f.org}_${id}`, organizationId: f.org, fullName: 'STUVIN cohort customer fixture', createdAt: new Date('2026-09-01T01:00:00Z') })) })
      for (const [suffix, date] of [['sep', '2026-09-02T01:00:00Z'], ['oct', '2026-10-02T01:00:00Z']] as const) {
        const session = `${f.org}_${suffix}`, at = new Date(date)
        await tx.classSession.create({ data: { id: session, organizationId: f.org, classScheduleId: f.org, startsAt: at, endsAt: at, status: 'COMPLETED' } })
        await tx.attendanceRecord.createMany({ data: (suffix === 'sep' ? ['cohort_a', 'cohort_b'] : ['cohort_a']).map(id => ({ organizationId: f.org, classSessionId: session, customerProfileId: `${f.org}_${id}`, status: 'PRESENT', recordedBy: f.actor })) })
      }
    })
    const report = await withTenantContext(f.org, tx => readEngagementReport(tx, { organizationId: f.org, from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-10-24T00:00:00Z'), timezone: 'Asia/Ho_Chi_Minh' }))
    expect(report.cohorts.find(row => row.month === '2026-09')).toMatchObject({ newUsers: 3, months: [
      { offset: 0, attendees: 2, ratePct: 66.7, complete: true }, { offset: 1, attendees: 1, ratePct: 33.3, complete: false },
      { offset: 2, attendees: null, ratePct: null, complete: false }, { offset: 3, attendees: null, ratePct: null, complete: false }, { offset: 4, attendees: null, ratePct: null, complete: false },
    ] })
  })
  it('keeps a foreign tenant out of engagement aggregates even with a forged reader scope', async () => {
    const target = await fixture(), caller = await fixture(), now = new Date()
    const report = await withTenantContext(caller.org, tx => readEngagementReport(tx, { organizationId: target.org, from: new Date(now.getTime() - 30 * 86400_000), to: now, timezone: 'UTC' }))
    expect(report.summary).toEqual({ totalAttendance: 0, newCustomers: 0, activeMembers: 0 }); expect(report.heatmap).toEqual([]); expect(report.cohorts).toEqual([])
  })
  it('uses an actual repeatable-read database snapshot across report statements', async () => {
    const f = await fixture()
    await withTenantContext(f.org, async tx => {
      const [settings] = await tx.$queryRaw<Array<{ transaction_isolation: string }>>`SHOW transaction_isolation`
      expect(settings?.transaction_isolation).toBe('repeatable read')
      const before = await tx.customerProfile.count({ where: { organizationId: f.org } })
      await db.customerProfile.create({ data: { id: `${f.org}_concurrent`, organizationId: f.org, fullName: 'STUVIN concurrent report fixture' } })
      expect(await tx.customerProfile.count({ where: { organizationId: f.org } })).toBe(before)
    }, undefined, { isolationLevel: 'RepeatableRead' })
    expect(await db.customerProfile.count({ where: { organizationId: f.org } })).toBe(4)
  })
  it('checks actual membership, ignores forged tenant query and validates the server-owned period', async () => {
    const f = await fixture(); requestState.actor = f.outsider; expect((await request()).status).toBe(403)
    requestState.actor = f.actor; expect((await request('&organizationId=foreign')).status).toBe(200)
    expect((await GET(new NextRequest('http://localhost/api/analytics/live?days=7abc'))).status).toBe(400)
    requestState.authenticated = false; expect((await request()).status).toBe(401)
  })
  it('computes a calendar-day snapshot across DST and derives yesterday in studio time', async () => {
    const f = await fixture()
    await db.organization.update({ where: { id: f.org }, data: { timezone: 'America/Los_Angeles' } })
    await db.$transaction(async tx => {
      for (const [key, at, amount] of [['in_day', '2026-03-08T10:30:00Z', '10'], ['boundary', '2026-03-09T07:00:00Z', '90']] as const) {
        const id = `${f.org}_${key}`
        await tx.invoice.create({ data: { id, organizationId: f.org, customerProfileId: `${f.org}_a`, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
          pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN DST cash fixture', amount, currency: 'USD', status: 'PAID' } })
        await tx.payment.create({ data: { organizationId: f.org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date(at) } })
      }
    })
    const service = new AnalyticsService(), snapshot = await service.computeDailySnapshot(f.org, '2026-03-08')
    expect(snapshot).toMatchObject({ totalRevenue: '10', currency: 'USD', extraMetrics: { cashReport: {
      periodStart: '2026-03-08T08:00:00.000Z', periodEnd: '2026-03-09T07:00:00.000Z', net: '10', complete: true,
    } } })
    expect((await service.computeDailySnapshot(f.org, new Date('2026-03-09T07:30:00Z'), -1)).id).toBe(snapshot.id)
  })
  it('rejects unresolved snapshot money without overwriting a cached value and validates calendar labels', async () => {
    const f = await fixture(), at = new Date()
    const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at)
    const part = (type: string) => parts.find(value => value.type === type)!.value
    const label = `${part('year')}-${part('month')}-${part('day')}`, day = new Date(label + 'T00:00:00Z')
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '-10', provider: 'CASH', externalTransactionId: `${f.org}_snapshot_opaque`, receivedAt: at } })
    const cached = await db.dailyMetricSnapshot.upsert({ where: { organizationId_date: { organizationId: f.org, date: day } },
      create: { organizationId: f.org, date: day, totalRevenue: 777 }, update: { totalRevenue: 777 } })
    const response = await snapshotPost(new NextRequest('http://localhost/api/analytics/snapshot', { method: 'POST', body: JSON.stringify({ date: label }) }))
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ code: 'CASH_REPORT_RECONCILIATION_REQUIRED', reviewCount: 1 })
    expect((await db.dailyMetricSnapshot.findUniqueOrThrow({ where: { id: cached.id } })).totalRevenue.toString()).toBe('777')
    const invalid = await snapshotPost(new NextRequest('http://localhost/api/analytics/snapshot', { method: 'POST', body: JSON.stringify({ date: '2026-02-30' }) }))
    expect(invalid.status).toBe(400)
  })
  it('archives an unverified legacy cache value before replacing it with computed cash', async () => {
    const f = await fixture(), at = new Date()
    const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at)
    const part = (type: string) => parts.find(value => value.type === type)!.value
    const label = `${part('year')}-${part('month')}-${part('day')}`, day = new Date(label + 'T00:00:00Z')
    await db.dailyMetricSnapshot.upsert({ where: { organizationId_date: { organizationId: f.org, date: day } },
      create: { organizationId: f.org, date: day, totalRevenue: 777, extraMetrics: { cashReport: null } }, update: { totalRevenue: 777, extraMetrics: { cashReport: null } } })
    const snapshot = await new AnalyticsService().computeDailySnapshot(f.org, label)
    expect(snapshot.extraMetrics).toMatchObject({ legacyCashSnapshot: { value: '777', verification: 'UNVERIFIED' }, cashReport: { basis: 'RECORDED_CASH_V1', currency: 'USD' } })
  })
  it('keeps accumulated money exact across the API and daily series beyond safe fractional Number precision', async () => {
    const f = await fixture(), id = `${f.org}_large`, amount = '999999999999999.99'
    await db.$transaction([
      db.invoice.create({ data: { id, organizationId: f.org, customerProfileId: `${f.org}_a`, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
        pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN exact decimal API fixture', amount, currency: 'USD', status: 'PAID' } }),
      db.payment.create({ data: { organizationId: f.org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } }),
    ])
    const response = await request(); expect(response.status).toBe(200)
    const data = (await response.json()).data
    expect(data.summary.totalRevenue).toBe('1000000000000059.99')
    expect(data.trends.every((row: { revenue: string | null }) => typeof row.revenue === 'string')).toBe(true)
    expect(data.trends.reduce((sum: Prisma.Decimal, row: { revenue: string }) => sum.add(row.revenue), new Prisma.Decimal(0)).toString()).toBe('1000000000000059.99')
    const kpis = (await (await dashboard()).json()).data
    expect(kpis.kpis.todayRevenue).toBe('1000000000000059.99')
    expect(kpis.sevenDaysRevenue.reduce((sum: Prisma.Decimal, row: { amount: string }) => sum.add(row.amount), new Prisma.Decimal(0)).toString()).toBe('1000000000000059.99')
  })
})
