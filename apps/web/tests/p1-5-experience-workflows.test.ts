import { randomUUID } from 'node:crypto'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
import { describe, expect, beforeAll, afterAll } from 'vitest'
import {
  matchesScopedPermission,
  getUserWorkspaceContext,
} from '@stuvin/auth'
import { PrismaClient } from '@stuvin/db'

assertIsolatedDatabase()
const ADMIN_DB_URL = process.env.DATABASE_URL!
const fixturePrefix = `legacy_contract_${randomUUID().replaceAll('-', '')}`

describe('STUVIN P1.5 — Legacy experience persistence contracts (declared PostgreSQL fixtures; not booking API certification)', () => {
  const { it, track, drain, afterPending } = drainedTest()
  let adminClient: PrismaClient
  let testOrgId: string
  let testScheduleId: string
  let testCustomerProfileId: string
  let testEntitlementId: string
  let testUserId: string

  beforeAll(() => afterPending(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    testOrgId = fixturePrefix
    await adminClient.organization.create({ data: { id: testOrgId, slug: testOrgId, name: 'STUVIN declared persistence fixture' } })
    const user = await adminClient.user.create({ data: { id: `${fixturePrefix}_user`, email: `${fixturePrefix}@example.invalid`, name: 'STUVIN fixture user', emailVerified: true } })
    testUserId = user.id
    const cp = await adminClient.customerProfile.create({ data: { organizationId: testOrgId, userId: user.id, fullName: 'STUVIN fixture customer', email: `${fixturePrefix}@example.invalid` } })
    testCustomerProfileId = cp.id
    await adminClient.membership.create({ data: { userId: user.id, organizationId: testOrgId, role: 'INSTRUCTOR' } })

    // 4. Create or find offering & active entitlement with 5 credits
    let offering = await adminClient.offering.findFirst({
      where: { organizationId: testOrgId, deletedAt: null },
    })
    if (!offering) {
      offering = await adminClient.offering.create({
        data: {
          organizationId: testOrgId,
          name: 'Gói 10 Buổi Test P1.5',
          type: 'CREDIT_PACK',
          status: 'ACTIVE',
        },
      })
    }

    const ent = await adminClient.entitlement.create({
      data: {
        organizationId: testOrgId,
        customerId: testCustomerProfileId,
        offeringId: offering.id,
        status: 'ACTIVE',
        initialCredits: 5,
        remainingCredits: 5,
      },
    })
    testEntitlementId = ent.id

    // 5. Resolve or create instructor profile
    let inst = await adminClient.instructorProfile.findFirst({
      where: { organizationId: testOrgId, deletedAt: null },
    })
    if (!inst) {
      let sp = await adminClient.staffProfile.findFirst({
        where: { organizationId: testOrgId, deletedAt: null },
      })
      if (!sp) {
        sp = await adminClient.staffProfile.create({
          data: {
            organizationId: testOrgId,
            fullName: 'Test Staff',
            status: 'ACTIVE',
          },
        })
      }
      inst = await adminClient.instructorProfile.create({
        data: {
          organizationId: testOrgId,
          staffProfileId: sp.id,
          fullName: 'Test Instructor',
          status: 'ACTIVE',
        },
      })
    }

    // 6. Create test class schedule in future (> 24h)
    const schedule = await adminClient.classSchedule.create({
      data: {
        organizationId: testOrgId,
        instructorProfileId: inst.id,
        name: 'Pilates P1.5 Workflow Test Session',
        startAt: new Date(Date.now() + 86400000 * 3), // 3 days in future
        endAt: new Date(Date.now() + 86400000 * 3 + 3600000),
        maxCapacity: 1, // 1 spot for waitlist testing
        status: 'SCHEDULED',
      },
    })
    testScheduleId = schedule.id
  }))

  afterAll(async () => {
    await drain()
    if (!adminClient) return
    const where = { organizationId: fixturePrefix }
    try {
      await adminClient.$transaction([
        adminClient.classReview.deleteMany({ where }),
        adminClient.enrollment.deleteMany({ where }),
        adminClient.creditLedgerEntry.deleteMany({ where }),
        adminClient.entitlement.deleteMany({ where }),
        adminClient.classSchedule.deleteMany({ where }),
        adminClient.instructorProfile.deleteMany({ where }),
        adminClient.staffProfile.deleteMany({ where }),
        adminClient.membership.deleteMany({ where }),
        adminClient.offering.deleteMany({ where }),
        adminClient.customerProfile.deleteMany({ where }),
        adminClient.workspace.deleteMany({ where }),
        adminClient.organization.deleteMany({ where: { id: fixturePrefix } }),
        adminClient.user.deleteMany({ where: { id: `${fixturePrefix}_user` } }),
      ])
    } finally { await adminClient.$disconnect() }
  })

  describe('1. Scoped Permission Engine (resource.action.scope)', () => {
    it('matches exact scoped permissions', () => {
      expect(matchesScopedPermission('customer.read.workspace', 'customer.read.workspace')).toBe(true)
      expect(matchesScopedPermission('customer.read.workspace', 'customer.write.workspace')).toBe(false)
    })

    it('matches wildcard actions and scopes', () => {
      expect(matchesScopedPermission('*', 'finance.manage.workspace')).toBe(true)
      expect(matchesScopedPermission('org.admin', 'attendance.write.class')).toBe(true)
      expect(matchesScopedPermission('customer.manage.workspace', 'customer.read.workspace')).toBe(true)
      expect(matchesScopedPermission('customer.manage.workspace', 'customer.delete.workspace')).toBe(true)
    })

    it('normalizes resource aliases (classes -> class)', () => {
      expect(matchesScopedPermission('classes.manage.workspace', 'class.read.workspace')).toBe(true)
    })
  })

  describe('2. Customer Booking & Credit Deduction Lifecycle', () => {
    let enrollmentId: string

    it('deducts 1 credit and creates CreditLedgerEntry with BOOKED status', async () => {
      // Execute booking credit deduction logic
      const entBefore = await adminClient.entitlement.findUnique({
        where: { id: testEntitlementId },
      })
      expect(entBefore?.remainingCredits).toBe(5)

      // Declared persistence transition; actual booking API is covered by native route suites.
      const newRemaining = entBefore!.remainingCredits! - 1
      await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { remainingCredits: newRemaining, version: { increment: 1 } },
      })

      await adminClient.creditLedgerEntry.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          entitlementId: testEntitlementId,
          type: 'CREDIT_CONSUMED',
          amount: -1,
          balanceAfter: newRemaining,
          sourceType: 'CLASS_BOOKING',
          sourceId: testScheduleId,
          idempotencyKey: `deduct:${testCustomerProfileId}:${testScheduleId}:${Date.now()}`,
        },
      })

      const enrollment = await adminClient.enrollment.create({
        data: {
          organizationId: testOrgId,
          classScheduleId: testScheduleId,
          customerProfileId: testCustomerProfileId,
          status: 'BOOKED',
        },
      })
      enrollmentId = enrollment.id

      // Verify DB State
      const entAfter = await adminClient.entitlement.findUnique({ where: { id: testEntitlementId } })
      expect(entAfter?.remainingCredits).toBe(4)

      const ledger = await adminClient.creditLedgerEntry.findFirst({
        where: { customerId: testCustomerProfileId, entitlementId: testEntitlementId, type: 'CREDIT_CONSUMED' },
        orderBy: { createdAt: 'desc' },
      })
      expect(ledger?.amount).toBe(-1)
      expect(ledger?.balanceAfter).toBe(4)
    })

    it('handles capacity and waitlists next booking', async () => {
      // Class has maxCapacity: 1 and is now full.
      // Create a second customer booking -> WAITLISTED
      const cp2 = await adminClient.customerProfile.create({
        data: {
          organizationId: testOrgId,
          fullName: 'Waitlisted Customer Test',
          email: `waitlist_${Date.now()}@stuvin.local`,
          phone: '0901112222',
        },
      })

      const waitlistedEnrollment = await adminClient.enrollment.create({
        data: {
          organizationId: testOrgId,
          classScheduleId: testScheduleId,
          customerProfileId: cp2.id,
          status: 'WAITLISTED',
        },
      })
      expect(waitlistedEnrollment.status).toBe('WAITLISTED')

      // Early cancellation of first customer promotes waitlisted customer
      await adminClient.enrollment.update({
        where: { id: enrollmentId },
        data: { status: 'CANCELLED_EARLY' },
      })

      // Restore credit to first customer
      const ent = await adminClient.entitlement.findUnique({ where: { id: testEntitlementId } })
      const restoredBalance = ent!.remainingCredits! + 1
      await adminClient.entitlement.update({
        where: { id: testEntitlementId },
        data: { remainingCredits: restoredBalance },
      })

      await adminClient.creditLedgerEntry.create({
        data: {
          organizationId: testOrgId,
          customerId: testCustomerProfileId,
          entitlementId: testEntitlementId,
          type: 'CREDIT_RESTORED',
          amount: 1,
          balanceAfter: restoredBalance,
          sourceType: 'CLASS_CANCELLATION',
          sourceId: testScheduleId,
          idempotencyKey: `restore:${enrollmentId}:${Date.now()}`,
        },
      })

      // Auto-promote waitlisted customer
      const promoted = await adminClient.enrollment.update({
        where: { id: waitlistedEnrollment.id },
        data: { status: 'BOOKED' },
      })
      expect(promoted.status).toBe('BOOKED')

      const entRestored = await adminClient.entitlement.findUnique({ where: { id: testEntitlementId } })
      expect(entRestored?.remainingCredits).toBe(5)
    })
  })

  describe('3. Attendance Check-in & Review Flow', () => {
    it('records attendance status to ATTENDED and accepts review', async () => {
      const enr = await adminClient.enrollment.findFirst({
        where: { classScheduleId: testScheduleId, customerProfileId: testCustomerProfileId },
      })

      if (enr) {
        const updated = await adminClient.enrollment.update({
          where: { id: enr.id },
          data: { status: 'ATTENDED' },
        })
        expect(updated.status).toBe('ATTENDED')

        // Submit class review
        const review = await adminClient.classReview.upsert({
          where: {
            classScheduleId_customerProfileId: {
              classScheduleId: testScheduleId,
              customerProfileId: testCustomerProfileId,
            },
          },
          create: {
            organizationId: testOrgId,
            classScheduleId: testScheduleId,
            customerProfileId: testCustomerProfileId,
            rating: 5,
            comment: 'Lớp tập rất chuyên nghiệp và động tác chuẩn xác!',
          },
          update: { rating: 5 },
        })

        expect(review.rating).toBe(5)
        expect(review.comment).toContain('chuyên nghiệp')
      }
    })
  })

  describe('4. Workspace Context Persistence', () => {
    it('persists and retrieves lastWorkspaceId and lastExperience', async () => {
      await adminClient.user.update({
        where: { id: testUserId },
        data: {
          lastWorkspaceId: `ws_${testOrgId}`,
          lastExperience: 'CUSTOMER',
        },
      })

      const context = await track(getUserWorkspaceContext(testUserId))
      expect(context.lastWorkspaceId).toBe(`ws_${testOrgId}`)
      expect(context.lastExperience).toBe('CUSTOMER')
      expect(context.workspaces.length).toBeGreaterThan(0)
    })
  })
})
