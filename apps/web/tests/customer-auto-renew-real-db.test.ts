import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, type MemberSubscriptionStatus, type EntitlementStatus } from '@stuvin/db'

const isolated = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
      && admin.pathname === app.pathname && app.username === 'stuvin_app' && process.env.TEST_USE_APP_ROLE === 'true'
  } catch { return false }
})()
let actorId = ''
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...original, auth: { api: { getSession: vi.fn(async () => actorId ? { user: { id: actorId } } : null) } } }
})
import { POST } from '../app/api/customer/memberships/auto-renew/route'

describe.skipIf(!isolated)('Customer renewal preferences on PostgreSQL app role', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', '')
  const orgId = `renew_pref_${suffix}`
  let ownerId = '', strangerId = '', customerId = '', guardianProfileId = '', offeringId = '', priceId = ''
  const change = (entitlementId: string, autoRenew: boolean, extra = {}) => POST(new NextRequest('http://localhost/api/customer/memberships/auto-renew', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entitlementId, autoRenew, ...extra }),
  }))
  async function membership(status: MemberSubscriptionStatus = 'ACTIVE', entitlementStatus: EntitlementStatus = 'ACTIVE', autoRenew = false) {
    const subscription = await db.memberSubscription.create({ data: {
      organizationId: orgId, customerProfileId: customerId, offeringId, canonicalPriceId: priceId, status,
      currentPeriodStart: new Date(Date.now() - 10 * 86_400_000), currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      nextBillingAt: new Date(Date.now() + 20 * 86_400_000), cancelAtPeriodEnd: !autoRenew,
      failedPaymentCount: status === 'SUSPENDED' ? 3 : 1,
    } })
    const entitlement = await db.entitlement.create({ data: {
      organizationId: orgId, customerId, offeringId, memberSubscriptionId: subscription.id,
      autoRenew, status: entitlementStatus, initialCredits: 10, remainingCredits: 4,
      validUntil: subscription.currentPeriodEnd,
    } })
    return { subscription, entitlement }
  }
  async function periodInvoice(subscription: Awaited<ReturnType<typeof membership>>['subscription'], paid = false, withTransaction = false) {
    const key = `renew_invoice_${randomUUID()}`
    const invoice = await db.invoice.create({ data: {
      organizationId: orgId, customerProfileId: customerId, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id,
      sourceKey: key, paymentCode: key, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: priceId,
      description: 'Renewal preference verification', amount: 100000, currency: 'VND', status: paid ? 'PAID' : 'PENDING',
    } })
    const period = await db.memberSubscriptionPeriod.create({ data: {
      organizationId: orgId, memberSubscriptionId: subscription.id, invoiceId: invoice.id,
      periodStart: subscription.currentPeriodEnd, periodEnd: new Date(subscription.currentPeriodEnd.getTime() + 30 * 86_400_000), status: paid ? 'SETTLED' : 'PENDING',
    } })
    if (paid) await db.payment.create({ data: {
      organizationId: orgId, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: key,
      amount: invoice.amount, receivedAt: new Date(),
    } })
    if (withTransaction) await db.paymentTransaction.create({ data: {
      organizationId: orgId, invoiceId: invoice.id, provider: 'SEPAY', externalTransactionId: key,
      amount: 50000, currency: 'VND', outcome: 'UNDERPAID', receivedAt: new Date(),
    } })
    return { invoice, period }
  }
  beforeAll(async () => {
    await db.organization.create({ data: { id: orgId, slug: orgId, name: 'Renewal preferences verification' } })
    const owner = await db.user.create({ data: { name: 'Preference owner', email: `owner_${suffix}@example.test` } })
    const stranger = await db.user.create({ data: { name: 'Preference stranger', email: `stranger_${suffix}@example.test` } })
    ownerId = owner.id; strangerId = stranger.id; actorId = owner.id
    customerId = (await db.customerProfile.create({ data: { organizationId: orgId, userId: ownerId, fullName: 'Preference member' } })).id
    guardianProfileId = (await db.customerProfile.create({ data: { organizationId: orgId, userId: strangerId, fullName: 'Preference guardian' } })).id
    offeringId = (await db.offering.create({ data: { organizationId: orgId, name: 'Preference membership', status: 'ACTIVE', type: 'MEMBERSHIP' } })).id
    priceId = (await db.offeringPrice.create({ data: { organizationId: orgId, offeringId, amount: 100000, currency: 'VND', effectiveFrom: new Date() } })).id
  }, 30_000)
  afterAll(async () => {
    const where = { organizationId: orgId }
    await db.outboxEvent.deleteMany({ where })
    await db.paymentTransaction.deleteMany({ where })
    await db.payment.deleteMany({ where })
    await db.memberSubscriptionPeriod.deleteMany({ where })
    await db.invoice.deleteMany({ where })
    await db.entitlement.deleteMany({ where })
    await db.memberSubscription.deleteMany({ where })
    await db.offeringPrice.deleteMany({ where })
    await db.offering.deleteMany({ where })
    await db.customerRelationship.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: orgId } })
    await db.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } })
    await db.$disconnect()
  }, 30_000)

  it('preserves unpaid, paused, suspended and overdue access states when enabling renewal', async () => {
    for (const [status, entitlementStatus] of [['PENDING', 'PENDING'], ['PAUSED', 'PAUSED'], ['SUSPENDED', 'PAUSED'], ['PAST_DUE', 'PAUSED']] as const) {
      const { subscription, entitlement } = await membership(status, entitlementStatus)
      expect((await change(entitlement.id, true)).status).toBe(200)
      const saved = await db.memberSubscription.findUniqueOrThrow({ where: { id: subscription.id } })
      expect(saved).toMatchObject({ status, failedPaymentCount: subscription.failedPaymentCount, currentPeriodEnd: subscription.currentPeriodEnd, nextBillingAt: subscription.nextBillingAt, cancelAtPeriodEnd: false })
      const grant = await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })
      expect(grant).toMatchObject({ status: entitlementStatus, remainingCredits: 4, validUntil: entitlement.validUntil, autoRenew: true })
    }
    expect(await db.payment.count({ where: { organizationId: orgId } })).toBe(0)
  }, 15_000)

  it('rejects reactivation of canceled and expired subscriptions', async () => {
    for (const status of ['CANCELED', 'EXPIRED'] as const) {
      const { entitlement, subscription } = await membership(status, 'CANCELLED')
      expect((await change(entitlement.id, true)).status).toBe(409)
      expect((await db.memberSubscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe(status)
      expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).autoRenew).toBe(false)
    }
  }, 15_000)

  it('requires an owner or an effective active guardian relationship', async () => {
    const { entitlement } = await membership()
    actorId = strangerId
    expect((await change(entitlement.id, true)).status).toBe(403)
    const relationship = await db.customerRelationship.create({ data: { organizationId: orgId, customerId: guardianProfileId, relatedCustomerId: customerId, relationshipType: 'GUARDIAN' } })
    expect((await change(entitlement.id, true)).status).toBe(200)
    await db.customerRelationship.update({ where: { id: relationship.id }, data: { endDate: new Date(Date.now() - 1000) } })
    expect((await change(entitlement.id, false)).status).toBe(403)
    actorId = ownerId
  }, 15_000)

  it('cancels an unpaid future invoice while preserving current credits and access', async () => {
    const { subscription, entitlement } = await membership('ACTIVE', 'ACTIVE', true)
    const { invoice, period } = await periodInvoice(subscription)
    expect((await change(entitlement.id, false)).status).toBe(200)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('CANCELLED')
    expect((await db.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: period.id } })).status).toBe('CANCELED_RENEWAL_DISABLED')
    expect(await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toMatchObject({ status: 'ACTIVE', autoRenew: false, remainingCredits: 4 })
    expect((await change(entitlement.id, true)).status).toBe(200)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PENDING')
    expect((await db.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: period.id } })).status).toBe('PENDING')
    expect(await db.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
  }, 15_000)

  it('preserves prepaid periods and partially paid obligations for reconciliation', async () => {
    const partiallyPaid = await membership('ACTIVE', 'ACTIVE', true)
    const partial = await periodInvoice(partiallyPaid.subscription, false, true)
    const response = await change(partiallyPaid.entitlement.id, false)
    expect(response.status).toBe(200)
    expect((await response.json()).reconciliationInvoiceIds).toEqual([partial.invoice.id])
    expect((await db.invoice.findUniqueOrThrow({ where: { id: partial.invoice.id } })).status).toBe('PENDING')
    const prepaid = await membership('ACTIVE', 'ACTIVE', true)
    const paid = await periodInvoice(prepaid.subscription, true)
    expect((await change(prepaid.entitlement.id, false)).status).toBe(200)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: paid.invoice.id } })).status).toBe('PAID')
    expect((await db.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: paid.period.id } })).status).toBe('SETTLED')
  }, 15_000)

  it('does not enable an unlinked legacy entitlement and still permits opting out', async () => {
    const legacy = await db.entitlement.create({ data: { organizationId: orgId, customerId, offeringId, status: 'ACTIVE', autoRenew: true } })
    expect((await change(legacy.id, true)).status).toBe(409)
    expect((await change(legacy.id, false)).status).toBe(200)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: legacy.id } })).autoRenew).toBe(false)
  }, 15_000)

  it('requires current paid-period evidence to withdraw a scheduled cancellation', async () => {
    const { subscription, entitlement } = await membership('CANCELING')
    expect((await change(entitlement.id, true)).status).toBe(409)
    const { invoice, period } = await periodInvoice(subscription, true)
    await db.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { periodStart: subscription.currentPeriodStart, periodEnd: subscription.currentPeriodEnd, status: 'ACTIVE' } })
    await db.payment.deleteMany({ where: { invoiceId: invoice.id } })
    expect((await change(entitlement.id, true)).status).toBe(409)
    await db.payment.create({ data: { organizationId: orgId, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: randomUUID(), amount: 50000, receivedAt: new Date() } })
    expect((await change(entitlement.id, true)).status).toBe(409)
    await db.payment.create({ data: { organizationId: orgId, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: randomUUID(), amount: 50000, receivedAt: new Date() } })
    expect((await change(entitlement.id, true)).status).toBe(200)
    expect((await db.memberSubscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe('ACTIVE')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
  }, 15_000)

  it('rejects forged tenant/user fields and unauthenticated requests', async () => {
    const { entitlement } = await membership()
    expect((await change(entitlement.id, true, { organizationId: 'foreign', userId: strangerId })).status).toBe(400)
    actorId = ''
    expect((await change(entitlement.id, true)).status).toBe(401)
    actorId = ownerId
  }, 15_000)

  it('serializes repeated preference changes without duplicating invoices or audit events', async () => {
    const { subscription, entitlement } = await membership('ACTIVE', 'ACTIVE', true)
    const { invoice } = await periodInvoice(subscription)
    const disabled = await Promise.all(Array.from({ length: 12 }, () => change(entitlement.id, false)))
    expect(disabled.every((response) => response.status === 200)).toBe(true)
    expect(await db.outboxEvent.count({ where: { organizationId: orgId, aggregateId: subscription.id, eventType: 'billing.member_renewal_preference_changed' } })).toBe(1)
    const enabled = await Promise.all(Array.from({ length: 12 }, () => change(entitlement.id, true)))
    expect(enabled.every((response) => response.status === 200)).toBe(true)
    expect(await db.outboxEvent.count({ where: { organizationId: orgId, aggregateId: subscription.id, eventType: 'billing.member_renewal_preference_changed' } })).toBe(2)
    expect(await db.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PENDING')
    expect(await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toMatchObject({ remainingCredits: 4, version: entitlement.version + 2 })
  }, 15_000)

  it('requires the billing provider to manage provider-controlled contracts', async () => {
    const { subscription, entitlement } = await membership('ACTIVE', 'ACTIVE', true)
    await db.memberSubscription.update({ where: { id: subscription.id }, data: { billingExecutionMode: 'PROVIDER_MANAGED', collectionMode: 'AUTO_CHARGE', billingProvider: 'STRIPE' } })
    const response = await change(entitlement.id, false)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'PROVIDER_RENEWAL_MANAGEMENT_REQUIRED' })
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).autoRenew).toBe(true)
  }, 15_000)

  it('does not restore an invoice when the agreed price changed while renewal was disabled', async () => {
    const { subscription, entitlement } = await membership('ACTIVE', 'ACTIVE', true)
    const { invoice } = await periodInvoice(subscription)
    expect((await change(entitlement.id, false)).status).toBe(200)
    const newPrice = await db.offeringPrice.create({ data: { organizationId: orgId, offeringId, amount: 150000, currency: 'VND', effectiveFrom: new Date() } })
    await db.memberSubscription.update({ where: { id: subscription.id }, data: { canonicalPriceId: newPrice.id } })
    const response = await change(entitlement.id, true)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'RENEWAL_REVIEW_REQUIRED' })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('CANCELLED')
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).autoRenew).toBe(false)
  }, 15_000)
})
