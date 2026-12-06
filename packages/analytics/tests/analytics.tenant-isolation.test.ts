import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import { AnalyticsService } from '../src/index'
import { drainedAnalyticsTest, isolatedAnalyticsClient } from './isolated-test-context'

describe('Analytics tenant isolation with actual recorded cash', () => {
  const { it, drain, track } = drainedAnalyticsTest(), prefix = `analytics_tenant_${randomUUID().replaceAll('-', '')}`, orgs: string[] = []
  const service = new AnalyticsService(), at = new Date('2026-08-19T03:00:00Z')
  const range = { from: new Date('2026-08-18T00:00:00Z'), to: new Date('2026-08-20T00:00:00Z') }
  let db: PrismaClient, a: string, b: string, sequence = 0
  beforeAll(() => track((async () => { db = await isolatedAnalyticsClient() })()))
  async function capture(org: string, amount: string) {
    await db.$transaction([
      db.invoice.create({ data: { id: org, organizationId: org, customerProfileId: org, sourceType: 'MANUAL', sourceId: org, sourceKey: org,
        pricingSourceType: 'MANUAL', pricingSourceId: org, paymentCode: org, description: 'STUVIN tenant cash fixture', amount, currency: 'VND', status: 'PAID' } }),
      db.payment.create({ data: { organizationId: org, invoiceId: org, amount, provider: 'CASH', externalTransactionId: org, receivedAt: at } }),
    ])
  }
  beforeEach(() => track((async () => {
    a = `${prefix}_${sequence++}_a`; b = `${a}_b`; orgs.push(a, b)
    await db.$transaction(async tx => {
      for (const id of [a, b]) {
        await tx.organization.create({ data: { id, slug: id, name: 'STUVIN tenant analytics fixture', currency: 'VND', timezone: 'UTC' } })
        await tx.customerProfile.create({ data: { id, organizationId: id, fullName: 'STUVIN tenant analytics customer', createdAt: new Date('2026-08-01T00:00:00Z') } })
      }
      await tx.dailyMetricSnapshot.create({ data: { organizationId: a, date: at, totalRevenue: 999999, newCustomers: 999, attendanceCount: 999 } })
    })
    await capture(a, '50000000')
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      const where = { organizationId: { in: orgs } }
      await db.$transaction([db.dailyMetricSnapshot.deleteMany({ where }), db.payment.deleteMany({ where }), db.invoice.deleteMany({ where }),
        db.customerProfile.deleteMany({ where }), db.organization.deleteMany({ where: { id: { in: orgs } } })])
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  it('keeps the original 50,000,000 versus zero tenant oracle using actual receipts, not a fabricated cache', async () => {
    expect((await service.getDashboardMetrics(a, range)).summary.totalRevenue).toBe('50000000')
    const other = await service.getDashboardMetrics(b, range)
    expect(other.summary.totalRevenue).toBe('0'); expect(other.summary.totalAttendance).toBe(0)
  })
  it('does not combine real cash from two studios sharing the same currency', async () => {
    await capture(b, '7000000')
    expect((await service.getDashboardMetrics(a, range)).summary.totalRevenue).toBe('50000000')
    expect((await service.getDashboardMetrics(b, range)).summary.totalRevenue).toBe('7000000')
  })
})
