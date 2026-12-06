import { randomUUID } from 'node:crypto'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
import { describe, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { calculateAndPersistHealthScore } from '../lib/health-score'

assertIsolatedDatabase()
const ADMIN_DB_URL = process.env.DATABASE_URL!
const fixturePrefix = `legacy_contract_${randomUUID().replaceAll('-', '')}`

describe('STUVIN P1.6 — Legacy membership persistence contracts and real health-score service (not payment or renewal certification)', () => {
  const { it, track, drain, afterPending } = drainedTest()
  let adminClient: PrismaClient
  let testOrgId: string
  let testCustomerProfileId: string
  let testOfferingId: string
  let testUpgradeOfferingId: string
  let testEntitlementId: string

  beforeAll(() => afterPending(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    testOrgId = fixturePrefix
    await adminClient.organization.create({ data: { id: testOrgId, slug: testOrgId, name: 'STUVIN declared persistence fixture' } })
    const cp = await adminClient.customerProfile.create({ data: { organizationId: testOrgId, fullName: 'STUVIN fixture customer', email: `${fixturePrefix}@example.invalid` } })
    testCustomerProfileId = cp.id

    // 3. Create standard offering
    const off1 = await adminClient.offering.upsert({
      where: { organizationId_name: { organizationId: testOrgId, name: 'Gói 10 Buổi P1.6 Standard' } },
      create: {
        organizationId: testOrgId,
        name: 'Gói 10 Buổi P1.6 Standard',
        type: 'CREDIT_PACK',
        status: 'ACTIVE',
      },
      update: {},
    })
    testOfferingId = off1.id

    // 4. Create upgrade offering
    const off2 = await adminClient.offering.upsert({
      where: { organizationId_name: { organizationId: testOrgId, name: 'Thẻ 1 Tháng Unlimited VIP P1.6' } },
      create: {
        organizationId: testOrgId,
        name: 'Thẻ 1 Tháng Unlimited VIP P1.6',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
      },
      update: {},
    })
    testUpgradeOfferingId = off2.id
  }))

  afterAll(async () => {
    await drain()
    if (!adminClient) return
    const where = { organizationId: fixturePrefix }
    try {
      await adminClient.$transaction([
        adminClient.customerRetentionInsight.deleteMany({ where }),
        adminClient.customerHealthScore.deleteMany({ where }),
        adminClient.membershipFreeze.deleteMany({ where }),
        adminClient.creditLedgerEntry.deleteMany({ where }),
        adminClient.entitlement.deleteMany({ where }),
        adminClient.invoice.deleteMany({ where }),
        adminClient.offering.deleteMany({ where }),
        adminClient.customerProfile.deleteMany({ where }),
        adminClient.organization.deleteMany({ where: { id: fixturePrefix } }),
      ])
    } finally { await adminClient.$disconnect() }
  })

  describe('1. Membership Purchase & Credit Activation', () => {
    it('creates paid invoice, activates entitlement, and logs credit ledger entry', async () => {
      // 1. Create paid invoice
      const invoice = await adminClient.invoice.create({
        data: {
          organizationId: testOrgId,
          customerProfileId: testCustomerProfileId,
          sourceType: 'PACKAGE',
          sourceId: testOfferingId,
          sourceKey: `inv:test:p16:${Date.now()}`,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: testOfferingId,
          amount: 2500000,
          currency: 'VND',
          description: 'Thanh toán Gói 10 Buổi P1.6',
          status: 'PAID',
          paymentCode: `P16${Date.now().toString(36).toUpperCase()}`,
          paidAt: new Date(),
        },
      })
      expect(invoice.status).toBe('PAID')

      // 2. Create Entitlement
      const validFrom = new Date()
      const validUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

      const entitlement = await adminClient.entitlement.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          offeringId: testOfferingId,
          invoiceId: invoice.id,
          status: 'ACTIVE',
          validFrom,
          validUntil,
          initialCredits: 10,
          remainingCredits: 10,
          autoRenew: true,
          renewalInterval: 'MONTHLY',
          tier: 'STANDARD',
        },
      })
      testEntitlementId = entitlement.id

      expect(entitlement.status).toBe('ACTIVE')
      expect(entitlement.remainingCredits).toBe(10)
      expect(entitlement.autoRenew).toBe(true)

      // 3. Create Credit Ledger Entry
      const ledger = await adminClient.creditLedgerEntry.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          entitlementId: entitlement.id,
          type: 'CREDIT_GRANTED',
          amount: 10,
          balanceAfter: 10,
          sourceType: 'MEMBERSHIP_PURCHASE',
          sourceId: testOfferingId,
          idempotencyKey: `grant:${entitlement.id}:${Date.now()}`,
        },
      })
      expect(ledger.type).toBe('CREDIT_GRANTED')
      expect(ledger.amount).toBe(10)
    })
  })

  describe('2. Membership Freeze & Unfreeze Engine', () => {
    it('freezes active membership and extends expiration date upon unfreeze', async () => {
      // 1. Freeze
      const freezeStart = new Date()
      const freezeEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)

      const freeze = await adminClient.membershipFreeze.create({
        data: {
          organizationId: testOrgId,
          membershipId: testEntitlementId,
          startDate: freezeStart,
          endDate: freezeEnd,
          reason: 'Bận công tác 2 tuần',
          status: 'ACTIVE',
        },
      })
      expect(freeze.status).toBe('ACTIVE')

      const frozenEnt = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { status: 'FROZEN' },
      })
      expect(frozenEnt.status).toBe('FROZEN')

      // 2. Unfreeze
      const daysFrozen = 14
      const currentValid = frozenEnt.validUntil ? new Date(frozenEnt.validUntil) : new Date()
      const extendedValid = new Date(currentValid.getTime() + daysFrozen * 24 * 60 * 60 * 1000)

      await adminClient.membershipFreeze.update({
        where: { id: freeze.id },
        data: { status: 'COMPLETED', resumedAt: new Date() },
      })

      const resumedEnt = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: {
          status: 'ACTIVE',
          validUntil: extendedValid,
        },
      })

      expect(resumedEnt.status).toBe('ACTIVE')
      expect(new Date(resumedEnt.validUntil!).getTime()).toBeGreaterThan(currentValid.getTime())
    })
  })

  describe('3. Plan Upgrade & Downgrade Lifecycle', () => {
    it('handles immediate upgrade and scheduled downgrade', async () => {
      // Upgrade immediately to VIP
      const upgraded = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: {
          offeringId: testUpgradeOfferingId,
          tier: 'UNLIMITED',
          remainingCredits: null, // unlimited
        },
      })
      expect(upgraded.offeringId).toBe(testUpgradeOfferingId)
      expect(upgraded.tier).toBe('UNLIMITED')
      expect(upgraded.remainingCredits).toBeNull()

      // Scheduled Downgrade back to standard for next period
      const scheduled = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: {
          scheduledOfferingId: testOfferingId,
        },
      })
      expect(scheduled.scheduledOfferingId).toBe(testOfferingId)
    })
  })

  describe('4. Subscription Auto-Renewal & Recurring Invoicing', () => {
    it('generates recurring invoice and applies scheduled offering switch', async () => {
      const ent = await adminClient.entitlement.findUnique({
        where: { id: testEntitlementId },
      })

      // Declared persistence transition; this does not execute the renewal worker.
      expect(ent?.autoRenew).toBe(true)
      expect(ent?.scheduledOfferingId).toBe(testOfferingId)

      // 1. Generate recurring renewal invoice
      const recurringInvoice = await adminClient.invoice.create({
        data: {
          organizationId: testOrgId,
          customerProfileId: testCustomerProfileId,
          sourceType: 'PACKAGE',
          sourceId: testOfferingId,
          sourceKey: `inv:renew:test:${Date.now()}`,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: testOfferingId,
          amount: 2500000,
          currency: 'VND',
          description: 'Gia hạn tự động gói chuyển đổi',
          status: 'PAID',
          paymentCode: `RNW${Date.now().toString(36).toUpperCase()}`,
          paidAt: new Date(),
        },
      })
      expect(recurringInvoice.status).toBe('PAID')

      // 2. Extend validity and apply scheduled offering
      const newValidUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      const renewed = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: {
          offeringId: testOfferingId, // switched from scheduled
          scheduledOfferingId: null,
          validUntil: newValidUntil,
          remainingCredits: 10,
          tier: 'STANDARD',
          invoiceId: recurringInvoice.id,
          failedPaymentCount: 0,
        },
      })

      expect(renewed.offeringId).toBe(testOfferingId)
      expect(renewed.scheduledOfferingId).toBeNull()
      expect(renewed.remainingCredits).toBe(10)
    })
  })

  describe('5. Failed Payment & Dunning Retries', () => {
    it('increments failedPaymentCount and suspends entitlement when reaching 3 failures', async () => {
      // Simulate Retry 1
      let ent = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { failedPaymentCount: 1, lastFailedPaymentAt: new Date() },
      })
      expect(ent.failedPaymentCount).toBe(1)
      expect(ent.status).toBe('ACTIVE')

      // Simulate Retry 2
      ent = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { failedPaymentCount: 2, lastFailedPaymentAt: new Date() },
      })
      expect(ent.failedPaymentCount).toBe(2)

      // Simulate Retry 3 (Max retries exceeded -> PAUSED / Suspended)
      ent = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { failedPaymentCount: 3, lastFailedPaymentAt: new Date(), status: 'PAUSED' },
      })
      expect(ent.failedPaymentCount).toBe(3)
      expect(ent.status).toBe('PAUSED')

      // Payment Recovery
      const recovered = await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { failedPaymentCount: 0, status: 'ACTIVE' },
      })
      expect(recovered.failedPaymentCount).toBe(0)
      expect(recovered.status).toBe('ACTIVE')
    })
  })

  describe('6. Customer Health Score & AI Retention Engine', () => {
    it('calculates quantitative score and generates AI retention insights', async () => {
      const result = await track(calculateAndPersistHealthScore(testCustomerProfileId, testOrgId))

      expect(result.score).toBeGreaterThanOrEqual(0)
      expect(result.score).toBeLessThanOrEqual(100)
      expect(['CHAMPION', 'HEALTHY', 'AT_RISK', 'CHURN_RISK']).toContain(result.segment)
      expect(result.attendanceFrequency).toBeDefined()
      expect(result.daysSinceLastVisit).toBeDefined()
      expect(result.insights).toBeDefined()

      // Verify DB persistence
      const healthRecord = await adminClient.customerHealthScore.findUnique({
        where: {
          organizationId_customerId: {
            organizationId: testOrgId,
            customerId: testCustomerProfileId,
          },
        },
        include: { insights: true },
      })

      expect(healthRecord).toBeDefined()
      expect(healthRecord?.score).toBe(result.score)
      expect(healthRecord?.segment).toBe(result.segment)
    })
  })
})
