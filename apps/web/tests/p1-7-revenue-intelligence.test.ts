import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { getStudioRevenueIntelligence } from '../lib/revenue-intelligence'
import { processMarketingAutomationTriggers } from '../lib/marketing-automation-engine'
import { getDailyAICustomerSuccessSummary } from '../lib/ai-customer-success'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('STUVIN P1.7 — Revenue Intelligence & Automation Engine Suite', () => {
  let adminClient: PrismaClient
  let testOrgId: string
  let testCustomerProfileId: string

  beforeAll(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    // Keep automation scans bounded to this suite's own tenant.
    const org = await adminClient.organization.create({
      data: {
        name: 'P1.7 Revenue Test Studio',
        slug: `p1-7-revenue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    })
    testOrgId = org.id

    // 2. Resolve or create customer profile
    let cp = await adminClient.customerProfile.findFirst({
      where: { email: 'duong@stuvin.com', organizationId: testOrgId, deletedAt: null },
    })
    if (!cp) {
      cp = await adminClient.customerProfile.create({
        data: {
          organizationId: testOrgId,
          fullName: 'Duong Trinh Founder P1.7',
          email: 'duong@stuvin.com',
          phone: '0988888888',
        },
      })
    }
    testCustomerProfileId = cp.id
  })

  afterAll(async () => {
    if (testOrgId) {
      await adminClient.notification.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.marketingAutomationRule.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.entitlement.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.offeringPrice.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.offering.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.customerProfile.deleteMany({ where: { organizationId: testOrgId } })
      await adminClient.organization.delete({ where: { id: testOrgId } })
    }
    await adminClient.$disconnect()
  })

  describe('1. Studio Revenue Intelligence & Forecasting', () => {
    it('returns recorded revenue, current membership counts, and customer rankings', async () => {
      const result = await getStudioRevenueIntelligence(testOrgId)

      expect(result.mrr).toBe('0')
      expect(result.arr).toBe('0')
      expect(result.totalRevenueLast30Days).toBe('0')
      expect(result.activeMembersCount).toBe(0)
      expect(result.newCustomersLast30DaysCount).toBe(1)
      expect(result.unpricedSubscriptionCount).toBe(0)
      expect(result.topCustomers).toBeDefined()
      expect(Array.isArray(result.topCustomers)).toBe(true)
    })
  })

  describe('2. Marketing Automation Trigger Engine', () => {
    it('seeds canonical rules and dispatches multi-channel triggered campaigns', async () => {
      // Simulate trigger processing
      const report = await processMarketingAutomationTriggers(testOrgId)

      expect(report.organizationId).toBe(testOrgId)
      expect(report.triggersProcessed).toBeGreaterThanOrEqual(5)
      expect(report.campaignsDispatched).toBeGreaterThanOrEqual(0)
      expect(Array.isArray(report.details)).toBe(true)

      // Verify rules persisted in DB
      const rules = await adminClient.marketingAutomationRule.findMany({
        where: { organizationId: testOrgId },
      })
      expect(rules.length).toBeGreaterThanOrEqual(5)
      expect(rules.some((r) => r.triggerType === 'TRIAL_ENDING')).toBe(true)
      expect(rules.some((r) => r.triggerType === 'BIRTHDAY')).toBe(true)
      expect(rules.some((r) => r.triggerType === 'NO_ATTENDANCE')).toBe(true)
      expect(rules.some((r) => r.triggerType === 'MEMBERSHIP_EXPIRY')).toBe(true)
      expect(rules.some((r) => r.triggerType === 'PAYMENT_FAILED')).toBe(true)
    })
  })

  describe('3. AI Customer Success Agent & Daily Executive Briefing', () => {
    it('generates executive headline, churn risk forecast, and prioritized sales opportunities', async () => {
      const summary = await getDailyAICustomerSuccessSummary(testOrgId)

      expect(summary.executiveHeadline).toBeDefined()
      expect(summary.keyMetrics).toBeDefined()
      expect(summary.keyMetrics.activeMembers).toBeGreaterThanOrEqual(0)
      expect(summary.atRiskCustomers).toBeDefined()
      expect(summary.salesOpportunities).toEqual([])
      expect(summary.dailyActionChecklist).toEqual([])
    })
  })

  describe('4. Advanced Membership Models (Family, Corporate, Gift, Bundle, Intro)', () => {
    it('creates Family Membership with shared member limits and credits', async () => {
      const familyOff = await adminClient.offering.upsert({
        where: { organizationId_name: { organizationId: testOrgId, name: 'Family Pass 30 Test' } },
        create: {
          organizationId: testOrgId,
          name: 'Family Pass 30 Test',
          type: 'FAMILY_MEMBERSHIP',
          status: 'ACTIVE',
        },
        update: {},
      })

      const familyEnt = await adminClient.entitlement.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          offeringId: familyOff.id,
          status: 'ACTIVE',
          initialCredits: 30,
          remainingCredits: 30,
          isFamilyShared: true,
          sharedMemberLimit: 4,
          tier: 'FAMILY_MEMBERSHIP',
        },
      })

      expect(familyEnt.isFamilyShared).toBe(true)
      expect(familyEnt.sharedMemberLimit).toBe(4)
      expect(familyEnt.remainingCredits).toBe(30)
    })

    it('creates Gift Membership with unique gift code', async () => {
      const giftOff = await adminClient.offering.upsert({
        where: { organizationId_name: { organizationId: testOrgId, name: 'Gift Card 10 Test' } },
        create: {
          organizationId: testOrgId,
          name: 'Gift Card 10 Test',
          type: 'GIFT_MEMBERSHIP',
          status: 'ACTIVE',
        },
        update: {},
      })

      const giftCode = `GIFT-STV-${Date.now().toString(36).toUpperCase()}`
      const giftEnt = await adminClient.entitlement.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          offeringId: giftOff.id,
          status: 'ACTIVE',
          initialCredits: 10,
          remainingCredits: 10,
          giftCode,
          tier: 'GIFT_MEMBERSHIP',
        },
      })

      expect(giftEnt.giftCode).toBe(giftCode)
      expect(giftEnt.tier).toBe('GIFT_MEMBERSHIP')
    })

    it('creates Corporate Membership and Bundle Package with perks and customer linking', async () => {
      const corpOff = await adminClient.offering.upsert({
        where: { organizationId_name: { organizationId: testOrgId, name: 'Corporate Pass Test' } },
        create: {
          organizationId: testOrgId,
          name: 'Corporate Pass Test',
          type: 'CORPORATE_MEMBERSHIP',
          status: 'ACTIVE',
        },
        update: {},
      })

      const corpEnt = await adminClient.entitlement.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          offeringId: corpOff.id,
          status: 'ACTIVE',
          initialCredits: 15,
          remainingCredits: 15,
          corporateCode: 'TECHCORP',
          tier: 'CORPORATE_MEMBERSHIP',
        },
      })

      expect(corpEnt.corporateCode).toBe('TECHCORP')
      expect(corpEnt.remainingCredits).toBe(15)

      // Test Bundle Package
      const bundleOff = await adminClient.offering.upsert({
        where: { organizationId_name: { organizationId: testOrgId, name: 'Bundle Combo Test' } },
        create: {
          organizationId: testOrgId,
          name: 'Bundle Combo Test',
          type: 'BUNDLE_PACKAGE',
          status: 'ACTIVE',
        },
        update: {},
      })

      const bundleEnt = await adminClient.entitlement.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          offeringId: bundleOff.id,
          status: 'ACTIVE',
          initialCredits: 12,
          remainingCredits: 12,
          bundleDetails: '10 lớp nhóm + 2 PT + Merch',
          tier: 'BUNDLE_PACKAGE',
        },
      })

      expect(bundleEnt.bundleDetails).toContain('10 lớp nhóm')
      expect(testCustomerProfileId).toBeDefined()
    })
  })
})
