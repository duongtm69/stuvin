import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { CustomerPlanChangeService, MemberSubscriptionService, InvoiceRepository } from '../src/index.ts'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { isolatedMemberDatabase, memberTestClients, memberTestSchemaClient } from './helpers/isolated-member-db.ts'

describe.skipIf(!isolatedMemberDatabase)('Customer plan changes: real PostgreSQL app role and payment authority', () => {
  const { admin, app } = memberTestClients()
  const schemaOwner = isolatedMemberDatabase ? memberTestSchemaClient() : null
  const { it, drain, track } = drainedTest()
  const service = trackedAsyncService(new CustomerPlanChangeService(app), track)
  const lifecycle = trackedAsyncService(new MemberSubscriptionService(app), track)
  const suffix = randomUUID().replaceAll('-', ''), org = `customer_plan_${suffix}`, orgB = `customer_plan_b_${suffix}`
  const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), boundary = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  let owner = '', guardian = '', stranger = ''
  beforeAll(async () => track(asyncSetup()))
  async function asyncSetup() {
    await admin.$transaction(async tx => {
      for (const id of [org, orgB]) await tx.organization.create({ data: { id, slug: id, name: 'Customer plan verification' } })
      for (const name of ['owner', 'guardian', 'stranger']) {
        const user = await tx.user.create({ data: { name, email: `${name}_${suffix}@example.test` } })
        if (name === 'owner') owner = user.id
        if (name === 'guardian') guardian = user.id
        if (name === 'stranger') stranger = user.id
      }
    })
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
  }
  afterAll(async () => {
    await drain()
    const where = { organizationId: { in: [org, orgB] } }
    try {
      await admin.$transaction([
        admin.auditLogBusiness.deleteMany({ where }), admin.outboxEvent.deleteMany({ where }),
        admin.memberPlanChange.deleteMany({ where }), admin.creditLedgerEntry.deleteMany({ where }),
        admin.entitlement.deleteMany({ where }), admin.memberSubscriptionPeriod.deleteMany({ where }),
        admin.paymentTransaction.deleteMany({ where }), admin.refund.deleteMany({ where }), admin.payment.deleteMany({ where }),
        admin.invoiceLine.deleteMany({ where: { invoice: where } }), admin.invoice.deleteMany({ where }),
        admin.memberSubscription.deleteMany({ where }), admin.offeringPrice.deleteMany({ where }), admin.offering.deleteMany({ where }),
        admin.customerRelationship.deleteMany({ where }), admin.customerProfile.deleteMany({ where }),
        admin.organization.deleteMany({ where: { id: { in: [org, orgB] } } }),
        admin.user.deleteMany({ where: { id: { in: [owner, guardian, stranger] } } }),
      ])
    } finally {
      await Promise.allSettled([app.$disconnect(), admin.$disconnect(), schemaOwner?.$disconnect()])
    }
  })
  async function setup(targetAmount = 200000, rolloverPolicy: 'EXPIRE' | 'ROLLOVER_ALL' = 'EXPIRE') {
    // Commit the complete fixture before the app-role service reads it.
    const { customer, subscription, entitlement, invoice, target, targetPrice } = await admin.$transaction(async tx => {
      const customer = await tx.customerProfile.create({ data: { organizationId: org, userId: owner, fullName: 'Plan owner' } })
      const offering = await tx.offering.create({ data: { organizationId: org, name: randomUUID(), type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
      const price = await tx.offeringPrice.create({ data: { organizationId: org, offeringId: offering.id, amount: 100000, currency: 'VND', effectiveFrom: start } })
      const target = await tx.offering.create({ data: { organizationId: org, name: randomUUID(), type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 12, rolloverPolicy } })
      const targetPrice = await tx.offeringPrice.create({ data: { organizationId: org, offeringId: target.id, amount: targetAmount, currency: 'VND', effectiveFrom: start } })
      const subscription = await tx.memberSubscription.create({ data: { organizationId: org, customerProfileId: customer.id, offeringId: offering.id, canonicalPriceId: price.id, status: 'ACTIVE', currentPeriodStart: start, currentPeriodEnd: boundary, nextBillingAt: boundary, billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
      const invoice = await tx.invoice.create({ data: { organizationId: org, customerProfileId: customer.id, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id, sourceKey: `current:${subscription.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id, paymentCode: randomUUID(), description: 'Current period', amount: 100000, currency: 'VND', status: 'PAID', paidAt: start } })
      await tx.payment.create({ data: { organizationId: org, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: `current:${subscription.id}`, amount: 100000, receivedAt: start } })
      await tx.memberSubscriptionPeriod.create({ data: { organizationId: org, memberSubscriptionId: subscription.id, periodStart: start, periodEnd: boundary, invoiceId: invoice.id, status: 'ACTIVE', settledAt: start, activatedAt: start } })
      const entitlement = await tx.entitlement.create({ data: { organizationId: org, customerId: customer.id, offeringId: offering.id, memberSubscriptionId: subscription.id, invoiceId: invoice.id, status: 'ACTIVE', initialCredits: 5, remainingCredits: 5, validFrom: start, validUntil: boundary } })
      await tx.creditLedgerEntry.create({ data: { organizationId: org, customerId: customer.id, entitlementId: entitlement.id, type: 'CREDIT_GRANTED', amount: 5, balanceAfter: 5, sourceType: 'INVOICE_SETTLEMENT', sourceId: invoice.id, idempotencyKey: `current:${subscription.id}` } })
      return { customer, subscription, entitlement, invoice, target, targetPrice }
    })
    const preview = await service.options({ organizationId: org, userId: owner, entitlementId: entitlement.id })
    const input = { organizationId: org, userId: owner, entitlementId: entitlement.id, targetOfferingId: target.id, targetPriceId: targetPrice.id, acknowledgedAmount: String(targetAmount), currency: 'VND', effectiveWhen: 'PERIOD_END' as const, businessOperationId: randomUUID(), quoteHash: preview.options.find(option => option.priceId === targetPrice.id)!.quoteHash! }
    return { input, customer, subscription, entitlement, invoice, target, targetPrice }
  }
  const pay = (invoiceId: string, amount: number, receivedAt = new Date()) => track(withTenantContext(org,
    tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(invoiceId, { organizationId: org, amount, provider: 'MANUAL', externalTransactionId: `settle:${invoiceId}`, receivedAt }), app))

  it('persists one confirmed change and invoice under twenty retries without changing current access', async () => {
    const fixture = await setup()
    const settled = await Promise.allSettled(Array.from({ length: 20 }, () => service.schedule(fixture.input)))
    expect(settled.filter(result => result.status === 'rejected')).toEqual([])
    const results = settled.map(result => { if (result.status === 'rejected') throw result.reason; return result.value })
    expect(new Set(results.map(result => result.changeId)).size).toBe(1)
    expect(results.filter(result => !result.duplicate)).toHaveLength(1)
    const subscription = await admin.memberSubscription.findUniqueOrThrow({ where: { id: fixture.subscription.id } })
    expect(subscription).toMatchObject({ offeringId: fixture.subscription.offeringId, creditsPerPeriod: 5, pendingOfferingId: fixture.target.id })
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
    expect(await admin.invoice.count({ where: { sourceId: fixture.subscription.id } })).toBe(2)
    expect(await admin.payment.count({ where: { invoiceId: results[0]!.invoiceId } })).toBe(0)
    expect(await admin.outboxEvent.count({ where: { aggregateId: fixture.subscription.id } })).toBe(1)
  }, 30_000)

  for (const rollover of ['EXPIRE', 'ROLLOVER_ALL'] as const) {
    it(`early payment waits for boundary and applies the sealed ${rollover} terms once`, async () => {
      const fixture = await setup(200000, rollover)
      const result = await service.schedule(fixture.input)
      await pay(result.invoiceId!, 200000)
      const period = await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { invoiceId: result.invoiceId } })
      expect(period).toMatchObject({ status: 'SETTLED', activatedAt: null })
      expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
      // Later catalog edits do not rewrite the terms already accepted and paid.
      await admin.offering.update({ where: { id: fixture.target.id }, data: { creditsPerPeriod: 99 } })
      await admin.offeringPrice.update({ where: { id: fixture.targetPrice.id }, data: { amount: 999999 } })
      const applied = await lifecycle.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: boundary })
      expect(applied.outcome).toBe('ACTIVATED')
      expect(applied.entitlement?.remainingCredits).toBe(rollover === 'EXPIRE' ? 12 : 17)
      expect((await lifecycle.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: boundary })).outcome).toBe('ALREADY_ACTIVATED')
      expect((await admin.memberPlanChange.findUniqueOrThrow({ where: { id: result.changeId } })).status).toBe('APPLIED')
    })
  }

  it('late confirmed payment applies the new contract atomically in the payment transaction', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await pay(result.invoiceId!, 200000, new Date(boundary.getTime() + 1000))
    const subscription = await admin.memberSubscription.findUniqueOrThrow({ where: { id: fixture.subscription.id } })
    expect(subscription).toMatchObject({ offeringId: fixture.target.id, creditsPerPeriod: 12, pendingOfferingId: null })
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(12)
  })

  it('honors a paid future plan when renewal was canceled, without restoring auto-renewal', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await pay(result.invoiceId!, 200000)
    await admin.memberSubscription.update({ where: { id: fixture.subscription.id }, data: { status: 'CANCELING', cancelAtPeriodEnd: true } })
    await admin.entitlement.update({ where: { id: fixture.entitlement.id }, data: { autoRenew: false } })
    const period = await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { invoiceId: result.invoiceId } })
    const activated = await lifecycle.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: boundary })
    expect(activated.outcome).toBe('ACTIVATED')
    expect(activated.subscription).toMatchObject({ status: 'CANCELING', cancelAtPeriodEnd: true })
    expect(activated.entitlement).toMatchObject({ autoRenew: false, remainingCredits: 12 })
  })

  it('withdraws cancellation without subtracting a confirmed legacy Stripe refund twice', async () => {
    const fixture = await setup()
    const captureId = randomUUID(), refundId = randomUUID(), account = `acct_${suffix}`
    await admin.$transaction([
      admin.memberSubscription.update({ where: { id: fixture.subscription.id }, data: { status: 'CANCELING', cancelAtPeriodEnd: true } }),
      admin.entitlement.update({ where: { id: fixture.entitlement.id }, data: { autoRenew: false } }),
      admin.payment.create({ data: { id: captureId, organizationId: org, invoiceId: fixture.invoice.id,
        amount: 50000, provider: 'STRIPE', externalTransactionId: `${account}:pi:${captureId}`, receivedAt: new Date(),
        metadata: { stripeAccountId: account, providerPaymentIntentId: `pi_${captureId}` } } }),
      admin.refund.create({ data: { id: refundId, organizationId: org, paymentId: captureId, amount: 50000,
        currency: 'VND', provider: 'STRIPE', status: 'SUCCEEDED', providerRefundId: `re_${refundId}`, idempotencyKey: refundId,
        metadata: { stripeAccountId: account } } }),
      admin.payment.create({ data: { organizationId: org, invoiceId: fixture.invoice.id, amount: -50000, provider: 'STRIPE',
        externalTransactionId: `${account}:refund:re_${refundId}`, receivedAt: new Date(),
        metadata: { refundId, originalPaymentId: captureId, stripeAccountId: account, currency: 'VND' } } }),
    ])
    expect(await lifecycle.updateCustomerAutoRenewPreference({ organizationId: org, userId: owner,
      entitlementId: fixture.entitlement.id, autoRenew: true })).toMatchObject({ autoRenew: true, reconciliationInvoiceIds: [] })
    expect(await admin.memberSubscription.findUniqueOrThrow({ where: { id: fixture.subscription.id } }))
      .toMatchObject({ status: 'ACTIVE', cancelAtPeriodEnd: false })
    expect(await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } }))
      .toMatchObject({ autoRenew: true, remainingCredits: 5 })
    expect(await admin.payment.findUniqueOrThrow({ where: { id: captureId } })).toMatchObject({ status: 'COMPLETED' })
    expect((await admin.payment.findUniqueOrThrow({ where: { id: captureId } })).amount.toString()).toBe('50000')
    expect(await admin.refund.count({ where: { paymentId: captureId } })).toBe(1)
  })

  it('cancels an unpaid scheduled invoice before payment without creating money or granting access', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await lifecycle.cancelSubscription({ organizationId: org, memberSubscriptionId: fixture.subscription.id })
    expect(await pay(result.invoiceId, 200000)).toBeNull()
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } })).status).toBe('CANCELLED')
    expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
  })

  it('serializes ten payment-versus-cancellation races with one final financial outcome and no deadlock', async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const fixture = await setup(), result = await service.schedule(fixture.input)
      const [settlement] = await Promise.all([
        pay(result.invoiceId, 200000),
        lifecycle.cancelSubscription({ organizationId: org, memberSubscriptionId: fixture.subscription.id }),
      ])
      const invoice = await admin.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } })
      expect(invoice.status).toBe(settlement ? 'PAID' : 'CANCELLED')
      expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(settlement ? 1 : 0)
      expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
    }
  }, 30_000)

  it('zero-price targets still wait for the effective date and have no synthetic Payment', async () => {
    const fixture = await setup(0), result = await service.schedule(fixture.input)
    const period = await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { invoiceId: result.invoiceId } })
    expect(period).toMatchObject({ status: 'SETTLED', activatedAt: null })
    expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
    expect((await lifecycle.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: boundary })).outcome).toBe('ACTIVATED')
  })

  it('rejects a paid label without a matching Payment', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await admin.invoice.update({ where: { id: result.invoiceId! }, data: { status: 'PAID', paidAt: new Date() } })
    const period = await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { invoiceId: result.invoiceId } })
    await expect(lifecycle.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: boundary })).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED' })
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
  })

  it('rejects another user and a forged tenant before changing anything', async () => {
    const fixture = await setup()
    await expect(service.schedule({ ...fixture.input, userId: stranger })).rejects.toMatchObject({ code: 'UNAUTHORIZED_ACCESS' })
    await expect(service.schedule({ ...fixture.input, organizationId: orgB })).rejects.toMatchObject({ code: 'ENTITLEMENT_NOT_FOUND' })
    expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(0)
  })

  for (const condition of ['expired', 'future', 'active'] as const) {
    it(`checks the ${condition} guardian relationship at request time`, async () => {
      const fixture = await setup()
      const profile = await admin.customerProfile.create({ data: { organizationId: org, userId: guardian, fullName: 'Guardian verification' } })
      await admin.customerRelationship.create({ data: { organizationId: org, customerId: profile.id, relatedCustomerId: fixture.customer.id, relationshipType: 'GUARDIAN', effectiveDate: condition === 'future' ? boundary : start, endDate: condition === 'expired' ? new Date(Date.now() - 1000) : null } })
      const request = service.schedule({ ...fixture.input, userId: guardian })
      if (condition === 'active') expect((await request).status).toBe('SCHEDULED')
      else await expect(request).rejects.toMatchObject({ code: 'UNAUTHORIZED_ACCESS' })
    })
  }

  it('rejects a changed price, incomplete credit policy and immediate/provider flows without granting access', async () => {
    const fixture = await setup()
    await expect(service.schedule({ ...fixture.input, acknowledgedAmount: '1' })).rejects.toMatchObject({ code: 'PLAN_PRICE_CHANGED' })
    await expect(service.schedule({ ...fixture.input, effectiveWhen: 'IMMEDIATE' })).rejects.toMatchObject({ code: 'IMMEDIATE_PLAN_PREVIEW_REQUIRED' })
    await admin.offering.update({ where: { id: fixture.target.id }, data: { creditsPerPeriod: null } })
    await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'PLAN_CONFIGURATION_REQUIRED' })
    await admin.memberSubscription.update({ where: { id: fixture.subscription.id }, data: { billingExecutionMode: 'PROVIDER_MANAGED' } })
    await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'PROVIDER_PLAN_CHANGE_REQUIRED' })
    expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(0)
  })

  it('does not treat a per-session price as the full fee for a recurring period', async () => {
    const fixture = await setup()
    await admin.offeringPrice.update({ where: { id: fixture.targetPrice.id }, data: { pricingModel: 'PER_SESSION' } })
    const catalog = await service.options({ organizationId: org, userId: owner, entitlementId: fixture.entitlement.id })
    expect(catalog.options.some(option => option.priceId === fixture.targetPrice.id)).toBe(false)
    await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'TARGET_PRICE_NOT_FOUND' })
  })

  it('rejects changed credits and rollover terms even when the amount is unchanged', async () => {
    const fixture = await setup()
    await admin.offering.update({ where: { id: fixture.target.id }, data: { creditsPerPeriod: 8, rolloverPolicy: 'ROLLOVER_ALL' } })
    await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'PLAN_QUOTE_CHANGED' })
    expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(0)
    const preview = await service.options({ organizationId: org, userId: owner, entitlementId: fixture.entitlement.id })
    const quote = preview.options.find(option => option.priceId === fixture.targetPrice.id)!
    expect(quote).toMatchObject({ creditsPerPeriod: 8, rolloverPolicy: 'ROLLOVER_ALL' })
    const result = await service.schedule({ ...fixture.input, quoteHash: quote.quoteHash! })
    // Read-back uses the accepted snapshot, not mutable catalog terms.
    await admin.offering.update({ where: { id: fixture.target.id }, data: { creditsPerPeriod: 99 } })
    const refreshed = await service.options({ organizationId: org, userId: owner, entitlementId: fixture.entitlement.id })
    expect(refreshed.pending).toMatchObject({ id: result.changeId, terms: { creditsPerPeriod: 8, rolloverPolicy: 'ROLLOVER_ALL' }, invoice: { status: 'PENDING', amount: '200000', currency: 'VND' } })
  })

  it('binds an operation ID to its original request and permits only one scheduled change', async () => {
    const fixture = await setup()
    await service.schedule(fixture.input)
    await expect(service.schedule({ ...fixture.input, acknowledgedAmount: '123' })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
    await expect(service.schedule({ ...fixture.input, businessOperationId: randomUUID() })).rejects.toMatchObject({ code: 'PLAN_CHANGE_CONFLICT' })
  })

  it('reports a canceled invoice on replay and refresh without promising a new scheduled upgrade', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await admin.invoice.update({ where: { id: result.invoiceId }, data: { status: 'CANCELLED' } })
    expect((await service.schedule(fixture.input)).status).toBe('CANCELED')
    const refreshed = await service.options({ organizationId: org, userId: owner, entitlementId: fixture.entitlement.id })
    expect(refreshed.pending).toMatchObject({ id: result.changeId, status: 'CANCELED' })
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
  })

  it('uses RLS and composite foreign keys to reject cross-studio records', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    const hidden = await withTenantContext(orgB, tx => tx.memberPlanChange.findMany({ where: { id: result.changeId } }), app)
    expect(hidden).toEqual([])
    await expect(admin.memberPlanChange.update({ where: { id: result.changeId }, data: { organizationId: orgB } })).rejects.toMatchObject({ code: 'P2003' })
    const otherCustomer = await admin.customerProfile.create({ data: { organizationId: orgB, fullName: 'Foreign invoice owner' } })
    const otherInvoice = await admin.invoice.create({ data: { organizationId: orgB, customerProfileId: otherCustomer.id, sourceType: 'MANUAL', sourceId: randomUUID(), sourceKey: randomUUID(), pricingSourceType: 'MANUAL', pricingSourceId: randomUUID(), amount: 200000, currency: 'VND', description: 'Foreign invoice', paymentCode: randomUUID() } })
    await expect(admin.memberPlanChange.update({ where: { id: result.changeId }, data: { invoiceId: otherInvoice.id } })).rejects.toMatchObject({ code: 'P2003' })
  })

  it('allows one scheduled request when twenty distinct operations compete for the same membership', async () => {
    const fixture = await setup()
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => service.schedule({ ...fixture.input, businessOperationId: randomUUID() })))
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(1)
    expect(await admin.invoice.count({ where: { sourceId: fixture.subscription.id } })).toBe(2)
  }, 30_000)

  it('preserves paid future periods and schedules after their boundary', async () => {
    const fixture = await setup()
    const futureEnd = new Date(Date.UTC(boundary.getUTCFullYear(), boundary.getUTCMonth() + 1, 1))
    const futureInvoice = await admin.invoice.create({ data: { organizationId: org, customerProfileId: fixture.customer.id, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: fixture.subscription.id, sourceKey: `prepaid:${fixture.subscription.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: fixture.invoice.pricingSourceId, paymentCode: randomUUID(), description: 'Paid future period', amount: 100000, currency: 'VND', status: 'PAID', paidAt: now } })
    await admin.payment.create({ data: { organizationId: org, invoiceId: futureInvoice.id, provider: 'MANUAL', externalTransactionId: `prepaid:${fixture.subscription.id}`, amount: 100000, receivedAt: now } })
    const period = await admin.memberSubscriptionPeriod.create({ data: { organizationId: org, memberSubscriptionId: fixture.subscription.id, periodStart: boundary, periodEnd: futureEnd, invoiceId: futureInvoice.id, status: 'SETTLED', settledAt: now } })
    await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'PLAN_QUOTE_CHANGED' })
    const preview = await service.options({ organizationId: org, userId: owner, entitlementId: fixture.entitlement.id })
    expect(preview.effectiveAt).toEqual(futureEnd)
    fixture.input.quoteHash = preview.options.find(option => option.priceId === fixture.targetPrice.id)!.quoteHash!
    const result = await service.schedule(fixture.input)
    expect(result.effectiveAt).toEqual(futureEnd)
    expect(await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })).toEqual(period)
    expect(await admin.invoice.findUnique({ where: { id: futureInvoice.id } })).toEqual(futureInvoice)
  })

  for (const status of ['PAUSED', 'PAST_DUE', 'CANCELED', 'EXPIRED'] as const) {
    it(`does not schedule a change on a ${status} contract`, async () => {
      const fixture = await setup()
      await admin.memberSubscription.update({ where: { id: fixture.subscription.id }, data: { status } })
      await expect(service.schedule(fixture.input)).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_CHANGEABLE' })
      expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(0)
    })
  }

  async function outboxFailure(subscriptionId: string, eventType: string, action: () => Promise<void>) {
    const trigger = `plan_failure_${randomUUID().replaceAll('-', '')}`
    await schemaOwner!.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."aggregateId" = '${subscriptionId}' AND NEW."eventType" = '${eventType}' THEN RAISE EXCEPTION 'isolated plan outbox failure'; END IF; RETURN NEW; END $$`)
    await schemaOwner!.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
    try { await action() }
    finally { await schemaOwner!.$executeRawUnsafe(`DROP TRIGGER ${trigger} ON outbox_events`); await schemaOwner!.$executeRawUnsafe(`DROP FUNCTION ${trigger}()`) }
  }

  it('rolls back the request, invoice and projections when the scheduled outbox cannot commit', async () => {
    const fixture = await setup()
    await outboxFailure(fixture.subscription.id, 'billing.member_plan_change_scheduled', async () => {
      await expect(service.schedule(fixture.input)).rejects.toThrow('isolated plan outbox failure')
      expect(await admin.memberPlanChange.count({ where: { memberSubscriptionId: fixture.subscription.id } })).toBe(0)
      expect(await admin.invoice.count({ where: { sourceId: fixture.subscription.id } })).toBe(1)
      expect((await admin.memberSubscription.findUniqueOrThrow({ where: { id: fixture.subscription.id } })).pendingOfferingId).toBeNull()
      expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).scheduledOfferingId).toBeNull()
    })
    expect((await service.schedule(fixture.input)).status).toBe('SCHEDULED')
  })

  it('rolls back financial settlement and credits when the applied outbox cannot commit', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    await outboxFailure(fixture.subscription.id, 'billing.member_plan_change_applied', async () => {
      await expect(pay(result.invoiceId!, 200000, new Date(boundary.getTime() + 1000))).rejects.toThrow('isolated plan outbox failure')
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } })).status).toBe('PENDING')
      expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
      expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
      expect((await admin.memberPlanChange.findUniqueOrThrow({ where: { id: result.changeId } })).status).toBe('SCHEDULED')
    })
    await pay(result.invoiceId!, 200000, new Date(boundary.getTime() + 1000))
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(12)
  })

  it('does not swallow a PAYMENT_CONFIRMED outbox failure and report rolled-back payment as success', async () => {
    const fixture = await setup(), result = await service.schedule(fixture.input)
    const trigger = `payment_outbox_failure_${randomUUID().replaceAll('-', '')}`
    await schemaOwner!.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."eventType" = 'PAYMENT_CONFIRMED' AND NEW.payload->>'invoiceId' = '${result.invoiceId}' THEN RAISE EXCEPTION 'isolated payment outbox failure'; END IF; RETURN NEW; END $$`)
    await schemaOwner!.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
    try {
      await expect(pay(result.invoiceId, 200000, new Date(boundary.getTime() + 1000))).rejects.toThrow('isolated payment outbox failure')
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } })).status).toBe('PENDING')
      expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(0)
      expect((await admin.entitlement.findUniqueOrThrow({ where: { id: fixture.entitlement.id } })).remainingCredits).toBe(5)
      expect((await admin.memberPlanChange.findUniqueOrThrow({ where: { id: result.changeId } })).status).toBe('SCHEDULED')
    } finally {
      await schemaOwner!.$executeRawUnsafe(`DROP TRIGGER ${trigger} ON outbox_events`)
      await schemaOwner!.$executeRawUnsafe(`DROP FUNCTION ${trigger}()`)
    }
    await pay(result.invoiceId, 200000, new Date(boundary.getTime() + 1000))
    expect(await admin.payment.count({ where: { invoiceId: result.invoiceId } })).toBe(1)
  })
})
