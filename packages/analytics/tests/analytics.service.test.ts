import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import { AnalyticsService } from '../src/index'
import { drainedAnalyticsTest, isolatedAnalyticsClient } from './isolated-test-context'

describe('Analytics service over recorded cash and actual attendance', () => {
  const { it, track, drain } = drainedAnalyticsTest(), prefix = `analytics_service_${randomUUID().replaceAll('-', '')}`
  const orgs: string[] = [], users: string[] = [], service = new AnalyticsService()
  let db: PrismaClient, org: string, actor: string, sequence = 0
  beforeAll(() => track((async () => { db = await isolatedAnalyticsClient() })()))
  beforeEach(() => track((async () => {
    org = `${prefix}_${sequence++}`; actor = `${org}_actor`; orgs.push(org); users.push(actor)
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN analytics service fixture', currency: 'VND', timezone: 'UTC' } }),
      db.user.create({ data: { id: actor, email: `${actor}@example.invalid`, name: 'STUVIN analytics recorder fixture' } }),
    ])
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      const where = { organizationId: { in: orgs } }
      await db.$transaction([
        db.attendanceRecord.deleteMany({ where }), db.classSession.deleteMany({ where }), db.classSchedule.deleteMany({ where }),
        db.dailyMetricSnapshot.deleteMany({ where }), db.payment.deleteMany({ where }), db.invoice.deleteMany({ where }),
        db.customerProfile.deleteMany({ where }), db.organization.deleteMany({ where: { id: { in: orgs } } }),
        db.user.deleteMany({ where: { id: { in: users } } }),
      ])
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
      expect(await db.user.count({ where: { id: { in: users } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  it('computes and upserts an empty recorded day with explicit money provenance', async () => {
    const date = new Date('2026-08-20T12:00:00Z'), first = await service.computeDailySnapshot(org, date)
    expect(first.organizationId).toBe(org); expect(first.totalRevenue).toBe('0'); expect(first.attendanceCount).toBe(0)
    expect(first).toMatchObject({ currency: 'VND', cashReportBasis: 'RECORDED_CASH_V1', extraMetrics: { cashReport: {
      currency: 'VND', net: '0', complete: true, periodStart: '2026-08-20T00:00:00.000Z', periodEnd: '2026-08-21T00:00:00.000Z',
    } } })
    expect((await service.computeDailySnapshot(org, date)).id).toBe(first.id)
  })
  it('preserves the 3,500,000 cash / 10 customers / 30 attendance oracle using real source events, ignoring stale snapshots', async () => {
    const day1 = new Date('2026-08-18T03:00:00Z'), day2 = new Date('2026-08-19T03:00:00Z')
    const customers = Array.from({ length: 18 }, (_, i) => ({ id: `${org}_customer_${i}`, organizationId: org, fullName: 'STUVIN analytics customer fixture',
      createdAt: new Date(i < 8 ? '2026-08-01T00:00:00Z' : i < 12 ? '2026-08-18T00:00:00Z' : '2026-08-19T00:00:00Z') }))
    await db.$transaction(async tx => {
      await tx.customerProfile.createMany({ data: customers })
      await tx.classSchedule.create({ data: { id: org, organizationId: org, name: 'STUVIN analytics class fixture', maxCapacity: 50, startAt: day1, endAt: new Date(day1.getTime() + 3600_000) } })
      for (const [index, at, amount, attendance] of [[0, day1, '1500000', 12], [1, day2, '2000000', 18]] as const) {
        const id = `${org}_${index}`
        await tx.invoice.create({ data: { id, organizationId: org, customerProfileId: customers[0]!.id, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
          pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN analytics cash fixture', amount, currency: 'VND', status: 'PAID' } })
        await tx.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: at } })
        await tx.classSession.create({ data: { id, organizationId: org, classScheduleId: org, startsAt: at, endsAt: new Date(at.getTime() + 3600_000), status: 'COMPLETED' } })
        await tx.attendanceRecord.createMany({ data: customers.slice(0, attendance).map(cp => ({ organizationId: org, classSessionId: id, customerProfileId: cp.id, status: 'PRESENT', recordedBy: actor })) })
        await tx.dailyMetricSnapshot.create({ data: { organizationId: org, date: at, totalRevenue: 999999, newCustomers: 999, attendanceCount: 999 } })
      }
    })
    const metrics = await service.getDashboardMetrics(org, { from: new Date('2026-08-17T00:00:00Z'), to: new Date('2026-08-20T23:59:59Z') })
    expect(metrics.summary).toMatchObject({ totalRevenue: '3500000', newCustomers: 10, totalAttendance: 30 })
    expect(metrics.trends).toHaveLength(4)
    expect(metrics.trends.map(day => [day.date, day.revenue, day.attendance, day.newCustomers])).toEqual([
      ['2026-08-17', '0', 0, 0], ['2026-08-18', '1500000', 12, 4], ['2026-08-19', '2000000', 18, 6], ['2026-08-20', '0', 0, 0],
    ])
  })
})
