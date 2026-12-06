/** Actual PostgreSQL, tenant/user RLS and permission engine. Session resolution is a declared request fixture. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, type Prisma } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

const requestState = vi.hoisted(() => ({ actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@stuvin/auth', async original => ({
  ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => requestState.authenticated ? { user: { id: requestState.actor } } : null } },
}))
import { GET } from '../app/api/analytics/franchise/route'

describe('Franchise cash, cohorts and owner boundaries from actual tenant records', () => {
  const { it, track, drain } = drainedTest()
  const prefix = `franchise_cash_${randomUUID().replaceAll('-', '')}`, orgs: string[] = [], users: string[] = []
  let db: PrismaClient, sequence = 0, fixtureAllowed = false
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [database] = await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
    fixtureAllowed = true
  })()))
  afterAll(async () => {
    await drain()
    if (!db) return
    try {
      if (fixtureAllowed) await db.$transaction(async tx => {
        const where = { organizationId: { in: orgs } }
        await tx.lead.deleteMany({ where }); await tx.leadPipelineStage.deleteMany({ where }); await tx.leadPipeline.deleteMany({ where })
        await tx.attendanceRecord.deleteMany({ where }); await tx.classSession.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
        await tx.entitlement.deleteMany({ where }); await tx.offering.deleteMany({ where })
        await tx.dailyMetricSnapshot.deleteMany({ where }); await tx.refund.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where }); await tx.platformSubscription.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
      })
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  async function fixture() {
    expect(fixtureAllowed).toBe(true)
    const id = `${prefix}_${sequence++}`, actor = `${id}_owner`, outsider = `${id}_other_owner`
    users.push(actor, outsider)
    await db.user.createMany({ data: [actor, outsider].map(user => ({ id: user, email: `${user}@example.invalid`, name: 'STUVIN franchise owner fixture' })) })
    Object.assign(requestState, { actor, authenticated: true })
    return { id, actor, outsider }
  }
  async function branch(id: string, actor: string, currency = 'USD', amount = '100', refund = '40') {
    orgs.push(id)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id, slug: id, name: 'STUVIN franchise branch fixture', currency } })
      await tx.membership.create({ data: { organizationId: id, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id, organizationId: id, fullName: 'STUVIN franchise customer fixture' } })
      await tx.invoice.create({ data: { id, organizationId: id, customerProfileId: id, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
        pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN franchise invoice fixture', amount, currency, status: 'PAID' } })
      await tx.payment.create({ data: { id, organizationId: id, invoiceId: id, amount, provider: 'CASH', externalTransactionId: id, receivedAt: new Date(Date.now() - 60_000) } })
      if (refund !== '0') await tx.refund.create({ data: { organizationId: id, paymentId: id, amount: refund, currency, status: 'SUCCEEDED', provider: 'CASH', idempotencyKey: id } })
    })
    return id
  }
  async function oldSnapshot(org: string) {
    return db.dailyMetricSnapshot.create({ data: { organizationId: org, date: new Date(), totalRevenue: 999_999, conversionRate: 98, attendanceCount: 800, activeMemberships: 700 } })
  }
  const request = (query = '') => GET(new NextRequest('http://localhost/api/analytics/franchise' + query))
  const result = async () => { const response = await request(); expect(response.status).toBe(200); return (await response.json()).rollup }

  it('ignores stale snapshot money and computes canonical net cash with account discovery and tenant RLS', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor)
    await branch(`${f.id}_foreign_owner`, f.outsider, 'USD', '900', '0'); await oldSnapshot(org)
    const response = await request(`?ownerUserId=${f.outsider}&organizationId=${f.id}_foreign_owner`)
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    const body = (await response.json()).rollup
    expect(body).toMatchObject({ totalBranches: 1, consolidatedRevenue: '60', currency: 'USD', averageConversionRate: null,
      branches: [{ organizationId: org, revenue: '60', activeMembers: 0, totalAttendance: 0, conversionRate: null }] })
  })
  it('keeps different currencies separate instead of labeling their sum with the first branch currency', async () => {
    const f = await fixture(); await branch(f.id, f.actor); await branch(`${f.id}_vnd`, f.actor, 'VND', '200000', '0')
    expect(await result()).toMatchObject({ totalBranches: 2, consolidatedRevenue: null, currency: null,
      revenueByCurrency: [{ currency: 'USD', net: '60', reviewCount: 0 }, { currency: 'VND', net: '200000', reviewCount: 0 }] })
  })
  it('sums verified net cash only within the same currency', async () => {
    const f = await fixture(); await branch(f.id, f.actor); await branch(`${f.id}_second`, f.actor, 'USD', '200', '40')
    expect(await result()).toMatchObject({ consolidatedRevenue: '220', currency: 'USD', revenueByCurrency: [{ currency: 'USD', gross: '300', refunded: '80', net: '220' }] })
  })
  it('preserves exact fractional money beyond Number precision across branches and currency totals', async () => {
    const f = await fixture(); await branch(f.id, f.actor)
    await branch(`${f.id}_large`, f.actor, 'USD', '999999999999999.99', '0')
    expect(await result()).toMatchObject({ consolidatedRevenue: '1000000000000059.99', currency: 'USD',
      branches: [{ revenue: '60' }, { revenue: '999999999999999.99' }],
      revenueByCurrency: [{ gross: '1000000000000099.99', refunded: '40', net: '1000000000000059.99' }] })
  })
  it('withholds branch and currency totals when one receipt needs reconciliation', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor)
    await db.payment.create({ data: { organizationId: org, invoiceId: org, amount: '-10', provider: 'CASH', externalTransactionId: `${org}_opaque`, receivedAt: new Date() } })
    expect(await result()).toMatchObject({ consolidatedRevenue: null, cashReportReviewCount: 1,
      branches: [{ revenue: null, cashReportReviewCount: 1 }], revenueByCurrency: [{ currency: 'USD', net: null, reviewCount: 1 }] })
  })
  async function cohort(tx: Prisma.TransactionClient, org: string, total: number, converted: number) {
    await tx.leadPipeline.create({ data: { id: org, organizationId: org, name: 'STUVIN cohort fixture' } })
    await tx.leadPipelineStage.create({ data: { id: org, organizationId: org, pipelineId: org, name: 'STUVIN cohort stage fixture', position: 0 } })
    await tx.lead.createMany({ data: Array.from({ length: total }, (_, i) => ({ organizationId: org, pipelineStageId: org, displayName: 'STUVIN lead fixture',
      lifecycleStatus: i < converted ? 'CONVERTED' as const : 'OPEN' as const, convertedCustomerProfileId: i < converted ? org : null })) })
  }
  it('reports the measured acquired-lead cohort rate and weights branches by lead counts', async () => {
    const f = await fixture(), a = await branch(f.id, f.actor), b = await branch(`${f.id}_second`, f.actor)
    await db.$transaction(async tx => { await cohort(tx, a, 4, 1); await cohort(tx, b, 6, 3) }); await oldSnapshot(a)
    const report = await result()
    expect(report).toMatchObject({ averageConversionRate: 40, leadCount: 10, convertedLeadCount: 4,
      conversionBasis: 'ACQUIRED_COHORT_CURRENT_LINKED_CONVERSION', branches: [
        { organizationId: a, conversionRate: 25, leadCount: 4, convertedLeadCount: 1 },
        { organizationId: b, conversionRate: 50, leadCount: 6, convertedLeadCount: 3 },
      ] })
  })
  it('counts actual present/late attendance and distinct currently entitled customers', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor), now = Date.now()
    await db.$transaction(async tx => {
      await tx.offering.create({ data: { id: org, organizationId: org, name: 'STUVIN membership fixture', type: 'MEMBERSHIP' } })
      await tx.customerProfile.createMany({ data: ['future', 'expired', 'inactive'].map(key => ({ id: `${org}_${key}`, organizationId: org, fullName: 'STUVIN membership customer fixture' })) })
      await tx.entitlement.createMany({ data: [
        { customerId: org, validFrom: new Date(now - 86400_000), validUntil: new Date(now + 86400_000) },
        { customerId: org, validFrom: null, validUntil: null },
        { customerId: `${org}_future`, validFrom: new Date(now + 86400_000), validUntil: null },
        { customerId: `${org}_expired`, validFrom: null, validUntil: new Date(now - 86400_000) },
      ].map(row => ({ ...row, organizationId: org, offeringId: org, status: 'ACTIVE' as const })) })
      await tx.classSchedule.create({ data: { id: org, organizationId: org, name: 'STUVIN attendance fixture', maxCapacity: 5, startAt: new Date(now - 60_000), endAt: new Date(now - 60_000) } })
      await tx.classSession.create({ data: { id: org, organizationId: org, classScheduleId: org, startsAt: new Date(now - 60_000), endsAt: new Date(now - 60_000), status: 'COMPLETED' } })
      await tx.attendanceRecord.createMany({ data: [org, `${org}_future`, `${org}_expired`, `${org}_inactive`].map((customer, i) => ({ organizationId: org, customerProfileId: customer, classSessionId: org,
        status: (['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] as const)[i]!, recordedBy: f.actor })) })
    })
    await oldSnapshot(org)
    expect(await result()).toMatchObject({ consolidatedActiveMembers: 1, consolidatedAttendance: 2,
      branches: [{ activeMembers: 1, totalAttendance: 2 }] })
  })
  it('excludes deleted memberships/studios and does not expose another owner to an account without owned branches', async () => {
    const f = await fixture(), a = await branch(f.id, f.actor), b = await branch(`${f.id}_deleted`, f.actor)
    await branch(`${f.id}_other`, f.outsider)
    await db.membership.update({ where: { userId_organizationId: { userId: f.actor, organizationId: a } }, data: { deletedAt: new Date() } })
    await db.organization.update({ where: { id: b }, data: { deletedAt: new Date() } })
    expect(await result()).toMatchObject({ totalBranches: 0, consolidatedRevenue: null, currency: null, branches: [], revenueByCurrency: [], averageConversionRate: null })
  })
  it('rejects malformed periods and unauthenticated requests', async () => {
    await fixture()
    for (const days of ['0', '366', 'NaN', '7abc', '1.5', '']) expect((await request(`?days=${days}`)).status).toBe(400)
    requestState.authenticated = false; expect((await request()).status).toBe(401)
  })
  it('enforces actual custom-role analytics permission even for a base ADMIN membership', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor), role = `${org}_restricted`
    await db.$transaction([
      db.organization.update({ where: { id: org }, data: { settings: { customRoles: [{ id: role, permissions: ['customer.read'] }] } } }),
      db.membership.update({ where: { userId_organizationId: { userId: f.actor, organizationId: org } }, data: { customRoleId: role } }),
    ])
    const response = await request(); expect(response.status).toBe(403)
    expect(await response.json()).not.toHaveProperty('rollup')
  })
  it('enforces studio suspension through the same authoritative permission transaction', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor)
    await db.platformSubscription.create({ data: { organizationId: org, planTier: 'STARTER', status: 'SUSPENDED',
      currentPeriodStart: new Date(Date.now() - 86400_000), currentPeriodEnd: new Date(Date.now() + 86400_000) } })
    const response = await request(); expect(response.status).toBe(403)
    expect(await response.json()).not.toHaveProperty('rollup')
  })
  it('only converts current acquired-cohort leads with a live linked customer', async () => {
    const f = await fixture(), org = await branch(f.id, f.actor)
    await db.$transaction(async tx => {
      await cohort(tx, org, 1, 1)
      await tx.customerProfile.create({ data: { id: `${org}_deleted_customer`, organizationId: org, fullName: 'STUVIN deleted customer fixture', deletedAt: new Date() } })
      await tx.lead.createMany({ data: [
        { lifecycleStatus: 'CONVERTED' as const, convertedCustomerProfileId: null },
        { lifecycleStatus: 'OPEN' as const, convertedCustomerProfileId: org },
        { lifecycleStatus: 'CONVERTED' as const, convertedCustomerProfileId: `${org}_deleted_customer` },
        { lifecycleStatus: 'CONVERTED' as const, convertedCustomerProfileId: org, createdAt: new Date(Date.now() - 31 * 86400_000) },
        { lifecycleStatus: 'CONVERTED' as const, convertedCustomerProfileId: org, createdAt: new Date(Date.now() + 86400_000) },
        { lifecycleStatus: 'CONVERTED' as const, convertedCustomerProfileId: org, deletedAt: new Date() },
      ].map(lead => ({ ...lead, organizationId: org, pipelineStageId: org, displayName: 'STUVIN cohort boundary fixture' })) })
    })
    expect(await result()).toMatchObject({ leadCount: 4, convertedLeadCount: 1, averageConversionRate: 25 })
  })
})
