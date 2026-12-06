import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { getRedisClient, closeRedisConnection } from '@stuvin/redis'
const isolated = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? ''), app = new URL(process.env.APP_DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && app.username === 'stuvin_app' && admin.pathname === app.pathname
      && [admin, app].every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
  } catch { return false }
})()
let actor = ''
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()), auth: { api: { getSession: async () => actor ? { user: { id: actor }, session: { id: `sess_plan_${actor}` } } : null } } }))
import { GET, POST } from '../app/api/customer/memberships/change-plan/route'
import { GET as membershipsGET } from '../app/api/customer/memberships/route'

describe.skipIf(!isolated)('Customer plan HTTP handlers with actual PostgreSQL ownership and RLS', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', ''), org = `plan_api_${suffix}`, orgB = `plan_api_b_${suffix}`
  let owner = '', stranger = '', entitlementId = '', subscriptionId = '', oldOffering = '', target = '', price = '', foreign = '', foreignPrice = ''
  const operation = randomUUID()
  let quoteHash = ''
  const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), boundary = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const body = () => ({ entitlementId, targetOfferingId: target, targetPriceId: price, acknowledgedAmount: '200000', currency: 'VND', effectiveWhen: 'PERIOD_END', quoteHash })
  const request = (input: unknown = body(), key: string | null = operation) => new NextRequest('http://localhost/api/customer/memberships/change-plan', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(input),
  })
  beforeAll(async () => {
    const limiter = getRedisClient()
    if (limiter.status === 'wait') await limiter.connect()
    for (const id of [org, orgB]) await db.organization.create({ data: { id, slug: id, name: 'Plan API verification' } })
    for (const name of ['owner', 'stranger']) {
      const user = await db.user.create({ data: { name, email: `${name}_${suffix}@example.test` } })
      await db.session.create({ data: { id: `sess_plan_${user.id}`, userId: user.id, token: `tok_plan_${user.id}_${suffix}`, expiresAt: new Date(Date.now() + 3600_000) } })
      if (name === 'owner') owner = user.id
      else stranger = user.id
    }
    const customer = await db.customerProfile.create({ data: { organizationId: org, userId: owner, fullName: 'Plan API owner' } })
    await db.customerPortalAccess.create({ data: { organizationId: org, userId: owner, customerProfileId: customer.id, status: 'ACTIVE' } })
    for (const [organizationId, name, amount] of [[org, 'Current', 100000], [org, 'Target', 200000], [orgB, 'Foreign', 200000]] as const) {
      const offering = await db.offering.create({ data: { organizationId, name, type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 12 } })
      const catalog = await db.offeringPrice.create({ data: { organizationId, offeringId: offering.id, amount, currency: 'VND', effectiveFrom: start } })
      if (name === 'Target') { target = offering.id; price = catalog.id }
      else if (name === 'Foreign') { foreign = offering.id; foreignPrice = catalog.id }
      else {
        oldOffering = offering.id
        const sub = await db.memberSubscription.create({ data: { organizationId: org, customerProfileId: customer.id, offeringId: offering.id, canonicalPriceId: catalog.id, status: 'ACTIVE', currentPeriodStart: start, currentPeriodEnd: boundary, nextBillingAt: boundary, billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
        subscriptionId = sub.id
        const invoice = await db.invoice.create({ data: { organizationId: org, customerProfileId: customer.id, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: sub.id, sourceKey: `initial:${sub.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: catalog.id, amount: 100000, currency: 'VND', description: 'Paid current contract', paymentCode: randomUUID(), status: 'PAID', paidAt: start } })
        await db.payment.create({ data: { organizationId: org, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: `initial:${sub.id}`, amount: 100000, receivedAt: start } })
        await db.memberSubscriptionPeriod.create({ data: { organizationId: org, memberSubscriptionId: sub.id, periodStart: start, periodEnd: boundary, invoiceId: invoice.id, status: 'ACTIVE', settledAt: start, activatedAt: start } })
        entitlementId = (await db.entitlement.create({ data: { organizationId: org, customerId: customer.id, offeringId: offering.id, memberSubscriptionId: sub.id, invoiceId: invoice.id, status: 'ACTIVE', initialCredits: 5, remainingCredits: 5, validFrom: start, validUntil: boundary } })).id
      }
    }
    actor = owner
    const preview = await GET(new NextRequest(`http://localhost/api/customer/memberships/change-plan?entitlementId=${entitlementId}`))
    quoteHash = (await preview.json()).options.find((option: { priceId: string }) => option.priceId === price).quoteHash
  })
  beforeEach(() => { actor = owner })
  afterAll(async () => {
    const where = { organizationId: { in: [org, orgB] } }
    await db.auditLogBusiness.deleteMany({ where }); await db.outboxEvent.deleteMany({ where }); await db.memberPlanChange.deleteMany({ where })
    await db.creditLedgerEntry.deleteMany({ where }); await db.entitlement.deleteMany({ where }); await db.memberSubscriptionPeriod.deleteMany({ where })
    await db.paymentTransaction.deleteMany({ where }); await db.payment.deleteMany({ where }); await db.invoiceLine.deleteMany({ where: { invoice: where } }); await db.invoice.deleteMany({ where })
    await db.memberSubscription.deleteMany({ where }); await db.offeringPrice.deleteMany({ where }); await db.offering.deleteMany({ where }); await db.customerPortalAccess.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [org, orgB] } } }); await db.user.deleteMany({ where: { id: { in: [owner, stranger] } } }); await db.$disconnect()
  })
  it('requires a session for reading and changing a plan', async () => {
    actor = ''
    expect((await POST(request())).status).toBe(401)
    expect((await GET(new NextRequest(`http://localhost/api/customer/memberships/change-plan?entitlementId=${entitlementId}`))).status).toBe(401)
  })
  it('denies another user even when they know the membership and price IDs', async () => {
    actor = stranger
    expect((await POST(request())).status).toBe(403)
    expect((await GET(new NextRequest(`http://localhost/api/customer/memberships/change-plan?entitlementId=${entitlementId}`))).status).toBe(403)
  })
  it('requires explicit price consent and an operation key; refuses forged fields and legacy free-upgrade payloads', async () => {
    expect((await POST(request(body(), null))).status).toBe(400)
    expect((await POST(request({ ...body(), organizationId: orgB }))).status).toBe(400)
    expect((await POST(request({ entitlementId, targetOfferingId: target, action: 'UPGRADE' }))).status).toBe(400)
    expect((await POST(request({ ...body(), acknowledgedAmount: '1' }))).status).toBe(409)
    expect(await db.memberPlanChange.count({ where: { organizationId: org } })).toBe(0)
  })
  it('bounds the streamed body and rejects invalid JSON', async () => {
    expect((await POST(request({ data: 'x'.repeat(9000) }))).status).toBe(413)
    const malformed = new NextRequest('http://localhost/api/customer/memberships/change-plan', { method: 'POST', body: '{bad json' })
    expect((await POST(malformed)).status).toBe(400)
  })
  it('scopes the catalog and rejects foreign offering/price IDs with an owned membership', async () => {
    const response = await GET(new NextRequest(`http://localhost/api/customer/memberships/change-plan?entitlementId=${entitlementId}&organizationId=${orgB}`))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const result = await response.json()
    expect(result.options.some((entry: { offeringId: string }) => entry.offeringId === target)).toBe(true)
    expect(result.options.some((entry: { offeringId: string }) => entry.offeringId === foreign)).toBe(false)
    expect((await POST(request({ ...body(), targetOfferingId: foreign, targetPriceId: foreignPrice }))).status).toBe(404)
  })
  it('reads membership cards under the tenant app role and rejects a forged studio header', async () => {
    const response = await membershipsGET(new NextRequest('http://localhost/api/customer/memberships'))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect((await response.json()).activeMemberships).toEqual(expect.arrayContaining([expect.objectContaining({ id: entitlementId, memberSubscriptionId: subscriptionId, remainingCredits: 5 })]))
    const forged = await membershipsGET(new NextRequest('http://localhost/api/customer/memberships', { headers: { 'x-tenant-id': orgB } }))
    expect(forged.status).toBe(403)
    actor = stranger
    expect((await (await membershipsGET(new NextRequest('http://localhost/api/customer/memberships'))).json()).activeMemberships).toEqual([])
    actor = ''
    expect((await membershipsGET(new NextRequest('http://localhost/api/customer/memberships'))).status).toBe(401)
  })

  it('returns a scheduled invoice, safely replays it and never says the membership was upgraded immediately', async () => {
    const response = await POST(request())
    expect(response.status).toBe(202)
    const result = await response.json()
    expect(result).toMatchObject({ status: 'SCHEDULED', duplicate: false })
    expect(result.effectiveAt).toBe(boundary.toISOString())
    const repeated = await POST(request())
    expect(repeated.status).toBe(200)
    expect(await repeated.json()).toMatchObject({ changeId: result.changeId, invoiceId: result.invoiceId, duplicate: true })
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
    expect((await db.memberSubscription.findUniqueOrThrow({ where: { id: subscriptionId } })).offeringId).toBe(oldOffering)
    expect(await db.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
    const refreshed = await GET(new NextRequest(`http://localhost/api/customer/memberships/change-plan?entitlementId=${entitlementId}`))
    expect((await refreshed.json()).pending).toMatchObject({ id: result.changeId, status: 'SCHEDULED', invoiceId: result.invoiceId, terms: { creditsPerPeriod: 12 }, invoice: { amount: '200000', currency: 'VND', status: 'PENDING' } })
  })
  it('reports reconciliation truthfully on replay rather than saying the change is scheduled', async () => {
    const change = await db.memberPlanChange.findFirstOrThrow({ where: { memberSubscriptionId: subscriptionId } })
    await db.memberPlanChange.update({ where: { id: change.id }, data: { status: 'RECONCILIATION_REQUIRED' } })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'RECONCILIATION_REQUIRED', duplicate: true, message: 'Yêu cầu đổi gói cần studio đối soát trước khi tiếp tục.' })
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
  })

  it('returns 503 without mutating finance when the shared limiter is unavailable', async () => {
    const before = await db.memberPlanChange.count({ where: { memberSubscriptionId: subscriptionId } })
    await closeRedisConnection()
    getRedisClient({ url: 'redis://127.0.0.1:1', connectTimeout: 100, commandTimeout: 100 })
    try {
      const response = await POST(request())
      expect(response.status).toBe(503)
      expect(response.headers.get('retry-after')).toBe('5')
      expect(await response.json()).toMatchObject({ code: 'RATE_LIMIT_UNAVAILABLE' })
      expect(await db.memberPlanChange.count({ where: { memberSubscriptionId: subscriptionId } })).toBe(before)
      expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
    } finally { await closeRedisConnection() }
  })

})
