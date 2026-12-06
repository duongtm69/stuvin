import { createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { PrismaClient } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production'
      && ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires isolated PostgreSQL and a production standalone Web server')

test.describe('Member period recovery over production HTTP with real sessions', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', ''), org = `draft-http-${suffix}`, otherOrg = `draft-http-b-${suffix}`
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const host = `${org}.localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const now = new Date()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  let owner = '', instructor = '', ownerCookie = '', instructorCookie = ''
  let paid = { subscriptionId: '', periodId: '' }, free = { subscriptionId: '', periodId: '' }
  let canceled = { subscriptionId: '', periodId: '' }, foreign = { subscriptionId: '', periodId: '' }

  async function persona(role: 'ADMIN' | 'INSTRUCTOR') {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('BETTER_AUTH_SECRET is required for real session verification')
    const user = await db.user.create({ data: { name: role, email: `${role}_${suffix}@example.test`, emailVerified: true } })
    await db.membership.create({ data: { userId: user.id, organizationId: org, role } })
    const token = randomUUID()
    await db.session.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60_000) } })
    const signed = `${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}`
    return { id: user.id, cookie: `better-auth.session_token=${signed}` }
  }
  async function contract(organizationId: string, amount: number, status = 'PENDING') {
    const customer = await db.customerProfile.create({ data: { organizationId, fullName: 'HTTP renewal verification' } })
    const offering = await db.offering.create({ data: {
      organizationId, name: `HTTP renewal contract ${amount} ${status}`, type: 'MEMBERSHIP', status: 'ACTIVE',
      intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5,
    } })
    const price = await db.offeringPrice.create({ data: {
      organizationId, offeringId: offering.id, amount, currency: 'VND', status: 'ACTIVE',
      effectiveFrom: previous,
    } })
    const subscription = await db.memberSubscription.create({ data: {
      organizationId, customerProfileId: customer.id, offeringId: offering.id, canonicalPriceId: price.id,
      status: 'ACTIVE', billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE',
      currentPeriodStart: previous, currentPeriodEnd: start, nextBillingAt: start,
      intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5, rolloverPolicy: 'EXPIRE',
    } })
    const period = await db.memberSubscriptionPeriod.create({ data: {
      organizationId, memberSubscriptionId: subscription.id, periodStart: start, periodEnd: end, status,
    } })
    return { subscriptionId: subscription.id, periodId: period.id }
  }
  const headers = (cookie = ownerCookie) => ({ host, cookie, 'content-type': 'application/json' })
  test.beforeAll(async () => {
    for (const id of [org, otherOrg]) await db.organization.create({ data: { id, slug: id, name: 'HTTP renewal verification', onboardingCompleted: true } })
    const admin = await persona('ADMIN'), teacher = await persona('INSTRUCTOR')
    owner = admin.id; ownerCookie = admin.cookie; instructor = teacher.id; instructorCookie = teacher.cookie
    paid = await contract(org, 250000)
    free = await contract(org, 0)
    canceled = await contract(org, 250000, 'CANCELED')
    foreign = await contract(otherOrg, 250000)
  })
  test.afterAll(async () => {
    const where = { organizationId: { in: [org, otherOrg] } }
    await db.auditLogBusiness.deleteMany({ where })
    await db.outboxEvent.deleteMany({ where })
    await db.creditLedgerEntry.deleteMany({ where })
    await db.entitlement.deleteMany({ where })
    await db.memberSubscriptionPeriod.deleteMany({ where })
    await db.invoiceLine.deleteMany({ where: { invoice: where } })
    await db.invoice.deleteMany({ where })
    await db.memberSubscription.deleteMany({ where })
    await db.offeringPrice.deleteMany({ where })
    await db.offering.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.membership.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } })
    await db.session.deleteMany({ where: { userId: { in: [owner, instructor] } } })
    await db.user.deleteMany({ where: { id: { in: [owner, instructor] } } })
    await db.$disconnect()
  })

  test('enforces real session, RBAC and tenant scope before billing', async ({ request }) => {
    const endpoint = `${base}/api/billing/subscriptions/renew`
    expect((await request.post(endpoint, { headers: headers(''), data: { memberSubscriptionId: paid.subscriptionId } })).status()).toBe(401)
    expect((await request.post(endpoint, { headers: headers(instructorCookie), data: { memberSubscriptionId: paid.subscriptionId } })).status()).toBe(403)
    const response = await request.post(endpoint, { headers: { ...headers(), 'x-org-id': otherOrg }, data: { memberSubscriptionId: foreign.subscriptionId } })
    expect(response.status()).toBe(404)
    expect(await db.invoice.count({ where: { organizationId: { in: [org, otherOrg] } } })).toBe(0)
  })

  test('twenty concurrent HTTP renewals retain the draft and create one unpaid obligation', async ({ request }) => {
    test.setTimeout(60_000)
    const responses = await Promise.all(Array.from({ length: 20 }, () => request.post(`${base}/api/billing/subscriptions/renew`, {
      headers: headers(), data: { memberSubscriptionId: paid.subscriptionId },
    })))
    expect(responses.map(response => response.status())).toEqual(Array(20).fill(200))
    const results = await Promise.all(responses.map(response => response.json()))
    expect(results.filter(result => result.renewals[0].outcome === 'CREATED')).toHaveLength(1)
    expect(results.every(result => result.renewals[0].periodId === paid.periodId)).toBe(true)
    const period = await db.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: paid.periodId }, include: { invoice: true } })
    expect(period).toMatchObject({ status: 'PENDING', settledAt: null, activatedAt: null })
    expect(period.invoice?.status).toBe('PENDING')
    expect(period.invoice?.amount.toString()).toBe('250000')
    expect(await db.invoice.count({ where: { sourceId: paid.subscriptionId } })).toBe(1)
    expect(await db.payment.count({ where: { invoiceId: period.invoiceId } })).toBe(0)
    expect(await db.entitlement.count({ where: { memberSubscriptionId: paid.subscriptionId } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { entityId: paid.periodId, action: 'member_unbilled_draft_period_invoiced' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { aggregateId: paid.subscriptionId } })).toBe(1)
    const refreshed = await request.post(`${base}/api/billing/subscriptions/renew`, { headers: headers(), data: { memberSubscriptionId: paid.subscriptionId } })
    expect((await refreshed.json()).renewals[0].invoiceId).toBe(period.invoiceId)
  })

  test('does not reopen a canceled period over HTTP', async ({ request }) => {
    const response = await request.post(`${base}/api/billing/subscriptions/renew`, { headers: headers(), data: { memberSubscriptionId: canceled.subscriptionId } })
    expect(response.status()).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'PERIOD_RECONCILIATION_REQUIRED' })
    expect(await db.memberSubscriptionPeriod.findUnique({ where: { id: canceled.periodId } })).toMatchObject({ status: 'CANCELED', invoiceId: null })
    expect(await db.invoice.count({ where: { sourceId: canceled.subscriptionId } })).toBe(0)
  })

  test('activates the actual zero-price contract once and never fabricates a Payment', async ({ request }) => {
    const response = await request.post(`${base}/api/billing/subscriptions/renew`, { headers: headers(), data: { memberSubscriptionId: free.subscriptionId } })
    expect(response.status()).toBe(200)
    const result = (await response.json()).renewals[0]
    expect(result).toMatchObject({ periodId: free.periodId, outcome: 'ZERO_PRICE_ACTIVATED', status: 'PAID' })
    const entitlement = await db.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: free.subscriptionId } })
    expect(entitlement).toMatchObject({ status: 'ACTIVE', remainingCredits: 5, invoiceId: result.invoiceId })
    expect(await db.creditLedgerEntry.count({ where: { entitlementId: entitlement.id, type: 'CREDIT_GRANTED' } })).toBe(1)
    expect(await db.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
    const repeated = await request.post(`${base}/api/billing/subscriptions/renew`, { headers: headers(), data: { memberSubscriptionId: free.subscriptionId } })
    expect((await repeated.json()).renewals[0].outcome).toBe('SKIPPED_NOT_DUE')
    expect(await db.invoice.count({ where: { sourceId: free.subscriptionId } })).toBe(1)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).remainingCredits).toBe(5)
  })
})
