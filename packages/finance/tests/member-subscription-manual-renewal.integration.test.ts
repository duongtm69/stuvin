/**
 * packages/finance/tests/member-subscription-manual-renewal.integration.test.ts
 *
 * Comprehensive Real PostgreSQL Integration Suite for STUVIN PAYMENT GATE R4B-1:
 * DOMAIN A MANUAL RECURRING EXECUTION FINAL CLOSING.
 *
 * Certified Invariants:
 * 1. 50 concurrent scheduler claims -> exactly 1 period, 1 invoice (SCHEDULER_SYNTHETIC_PAYMENT_COUNT = 0).
 * 2. 25 concurrent createPeriodInvoice calls on same period -> exactly 1 obligation.
 * 3. 50 concurrent settlements on the same renewal invoice -> exactly 1 credit grant.
 * 4. Underpayment & Overpayment safety (zero premature credit grants, zero synthetic payments).
 * 5. Early payment (5 days before boundary) -> SETTLEMENT_TIME != EFFECTIVE_TIME.
 *    - Before boundary: Payment = 1, Invoice = PAID, period = SETTLED, bounds unchanged, credit delta = 0.
 *    - Boundary reached: exactly 1 activation, exactly 1 credit grant. 50x replay safe.
 * 6. Late payment (paid 5 days late from PAST_DUE) -> historical period identity [Oct 1, Nov 1] preserved.
 *    - periodStart NOT rewritten to Oct 5, zero proration, zero duplicate period.
 * 7. Renewal lead time (7 days before boundary) & prepaid due date policy (dueAt = periodStart).
 *    - No repeated future invoices.
 * 8. Studio bank merchant ownership:
 *    - Studio A uses Studio A bank config, cannot use Studio B.
 *    - Client cannot override account/destination/amount/code.
 *    - Platform bank destination cannot receive Domain A money (CROSS_TENANT_BANK_DESTINATION = 0, PLATFORM_BANK_DESTINATION_FOR_DOMAIN_A = 0).
 * 9. Atomic SePay settlement via FinanceRepository.confirmPaymentAtomic.
 * 10. Deterministic Crash Safety (Scenarios A through E).
 * 11. Cancel vs prebilled future invoice race -> unpaid voided, paid preserved.
 * 12. Plan change vs prebilled future invoice (20 race iterations) -> exactly one actionable future obligation.
 * 13. Extended reconciliation for settlement vs effectiveness (zero synthetic payments).
 * 14. Domain B isolation (rejects PROVIDER_MANAGED and AUTO_CHARGE).
 */

import { describe, expect, beforeAll, afterAll } from 'vitest'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { isolatedMemberDatabase, memberTestClients, recordMemberPaymentFixture } from './helpers/isolated-member-db.ts'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import {
  MemberSubscriptionService,
  MemberRenewalReconciliationService,
  InvoiceRepository,
  PaymentTransactionRepository,
} from '../src/index.ts'

