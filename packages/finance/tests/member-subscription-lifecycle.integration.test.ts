/**
 * packages/finance/tests/member-subscription-lifecycle.integration.test.ts
 *
 * Full integration tests for MemberSubscription lifecycle on real PostgreSQL database (R4A-1, R4A-4, R4A-9, R4A-10, R4A-15, R4A-16, R4A-17).
 */

import { describe, expect, beforeAll, afterAll } from 'vitest'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { isolatedMemberDatabase, memberTestClients, recordMemberPaymentFixture } from './helpers/isolated-member-db.ts'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { InvoiceRepository } from '../src/finance.repository.ts'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'

describe.skipIf(!isolatedMemberDatabase)('MemberSubscription Lifecycle Integration (R4A)', () => {
  const { it, track, drain } = drainedTest()
  const { admin, app } = memberTestClients()
  const service = trackedAsyncService(new MemberSubscriptionService(app), track)
  const settleWithPayment = trackedAsyncService({ run: async (input: Parameters<MemberSubscriptionService['settleSubscriptionPeriod']>[0]) => {
    await recordMemberPaymentFixture(admin, input.organizationId, input.invoiceId, input.settledAt)
    return service.settleSubscriptionPeriod(input)
  } }, track).run
  const orgId = `org_mem_lifecycle_${Date.now()}`
  let customerProfileId: string
  let offeringId: string
  let zeroOfferingId: string

  beforeAll(() => track((async () => {
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    // 1. Setup test Organization
    await admin.organization.create({
      data: {
        id: orgId,
        name: 'Member Lifecycle Test Studio',
        slug: `mem-lifecycle-${Date.now()}`,
      },
    })

    // 2. Setup Customer Profile
    const customer = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Member Lifecycle Tester',
        email: `member_lifecycle_${Date.now()}@stuvin.local`,
      },
    })
    customerProfileId = customer.id

    // 3. Setup Standard Paid Offering with Credit & Interval configuration
    const offering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Standard 10-Class Monthly Pack',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        intervalUnit: 'MONTH',
        intervalCount: 1,
        prices: {
          create: {
            organizationId: orgId,
            amount: 1500000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    offeringId = offering.id

    // 4. Setup Zero-Price Free Offering
    const zeroOffering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Free Trial 7-Day Pass',
        type: 'INTRO_OFFER',
        status: 'ACTIVE',
        entitlementType: 'TIME_ACCESS',
        intervalUnit: 'DAY',
        intervalCount: 7,
        prices: {
          create: {
            organizationId: orgId,
            amount: 0,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    zeroOfferingId = zeroOffering.id
  })()))

  afterAll(async () => {
    await drain()
    try {
    // Cleanup records in proper FK order
    await admin.outboxEvent.deleteMany({ where: { organizationId: orgId } })
    await admin.paymentTransaction.deleteMany({ where: { organizationId: orgId } })
    await admin.creditLedgerEntry.deleteMany({ where: { organizationId: orgId } })
    await admin.entitlement.deleteMany({ where: { organizationId: orgId } })
    await admin.invoiceLine.deleteMany({ where: { invoice: { organizationId: orgId } } })
    await admin.memberSubscriptionPeriod.deleteMany({ where: { organizationId: orgId } })
    await admin.payment.deleteMany({ where: { organizationId: orgId } })
    await admin.invoice.deleteMany({ where: { organizationId: orgId } })
    await admin.memberSubscription.deleteMany({ where: { organizationId: orgId } })
    await admin.offeringPrice.deleteMany({ where: { organizationId: orgId } })
    await admin.offering.deleteMany({ where: { organizationId: orgId } })
    await admin.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await admin.organization.deleteMany({ where: { id: orgId } })
    
  
    } finally { await app.$disconnect(); await admin.$disconnect() }
  })

  async function createMember(prefix: string) {
    const customer = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: `${prefix} Tester`,
        email: `${prefix.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(7)}@stuvin.local`,
      },
    })
    return customer.id
  }

  it('rejects an incomplete catalog instead of inferring 20 credits or unlimited access from its name', async () => {
    const offering = await admin.offering.create({ data: {
      organizationId: orgId, name: `20 unlimited tháng ${Date.now()}`, type: 'MEMBERSHIP', status: 'ACTIVE',
      intervalUnit: null, intervalCount: null, entitlementType: null, creditsPerPeriod: null,
      prices: { create: { organizationId: orgId, amount: 120000, currency: 'VND', effectiveFrom: new Date() } },
    } })
    await expect(service.createInitialSubscription({ organizationId: orgId, customerProfileId, offeringId: offering.id })).rejects.toMatchObject({ code: 'PLAN_CONFIGURATION_REQUIRED' })
    expect(await admin.memberSubscription.count({ where: { organizationId: orgId, offeringId: offering.id } })).toBe(0)
  })

  it('does not accept a paid invoice label or a caller operation key as proof of payment', async () => {
    const member = await createMember('NoPaymentProof')
    const created = await service.createInitialSubscription({ organizationId: orgId, customerProfileId: member, offeringId })
    await admin.invoice.update({ where: { id: created.invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
    await expect(service.settleSubscriptionPeriod({ organizationId: orgId, memberSubscriptionId: created.subscription.id, invoiceId: created.invoice.id, idempotencyKey: `unpaid:${created.invoice.id}` })).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED' })
    expect(await admin.payment.count({ where: { invoiceId: created.invoice.id } })).toBe(0)
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: created.entitlement.id } })).remainingCredits).toBe(0)
    expect((await admin.memberSubscription.findUniqueOrThrow({ where: { id: created.subscription.id } })).status).toBe('PENDING')
  })

  it('does not use the zero-price entry point to mark a paid-price invoice settled', async () => {
    const member = await createMember('NotFree')
    const created = await service.createInitialSubscription({ organizationId: orgId, customerProfileId: member, offeringId })
    await expect(service.activateZeroPriceSubscription({ organizationId: orgId, memberSubscriptionId: created.subscription.id, invoiceId: created.invoice.id })).rejects.toMatchObject({ code: 'ZERO_PRICE_REQUIRED' })
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: created.invoice.id } })).status).toBe('PENDING')
    expect(await admin.payment.count({ where: { invoiceId: created.invoice.id } })).toBe(0)
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: created.entitlement.id } })).remainingCredits).toBe(0)
  })

  it('activates a genuine zero-price contract once across replays with no synthetic Payment', async () => {
    const member = await createMember('FreeCredits')
    const free = await admin.offering.create({ data: { organizationId: orgId, name: `Free credits ${Date.now()}`, type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5, prices: { create: { organizationId: orgId, amount: 0, currency: 'VND', effectiveFrom: new Date() } } } })
    const created = await service.createInitialSubscription({ organizationId: orgId, customerProfileId: member, offeringId: free.id })
    expect(created.period).toMatchObject({ status: 'ACTIVE', activatedAt: expect.any(Date) })
    for (let retry = 0; retry < 3; retry++) await service.activateZeroPriceSubscription({ organizationId: orgId, memberSubscriptionId: created.subscription.id, invoiceId: created.invoice.id })
    expect(await admin.payment.count({ where: { invoiceId: created.invoice.id } })).toBe(0)
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: created.entitlement.id } })).remainingCredits).toBe(5)
    expect(await admin.creditLedgerEntry.count({ where: { entitlementId: created.entitlement.id, type: 'CREDIT_GRANTED' } })).toBe(1)
  })

  it('does not let boundary activation trust a SETTLED period and PAID label without money', async () => {
    const member = await createMember('BoundaryNoPayment')
    const created = await service.createInitialSubscription({ organizationId: orgId, customerProfileId: member, offeringId })
    const paidAt = new Date()
    await admin.invoice.update({ where: { id: created.invoice.id }, data: { status: 'PAID', paidAt } })
    await admin.memberSubscriptionPeriod.update({ where: { id: created.period.id }, data: { status: 'SETTLED', settledAt: paidAt } })
    await expect(service.activateSettledPeriod({ organizationId: orgId, periodId: created.period.id, asOf: paidAt })).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED' })
    expect((await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: created.period.id } })).activatedAt).toBeNull()
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: created.entitlement.id } })).remainingCredits).toBe(0)
  })

  it('refuses zero, partial and excess cash amounts at the actual payment repository', async () => {
    const member = await createMember('ExactBankAmount')
    const created = await service.createInitialSubscription({ organizationId: orgId, customerProfileId: member, offeringId })
    for (const amount of [0, 750000, 2000000]) {
      await expect(withTenantContext(orgId, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(created.invoice.id, {
        organizationId: orgId, provider: 'SEPAY', amount, externalTransactionId: `wrong-amount:${created.invoice.id}:${amount}`, receivedAt: new Date(),
      }), app)).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' })
    }
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: created.invoice.id } })).status).toBe('PENDING')
    expect(await admin.payment.count({ where: { invoiceId: created.invoice.id } })).toBe(0)
    expect((await admin.entitlement.findUniqueOrThrow({ where: { id: created.entitlement.id } })).remainingCredits).toBe(0)
  })

  it('cannot open an owned-studio contract for a customer from another studio', async () => {
    const otherOrg = `${orgId}_foreign`
    await admin.organization.create({ data: { id: otherOrg, slug: otherOrg, name: 'Foreign contract ownership verification' } })
    const other = await admin.customerProfile.create({ data: { organizationId: otherOrg, fullName: 'Foreign member' } })
    try {
      await expect(service.createInitialSubscription({ organizationId: orgId, customerProfileId: other.id, offeringId })).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' })
      expect(await admin.memberSubscription.count({ where: { customerProfileId: other.id } })).toBe(0)
    } finally {
      await admin.customerProfile.delete({ where: { id: other.id } })
      await admin.organization.delete({ where: { id: otherOrg } })
    }
  })

  it('creates initial subscription in PENDING status without prematurely activating entitlement (R4A-4, R4A-9)', async () => {
    const result = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId,
      offeringId,
      collectionMode: 'MANUAL_INVOICE',
      billingExecutionMode: 'MANUAL',
      billingProvider: 'SEPAY',
    })

    expect(result.subscription).toBeDefined()
    expect(result.subscription.status).toBe('PENDING')
    expect(result.subscription.commercialModel).toBe('DIRECT_MERCHANT')
    expect(result.subscription.intervalUnit).toBe('MONTH')
    expect(result.subscription.intervalCount).toBe(1)
    expect(result.subscription.entitlementType).toBe('CREDIT_BASED')
    expect(result.subscription.creditsPerPeriod).toBe(10)

    // Period checks
    expect(result.period).toBeDefined()
    expect(result.period.memberSubscriptionId).toBe(result.subscription.id)
    expect(result.period.status).toBe('PENDING')
    expect(result.period.activatedAt).toBeNull()

    // Invoice checks
    expect(result.invoice).toBeDefined()
    expect(result.invoice.status).toBe('PENDING')
    expect(result.invoice.sourceType).toBe('MEMBER_SUBSCRIPTION')
    expect(result.invoice.sourceId).toBe(result.subscription.id)
    expect(Number(result.invoice.amount)).toBe(1500000)

    // Entitlement checks: MUST NOT BE ACTIVE!
    expect(result.entitlement).toBeDefined()
    expect(result.entitlement.status).toBe('PENDING')
    expect(result.entitlement.remainingCredits).toBe(0) // 0 credits prior to settlement

    // Settle Subscription Period
    const settlement = await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: result.subscription.id,
      invoiceId: result.invoice.id,
      idempotencyKey: `settle_${result.subscription.id}`,
    })

    expect(settlement.subscription.status).toBe('ACTIVE')
    expect(settlement.invoice.status).toBe('PAID')
    expect(settlement.entitlement.status).toBe('ACTIVE')
    expect(settlement.entitlement.remainingCredits).toBe(10)

    // Verify CreditLedgerEntry
    const ledger = await admin.creditLedgerEntry.findFirst({
      where: {
        organizationId: orgId,
        entitlementId: settlement.entitlement.id,
      },
    })
    expect(ledger).toBeDefined()
    expect(ledger?.type).toBe('CREDIT_GRANTED')
    expect(ledger?.amount).toBe(10)
  })

  it('activates zero-price subscription immediately without fake Payment (R4A-10)', async () => {
    const result = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId,
      offeringId: zeroOfferingId,
      collectionMode: 'MANUAL_INVOICE',
      billingExecutionMode: 'MANUAL',
    })

    expect(result.subscription.status).toBe('ACTIVE')
    expect(result.invoice.status).toBe('PAID')
    expect(result.entitlement.status).toBe('ACTIVE')

    // Verify ZERO fake payments were created
    const payments = await admin.payment.findMany({
      where: { invoiceId: result.invoice.id },
    })
    expect(payments.length).toBe(0)
  })

  it('implements cancel at period end by default preserving access (R4A-16)', async () => {
    const memberId = await createMember('cancel')
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: memberId,
      offeringId,
    })
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_cancel_${initial.subscription.id}`,
    })

    const canceled = await service.cancelSubscription({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      expectedVersion: 2, // version incremented after settlement
      immediate: false,
    })

    expect(canceled.status).toBe('CANCELING')
    expect(canceled.cancelAtPeriodEnd).toBe(true)

    // Entitlement must remain ACTIVE until period end!
    const ent = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(ent?.status).toBe('ACTIVE')
  })

  it('implements pause and resume lifecycle (R4A-15)', async () => {
    const memberId = await createMember('pause')
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: memberId,
      offeringId,
    })
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_pause_${initial.subscription.id}`,
    })

    // Pause
    const paused = await service.pauseSubscription({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      expectedVersion: 2,
    })
    expect(paused.status).toBe('PAUSED')
    expect(paused.pausedAt).toBeDefined()

    const pausedEnt = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(pausedEnt?.status).toBe('PAUSED')

    // Resume
    const resumed = await service.resumeSubscription({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      expectedVersion: 3,
    })
    expect(resumed.status).toBe('ACTIVE')
    expect(resumed.pausedAt).toBeNull()

    const resumedEnt = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(resumedEnt?.status).toBe('ACTIVE')
  })

  it('implements resume after original period end: resets bounds and creates new period (R4A-10, R4A-22)', async () => {
    const memberId = await createMember('resume_post')
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: memberId,
      offeringId,
    })
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_post_end_${initial.subscription.id}`,
    })

    // Pause subscription
    await service.pauseSubscription({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      expectedVersion: 2,
    })

    // Simulate resume AFTER original period end (+40 days)
    const futureResumeDate = new Date(initial.period.periodEnd.getTime() + 10 * 86400000)
    const resumed = await service.resumeSubscription({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      expectedVersion: 3,
      resumedAt: futureResumeDate,
    })

    expect(resumed.status).toBe('ACTIVE')
    expect(resumed.currentPeriodStart.toISOString()).toBe(futureResumeDate.toISOString())
    expect(resumed.currentPeriodEnd > resumed.currentPeriodStart).toBe(true)

    // A second period was created for the new cycle
    const periods = await admin.memberSubscriptionPeriod.findMany({
      where: { memberSubscriptionId: initial.subscription.id },
      orderBy: { createdAt: 'asc' },
    })
    expect(periods.length).toBe(2)
  })

  it('implements dunning delinquency: ACTIVE -> PAST_DUE -> SUSPENDED (never PAUSED) and recovery (R4A-2, R4A-4, R4A-5)', async () => {
    const member = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Dunning Test Member',
        email: `dunning_${Date.now()}@stuvin.local`,
      },
    })

    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: member.id,
      offeringId,
    })
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_dunning_${initial.subscription.id}`,
    })

    // Attempt 1: failure -> status = PAST_DUE
    const fail1 = await service.recordPaymentFailure({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      reason: 'Insufficient funds 1',
    })
    expect(fail1.status).toBe('PAST_DUE')
    expect(fail1.failedCount).toBe(1)
    expect(fail1.isSuspended).toBe(false)

    // Attempt 2: failure -> status = PAST_DUE
    const fail2 = await service.recordPaymentFailure({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      reason: 'Insufficient funds 2',
    })
    expect(fail2.status).toBe('PAST_DUE')
    expect(fail2.failedCount).toBe(2)
    expect(fail2.isSuspended).toBe(false)

    // Attempt 3: threshold met -> status = SUSPENDED (NEVER PAUSED!)
    const fail3 = await service.recordPaymentFailure({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      reason: 'Insufficient funds 3',
    })
    expect(fail3.status).toBe('SUSPENDED')
    expect(fail3.failedCount).toBe(3)
    expect(fail3.isSuspended).toBe(true)

    // Entitlement access suspended
    const ent = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(ent?.status).toBe('PAUSED')

    // Payment recovery -> status = ACTIVE, failedCount = 0
    const recovered = await service.recordPaymentRecovery({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
    })
    expect(recovered.status).toBe('ACTIVE')
    expect(recovered.failedPaymentCount).toBe(0)

    const recoveredEnt = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(recoveredEnt?.status).toBe('ACTIVE')
  })

  it('proves deterministic expiration on fixed packages (R4A-11, R4A-23)', async () => {
    const memberId = await createMember('expire')
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: memberId,
      offeringId,
    })
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_expire_${initial.subscription.id}`,
    })

    const expired = await service.expireSubscription(orgId, initial.subscription.id)
    expect(expired.status).toBe('EXPIRED')

    // Terminal invariant: EXPIRED cannot be reactivated
    await expect(
      service.resumeSubscription({
        organizationId: orgId,
        memberSubscriptionId: initial.subscription.id,
        expectedVersion: expired.version,
      }),
    ).rejects.toThrow()
  })
})
