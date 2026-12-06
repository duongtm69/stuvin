/**
 * packages/finance/tests/member-subscription-concurrency.integration.test.ts
 *
 * Real PostgreSQL concurrency tests (R4A-5, R4A-8, R4A-19, R4A-28):
 * - 25 concurrent invoice creation attempts for same period -> exactly 1 invoice
 * - 50 concurrent settlement/grant events -> exactly 1 credit grant
 * - 20 concurrent plan-change requests -> exactly 1 pending change
 * - 20 concurrent cancel requests -> safe state convergence
 */

import { describe, expect, beforeAll, afterAll } from 'vitest'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { isolatedMemberDatabase, memberTestClients, recordMemberPaymentFixture } from './helpers/isolated-member-db.ts'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { InvoiceRepository } from '../src/finance.repository.ts'
import { PlanChangeConflictError } from '../src/subscription/member-subscription.types.ts'

describe.skipIf(!isolatedMemberDatabase)('MemberSubscription Concurrency & Idempotency (R4A-28)', () => {
  const { it, track, drain } = drainedTest()
  const { admin, app } = memberTestClients()
  const service = trackedAsyncService(new MemberSubscriptionService(app), track)
  const settleWithPayment = trackedAsyncService({ run: async (input: Parameters<MemberSubscriptionService['settleSubscriptionPeriod']>[0]) => {
    await recordMemberPaymentFixture(admin, input.organizationId, input.invoiceId, input.settledAt)
    return service.settleSubscriptionPeriod(input)
  } }, track).run
  const orgId = `org_mem_concurrency_${Date.now()}`
  let customerProfileId: string
  let offeringId: string
  let upgradeOfferingId: string

  beforeAll(() => track((async () => {
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await admin.organization.create({
      data: {
        id: orgId,
        name: 'Concurrency Studio',
        slug: `concurrency-${Date.now()}`,
      },
    })

    const customer = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Concurrency Member',
        email: `concurrency_${Date.now()}@stuvin.local`,
      },
    })
    customerProfileId = customer.id

    const offering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Basic 10 Classes',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        intervalUnit: 'MONTH',
        intervalCount: 1,
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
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
    })
    offeringId = offering.id

    const upgradeOffering = await admin.offering.create({
      data: {
        organizationId: orgId,
        name: 'Premium 20 Classes',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        intervalUnit: 'MONTH',
        intervalCount: 1,
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 20,
        prices: {
          create: {
            organizationId: orgId,
            amount: 1800000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    upgradeOfferingId = upgradeOffering.id
  })()))

  afterAll(async () => {
    await drain()
    try {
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

  it('25 concurrent period invoice creation attempts produce exactly 1 invoice obligation (R4A-5)', async () => {
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId,
      offeringId,
    })

    const nextPeriodStart = new Date('2026-05-01T00:00:00.000Z')
    const nextPeriodEnd = new Date('2026-06-01T00:00:00.000Z')

    // Fire 25 concurrent requests to generate invoice for the SAME period
    const results = await Promise.allSettled(
      Array.from({ length: 25 }, () =>
        service.createPeriodInvoice(
          orgId,
          initial.subscription.id,
          nextPeriodStart,
          nextPeriodEnd,
        ),
      ),
    )

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter(result => result.status === 'rejected')
      .map(result => String(result.reason))
    expect(fulfilled.length, rejected.join('\n')).toBe(25) // All succeed idempotently

    // Verify DB count: strictly 1 period record and 1 invoice for this interval!
    const periodsInDb = await admin.memberSubscriptionPeriod.findMany({
      where: {
        memberSubscriptionId: initial.subscription.id,
        periodStart: nextPeriodStart,
        periodEnd: nextPeriodEnd,
      },
    })
    expect(periodsInDb.length).toBe(1)

    const invoicesInDb = await admin.invoice.findMany({
      where: {
        organizationId: orgId,
        sourceId: initial.subscription.id,
        sourceKey: `member-subscription-period:${initial.subscription.id}:${nextPeriodStart.toISOString()}:${nextPeriodEnd.toISOString()}`,
      },
    })
    expect(invoicesInDb.length).toBe(1)
  }, 30_000)

  it('50 concurrent settlement events result in exactly 1 credit grant (R4A-8, R4A-28)', async () => {
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId,
      offeringId,
    })

    // Fifty deliveries of the same actual bank transaction must produce one Payment and one grant.
    const receivedAt = new Date()
    const settlements = await Promise.allSettled(Array.from({ length: 50 }, () =>
      withTenantContext(orgId, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(initial.invoice.id, {
        organizationId: orgId, provider: 'SEPAY', amount: initial.invoice.amount.toNumber(),
        externalTransactionId: `concurrent-bank:${initial.invoice.id}`, receivedAt,
      }), app),
    ))
    expect(settlements.filter(result => result.status === 'rejected')).toEqual([])
    expect(settlements.filter(result => result.status === 'fulfilled' && result.value !== null)).toHaveLength(1)
    expect(await admin.payment.count({ where: { invoiceId: initial.invoice.id } })).toBe(1)

    // Verify entitlement credits
    const ent = await admin.entitlement.findUnique({
      where: { id: initial.entitlement.id },
    })
    expect(ent?.status).toBe('ACTIVE')
    expect(ent?.remainingCredits).toBe(10) // exactly 10, not 500!

    // Verify exactly 1 CreditLedgerEntry
    const ledgerEntries = await admin.creditLedgerEntry.findMany({
      where: {
        organizationId: orgId,
        entitlementId: initial.entitlement.id,
      },
    })
    expect(ledgerEntries.length).toBe(1)
  }, 30_000)

  it('20 concurrent plan-change requests yield exactly 1 pending change (R4A-19, R4A-28)', async () => {
    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId,
      offeringId,
    })

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        service.requestPlanChange({
          organizationId: orgId,
          memberSubscriptionId: initial.subscription.id,
          targetOfferingId: upgradeOfferingId,
          expectedVersion: initial.subscription.version,
        }),
      ),
    )

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    // Exactly 1 request succeeds; 19 are rejected due to pending change collision
    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(19)

    for (const rej of rejected) {
      expect((rej as PromiseRejectedResult).reason).toBeInstanceOf(PlanChangeConflictError)
    }

    const sub = await admin.memberSubscription.findUnique({
      where: { id: initial.subscription.id },
    })
    expect(sub?.pendingOfferingId).toBe(upgradeOfferingId)
  })

  it('20 concurrent initial subscription requests for the same member & offering yield exactly 1 subscription (R4A-8, R4A-17)', async () => {
    const freshMember = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Race Initial Member',
        email: `race_initial_${Date.now()}@stuvin.local`,
      },
    })

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        service.createInitialSubscription({
          organizationId: orgId,
          customerProfileId: freshMember.id,
          offeringId,
        }),
      ),
    )

    // All 20 returned the same canonical subscription ID
    const subIds = new Set(results.map((r) => r.subscription.id))
    expect(subIds.size).toBe(1)

    // Verify DB records: exactly 1 MemberSubscription, 1 Period, 1 Invoice, 1 Entitlement
    const subCount = await admin.memberSubscription.count({
      where: { organizationId: orgId, customerProfileId: freshMember.id, offeringId },
    })
    expect(subCount).toBe(1)

    const periodCount = await admin.memberSubscriptionPeriod.count({
      where: { memberSubscriptionId: Array.from(subIds)[0]! },
    })
    expect(periodCount).toBe(1)

    const invoiceCount = await admin.invoice.count({
      where: { organizationId: orgId, customerProfileId: freshMember.id },
    })
    expect(invoiceCount).toBe(1)

    const entCount = await admin.entitlement.count({
      where: { organizationId: orgId, customerId: freshMember.id },
    })
    expect(entCount).toBe(1)
  })

  it('20 concurrent cancel-at-period-end requests converge safely and idempotently (R4A-9, R4A-21)', async () => {
    const cancelMember = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Cancel Concurrency Member',
        email: `cancel_conc_${Date.now()}@stuvin.local`,
      },
    })

    const initial = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: cancelMember.id,
      offeringId,
    })

    // Settle subscription to make it ACTIVE
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: initial.subscription.id,
      invoiceId: initial.invoice.id,
      idempotencyKey: `settle_cancel_${initial.subscription.id}`,
    })

    // Fire 20 concurrent cancel-at-period-end requests
    const cancelResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        service.cancelSubscription({
          organizationId: orgId,
          memberSubscriptionId: initial.subscription.id,
          expectedVersion: 2, // version after settlement
          immediate: false,
        }),
      ),
    )

    // All 20 return CANCELING with cancelAtPeriodEnd = true
    for (const res of cancelResults) {
      expect(res.status).toBe('CANCELING')
      expect(res.cancelAtPeriodEnd).toBe(true)
    }

    // Verify final DB state
    const sub = await admin.memberSubscription.findUnique({
      where: { id: initial.subscription.id },
    })
    expect(sub?.status).toBe('CANCELING')
    expect(sub?.cancelAtPeriodEnd).toBe(true)
    expect(sub?.canceledAt).toBeDefined()
  })

  it('Structured credit configuration: renaming offering does NOT alter creditsPerPeriod (R4A-7, R4A-15, R4A-16)', async () => {
    // Rename offering from 'Basic 10 Classes' to 'Summer Special Retreat Pack'
    const renamed = await admin.offering.update({
      where: { id: offeringId },
      data: { name: 'Summer Special Retreat Pack' },
    })

    // Verify structured field is completely intact
    expect(renamed.creditsPerPeriod).toBe(10)
    expect(renamed.entitlementType).toBe('CREDIT_BASED')

    // Create subscription with renamed offering
    const member = await admin.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'Renamed Offering Member',
        email: `renamed_${Date.now()}@stuvin.local`,
      },
    })

    const created = await service.createInitialSubscription({
      organizationId: orgId,
      customerProfileId: member.id,
      offeringId: renamed.id,
    })

    // Settle subscription
    await settleWithPayment({
      organizationId: orgId,
      memberSubscriptionId: created.subscription.id,
      invoiceId: created.invoice.id,
      idempotencyKey: `settle_renamed_${created.subscription.id}`,
    })

    const ent = await admin.entitlement.findUnique({
      where: { id: created.entitlement.id },
    })
    // Prove that creditsPerPeriod was 10 from structured configuration, not 0 from name mismatch!
    expect(ent?.remainingCredits).toBe(10)
  })
})
