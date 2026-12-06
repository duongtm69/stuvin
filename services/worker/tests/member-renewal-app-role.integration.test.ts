import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, it, expect } from 'vitest'
import type { Job } from 'bullmq'
import { PrismaClient, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { MemberSubscriptionService, CustomerPlanChangeService, InvoiceRepository } from '@stuvin/finance'
import { processMemberRenewalJob, type MemberRenewalPayload } from '../src/member-renewal.worker'

const isolated = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? ''), app = new URL(process.env.APP_DATABASE_URL ?? ''), platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && app.username === 'stuvin_app' && platform.username === 'stuvin_platform_admin'
      && [admin, app, platform].every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === admin.pathname)
  } catch { return false }
})()

describe.skipIf(!isolated)('Membership worker: platform discovery and app-role execution on real PostgreSQL', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const platform = new PrismaClient({ datasources: { db: { url: process.env.PLATFORM_DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', ''), orgA = `worker_member_a_${suffix}`, orgB = `worker_member_b_${suffix}`, orgC = `worker_member_c_${suffix}`
  const trigger = `member_worker_role_${suffix}`
  const start = new Date('2030-01-01T00:00:00Z'), boundary = new Date('2030-02-01T00:00:00Z')
  const subscriptions: Record<string, string> = {}
  let owner = ''
  beforeAll(async () => {
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    expect(await platform.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    for (const organizationId of [orgA, orgB, orgC]) {
      await admin.organization.create({ data: { id: organizationId, slug: organizationId, name: 'Membership worker role verification' } })
      const customer = await admin.customerProfile.create({ data: { organizationId, fullName: 'Worker member' } })
      const offering = await admin.offering.create({ data: { organizationId, name: `Worker contract ${organizationId}`, type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
      const price = await admin.offeringPrice.create({ data: { organizationId, offeringId: offering.id, amount: 120000, currency: 'VND', effectiveFrom: start } })
      const sub = await admin.memberSubscription.create({ data: { organizationId, customerProfileId: customer.id, offeringId: offering.id, canonicalPriceId: price.id, billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE', status: 'ACTIVE', currentPeriodStart: start, currentPeriodEnd: boundary, nextBillingAt: boundary, intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
      subscriptions[organizationId] = sub.id
      const invoice = await admin.invoice.create({ data: { organizationId, customerProfileId: customer.id, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: sub.id, sourceKey: `worker-initial:${sub.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id, description: 'Settled current member period', amount: 120000, currency: 'VND', paymentCode: randomUUID(), status: 'PAID', paidAt: start } })
      await admin.payment.create({ data: { organizationId, invoiceId: invoice.id, amount: 120000, provider: 'MANUAL', externalTransactionId: `worker-initial:${sub.id}`, receivedAt: start } })
      await admin.memberSubscriptionPeriod.create({ data: { organizationId, memberSubscriptionId: sub.id, periodStart: start, periodEnd: boundary, invoiceId: invoice.id, status: 'ACTIVE', settledAt: start, activatedAt: start } })
      await admin.entitlement.create({ data: { organizationId, customerId: customer.id, offeringId: offering.id, memberSubscriptionId: sub.id, invoiceId: invoice.id, status: 'ACTIVE', initialCredits: 5, remainingCredits: 5, validFrom: start, validUntil: boundary } })
    }
    // Only this fixture's inserts are inspected; no shared customer data is mutated.
    await admin.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${orgA}' AND current_user <> 'stuvin_app' THEN RAISE EXCEPTION 'membership execution must use the app role'; END IF; RETURN NEW; END $$`)
    await admin.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON invoices FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
  }, 30000)
  afterAll(async () => {
    await admin.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON invoices`)
    await admin.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${trigger}()`)
    const where = { organizationId: { in: [orgA, orgB, orgC] } }
    await admin.auditLogBusiness.deleteMany({ where }); await admin.outboxEvent.deleteMany({ where })
    await admin.memberPlanChange.deleteMany({ where })
    await admin.creditLedgerEntry.deleteMany({ where }); await admin.entitlement.deleteMany({ where })
    await admin.memberSubscriptionPeriod.deleteMany({ where }); await admin.payment.deleteMany({ where })
    await admin.paymentTransaction.deleteMany({ where })
    await admin.invoiceLine.deleteMany({ where: { invoice: where } }); await admin.invoice.deleteMany({ where })
    await admin.memberSubscription.deleteMany({ where }); await admin.offeringPrice.deleteMany({ where }); await admin.offering.deleteMany({ where })
    await admin.customerProfile.deleteMany({ where }); await admin.organization.deleteMany({ where: { id: { in: [orgA, orgB, orgC] } } })
    if (owner) await admin.user.deleteMany({ where: { id: owner } })
    expect(await admin.paymentTransaction.count({ where })).toBe(0)
    await app.$disconnect(); await platform.$disconnect(); await admin.$disconnect()
  }, 30000)

  it('requires explicit platform discovery for a system-wide read and keeps unscoped app reads empty', async () => {
    const ordinary = new MemberSubscriptionService(app)
    await expect(ordinary.queryDueManualSubscriptions({ asOf: boundary })).rejects.toMatchObject({ code: 'ORGANIZATION_REQUIRED' })
    await expect(ordinary.activateDueSettledPeriods({ asOf: boundary })).rejects.toMatchObject({ code: 'ORGANIZATION_REQUIRED' })
    expect(await app.memberSubscription.findMany({ where: { id: { in: Object.values(subscriptions) } } })).toEqual([])
    const discovery = new MemberSubscriptionService(app, platform)
    const result = await discovery.queryDueManualSubscriptions({ asOf: boundary, limit: 10000 })
    expect(result.map(sub => sub.id)).toEqual(expect.arrayContaining(Object.values(subscriptions)))
  })

  it('executes a scoped renewal using the app role, preserves the other studio and safely retries', async () => {
    const job = { id: `worker-role-${suffix}`, data: { organizationId: orgA, asOf: boundary.toISOString() } } as Job<MemberRenewalPayload>
    const result = await processMemberRenewalJob(job, platform, app)
    expect(result).toMatchObject({ scanned: 1, created: 1, errors: 0 })
    const future = await admin.memberSubscriptionPeriod.findFirstOrThrow({ where: { memberSubscriptionId: subscriptions[orgA]!, periodStart: boundary } })
    expect(future).toMatchObject({ status: 'PENDING', activatedAt: null })
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: future.invoiceId! } })).status).toBe('PENDING')
    expect(await admin.payment.count({ where: { invoiceId: future.invoiceId } })).toBe(0)
    expect(await admin.invoice.count({ where: { organizationId: orgB } })).toBe(1)
    const repeated = await processMemberRenewalJob(job, platform, app)
    expect(repeated.errors).toBe(0)
    expect(await admin.memberSubscriptionPeriod.count({ where: { memberSubscriptionId: subscriptions[orgA]!, periodStart: boundary } })).toBe(1)
  }, 30000)
  it('discovers a cancellation boundary even when nextBillingAt is null and closes it without a new charge', async () => {
    const subscriptionId = subscriptions[orgA]!
    await new MemberSubscriptionService(app).cancelSubscription({ organizationId: orgA, memberSubscriptionId: subscriptionId })
    await admin.memberSubscription.update({ where: { id: subscriptionId }, data: { status: 'CANCELING', cancelAtPeriodEnd: true, nextBillingAt: null } })
    const paymentsBefore = await admin.payment.count({ where: { organizationId: orgA } })
    const result = await processMemberRenewalJob({ id: `worker-cancel-${suffix}`, data: { organizationId: orgA, asOf: boundary.toISOString() } } as Job<MemberRenewalPayload>, platform, app)
    expect(result).toMatchObject({ scanned: 1, skippedCanceled: 1, errors: 0 })
    expect((await admin.memberSubscription.findUniqueOrThrow({ where: { id: subscriptionId } })).status).toBe('CANCELED')
    expect(await admin.payment.count({ where: { organizationId: orgA } })).toBe(paymentsBefore)
    expect((await admin.memberSubscription.findUniqueOrThrow({ where: { id: subscriptions[orgB]! } })).status).toBe('ACTIVE')
  }, 30000)

  it('honors the paid customer snapshot at its boundary after the offering is changed and deleted', async () => {
    const subId = subscriptions[orgC]!
    const subscription = await admin.memberSubscription.findUniqueOrThrow({ where: { id: subId } })
    owner = (await admin.user.create({ data: { name: 'Scheduled member', email: `${suffix}@member-worker.example.test` } })).id
    await admin.customerProfile.update({ where: { id: subscription.customerProfileId }, data: { userId: owner } })
    const entitlement = await admin.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: subId, organizationId: orgC } })
    const target = await admin.offering.create({ data: { organizationId: orgC, name: `Sealed worker plan ${suffix}`, type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 8, rolloverPolicy: 'EXPIRE' } })
    const price = await admin.offeringPrice.create({ data: { organizationId: orgC, offeringId: target.id, amount: 150000, currency: 'VND', effectiveFrom: new Date('2020-01-01') } })
    const changes = new CustomerPlanChangeService(app)
    const preview = await changes.options({ organizationId: orgC, userId: owner, entitlementId: entitlement.id })
    const quote = preview.options.find(option => option.priceId === price.id)!
    const change = await changes.schedule({ organizationId: orgC, userId: owner, entitlementId: entitlement.id, targetOfferingId: target.id, targetPriceId: price.id, acknowledgedAmount: '150000', currency: 'VND', effectiveWhen: 'PERIOD_END', quoteHash: quote.quoteHash!, businessOperationId: randomUUID() })
    await withTenantContext(orgC, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(change.invoiceId, { organizationId: orgC, amount: 150000, provider: 'SEPAY', externalTransactionId: `worker-plan:${change.invoiceId}`, receivedAt: new Date('2030-01-15T00:00:00Z') }), app)
    await admin.offering.update({ where: { id: target.id }, data: { deletedAt: new Date(), creditsPerPeriod: 99, intervalUnit: 'YEAR', intervalCount: 2 } })
    await admin.offeringPrice.update({ where: { id: price.id }, data: { amount: 999999 } })
    const result = await processMemberRenewalJob({ id: `worker-snapshot-${suffix}`, data: { organizationId: orgC, asOf: boundary.toISOString() } } as Job<MemberRenewalPayload>, platform, app)
    expect(result).toMatchObject({ scanned: 1, alreadyExists: 1, activated: 1, errors: 0 })
    const applied = await admin.memberSubscription.findUniqueOrThrow({ where: { id: subId } })
    expect(applied).toMatchObject({ offeringId: target.id, creditsPerPeriod: 8, intervalUnit: 'MONTH', intervalCount: 1, currentPeriodStart: boundary, currentPeriodEnd: new Date('2030-03-01T00:00:00Z') })
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).remainingCredits).toBe(8)
    expect(await admin.invoice.count({ where: { organizationId: orgC } })).toBe(2)
    expect(await admin.payment.count({ where: { organizationId: orgC } })).toBe(2)
    expect((await admin.memberPlanChange.findUniqueOrThrow({ where: { id: change.changeId } })).status).toBe('APPLIED')
  }, 30000)

})
