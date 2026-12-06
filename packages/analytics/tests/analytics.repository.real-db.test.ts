/** Actual tenant PostgreSQL/RLS; no persistence, permission or cash-reader doubles. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import { AnalyticsRepository } from '../src/analytics.repository'
import { drainedAnalyticsTest, isolatedAnalyticsClient } from './isolated-test-context'

describe('Analytics repository derives verified tenant facts', () => {
  const { it, track, drain } = drainedAnalyticsTest(), prefix = `analytics_repo_${randomUUID().replaceAll('-', '')}`
  const repository = new AnalyticsRepository(), orgs: string[] = [], users: string[] = []
  let db: PrismaClient, org: string, actor: string, day: Date, sequence = 0
  const attendanceFrom = new Date('2026-08-18T00:00:00Z'), attendanceTo = new Date('2026-08-19T00:00:00Z')
  const range = () => ({ from: new Date(Date.now() - 3 * 86400_000), to: new Date() })
  const expected = () => ({ totalRevenue: 60, attendanceCount: 0, newCustomers: 2, activeMemberships: 1,
    churnedCustomers: 0, conversionRate: 0, extraMetrics: { customAnnotation: 'STUVIN verified snapshot fixture' } })
  beforeAll(() => track((async () => { db = await isolatedAnalyticsClient() })()))
  beforeEach(() => track((async () => {
    org = `${prefix}_${sequence++}`; actor = `${org}_actor`
    const foreign = `${org}_foreign`, now = new Date()
    day = new Date(now.toISOString().slice(0, 10) + 'T00:00:00Z')
    orgs.push(org, foreign); users.push(actor, `${org}_staff2`, `${org}_staff3`)
    await db.$transaction(async tx => {
      await tx.organization.createMany({ data: [org, foreign].map(id => ({ id, slug: id, name: 'STUVIN repository fixture', currency: 'USD', timezone: 'UTC' })) })
      await tx.user.createMany({ data: users.slice(-3).map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN repository staff fixture' })) })
      await tx.membership.createMany({ data: users.slice(-3).map(userId => ({ organizationId: org, userId, role: 'ADMIN' })) })
      await tx.customerProfile.createMany({ data: [
        ...['a', 'b'].map(id => ({ id: `${org}_${id}`, organizationId: org, fullName: 'STUVIN repository customer fixture', createdAt: now })),
        { id: `${org}_deleted`, organizationId: org, fullName: 'STUVIN deleted customer fixture', createdAt: now, deletedAt: now },
        { id: `${org}_future`, organizationId: org, fullName: 'STUVIN future persistence fixture', createdAt: new Date(now.getTime() + 86400_000) },
        { id: foreign, organizationId: foreign, fullName: 'STUVIN isolated foreign customer fixture' },
      ] })
      for (const [id, organizationId, customerProfileId, amount] of [
        [org, org, `${org}_a`, '100'], [foreign, foreign, foreign, '900'], [`${org}_unpaid`, org, `${org}_a`, '800'],
      ] as const) {
        await tx.invoice.create({ data: { id, organizationId, customerProfileId, amount, currency: 'USD', status: 'PAID', paidAt: now,
          sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id,
          paymentCode: id, description: 'STUVIN repository receipt fixture' } })
        if (!id.endsWith('_unpaid')) await tx.payment.create({ data: { id, organizationId, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: now } })
      }
      await tx.refund.create({ data: { organizationId: org, paymentId: org, amount: '40', currency: 'USD', provider: 'CASH', status: 'SUCCEEDED', idempotencyKey: org } })
      await tx.offering.create({ data: { id: org, organizationId: org, name: 'STUVIN repository rights fixture', type: 'MEMBERSHIP' } })
      await tx.entitlement.createMany({ data: [
        { customerId: `${org}_a`, validFrom: null, validUntil: null },
        { customerId: `${org}_a`, validFrom: new Date(now.getTime() - 86400_000), validUntil: new Date(now.getTime() + 86400_000) },
        { customerId: `${org}_b`, validFrom: new Date(now.getTime() + 86400_000), validUntil: null },
        { customerId: `${org}_b`, validFrom: null, validUntil: new Date(now.getTime() - 86400_000) },
      ].map(row => ({ ...row, organizationId: org, offeringId: org, status: 'ACTIVE' as const })) })
      await tx.classSchedule.create({ data: { id: org, organizationId: org, name: 'STUVIN backfilled attendance fixture', maxCapacity: 5, startAt: attendanceFrom, endAt: attendanceTo } })
      for (const [suffix, status, deletedAt] of [['valid', 'COMPLETED', null], ['cancelled', 'CANCELLED', null], ['deleted', 'COMPLETED', now]] as const) {
        const id = `${org}_${suffix}`, startsAt = new Date(Date.parse('2026-08-18T03:00:00Z') + ['valid', 'cancelled', 'deleted'].indexOf(suffix) * 3600_000)
        await tx.classSession.create({ data: { id, organizationId: org, classScheduleId: org, startsAt, endsAt: new Date(startsAt.getTime() + 3600_000), status, deletedAt } })
        await tx.attendanceRecord.createMany({ data: (suffix === 'valid' ? ['a', 'b'] : ['a']).map(customer => ({
          organizationId: org, classSessionId: id, customerProfileId: `${org}_${customer}`, status: 'PRESENT', recordedBy: actor, createdAt: now,
        })) })
      }
      await tx.dailyMetricSnapshot.create({ data: { organizationId: org, date: day, totalRevenue: 777, attendanceCount: 999, newCustomers: 999, activeMemberships: 999 } })
    })
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      const where = { organizationId: { in: orgs } }
      await db.$transaction([
        db.attendanceRecord.deleteMany({ where }), db.classSession.deleteMany({ where }), db.classSchedule.deleteMany({ where }),
        db.entitlement.deleteMany({ where }), db.offering.deleteMany({ where }), db.dailyMetricSnapshot.deleteMany({ where }),
        db.refund.deleteMany({ where }), db.payment.deleteMany({ where }), db.invoice.deleteMany({ where }),
        db.customerProfile.deleteMany({ where }), db.membership.deleteMany({ where }),
        db.organization.deleteMany({ where: { id: { in: orgs } } }), db.user.deleteMany({ where: { id: { in: users } } }),
      ])
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  it('uses actual tenant receipts/refunds, ignoring PAID labels without cash and foreign receipts', async () => {
    const { from, to } = range()
    expect(await repository.aggregateLiveRevenue(org, from, to)).toBe('60')
  })
  it('leaves unresolved recorded money unknown', async () => {
    await db.payment.create({ data: { organizationId: org, invoiceId: org, amount: '-10', provider: 'CASH', externalTransactionId: `${org}_opaque`, receivedAt: new Date() } })
    const { from, to } = range()
    expect(await repository.aggregateLiveRevenue(org, from, to)).toBeNull()
  })
  it('keeps money exact beyond fractional Number precision', async () => {
    const id = `${org}_large`, amount = '999999999999999.99'
    await db.$transaction([
      db.invoice.create({ data: { id, organizationId: org, customerProfileId: `${org}_a`, amount, currency: 'USD', status: 'PAID',
        sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN repository exact cash fixture' } }),
      db.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } }),
    ])
    const { from, to } = range()
    expect(await repository.aggregateLiveRevenue(org, from, to)).toBe('1000000000000059.99')
  })
  it('attributes late-recorded attendance to the session period, excluding cancelled/deleted sessions', async () => {
    expect(await repository.aggregateLiveAttendance(org, attendanceFrom, attendanceTo)).toBe(2)
  })
  it('counts actual live customer profiles rather than deleted/future or foreign profiles', async () => {
    const { from, to } = range()
    expect(await repository.aggregateLiveNewCustomers(org, from, to)).toBe(2)
  })
  it('counts distinct eligible customer rights instead of three staff memberships', async () => {
    expect(await repository.countActiveMemberships(org)).toBe(1)
  })
  it('reads verified daily money without returning or mutating a stale Float cache as revenue', async () => {
    const rows = await repository.findSnapshots(org, day, new Date())
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ totalRevenue: '60', cashReportBasis: 'RECORDED_CASH_V1', currency: 'USD' })
    expect((await db.dailyMetricSnapshot.findFirstOrThrow({ where: { organizationId: org } })).totalRevenue.toString()).toBe('777')
  })
  it('keeps historical active-membership counts unknown while rebuilding daily events and money', async () => {
    await db.dailyMetricSnapshot.create({ data: { organizationId: org, date: attendanceFrom, totalRevenue: 888, attendanceCount: 999, newCustomers: 999, activeMemberships: 999 } })
    const rows = await repository.findSnapshots(org, attendanceFrom, new Date())
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ totalRevenue: '0', attendanceCount: 2, newCustomers: 0, activeMemberships: null })
    expect(rows[1]).toMatchObject({ totalRevenue: '60', attendanceCount: 0, newCustomers: 2, activeMemberships: 1 })
  })
  it('rejects caller totals that disagree with verified source facts without changing the existing snapshot', async () => {
    await expect(repository.upsertSnapshot(org, day, { ...expected(), totalRevenue: 999 })).rejects.toMatchObject({ code: 'ANALYTICS_SNAPSHOT_INPUT_MISMATCH' })
    expect((await db.dailyMetricSnapshot.findFirstOrThrow({ where: { organizationId: org } })).totalRevenue.toString()).toBe('777')
  })
  it('upserts verified facts and preserves custom metadata without presenting unverified churn as measured zero', async () => {
    const row = await repository.upsertSnapshot(org, day, expected())
    expect(row).toMatchObject({ totalRevenue: '60', attendanceCount: 0, newCustomers: 2, activeMemberships: 1,
      churnedCustomers: null, conversionRate: null, extraMetrics: { customAnnotation: 'STUVIN verified snapshot fixture', cashReport: { net: '60', currency: 'USD' } } })
  })
  it('rejects forged reserved provenance even when the input totals happen to match', async () => {
    await expect(repository.upsertSnapshot(org, day, { ...expected(), extraMetrics: { cashReport: { net: '999' } } })).rejects.toMatchObject({ code: 'ANALYTICS_SNAPSHOT_RESERVED_METRICS' })
    expect((await db.dailyMetricSnapshot.findFirstOrThrow({ where: { organizationId: org } })).totalRevenue.toString()).toBe('777')
  })
  it('rejects unresolved snapshot cash before overwriting any cached value', async () => {
    await db.payment.create({ data: { organizationId: org, invoiceId: org, amount: '-10', provider: 'CASH', externalTransactionId: `${org}_snapshot_opaque`, receivedAt: new Date() } })
    await expect(repository.upsertSnapshot(org, day, expected())).rejects.toMatchObject({ code: 'CASH_REPORT_RECONCILIATION_REQUIRED' })
    expect((await db.dailyMetricSnapshot.findFirstOrThrow({ where: { organizationId: org } })).totalRevenue.toString()).toBe('777')
  })
  it('keeps one verified snapshot across 24 concurrent upserts without changing the race or deadline', async () => {
    const outcomes = await Promise.allSettled(Array.from({ length: 24 }, () => repository.upsertSnapshot(org, day, expected())))
    expect(outcomes.filter(row => row.status === 'rejected')).toEqual([])
    const rows = outcomes.flatMap(row => row.status === 'fulfilled' ? [row.value] : [])
    expect(rows).toHaveLength(24)
    expect(new Set(rows.map(row => row.id)).size).toBe(1)
    expect(rows.every(row => String(row.totalRevenue) === '60')).toBe(true)
    expect(await db.dailyMetricSnapshot.count({ where: { organizationId: org, date: day } })).toBe(1)
  })
  it('leaves a future snapshot unobserved instead of returning cached or invented zero revenue', async () => {
    const future = new Date(day.getTime() + 86400_000)
    await db.dailyMetricSnapshot.create({ data: { organizationId: org, date: future, totalRevenue: 999 } })
    const rows = await repository.findSnapshots(org, future, new Date(future.getTime() + 3600_000))
    expect(rows).toHaveLength(1); expect(rows[0]?.totalRevenue).toBeNull()
  })
  it('archives the complete legacy cache facts before replacing verified projections', async () => {
    const row = await repository.upsertSnapshot(org, day, expected())
    expect(row.extraMetrics).toMatchObject({ legacyMetricSnapshot: { verification: 'UNVERIFIED', totalRevenue: '777',
      attendanceCount: 999, newCustomers: 999, activeMemberships: 999, churnedCustomers: 0, conversionRate: 0 } })
  })
  it('supports a single snapshot day with identical inclusive from/to date labels', async () => {
    const rows = await repository.findSnapshots(org, day, day)
    expect(rows).toHaveLength(1); expect(rows[0]?.totalRevenue).toBe('60')
  })
  it('uses the actual 23-hour studio day when reading snapshot cash across DST', async () => {
    await db.organization.update({ where: { id: org }, data: { timezone: 'America/Los_Angeles' } })
    const date = new Date('2026-03-08T00:00:00Z')
    await db.$transaction(async tx => {
      await tx.dailyMetricSnapshot.create({ data: { organizationId: org, date, totalRevenue: 999 } })
      for (const [suffix, receivedAt, amount] of [['within', '2026-03-08T10:30:00Z', '10'], ['end', '2026-03-09T07:00:00Z', '90']] as const) {
        const id = `${org}_${suffix}`
        await tx.invoice.create({ data: { id, organizationId: org, customerProfileId: `${org}_a`, amount, currency: 'USD', status: 'PAID',
          sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN repository DST fixture' } })
        await tx.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date(receivedAt) } })
      }
    })
    const rows = await repository.findSnapshots(org, date, new Date('2026-03-08T23:59:59Z'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ totalRevenue: '10', extraMetrics: { cashReport: {
      periodStart: '2026-03-08T08:00:00.000Z', periodEnd: '2026-03-09T07:00:00.000Z', net: '10' } } })
  })
  it('preserves sparse multi-year snapshot reads without summing stale cache values or shortening the requested range', async () => {
    const date = new Date('2024-03-08T00:00:00Z')
    await db.dailyMetricSnapshot.create({ data: { organizationId: org, date, totalRevenue: 999 } })
    const rows = await repository.findSnapshots(org, date, new Date())
    expect(rows).toHaveLength(2); expect(rows.map(row => row.totalRevenue)).toEqual(['0', '60'])
  })

  it('writes and reads exact Decimal snapshot money without a Number conversion', async () => {
    const id = `${org}_snapshot_large`, amount = '999999999999999.99'
    await db.$transaction([
      db.invoice.create({ data: { id, organizationId: org, customerProfileId: `${org}_a`, amount, currency: 'USD', status: 'PAID',
        sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN exact snapshot fixture' } }),
      db.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } }),
    ])
    const saved = await repository.upsertSnapshot(org, day, { ...expected(), totalRevenue: '1000000000000059.99' })
    expect(saved.totalRevenue).toBe('1000000000000059.99')
    expect((await db.dailyMetricSnapshot.findFirstOrThrow({ where: { organizationId: org } })).totalRevenue.toString()).toBe('1000000000000059.99')
    expect(saved.extraMetrics).toMatchObject({ cashReport: { net: '1000000000000059.99' } })
    expect((await repository.findSnapshots(org, day, day))[0]?.totalRevenue).toBe('1000000000000059.99')
  })

})