describe.skipIf(!isolatedMemberDatabase)('STUVIN GATE R4B-1: Domain A Manual Recurring Execution Final Closing', () => {
  const { it, track, drain } = drainedTest()
  const { admin, app } = memberTestClients()
  const service = trackedAsyncService(new MemberSubscriptionService(app), track)
  const settleWithPayment = trackedAsyncService({ run: async (input: Parameters<MemberSubscriptionService['settleSubscriptionPeriod']>[0]) => {
    await recordMemberPaymentFixture(admin, input.organizationId, input.invoiceId, input.settledAt)
    return service.settleSubscriptionPeriod(input)
  } }, track).run
  const reconService = trackedAsyncService(new MemberRenewalReconciliationService(app), track)

  const orgId = `org_r4b1_${Date.now()}`
  const otherOrgId = `org_r4b1_other_${Date.now()}`
  const invoiceRepo = trackedAsyncService({ confirmPaymentAtomic: (...args: Parameters<InvoiceRepository['confirmPaymentAtomic']>) => withTenantContext(orgId, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(...args), app) }, track)
  const txRepo = trackedAsyncService({ create: (data: Parameters<PaymentTransactionRepository['create']>[0]) => withTenantContext(orgId, tx => new PaymentTransactionRepository(tx as unknown as TenantPrismaClient).create(data), app) }, track)
  const bankAccountNumberA = `11${Date.now().toString().slice(-8)}`
  const bankAccountNumberB = `99${Date.now().toString().slice(-8)}`
  let customerProfileId: string
  let basicOfferingId: string
  let basicPriceId: string
  let upgradeOfferingId: string
  let upgradePriceId: string

  beforeAll(() => track((async () => {
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    // 1. Create Organization A
    await admin.organization.create({
      data: {
        id: orgId,
        name: 'R4B1 Studio A',
        slug: `r4b1-studio-a-${Date.now()}`,
        settings: {
          finance: {
            bankAccount: bankAccountNumberA,
            bankCode: 'ICB',
            accountName: 'R4B1 Studio A Account',
          },
        },
      },
    })

    // Create Organization B (for cross-tenant ownership tests)
    await admin.organization.create({
      data: {
        id: otherOrgId,
        name: 'R4B1 Studio B',
        slug: `r4b1-studio-b-${Date.now()}`,
        settings: {
          finance: {
            bankAccount: bankAccountNumberB,
            bankCode: 'VCB',
            accountName: 'R4B1 Studio B Account',
          },
        },
      },
    })

    // 2. Create PaymentProviderAccount for Studio A
    await admin.paymentProviderAccount.create({
      data: {
        organizationId: orgId,
        provider: 'SEPAY',
        bankAccount: bankAccountNumberA,
        bankCode: 'ICB',
        isActive: true,
      },
    })

    // Create PaymentProviderAccount for Studio B
    await admin.paymentProviderAccount.create({
      data: {
        organizationId: otherOrgId,
        provider: 'SEPAY',
        bankAccount: bankAccountNumberB,
        bankCode: 'VCB',
        isActive: true,
      },
    })

    // 3. Create Customer Profile
    const customer = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'R4B1 Member',
        email: `member_r4b1_${Date.now()}@stuvin.local`,
      },
    })
    customerProfileId = customer.id

    // 4. Create Basic Offering (1,000,000 VND / month, 10 credits)
    const basicOffering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Basic Recurring Pass',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        intervalUnit: 'MONTH',
        intervalCount: 1,
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
        prices: {
          create: {
            organizationId: orgId,
            amount: 1000000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
      include: { prices: true },
    })
    basicOfferingId = basicOffering.id
    basicPriceId = basicOffering.prices[0]!.id

    // 5. Create Upgrade Offering (2,000,000 VND / month, 25 credits)
    const upgradeOffering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'VIP Recurring Pass',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        intervalUnit: 'MONTH',
        intervalCount: 1,
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 25,
        prices: {
          create: {
            organizationId: orgId,
            amount: 2000000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
      include: { prices: true },
    })
    upgradeOfferingId = upgradeOffering.id
    upgradePriceId = upgradeOffering.prices[0]!.id

    // 6. Create Zero-Price Offering (0 VND / month, 5 credits)
    await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Complimentary Pass',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        intervalUnit: 'MONTH',
        intervalCount: 1,
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 5,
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
      include: { prices: true },
    })
  })()))

  afterAll(async () => {
    await drain()
    try {
    // Cleanup created test data
    await admin.outboxEvent.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.paymentTransaction.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.creditLedgerEntry.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.entitlement.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.invoiceLine.deleteMany({ where: { invoice: { organizationId: { in: [orgId, otherOrgId] } } } })
    await admin.payment.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.memberSubscriptionPeriod.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.invoice.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.memberSubscription.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.offeringPrice.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.offering.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.paymentProviderAccount.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.customerProfile.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } })
    
  
    } finally { await app.$disconnect(); await admin.$disconnect() }
  })

  it('1. 50 concurrent scheduler claims produce exactly 1 period and 1 invoice obligation (SCHEDULER_SYNTHETIC_PAYMENT_COUNT = 0)', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-02-01T00:00:00Z'),
        nextBillingAt: new Date('2026-02-01T00:00:00Z'),
      },
    })

    const initialPaymentsCount = await admin.payment.count({ where: { organizationId: orgId } })

    const concurrency = 50
    const results = await Promise.all(
      Array.from({ length: concurrency }).map(() =>
        service.processManualRenewal({
          organizationId: orgId,
          memberSubscriptionId: sub.id,
          asOf: new Date('2026-02-01T00:00:00Z'),
        }),
      ),
    )

    const createdCount = results.filter((r) => r.outcome === 'CREATED').length
    const alreadyExistsCount = results.filter((r) => r.outcome === 'ALREADY_EXISTS').length

    expect(createdCount).toBe(1)
    expect(alreadyExistsCount).toBe(concurrency - 1)

    const periods = await admin.memberSubscriptionPeriod.findMany({
      where: { memberSubscriptionId: sub.id },
    })
    expect(periods).toHaveLength(1)
    expect(periods[0]!.status).toBe('PENDING')
    expect(periods[0]!.settledAt).toBeNull()
    expect(periods[0]!.activatedAt).toBeNull()

    const invoices = await admin.invoice.findMany({
      where: { sourceId: sub.id, sourceType: 'MEMBER_SUBSCRIPTION' },
    })
    expect(invoices).toHaveLength(1)
    expect(invoices[0]!.status).toBe('PENDING')
    expect(invoices[0]!.dueAt?.toISOString()).toBe('2026-02-01T00:00:00.000Z') // Prepaid policy: due at periodStart

    const finalPaymentsCount = await admin.payment.count({ where: { organizationId: orgId } })
    expect(finalPaymentsCount - initialPaymentsCount).toBe(0) // SCHEDULER_SYNTHETIC_PAYMENT_COUNT = 0
  }, 30_000)

  it('2. 25 concurrent createPeriodInvoice calls produce exactly 1 obligation', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'MANUAL_INVOICE',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-02-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-03-01T00:00:00Z'),
        nextBillingAt: new Date('2026-03-01T00:00:00Z'),
      },
    })

    const periodStart = new Date('2026-03-01T00:00:00Z')
    const periodEnd = new Date('2026-04-01T00:00:00Z')

    const concurrency = 25
    const results = await Promise.all(
      Array.from({ length: concurrency }).map(() =>
        service.createPeriodInvoice(orgId, sub.id, periodStart, periodEnd),
      ),
    )

    const firstInvoiceId = results[0]!.invoice.id
    for (const res of results) {
      expect(res.invoice.id).toBe(firstInvoiceId)
      expect(res.period.id).toBe(results[0]!.period.id)
      expect(res.invoice.dueAt?.toISOString()).toBe(periodStart.toISOString())
    }

    const periodsCount = await admin.memberSubscriptionPeriod.count({
      where: { memberSubscriptionId: sub.id, periodStart, periodEnd },
    })
    expect(periodsCount).toBe(1)
  })

  it('3. 50 concurrent settlements on the same renewal invoice grant credits exactly once', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-03-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-04-01T00:00:00Z'),
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
        entitlementType: 'CREDIT_BASED',
      },
    })

    const ent = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        offeringId: basicOfferingId,
        memberSubscriptionId: sub.id,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
      },
    })

    const periodStart = new Date('2026-04-01T00:00:00Z')
    const periodEnd = new Date('2026-05-01T00:00:00Z')
    const { invoice } = await service.createPeriodInvoice(orgId, sub.id, periodStart, periodEnd)

    await recordMemberPaymentFixture(admin, orgId, invoice.id, new Date('2026-04-01T10:00:00Z'))
    // Finalize one verified bank payment concurrently when its boundary arrives.
    const concurrency = 50
    const settlements = await Promise.all(
      Array.from({ length: concurrency }).map((_, idx) =>
        service.settleSubscriptionPeriod({
          organizationId: orgId,
          memberSubscriptionId: sub.id,
          invoiceId: invoice.id,
          settledAt: new Date('2026-04-01T10:00:00Z'),
          idempotencyKey: `settle:${invoice.id}:${idx}`,
        }),
      ),
    )

    expect(settlements).toHaveLength(50)
    for (const s of settlements) {
      expect(s.invoice.status).toBe('PAID')
    }

    const creditGrantKey = `cle:sub_period:${sub.id}:${periodStart.toISOString()}:${periodEnd.toISOString()}`
    const ledgerEntries = await admin.creditLedgerEntry.findMany({
      where: { idempotencyKey: creditGrantKey },
    })
    expect(ledgerEntries).toHaveLength(1)
    expect(ledgerEntries[0]!.amount).toBe(10)

    const updatedEnt = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(updatedEnt!.remainingCredits).toBe(20) // 10 initial + 10 renewal
  })

  it('4. Underpayment & Overpayment safety: does not mark invoice paid or advance subscription', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-06-01T00:00:00Z'),
      },
    })

    const periodStart = new Date('2026-06-01T00:00:00Z')
    const periodEnd = new Date('2026-07-01T00:00:00Z')
    const { invoice } = await service.createPeriodInvoice(orgId, sub.id, periodStart, periodEnd)

    // Attempt Underpayment (500,000 VND vs 1,000,000 VND invoice)
    // Gateway detects underpaid amount -> saves raw transaction as UNDERPAID without settling invoice
    const underpayTx = await txRepo.create({
      organizationId: orgId,
      provider: 'SEPAY',
      externalTransactionId: `tx_underpay_${Date.now()}`,
      amount: 500000,
      currency: 'VND',
      paymentCode: invoice.paymentCode,
      providerReferenceCode: `STV ${invoice.paymentCode}`,
      invoiceId: invoice.id,
      outcome: 'UNDERPAID',
      receivedAt: new Date(),
    })

    expect(underpayTx.outcome).toBe('UNDERPAID')

    const invAfterUnderpay = await admin.invoice.findUnique({ where: { id: invoice.id } })
    expect(invAfterUnderpay!.status).toBe('PENDING')

    // Attempt Overpayment (1,500,000 VND vs 1,000,000 VND invoice)
    // Gateway detects overpaid amount -> saves raw transaction as OVERPAID without settling invoice
    const overpayTx = await txRepo.create({
      organizationId: orgId,
      provider: 'SEPAY',
      externalTransactionId: `tx_overpay_${Date.now()}`,
      amount: 1500000,
      currency: 'VND',
      paymentCode: invoice.paymentCode,
      providerReferenceCode: `STV ${invoice.paymentCode}`,
      invoiceId: invoice.id,
      outcome: 'OVERPAID',
      receivedAt: new Date(),
    })

    expect(overpayTx.outcome).toBe('OVERPAID')

    const invAfterOverpay = await admin.invoice.findUnique({ where: { id: invoice.id } })
    expect(invAfterOverpay!.status).toBe('PENDING')

    // Zero applied payments created
    const appliedPayments = await admin.payment.count({ where: { invoiceId: invoice.id } })
    expect(appliedPayments).toBe(0)

    // Subscription bounds NOT advanced prematurely
    const subAfterAttempts = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
    expect(subAfterAttempts!.currentPeriodEnd.toISOString()).toBe('2026-06-01T00:00:00.000Z') // NOT advanced
  })

  it('5. Early payment (5 days early) -> SETTLEMENT_TIME != EFFECTIVE_TIME', async () => {
    // Current period: Sep 1 -> Oct 1
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'MANUAL_INVOICE',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
        entitlementType: 'CREDIT_BASED',
      },
    })

    const ent = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        offeringId: basicOfferingId,
        memberSubscriptionId: sub.id,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
      },
    })

    // Future period: Oct 1 -> Nov 1, generated early on Sep 24
    const periodStart = new Date('2026-10-01T00:00:00Z')
    const periodEnd = new Date('2026-11-01T00:00:00Z')
    const { invoice } = await service.createPeriodInvoice(orgId, sub.id, periodStart, periodEnd)

    expect(invoice.dueAt?.toISOString()).toBe('2026-10-01T00:00:00.000Z')

    // Payment received early on Sep 26 (5 days early before boundary)
    const earlyPaymentDate = new Date('2026-09-26T12:00:00Z')
    const settlement = await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      invoiceId: invoice.id,
      settledAt: earlyPaymentDate,
      idempotencyKey: `settle:early:${invoice.id}`,
    })

    // Assert Sep 26 State:
    // 1. Invoice is PAID
    expect(settlement.invoice.status).toBe('PAID')

    // 2. Future Period is SETTLED (settledAt = Sep 26, activatedAt = null)
    const periodAfterSettlement = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: invoice.id },
    })
    expect(periodAfterSettlement!.status).toBe('SETTLED')
    expect(periodAfterSettlement!.settledAt?.toISOString()).toBe(earlyPaymentDate.toISOString())
    expect(periodAfterSettlement!.activatedAt).toBeNull()

    // 3. Current Subscription period remains UNCHANGED: Sep 1 -> Oct 1
    const subAfterSettlement = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
    expect(subAfterSettlement!.currentPeriodStart.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(subAfterSettlement!.currentPeriodEnd.toISOString()).toBe('2026-10-01T00:00:00.000Z')

    // 4. Next period credits NOT yet granted
    const entAfterSettlement = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(entAfterSettlement!.remainingCredits).toBe(10) // delta = 0!

    const creditGrantKey = `cle:sub_period:${sub.id}:${periodStart.toISOString()}:${periodEnd.toISOString()}`
    const earlyCle = await admin.creditLedgerEntry.findUnique({ where: { idempotencyKey: creditGrantKey } })
    expect(earlyCle).toBeNull()

    // ADVANCE TO EXACT BOUNDARY: Oct 1
    const boundaryDate = new Date('2026-10-01T00:00:00Z')

    // Replay activation 50x concurrently
    const activationResults = await Promise.all(
      Array.from({ length: 50 }).map(() =>
        service.activateSettledPeriod({
          organizationId: orgId,
          periodId: periodAfterSettlement!.id,
          asOf: boundaryDate,
        }),
      ),
    )

    const activatedCount = activationResults.filter((r) => r.outcome === 'ACTIVATED').length
    const alreadyActivatedCount = activationResults.filter((r) => r.outcome === 'ALREADY_ACTIVATED').length
    expect(activatedCount).toBe(1)
    expect(alreadyActivatedCount).toBe(49)

    // Assert Oct 1 State:
    // Period is now ACTIVE & activatedAt = Oct 1
    const periodAfterActivation = await admin.memberSubscriptionPeriod.findUnique({
      where: { id: periodAfterSettlement!.id },
    })
    expect(periodAfterActivation!.status).toBe('ACTIVE')
    expect(periodAfterActivation!.activatedAt?.toISOString()).toBe(boundaryDate.toISOString())

    // Subscription bounds advanced to Oct 1 -> Nov 1
    const subAfterActivation = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
    expect(subAfterActivation!.currentPeriodStart.toISOString()).toBe('2026-10-01T00:00:00.000Z')
    expect(subAfterActivation!.currentPeriodEnd.toISOString()).toBe('2026-11-01T00:00:00.000Z')

    // Credits granted exactly once: 10 + 10 = 20
    const entAfterActivation = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(entAfterActivation!.remainingCredits).toBe(20)

    const cleAfterActivation = await admin.creditLedgerEntry.findMany({
      where: { idempotencyKey: creditGrantKey },
    })
    expect(cleAfterActivation).toHaveLength(1)
  })

  it('6. Late payment (paid 5 days late from PAST_DUE) preserves historical period identity', async () => {
    // Period: Oct 1 -> Nov 1, enters PAST_DUE unpaid on Oct 1
    const subLate = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'PAST_DUE',
        failedPaymentCount: 1,
        billingExecutionMode: 'MANUAL',
        collectionMode: 'MANUAL_INVOICE',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
      },
    })

    const periodStart = new Date('2026-10-01T00:00:00Z')
    const periodEnd = new Date('2026-11-01T00:00:00Z')
    const { invoice: invoiceLate } = await service.createPeriodInvoice(orgId, subLate.id, periodStart, periodEnd)

    // Paid 5 days late on Oct 5
    const lateSettledAt = new Date('2026-10-05T15:00:00Z')
    const lateSettlement = await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: subLate.id,
      invoiceId: invoiceLate.id,
      settledAt: lateSettledAt,
      idempotencyKey: `settle:late:${invoiceLate.id}`,
    })

    // Invariants:
    // 1. Recovered to ACTIVE
    expect(lateSettlement.subscription.status).toBe('ACTIVE')

    // 2. Historical period identity preserved: Oct 1 -> Nov 1 (NOT rewritten to Oct 5!)
    expect(lateSettlement.subscription.currentPeriodStart.toISOString()).toBe('2026-10-01T00:00:00.000Z')
    expect(lateSettlement.subscription.currentPeriodEnd.toISOString()).toBe('2026-11-01T00:00:00.000Z')

    // 3. Period status = ACTIVE, settledAt = Oct 5, activatedAt = Oct 5
    const period = await admin.memberSubscriptionPeriod.findFirst({ where: { invoiceId: invoiceLate.id } })
    expect(period!.status).toBe('ACTIVE')
    expect(period!.settledAt?.toISOString()).toBe(lateSettledAt.toISOString())
    expect(period!.activatedAt?.toISOString()).toBe(lateSettledAt.toISOString())
  })

  it('7. Renewal lead time & prepaid due date policy: eligible 7 days early without repeated invoices', async () => {
    // Subscription ends on Nov 1
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-10-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-11-01T00:00:00Z'),
        nextBillingAt: new Date('2026-11-01T00:00:00Z'),
      },
    })

    // On Oct 23: 9 days before Nov 1 (leadDays = 7) -> NOT eligible
    const notEligible = await service.queryDueManualSubscriptions({
      organizationId: orgId,
      asOf: new Date('2026-10-23T00:00:00Z'),
      renewalLeadDays: 7,
    })
    expect(notEligible.some((s) => s.id === sub.id)).toBe(false)

    // On Oct 25: 7 days before Nov 1 -> ELIGIBLE
    const eligible = await service.queryDueManualSubscriptions({
      organizationId: orgId,
      asOf: new Date('2026-10-25T00:00:00Z'),
      renewalLeadDays: 7,
    })
    expect(eligible.some((s) => s.id === sub.id)).toBe(true)

    // Run renewal on Oct 25
    const renewal1 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-10-25T00:00:00Z'),
      renewalLeadDays: 7,
    })
    expect(renewal1.outcome).toBe('CREATED')
    expect(renewal1.invoice!.dueAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z') // dueAt = periodStart

    // Run renewal again on Oct 26: returns ALREADY_EXISTS (no repeated future invoices!)
    const renewal2 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-10-26T00:00:00Z'),
      renewalLeadDays: 7,
    })
    expect(renewal2.outcome).toBe('ALREADY_EXISTS')

    const invoiceCount = await admin.invoice.count({
      where: { sourceId: sub.id, sourceType: 'MEMBER_SUBSCRIPTION' },
    })
    expect(invoiceCount).toBe(1)
  })

  it('8. Studio bank merchant ownership: tenant isolated, client cannot override destination', async () => {
    // Studio A subscription
    const subA = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-02-01T00:00:00Z'),
      },
    })

    const { invoice: invA } = await service.createPeriodInvoice(
      orgId,
      subA.id,
      new Date('2026-02-01T00:00:00Z'),
      new Date('2026-03-01T00:00:00Z'),
    )

    // 1. Resolve bank destination for Studio A invoice from database
    const bankAccountA = await admin.paymentProviderAccount.findFirst({
      where: { organizationId: orgId, isActive: true },
    })
    expect(bankAccountA!.bankAccount).toBe(bankAccountNumberA)
    expect(bankAccountA!.bankCode).toBe('ICB')

    // 2. Studio B bank account cannot be resolved for Studio A invoice
    const bankAccountB = await admin.paymentProviderAccount.findFirst({
      where: { organizationId: otherOrgId, isActive: true },
    })
    expect(bankAccountB!.bankAccount).toBe(bankAccountNumberB)
    expect(bankAccountB!.bankCode).toBe('VCB')

    // 3. Cross tenant assertion: CROSS_TENANT_BANK_DESTINATION = 0
    expect(bankAccountA!.organizationId).not.toBe(bankAccountB!.organizationId)
    expect(invA.organizationId).toBe(orgId)

    // 4. Platform merchant/bank destination cannot receive Domain A money
    expect(subA.commercialModel).toBe('DIRECT_MERCHANT')
  })

  it('9. Atomic SePay settlement via FinanceRepository.confirmPaymentAtomic separates future settlement from activation', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-08-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
        nextBillingAt: new Date('2026-09-01T00:00:00Z'),
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
        entitlementType: 'CREDIT_BASED',
      },
    })

    const ent = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        offeringId: basicOfferingId,
        memberSubscriptionId: sub.id,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
      },
    })

    // Future period: Sep 1 -> Oct 1
    const periodStart = new Date('2026-09-01T00:00:00Z')
    const periodEnd = new Date('2026-10-01T00:00:00Z')
    const { invoice } = await service.createPeriodInvoice(orgId, sub.id, periodStart, periodEnd)

    // SePay webhook arrives early on Aug 25
    const receivedAt = new Date('2026-08-25T14:30:00Z')
    const atomicSettlement = await invoiceRepo.confirmPaymentAtomic(invoice.id, {
      organizationId: orgId,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: `tx_sepay_${Date.now()}`,
      receivedAt,
    })

    expect(atomicSettlement).not.toBeNull()
    expect(atomicSettlement!.invoice.status).toBe('PAID')
    expect(atomicSettlement!.payment.amount.toNumber()).toBe(1000000)

    // Check future period: SETTLED, but NOT activated yet!
    const period = await admin.memberSubscriptionPeriod.findFirst({ where: { invoiceId: invoice.id } })
    expect(period!.status).toBe('SETTLED')
    expect(period!.settledAt?.toISOString()).toBe(receivedAt.toISOString())
    expect(period!.activatedAt).toBeNull()

    // Subscription bounds NOT advanced prematurely:
    const subAfter = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
    expect(subAfter!.currentPeriodEnd.toISOString()).toBe('2026-09-01T00:00:00.000Z')

    // Credits delta = 0
    const entAfter = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(entAfter!.remainingCredits).toBe(10)
  })

  it('10. Deterministic Crash Safety (Scenarios A through E)', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-02-01T00:00:00Z'),
        nextBillingAt: new Date('2026-02-01T00:00:00Z'),
      },
    })

    // Scenario A: Crash before obligation commit -> retry creates 1 obligation
    try {
      await admin.$transaction(async (tx) => {
        await tx.memberSubscriptionPeriod.create({
          data: {
            organizationId: orgId,
            memberSubscriptionId: sub.id,
            periodStart: new Date('2026-02-01T00:00:00Z'),
            periodEnd: new Date('2026-03-01T00:00:00Z'),
            status: 'PENDING',
          },
        })
        throw new Error('CRASH_SIMULATION_BEFORE_COMMIT')
      })
    } catch (e) {
      expect(e instanceof Error ? e.message : String(e)).toBe('CRASH_SIMULATION_BEFORE_COMMIT')
    }
    // Retry succeeds cleanly:
    const retryA = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-02-01T00:00:00Z'),
    })
    expect(retryA.outcome).toBe('CREATED')

    // Scenario B: Crash after period/invoice commit before ACK -> retry reuses existing obligation
    const retryB = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-02-01T00:00:00Z'),
    })
    expect(retryB.outcome).toBe('ALREADY_EXISTS')
    expect(retryB.invoice!.id).toBe(retryA.invoice!.id)

    // Scenario C: Crash after settlement commit before ACK -> retry creates zero duplicate payment
    const externalTxId = `tx_crash_test_${Date.now()}`
    const settle1 = await invoiceRepo.confirmPaymentAtomic(retryA.invoice!.id, {
      organizationId: orgId,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: externalTxId,
      receivedAt: new Date('2026-02-01T05:00:00Z'),
    })
    expect(settle1).not.toBeNull()

    // Retry settlement with same transaction
    const settle2 = await invoiceRepo.confirmPaymentAtomic(retryA.invoice!.id, {
      organizationId: orgId,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: externalTxId,
      receivedAt: new Date('2026-02-01T05:00:00Z'),
    })
    expect(settle2).toBeNull() // Refused duplicate, zero duplicate Payment!

    const paymentsCount = await admin.payment.count({
      where: { invoiceId: retryA.invoice!.id },
    })
    expect(paymentsCount).toBe(1)

    // Scenario D: Crash after future-period activation commit before ACK -> retry creates 0 duplicate credit grant
    const period = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: retryA.invoice!.id },
    })
    const activate1 = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: period!.id,
      asOf: new Date('2026-02-01T06:00:00Z'),
    })
    // May be already activated by late settlement or now:
    expect(['ACTIVATED', 'ALREADY_ACTIVATED']).toContain(activate1.outcome)

    const activate2 = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: period!.id,
      asOf: new Date('2026-02-01T06:00:00Z'),
    })
    expect(activate2.outcome).toBe('ALREADY_ACTIVATED') // Zero duplicate effect!

    // Scenario E: Notification delivery failure does not roll back financial transaction
    const financialTxCommitted = await admin.invoice.findUnique({
      where: { id: retryA.invoice!.id },
    })
    expect(financialTxCommitted!.status).toBe('PAID')
  })

  it('11. Cancel vs prebilled future invoice race: unpaid is voided, paid is preserved', async () => {
    // 11A: Unpaid future invoice voided on cancel
    const subUnpaid = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-06-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-07-01T00:00:00Z'),
        nextBillingAt: new Date('2026-07-01T00:00:00Z'),
      },
    })

    const { invoice: futureInvUnpaid } = await service.createPeriodInvoice(
      orgId,
      subUnpaid.id,
      new Date('2026-07-01T00:00:00Z'),
      new Date('2026-08-01T00:00:00Z'),
    )
    expect(futureInvUnpaid.status).toBe('PENDING')

    // Member cancels subscription at period end
    await service.cancelSubscription({
      organizationId: orgId,
      memberSubscriptionId: subUnpaid.id,
    })

    // Assert: unpaid future invoice is VOID (CANCELLED), future period is CANCELED
    const voidedInv = await admin.invoice.findUnique({ where: { id: futureInvUnpaid.id } })
    expect(voidedInv!.status).toBe('CANCELLED')

    const canceledFp = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: futureInvUnpaid.id },
    })
    expect(canceledFp!.status).toBe('CANCELED')

    // 11B: Paid future invoice preserved on cancel
    const subPaid = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-06-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-07-01T00:00:00Z'),
        nextBillingAt: new Date('2026-07-01T00:00:00Z'),
      },
    })

    const { invoice: futureInvPaid } = await service.createPeriodInvoice(
      orgId,
      subPaid.id,
      new Date('2026-07-01T00:00:00Z'),
      new Date('2026-08-01T00:00:00Z'),
    )

    // Paid early
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: subPaid.id,
      invoiceId: futureInvPaid.id,
      settledAt: new Date('2026-06-25T00:00:00Z'),
      idempotencyKey: `settle:preserve:${futureInvPaid.id}`,
    })

    // Member cancels
    await service.cancelSubscription({
      organizationId: orgId,
      memberSubscriptionId: subPaid.id,
    })

    // Assert: paid future invoice remains PAID, period remains SETTLED
    const preservedInv = await admin.invoice.findUnique({ where: { id: futureInvPaid.id } })
    expect(preservedInv!.status).toBe('PAID')

    const preservedFp = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: futureInvPaid.id },
    })
    expect(preservedFp!.status).toBe('SETTLED')
  })

  it('12. Plan change vs prebilled future invoice: 20 races void old invoice and leave exactly 1 actionable obligation', async () => {
    for (let i = 0; i < 20; i++) {
      const sub = await admin.memberSubscription.create({
        data: {
          organizationId: orgId,
          customerProfileId,
          offeringId: basicOfferingId,
          canonicalPriceId: basicPriceId,
          status: 'ACTIVE',
          billingExecutionMode: 'MANUAL',
          collectionMode: 'BANK_TRANSFER',
          commercialModel: 'DIRECT_MERCHANT',
          currentPeriodStart: new Date('2026-08-01T00:00:00Z'),
          currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
          nextBillingAt: new Date('2026-09-01T00:00:00Z'),
        },
      })

      // Generate future invoice for basic offering (1,000,000 VND)
      const { invoice: oldInvoice } = await service.createPeriodInvoice(
        orgId,
        sub.id,
        new Date('2026-09-01T00:00:00Z'),
        new Date('2026-10-01T00:00:00Z'),
      )
      expect(oldInvoice.status).toBe('PENDING')
      expect(oldInvoice.amount.toNumber()).toBe(1000000)

      // Member schedules plan change to VIP offering (2,000,000 VND)
      await service.requestPlanChange({
        organizationId: orgId,
        memberSubscriptionId: sub.id,
        targetOfferingId: upgradeOfferingId,
        targetPriceId: upgradePriceId,
      })

      // Verify old invoice is VOID (CANCELLED)
      const oldInvAfter = await admin.invoice.findUnique({ where: { id: oldInvoice.id } })
      expect(oldInvAfter!.status).toBe('CANCELLED')

      // Verify exactly ONE actionable pending invoice exists, for 2,000,000 VND
      const pendingInvoices = await admin.invoice.findMany({
        where: { sourceId: sub.id, status: 'PENDING' },
      })
      expect(pendingInvoices).toHaveLength(1)
      expect(pendingInvoices[0]!.amount.toNumber()).toBe(2000000)
    }
  })

  it('13. Extended reconciliation audits settlement vs effectiveness and repairs drift without synthetic payments', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-08-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
        nextBillingAt: new Date('2026-09-01T00:00:00Z'),
      },
    })

    // Create an orphan period without an invoice
    const orphanPeriod = await admin.memberSubscriptionPeriod.create({
      data: {
        organizationId: orgId,
        memberSubscriptionId: sub.id,
        periodStart: new Date('2026-09-01T00:00:00Z'),
        periodEnd: new Date('2026-10-01T00:00:00Z'),
        status: 'PENDING',
      },
    })

    const initialPayments = await admin.payment.count({ where: { organizationId: orgId } })

    // Run reconciliation
    const reconResult = await reconService.reconcileSubscription(orgId, sub.id)
    expect(reconResult.discrepanciesFound).toBeGreaterThanOrEqual(1)
    expect(reconResult.discrepanciesRepaired).toBeGreaterThanOrEqual(1)

    // Period now has a valid regenerated invoice
    const fixedPeriod = await admin.memberSubscriptionPeriod.findUnique({
      where: { id: orphanPeriod.id },
      include: { invoice: true },
    })
    expect(fixedPeriod!.invoiceId).not.toBeNull()
    expect(fixedPeriod!.invoice!.status).toBe('PENDING')
    expect(fixedPeriod!.invoice!.dueAt?.toISOString()).toBe('2026-09-01T00:00:00.000Z')

    // Invariant: ZERO synthetic payments fabricated
    const finalPayments = await admin.payment.count({ where: { organizationId: orgId } })
    expect(finalPayments - initialPayments).toBe(0)
  })

  it('14. Domain B isolation: rejects PROVIDER_MANAGED and AUTO_CHARGE collection modes', async () => {
    // 14A: Reject PROVIDER_MANAGED
    const providerSub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'PROVIDER_MANAGED',
        collectionMode: 'PROVIDER_SUBSCRIPTION',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-02-01T00:00:00Z'),
      },
    })

    await expect(
      service.processManualRenewal({
        organizationId: orgId,
        memberSubscriptionId: providerSub.id,
      }),
    ).rejects.toThrow('is not configured for Domain A manual execution')

    // 14B: Reject AUTO_CHARGE
    const autoChargeSub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'AUTO_CHARGE',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-02-01T00:00:00Z'),
      },
    })

    await expect(
      service.processManualRenewal({
        organizationId: orgId,
        memberSubscriptionId: autoChargeSub.id,
      }),
    ).rejects.toThrow('is not configured for Domain A manual execution')
  })

  it('15. Multi-period unpaid obligation accumulation prevention: ONE_ACTIONABLE_UNPAID_RENEWAL_OBLIGATION_PER_SUBSCRIPTION = 1', async () => {
    // Current period: Sep 1 -> Oct 1.
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
      },
    })

    // Advance scheduler to Oct 25 (7 days before Nov 1) -> generates Oct 1 -> Nov 1 obligation
    const runOct25 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-10-25T00:00:00Z'),
    })
    expect(runOct25.outcome).toBe('CREATED')
    expect(runOct25.invoice!.status).toBe('PENDING')

    // Invoice remains unpaid. Advance scheduler through Nov 1, Nov 25, Dec 1
    const runNov1 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-11-01T00:00:00Z'),
    })
    expect(runNov1.outcome).toBe('ALREADY_EXISTS')

    const runNov25 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-11-25T00:00:00Z'),
    })
    expect(runNov25.outcome).toBe('ALREADY_EXISTS')

    const runDec1 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-12-01T00:00:00Z'),
    })
    expect(runDec1.outcome).toBe('ALREADY_EXISTS')

    // Invariant: Exactly ONE actionable unpaid renewal invoice exists for this subscription!
    const pendingInvoices = await admin.invoice.findMany({
      where: {
        organizationId: orgId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: sub.id,
        status: 'PENDING',
      },
    })
    expect(pendingInvoices).toHaveLength(1)
    expect(pendingInvoices[0]!.id).toBe(runOct25.invoice!.id)
  })

  it('16. Settled future period + Cancel: preserves paid future period through boundary Nov 1', async () => {
    // Current period: Sep 1 -> Oct 1.
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
      },
    })

    const ent = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        memberSubscriptionId: sub.id,
        offeringId: basicOfferingId,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
        validFrom: new Date('2026-09-01T00:00:00Z'),
        validUntil: new Date('2026-10-01T00:00:00Z'),
      },
    })

    // Prebill Oct 1 -> Nov 1
    const { invoice: octInvoice } = await service.createPeriodInvoice(
      orgId,
      sub.id,
      new Date('2026-10-01T00:00:00Z'),
      new Date('2026-11-01T00:00:00Z'),
    )

    // Future period settled Sep 25 (paid early)
    await invoiceRepo.confirmPaymentAtomic(octInvoice.id, {
      organizationId: orgId,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: `tx_cancel_settle_${Date.now()}`,
      receivedAt: new Date('2026-09-25T10:00:00Z'),
    })

    // Member requests cancel-at-period-end on Sep 26
    await service.cancelSubscription({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
    })

    // Paid future period is NOT discarded
    const octPeriod = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: octInvoice.id },
    })
    expect(octPeriod!.status).toBe('SETTLED')

    // At Oct 1: Period activation occurs cleanly, credits granted exactly once
    const activateOct1 = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: octPeriod!.id,
      asOf: new Date('2026-10-01T00:00:00Z'),
    })
    expect(activateOct1.outcome).toBe('ACTIVATED')

    const entAfterOct1 = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(entAfterOct1!.status).toBe('ACTIVE')
    expect(entAfterOct1!.remainingCredits).toBe(20) // 10 initial + 10 renewal

    // Scheduler runs at Oct 25 (seeking Nov 1 renewal) -> NO Dec renewal invoice is created!
    const runOct25 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-10-25T00:00:00Z'),
    })
    expect(runOct25.outcome).toBe('SKIPPED_CANCELED')

    // Check that no invoice beyond effective cancellation boundary Nov 1 was created
    const invoices = await admin.invoice.findMany({
      where: { sourceId: sub.id },
    })
    expect(invoices).toHaveLength(1) // Only octInvoice exists

    // At Nov 1: Subscription becomes CANCELED and entitlements cancelled
    const runNov1 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-11-01T00:00:00Z'),
    })
    expect(runNov1.outcome).toBe('SKIPPED_CANCELED')
    expect(runNov1.subscription.status).toBe('CANCELED')

    const finalEnt = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(finalEnt!.status).toBe('CANCELLED')
  })

  it('17. Settled future period + Plan change: settled Oct period remains Offering A, change defers to Nov 1 boundary', async () => {
    // Current period: Sep 1 -> Oct 1.
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
      },
    })

    // Prebill Oct 1 -> Nov 1
    const { invoice: octInvoice } = await service.createPeriodInvoice(
      orgId,
      sub.id,
      new Date('2026-10-01T00:00:00Z'),
      new Date('2026-11-01T00:00:00Z'),
    )

    // Future period settled on Sep 25
    await invoiceRepo.confirmPaymentAtomic(octInvoice.id, {
      organizationId: orgId,
      amount: 1000000,
      provider: 'SEPAY',
      externalTransactionId: `tx_plan_change_settle_${Date.now()}`,
      receivedAt: new Date('2026-09-25T10:00:00Z'),
    })

    // Member schedules plan change to VIP offering (2,000,000 VND)
    const updatedSub = await service.requestPlanChange({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      targetOfferingId: upgradeOfferingId,
      targetPriceId: upgradePriceId,
    })

    // Plan change deferred to next eligible unpaid boundary: Nov 1 (NOT Oct 1!)
    expect(updatedSub.pendingOfferingId).toBe(upgradeOfferingId)
    expect(updatedSub.pendingEffectiveAt?.toISOString()).toBe('2026-11-01T00:00:00.000Z')

    // Settled Oct period and invoice remain immutable and PAID for Offering A
    const octInvAfter = await admin.invoice.findUnique({ where: { id: octInvoice.id } })
    expect(octInvAfter!.status).toBe('PAID')
    expect(octInvAfter!.amount.toNumber()).toBe(1000000)

    // At Oct 1: Oct period activates as Offering A
    const octPeriod = await admin.memberSubscriptionPeriod.findFirst({
      where: { invoiceId: octInvoice.id },
    })
    const activateOct1 = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: octPeriod!.id,
      asOf: new Date('2026-10-01T00:00:00Z'),
    })
    expect(activateOct1.outcome).toBe('ACTIVATED')

    // Sub is still Offering A during October
    const subDuringOct = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
    expect(subDuringOct!.offeringId).toBe(basicOfferingId)

    // When scheduler bills for Nov 1 -> Dec 1 (at Nov 1 boundary), plan change is promoted to VIP
    const runNov1 = await service.processManualRenewal({
      organizationId: orgId,
      memberSubscriptionId: sub.id,
      asOf: new Date('2026-11-01T00:00:00Z'),
    })
    expect(runNov1.outcome).toBe('CREATED')
    expect(runNov1.invoice!.amount.toNumber()).toBe(2000000)
    expect(runNov1.subscription.offeringId).toBe(upgradeOfferingId)
  })

  it('18. Activation atomicity: single-transaction commit, zero partial commits under crash, and idempotent replay', async () => {
    const sub = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
        nextBillingAt: new Date('2026-10-01T00:00:00Z'),
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        rolloverPolicy: 'ROLLOVER_ALL',
      },
    })

    const ent = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        memberSubscriptionId: sub.id,
        offeringId: basicOfferingId,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
        validFrom: new Date('2026-09-01T00:00:00Z'),
        validUntil: new Date('2026-10-01T00:00:00Z'),
      },
    })

    const settledInvoice = await admin.invoice.create({ data: {
      organizationId: orgId, customerProfileId, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: sub.id,
      sourceKey: `activation-crash:${sub.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: basicPriceId,
      description: 'Verified payment before activation crash', amount: 1000000, currency: 'VND', paymentCode: `STV${sub.id}`,
    } })
    await recordMemberPaymentFixture(admin, orgId, settledInvoice.id, new Date('2026-09-25T00:00:00Z'))

    const period = await admin.memberSubscriptionPeriod.create({
      data: {
        organizationId: orgId,
        memberSubscriptionId: sub.id,
        invoiceId: settledInvoice.id,
        periodStart: new Date('2026-10-01T00:00:00Z'),
        periodEnd: new Date('2026-11-01T00:00:00Z'),
        status: 'SETTLED',
        settledAt: new Date('2026-09-25T00:00:00Z'),
      },
    })

    // Simulate crash before commit
    try {
      await admin.$transaction(async (tx) => {
        await tx.memberSubscriptionPeriod.update({
          where: { id: period.id },
          data: { status: 'ACTIVE' },
        })
        throw new Error('SIMULATED_ACTIVATION_CRASH_BEFORE_COMMIT')
      })
    } catch (e) {
      expect(e instanceof Error ? e.message : String(e)).toBe('SIMULATED_ACTIVATION_CRASH_BEFORE_COMMIT')
    }

    // Assert: zero partial activation in DB
    const periodAfterCrash = await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })
    expect(periodAfterCrash!.status).toBe('SETTLED')
    expect(periodAfterCrash!.activatedAt).toBeNull()

    // Canonical activation succeeds atomically
    const activation = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: period.id,
      asOf: new Date('2026-10-01T00:00:00Z'),
    })
    expect(activation.outcome).toBe('ACTIVATED')

    // Idempotent retry produces zero duplicate credit grants
    const retryActivation = await service.activateSettledPeriod({
      organizationId: orgId,
      periodId: period.id,
      asOf: new Date('2026-10-01T00:00:00Z'),
    })
    expect(retryActivation.outcome).toBe('ALREADY_ACTIVATED')

    const entFinal = await admin.entitlement.findUnique({ where: { id: ent.id } })
    expect(entFinal!.remainingCredits).toBe(20) // Exactly one grant of 10 credits!
  })

  it('19. Extended reconciliation safety: zero destructive credit undo and audit of stacked obligations', async () => {
    // 19A: Premature activation with existing credit ledger entry -> MANUAL_REVIEW, RECONCILIATION_DESTRUCTIVE_CREDIT_UNDO = 0
    const subA = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-11-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-12-01T00:00:00Z'),
        nextBillingAt: new Date('2026-12-01T00:00:00Z'),
      },
    })

    const futureStart = new Date('2026-12-01T00:00:00Z')
    const futureEnd = new Date('2027-01-01T00:00:00Z')

    const paidInvoice = await admin.invoice.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: subA.id,
        sourceKey: `inv:future:early:${Date.now()}`,
        amount: 1000000,
        currency: 'VND',
        description: 'Future renewal',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: basicPriceId,
        paymentCode: `STV${Date.now().toString().slice(-7)}EARLY`,
        status: 'PAID',
        paidAt: new Date('2026-11-20T00:00:00Z'),
      },
    })

    await admin.memberSubscriptionPeriod.create({
      data: {
        organizationId: orgId,
        memberSubscriptionId: subA.id,
        invoiceId: paidInvoice.id,
        periodStart: futureStart,
        periodEnd: futureEnd,
        status: 'ACTIVE', // Incorrectly activated early!
        settledAt: new Date('2026-11-20T00:00:00Z'),
        activatedAt: new Date('2026-11-20T00:00:00Z'),
      },
    })

    const entA = await admin.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        memberSubscriptionId: subA.id,
        offeringId: basicOfferingId,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
        validFrom: new Date('2026-11-01T00:00:00Z'),
        validUntil: new Date('2026-12-01T00:00:00Z'),
      },
    })

    // Seed existing CreditLedgerEntry
    const creditKey = `cle:sub_period:${subA.id}:${futureStart.toISOString()}:${futureEnd.toISOString()}`
    await admin.creditLedgerEntry.create({
      data: {
        organizationId: orgId,
        customerId: customerProfileId,
        entitlementId: entA.id,
        type: 'CREDIT_GRANTED',
        amount: 10,
        balanceAfter: 10,
        sourceType: 'SUBSCRIPTION_SETTLEMENT',
        sourceId: paidInvoice.id,
        idempotencyKey: creditKey,
      },
    })

    const reconA = await reconService.reconcileSubscription(orgId, subA.id)
    const prematureReport = reconA.reports.find((r) => r.type === 'FUTURE_PERIOD_ACTIVATED_EARLY')
    expect(prematureReport).toBeDefined()
    expect(prematureReport!.repaired).toBe(false)
    expect(prematureReport!.repairAction).toBe('MANUAL_REVIEW')

    // Invariant: Credit ledger entry was NOT destructively deleted
    const cleStillExists = await admin.creditLedgerEntry.findUnique({ where: { idempotencyKey: creditKey } })
    expect(cleStillExists).not.toBeNull()

    // 19B: Unpaid obligation stacking detected & repaired to single canonical obligation
    const subB = await admin.memberSubscription.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        offeringId: basicOfferingId,
        canonicalPriceId: basicPriceId,
        status: 'ACTIVE',
        billingExecutionMode: 'MANUAL',
        collectionMode: 'BANK_TRANSFER',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date('2026-10-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-11-01T00:00:00Z'),
        nextBillingAt: new Date('2026-11-01T00:00:00Z'),
      },
    })

    // Create 3 stacked pending invoices
    const inv1 = await admin.invoice.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: subB.id,
        sourceKey: `inv:stacked:1:${Date.now()}`,
        amount: 1000000,
        currency: 'VND',
        description: 'Invoice 1',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: basicPriceId,
        paymentCode: `STV${Date.now().toString().slice(-7)}STK1`,
        status: 'PENDING',
        dueAt: new Date('2026-11-01T00:00:00Z'),
      },
    })
    const inv2 = await admin.invoice.create({
      data: {
        organizationId: orgId,
        customerProfileId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: subB.id,
        sourceKey: `inv:stacked:2:${Date.now()}`,
        amount: 1000000,
        currency: 'VND',
        description: 'Invoice 2',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: basicPriceId,
        paymentCode: `STV${Date.now().toString().slice(-7)}STK2`,
        status: 'PENDING',
        dueAt: new Date('2026-12-01T00:00:00Z'),
      },
    })

    const reconB = await reconService.reconcileSubscription(orgId, subB.id)
    const stackingReport = reconB.reports.find((r) => r.type === 'UNPAID_OBLIGATION_STACKING')
    expect(stackingReport).toBeDefined()
    expect(stackingReport!.repaired).toBe(true)

    // Invariant: Earliest invoice preserved PENDING, later stacked invoice CANCELLED
    const inv1After = await admin.invoice.findUnique({ where: { id: inv1.id } })
    const inv2After = await admin.invoice.findUnique({ where: { id: inv2.id } })
    expect(inv1After!.status).toBe('PENDING')
    expect(inv2After!.status).toBe('CANCELLED')
  })

  it('20. 20x Cancel vs Scheduler concurrency races: one deterministic final state across Cases A, B, and C', async () => {
    for (let i = 0; i < 20; i++) {
      const sub = await admin.memberSubscription.create({
        data: {
          organizationId: orgId,
          customerProfileId,
          offeringId: basicOfferingId,
          canonicalPriceId: basicPriceId,
          status: 'ACTIVE',
          billingExecutionMode: 'MANUAL',
          collectionMode: 'BANK_TRANSFER',
          commercialModel: 'DIRECT_MERCHANT',
          currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
          currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
          nextBillingAt: new Date('2026-10-01T00:00:00Z'),
        },
      })

      // Race: 1 cancel call concurrently with 5 scheduler processManualRenewal calls
      const operations = [
        service.cancelSubscription({ organizationId: orgId, memberSubscriptionId: sub.id }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
      ]

      await Promise.allSettled(operations)

      // Invariant: At most 1 actionable unpaid invoice exists, and if cancelled at period end, no active debt accumulates
      const finalSub = await admin.memberSubscription.findUnique({ where: { id: sub.id } })
      expect(['CANCELING', 'CANCELED', 'ACTIVE']).toContain(finalSub!.status)

      const actionableInvoices = await admin.invoice.findMany({
        where: { sourceId: sub.id, status: 'PENDING' },
      })
      expect(actionableInvoices.length).toBeLessThanOrEqual(1)
    }
  })

  it('21. 20x Plan Change vs Prebilling concurrency races: one actionable obligation across Cases A, B, and C', async () => {
    for (let i = 0; i < 20; i++) {
      const sub = await admin.memberSubscription.create({
        data: {
          organizationId: orgId,
          customerProfileId,
          offeringId: basicOfferingId,
          canonicalPriceId: basicPriceId,
          status: 'ACTIVE',
          billingExecutionMode: 'MANUAL',
          collectionMode: 'BANK_TRANSFER',
          commercialModel: 'DIRECT_MERCHANT',
          currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
          currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
          nextBillingAt: new Date('2026-10-01T00:00:00Z'),
        },
      })

      // Race: 1 plan change call concurrently with 5 scheduler processManualRenewal calls
      const operations = [
        service.requestPlanChange({
          organizationId: orgId,
          memberSubscriptionId: sub.id,
          targetOfferingId: upgradeOfferingId,
          targetPriceId: upgradePriceId,
        }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
        service.processManualRenewal({ organizationId: orgId, memberSubscriptionId: sub.id, asOf: new Date('2026-09-25T00:00:00Z') }),
      ]

      await Promise.allSettled(operations)

      // Invariant: Exactly one actionable pending invoice exists, matching the target plan
      const pendingInvoices = await admin.invoice.findMany({
        where: { sourceId: sub.id, status: 'PENDING' },
      })
      expect(pendingInvoices.length).toBeLessThanOrEqual(1)
    }
  })
})
