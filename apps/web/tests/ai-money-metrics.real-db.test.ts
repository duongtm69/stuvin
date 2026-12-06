/** Actual PostgreSQL/RLS and cash readers; no AI provider request or persistence doubles. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { getReportInsightMetrics } from '../lib/report-insight-metrics'
import { getDailyAICustomerSuccessSummary } from '../lib/ai-customer-success'
import { getStudioLiveContext } from '../lib/ai-agent-engine'
import { getStudioRevenueIntelligence } from '../lib/revenue-intelligence'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

describe('AI and revenue metrics preserve exact money and observed customer rights', () => {
  const { it, track, drain } = drainedTest()
  const prefix = `ai_money_${randomUUID().replaceAll('-', '')}`, organizations: string[] = [], users: string[] = []
  let db: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [owned] = await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(owned?.ownership).toMatch(/^STUVIN isolated /); allowed = true
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      if (allowed) await db.$transaction(async tx => {
        const where = { organizationId: { in: organizations } }
        await tx.attendanceRecord.deleteMany({ where }); await tx.enrollment.deleteMany({ where })
        await tx.classSession.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
        await tx.entitlement.deleteMany({ where }); await tx.memberSubscription.deleteMany({ where })
        await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where })
        await tx.refund.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } })
        await tx.user.deleteMany({ where: { id: { in: users } } })
      })
      expect(await db.organization.count({ where: { id: { in: organizations } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`, at = new Date(Date.now() - 60_000)
    organizations.push(org); users.push(actor)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN AI evidence fixture', currency: 'USD' } })
      await tx.user.create({ data: { id: actor, email: `${actor}@example.invalid`, name: 'STUVIN AI actor fixture' } })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.createMany({ data: ['a', 'b', 'future', 'exhausted', 'expired', 'paused', 'deleted', 'inactive', 'archived'].map(id => ({
        id: `${org}_${id}`, organizationId: org, fullName: `STUVIN AI ${id} fixture`, deletedAt: id === 'deleted' ? at : null,
      })) })
      await tx.invoice.create({ data: { id: org, organizationId: org, customerProfileId: `${org}_a`, sourceType: 'MANUAL', sourceId: org, sourceKey: org,
        pricingSourceType: 'MANUAL', pricingSourceId: org, paymentCode: org, description: 'STUVIN AI cash fixture', amount: '100', currency: 'USD', status: 'PAID' } })
      await tx.payment.create({ data: { id: org, organizationId: org, invoiceId: org, amount: '100', provider: 'CASH', externalTransactionId: org, receivedAt: at } })
      await tx.refund.create({ data: { organizationId: org, paymentId: org, amount: '40', currency: 'USD', status: 'SUCCEEDED', provider: 'CASH', idempotencyKey: org } })
      await tx.offering.create({ data: { id: org, organizationId: org, name: 'STUVIN exact AI offering', type: 'MEMBERSHIP', status: 'ACTIVE' } })
    })
    return { org, actor, at }
  }
  async function largeCash(org: string) {
    const id = `${org}_large`, amount = '999999999999999.99'
    await db.$transaction([
      db.invoice.create({ data: { id, organizationId: org, customerProfileId: `${org}_a`, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
        pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN exact AI amount fixture', amount, currency: 'USD', status: 'PAID' } }),
      db.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } }),
    ])
  }
  async function rights(org: string) {
    const now = Date.now(), past = new Date(now - 86400_000), future = new Date(now + 86400_000)
    await db.$transaction(async tx => {
      await tx.entitlement.createMany({ data: [
        { customerId: `${org}_a`, validFrom: past, remainingCredits: 2 },
        { customerId: `${org}_a`, validFrom: null, remainingCredits: null },
        { customerId: `${org}_future`, validFrom: future, remainingCredits: 2 },
        { customerId: `${org}_exhausted`, remainingCredits: 0 },
        { customerId: `${org}_expired`, validUntil: past, remainingCredits: 2 },
        { customerId: `${org}_deleted`, remainingCredits: 2 },
        { customerId: `${org}_inactive`, status: 'REVOKED' as const, remainingCredits: 2 },
        { customerId: `${org}_archived`, deletedAt: new Date(), remainingCredits: 2 },
      ].map(row => ({ organizationId: org, offeringId: org, status: 'ACTIVE' as const, ...row })) })
      await tx.memberSubscription.createMany({ data: ['b', 'paused'].map(id => ({
        organizationId: org, offeringId: org, customerProfileId: `${org}_${id}`, status: 'ACTIVE' as const,
        currentPeriodStart: past, currentPeriodEnd: future, pausedAt: id === 'paused' ? past : null,
      })) })
    })
  }
  async function visits(org: string, actor: string) {
    const now = Date.now(), current = new Date(now - 60_000), previous = new Date(now - 10 * 86400_000)
    await db.classSchedule.create({ data: { id: org, organizationId: org, name: 'STUVIN AI class fixture', startAt: current, endAt: current } })
    for (const [index, row] of [
      { startsAt: current, status: 'COMPLETED' as const },
      { startsAt: new Date(current.getTime() - 1000), status: 'CANCELLED' as const },
      { startsAt: new Date(current.getTime() - 2000), status: 'COMPLETED' as const, deletedAt: current },
      { startsAt: previous, status: 'COMPLETED' as const },
      { startsAt: new Date(previous.getTime() - 1000), status: 'CANCELLED' as const },
    ].entries()) {
      const session = `${org}_session_${index}`
      await db.classSession.create({ data: { id: session, organizationId: org, classScheduleId: org, endsAt: row.startsAt, ...row } })
      await db.attendanceRecord.create({ data: { organizationId: org, classSessionId: session, customerProfileId: `${org}_a`, status: 'PRESENT', recordedBy: actor } })
    }
  }
  it('keeps the exact recorded amount in the AI report DTO above Number precision', async () => {
    const f = await fixture(); await largeCash(f.org)
    expect((await getReportInsightMetrics(f.org, 7)).metrics?.totalRevenue).toBe('1000000000000059.99')
  })
  it('keeps exact money in customer-success JSON and its displayed headline', async () => {
    const f = await fixture(); await largeCash(f.org)
    const result = await getDailyAICustomerSuccessSummary(f.org)
    expect(result.keyMetrics.revenueLast24Hours).toBe('1000000000000059.99')
    expect(result.executiveHeadline).toContain('1.000.000.000.000.059,99')
  })
  it('keeps all four stored price decimals in the verified agent context', async () => {
    const f = await fixture()
    await db.offeringPrice.create({ data: { organizationId: f.org, offeringId: f.org, amount: '999999999999999.9999', currency: 'USD', effectiveFrom: f.at } })
    const result = await getStudioLiveContext(f.org)
    expect(result.pricingSummary).toEqual(['STUVIN exact AI offering: 999999999999999.9999 USD'])
  })
  it('counts distinct customers with current usable rights in report metrics', async () => {
    const f = await fixture(); await rights(f.org)
    expect((await getReportInsightMetrics(f.org, 7)).metrics?.activeMemberships).toBe(2)
  })
  it('uses the same current membership rules for the daily briefing', async () => {
    const f = await fixture(); await rights(f.org)
    expect((await getDailyAICustomerSuccessSummary(f.org)).keyMetrics.activeMembers).toBe(2)
  })
  it('excludes cancelled and archived sessions from current and previous attendance', async () => {
    const f = await fixture(); await visits(f.org, f.actor)
    expect((await getReportInsightMetrics(f.org, 7)).metrics).toMatchObject({ totalAttendance: 1, attendanceGrowthPct: 0 })
  })
  it('does not offer renewals for future rights or a deleted customer', async () => {
    const f = await fixture(); await rights(f.org)
    const result = await getDailyAICustomerSuccessSummary(f.org)
    expect(result.salesOpportunities.map(row => row.customerId)).toEqual([`${f.org}_a`])
  })
  it('retains null cash evidence instead of inventing a money headline or report', async () => {
    const f = await fixture()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '-10', provider: 'CASH', externalTransactionId: `${f.org}_opaque`, receivedAt: new Date() } })
    expect((await getReportInsightMetrics(f.org, 7)).metrics).toBeNull()
    const summary = await getDailyAICustomerSuccessSummary(f.org)
    expect(summary.keyMetrics.revenueLast24Hours).toBeNull(); expect(summary.executiveHeadline).toContain('cần đối soát')
  })
  it('keeps foreign tenant and currency receipts out of both AI totals', async () => {
    const f = await fixture(), other = await fixture(), id = `${f.org}_vnd`
    await largeCash(other.org)
    await db.invoice.create({ data: { id, organizationId: f.org, customerProfileId: `${f.org}_a`, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
      pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN foreign currency fixture', amount: '900000', currency: 'VND', status: 'PAID' } })
    await db.payment.create({ data: { organizationId: f.org, invoiceId: id, amount: '900000', provider: 'CASH', externalTransactionId: id, receivedAt: new Date() } })
    expect((await getReportInsightMetrics(f.org, 7)).metrics).toMatchObject({ totalRevenue: '60', currency: 'USD' })
    expect((await getDailyAICustomerSuccessSummary(f.org)).keyMetrics).toMatchObject({ revenueLast24Hours: '60', currency: 'USD', excludedCurrencyPaymentCount: 1 })
  })
  async function contract(org: string, amount: string, unit: 'MONTH' | 'YEAR' = 'MONTH', currency = 'USD', offeringId = org) {
    const at = Date.now()
    const price = await db.offeringPrice.create({ data: { organizationId: org, offeringId, amount, currency, effectiveFrom: new Date(at - 86400_000) } })
    await db.memberSubscription.create({ data: { organizationId: org, customerProfileId: `${org}_a`, offeringId: org, canonicalPriceId: price.id,
      status: 'ACTIVE', currentPeriodStart: new Date(at - 86400_000), currentPeriodEnd: new Date(at + 86400_000), intervalUnit: unit, intervalCount: 1 } })
  }
  it('keeps exact revenue money in the public intelligence DTO', async () => {
    const f = await fixture(); await largeCash(f.org)
    expect((await getStudioRevenueIntelligence(f.org)).totalRevenueLast30Days).toBe('1000000000000059.99')
  })
  it('keeps exact recorded lifetime spending in the customer ranking', async () => {
    const f = await fixture(); await largeCash(f.org)
    expect((await getStudioRevenueIntelligence(f.org)).topCustomers.find(row => row.customerId === `${f.org}_a`)?.totalSpent).toBe('1000000000000059.99')
  })
  it('sums large recurring prices with Decimal before rounding the result', async () => {
    const f = await fixture()
    await contract(f.org, '999999999999999.99'); await contract(f.org, '999999999999999.99')
    expect(await getStudioRevenueIntelligence(f.org)).toMatchObject({ mrr: '1999999999999999.98', arr: '23999999999999999.76' })
  })
  it('annualizes the unrounded rate so a one-cent annual contract stays one cent', async () => {
    const f = await fixture(); await contract(f.org, '0.01', 'YEAR')
    expect(await getStudioRevenueIntelligence(f.org)).toMatchObject({ mrr: '0', arr: '0.01' })
  })
  it('uses the studio currency minor units for recurring amounts', async () => {
    const f = await fixture()
    await db.organization.update({ where: { id: f.org }, data: { currency: 'KWD' } })
    await contract(f.org, '0.001', 'MONTH', 'KWD')
    expect(await getStudioRevenueIntelligence(f.org)).toMatchObject({ mrr: '0.001', arr: '0.012', currency: 'KWD' })
  })
  it('uses the shared usable-rights definition for revenue active members', async () => {
    const f = await fixture(); await rights(f.org)
    expect((await getStudioRevenueIntelligence(f.org)).activeMembersCount).toBe(2)
  })
  it('withholds recurring totals when the price belongs to a different offering', async () => {
    const f = await fixture(), otherOffering = `${f.org}_other_offering`
    await db.offering.create({ data: { id: otherOffering, organizationId: f.org, name: 'STUVIN other price fixture', type: 'MEMBERSHIP', status: 'ACTIVE' } })
    await contract(f.org, '80', 'MONTH', 'USD', otherOffering)
    expect(await getStudioRevenueIntelligence(f.org)).toMatchObject({ mrr: null, arr: null, unpricedSubscriptionCount: 1 })
  })
  it('excludes cancelled and archived class visits from the customer ranking', async () => {
    const f = await fixture(); await visits(f.org, f.actor)
    expect((await getStudioRevenueIntelligence(f.org)).topCustomers.find(row => row.customerId === `${f.org}_a`)?.attendanceCount).toBe(2)
  })
})
