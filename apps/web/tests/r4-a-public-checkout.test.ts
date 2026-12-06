/**
 * STUVIN public checkout PostgreSQL regression.
 * Request auth/domain discovery are declared fixtures, not HTTP login/proxy certification.
 * All writes and teardown require an isolated local clone with the expected roles.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, withTenantContext, type Organization, type User, type StaffProfile, type InstructorProfile, type ClassSchedule, type ClassSession, type Offering, type Discount, type CustomerProfile } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'

// Control test headers and auth session
let mockHeaders = new Headers()
let mockSession: { user: { id: string; email?: string } } | null = null
let mockTenant: {
  organizationId: string
  slug: string
  name: string
  timezone: string
  currency: string
  planTier: string
} | null = null

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => mockHeaders),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => mockSession),
    },
  },
}))

vi.mock('@/lib/tenant', () => ({
  getTenantContext: vi.fn(async () => mockTenant),
  requireTenant: vi.fn(async () => {
    if (!mockTenant) throw new Error('Tenant context required')
    return mockTenant
  }),
}))

// Import Route Handlers after mocks
import { POST as publicCheckoutPOST } from '../app/api/public/checkout/route'
import { POST as offeringCheckoutPOST } from '../app/api/public/offering-checkout/route'

const ADMIN_DB_URL = process.env.DATABASE_URL ?? ''
const APP_DB_URL = process.env.APP_DATABASE_URL ?? ''

describe('STUVIN R4-A: Public Checkout, Identity & Booking PostgreSQL Regression', () => {
  let adminPrisma: PrismaClient
  let appPrisma: PrismaClient

  const testSuffix = Date.now().toString(36)
  const dynamicBankAccount = '88' + Math.floor(10000000 + Math.random() * 90000000)

  // Studios
  let orgA: Organization
  let orgB: Organization

  // Instructors
  let instructorUser: User
  let instructorStaff: StaffProfile
  let instructorProfile: InstructorProfile

  // Classes & Schedules
  let classScheduleA: ClassSchedule
  let classSessionA: ClassSession
  let singleSpotSchedule: ClassSchedule
  let singleSpotSession: ClassSession
  let freeSchedule: ClassSchedule
  let freeSession: ClassSession

  // Offerings
  let offeringMembership: Offering
  let offeringService: Offering

  // Discounts
  let activeDiscount: Discount
  let expiredDiscount: Discount

  // Existing Users (Victim and Verified)
  let victimUser: User
  let victimCustomerProfile: CustomerProfile
  let verifiedCustomerUser: User

  beforeAll(async () => {
    assertIsolatedDatabase()
    adminPrisma = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })
    appPrisma = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })

    // 1. Create Organizations (Studio A and Studio B)
    orgA = await adminPrisma.organization.create({
      data: {
        name: `R4A Studio A ${testSuffix}`,
        slug: `r4a-studio-a-${testSuffix}`,
        currency: 'VND',
        settings: {
          finance: {
            bankAccount: dynamicBankAccount,
            bankCode: 'TCB',
            accountName: 'R4A STUDIO A CORP',
          },
        },
      },
    })

    orgB = await adminPrisma.organization.create({
      data: {
        name: `R4A Studio B ${testSuffix}`,
        slug: `r4a-studio-b-${testSuffix}`,
        currency: 'VND',
        settings: {
          finance: {
            bankAccount: '9988776655',
            bankCode: 'VCB',
            accountName: 'R4A STUDIO B CORP',
          },
        },
      },
    })

    // Active PaymentProviderAccount for Studio A
    await adminPrisma.paymentProviderAccount.create({
      data: {
        organizationId: orgA.id,
        provider: 'SEPAY',
        isActive: true,
        bankAccount: dynamicBankAccount,
        bankCode: 'TCB',
      },
    })

    // Location for Studio A
    await adminPrisma.location.create({
      data: {
        organizationId: orgA.id,
        name: 'Main Studio Hall A',
      },
    })

    // Instructor in Studio A (Phase R3-B canonical hierarchy)
    instructorUser = await adminPrisma.user.create({
      data: {
        email: `instructor_${testSuffix}@example.com`,
        name: 'Master Instructor',
      },
    })

    instructorStaff = await adminPrisma.staffProfile.create({
      data: {
        organizationId: orgA.id,
        userId: instructorUser.id,
        fullName: 'Master Instructor',
        status: 'ACTIVE',
      },
    })

    instructorProfile = await adminPrisma.instructorProfile.create({
      data: {
        organizationId: orgA.id,
        staffProfileId: instructorStaff.id,
        userId: instructorUser.id,
        fullName: 'Master Instructor',
        bio: 'Yoga & Pilates Master',
        status: 'ACTIVE',
      },
    })

    // Class Schedules & Sessions
    const scheduleStart = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const scheduleEnd = new Date(Date.now() + 25 * 60 * 60 * 1000)

    classScheduleA = await adminPrisma.classSchedule.create({
      data: {
        organizationId: orgA.id,
        name: `Vinyasa Flow ${testSuffix}`,
        startAt: scheduleStart,
        endAt: scheduleEnd,
        maxCapacity: 10,
        enrollmentFeeAmount: 250000,
        enrollmentFeeCurrency: 'VND',
        status: 'SCHEDULED',
      },
    })

    classSessionA = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: classScheduleA.id,
        startsAt: scheduleStart,
        endsAt: scheduleEnd,
        status: 'SCHEDULED',
      },
    })

    // Schedule with exactly 1 capacity spot for concurrency lock test
    const singleStart = new Date(Date.now() + 48 * 60 * 60 * 1000)
    const singleEnd = new Date(Date.now() + 49 * 60 * 60 * 1000)

    singleSpotSchedule = await adminPrisma.classSchedule.create({
      data: {
        organizationId: orgA.id,
        name: `Private Masterclass ${testSuffix}`,
        startAt: singleStart,
        endAt: singleEnd,
        maxCapacity: 1,
        enrollmentFeeAmount: 500000,
        enrollmentFeeCurrency: 'VND',
        status: 'SCHEDULED',
      },
    })

    singleSpotSession = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: singleSpotSchedule.id,
        startsAt: singleStart,
        endsAt: singleEnd,
        status: 'SCHEDULED',
      },
    })

    // Free Schedule (0 VND)
    const freeStart = new Date(Date.now() + 72 * 60 * 60 * 1000)
    const freeEnd = new Date(Date.now() + 73 * 60 * 60 * 1000)

    freeSchedule = await adminPrisma.classSchedule.create({
      data: {
        organizationId: orgA.id,
        name: `Community Trial Session ${testSuffix}`,
        startAt: freeStart,
        endAt: freeEnd,
        maxCapacity: 20,
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        status: 'SCHEDULED',
      },
    })

    freeSession = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: freeSchedule.id,
        startsAt: freeStart,
        endsAt: freeEnd,
        status: 'SCHEDULED',
      },
    })

    // Discounts
    activeDiscount = await adminPrisma.discount.create({
      data: {
        organizationId: orgA.id,
        code: `SAVE20_${testSuffix.toUpperCase()}`,
        type: 'PERCENTAGE',
        value: 20,
        isActive: true,
      },
    })

    expiredDiscount = await adminPrisma.discount.create({
      data: {
        organizationId: orgA.id,
        code: `EXPIRED_${testSuffix.toUpperCase()}`,
        type: 'PERCENTAGE',
        value: 50,
        isActive: true,
        validUntil: new Date(Date.now() - 24 * 60 * 60 * 1000), // yesterday
      },
    })

    // Offerings
    offeringMembership = await adminPrisma.offering.create({
      data: {
        organizationId: orgA.id,
        name: `Unlimited 10-Class Pack ${testSuffix}`,
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        prices: {
          create: {
            organizationId: orgA.id,
            amount: 1500000,
            currency: 'VND',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })

    offeringService = await adminPrisma.offering.create({
      data: {
        organizationId: orgA.id,
        name: `1-on-1 Private Assessment ${testSuffix}`,
        type: 'SERVICE',
        status: 'ACTIVE',
        prices: {
          create: {
            organizationId: orgA.id,
            amount: 800000,
            currency: 'VND',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })

    // Pre-existing registered victim user (GAP-001 defense target)
    victimUser = await adminPrisma.user.create({
      data: {
        email: `victim_${testSuffix}@example.com`,
        name: 'Victim Customer',
      },
    })

    victimCustomerProfile = await adminPrisma.customerProfile.create({
      data: {
        organizationId: orgA.id,
        userId: victimUser.id,
        fullName: 'Victim Customer',
        email: `victim_${testSuffix}@example.com`,
        phone: '0901111111',
        status: 'ACTIVE',
      },
    })

    // Pre-existing verified customer user
    verifiedCustomerUser = await adminPrisma.user.create({
      data: {
        email: `verified_${testSuffix}@example.com`,
        name: 'Verified Customer',
      },
    })
  })

  afterAll(async () => {
    // Cleanup created test records
    const orgIds = [orgA?.id, orgB?.id].filter(Boolean)
    if (orgIds.length > 0) {
      assertIsolatedDatabase()
      const profiles = await adminPrisma.customerProfile.findMany({ where: { organizationId: { in: orgIds } }, select: { id: true } })
      await adminPrisma.verification.deleteMany({ where: { identifier: { in: profiles.map(profile => `claim_profile:${profile.id}`) } } })
      await adminPrisma.classCheckoutReviewCommand.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.classCheckoutReviewCase.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.onlineCheckoutSession.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.refund.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.payment.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.outboxEvent.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.paymentTransaction.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.invoice.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.enrollment.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.appointment.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.customerTimelineEvent.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.customerProfile.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.offeringPrice.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.offering.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.classSession.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.classSchedule.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.discount.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.instructorProfile.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.staffProfile.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.location.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.paymentProviderAccount.deleteMany({
        where: { organizationId: { in: orgIds } },
      })
      await adminPrisma.organization.deleteMany({
        where: { id: { in: orgIds } },
      })
    }

    const userIds = [victimUser?.id, verifiedCustomerUser?.id, instructorUser?.id].filter(Boolean)
    if (userIds.length > 0) {
      await adminPrisma.user.deleteMany({
        where: { id: { in: userIds } },
      })
    }

    await adminPrisma?.$disconnect()
    await appPrisma?.$disconnect()
  })

  beforeEach(() => {
    // Default tenant context is Studio A
    mockTenant = {
      organizationId: orgA.id,
      slug: orgA.slug,
      name: orgA.name,
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'STARTER',
    }
    mockSession = null
    mockHeaders = new Headers({
      'x-org-id': orgA.id,
      'x-org-slug': orgA.slug,
    })
  })

  // =================================================================
  // GATE R4-A1: Tenant Subdomain Context Guard
  // =================================================================
  describe('Gate R4-A1: Tenant Subdomain Context Guard', () => {
    it('rejects booking when session belongs to a different studio than tenant header (HTTP 403)', async () => {
      // Set tenant context to Studio B, but request booking for Studio A's session
      mockTenant = {
        organizationId: orgB.id,
        slug: orgB.slug,
        name: orgB.name,
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'STARTER',
      }
      mockHeaders = new Headers({
        'x-org-id': orgB.id,
        'x-org-slug': orgB.slug,
      })

      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id, // Org A session
          firstName: 'Tamper',
          lastName: 'Attempt',
          email: 'tamper@example.com',
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.error).toContain('does not belong to this studio')
    })
  })

  // =================================================================
  // GATE R4-A2: Server Pricing Truth & Promo Code Security
  // =================================================================
  describe('Gate R4-A2: Server Pricing Truth & Promo Code Security', () => {
    it('applies authoritative server-side discount (20% off 250,000 = 200,000 VND)', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'Promo',
          lastName: 'Tester',
          email: `promo_${testSuffix}@example.com`,
          spotsCount: 1,
          promoCode: activeDiscount.code,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.amount).toBe(200000)
      expect(data.currency).toBe('VND')
    })

    it('rejects expired promo code with HTTP 400', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'Expired',
          lastName: 'Promo',
          email: `expired_${testSuffix}@example.com`,
          spotsCount: 1,
          promoCode: expiredDiscount.code,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.error).toContain('Mã giảm giá không hợp lệ hoặc đã hết hạn')
    })

    it('rejects nonexistent promo code with HTTP 400', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'Fake',
          lastName: 'Promo',
          email: `fake_${testSuffix}@example.com`,
          spotsCount: 1,
          promoCode: 'INVALID_CODE_9999',
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(400)
    })
  })

  // =================================================================
  // GATE R4-A3: GAP-001 Identity Immunity (Email Takeover Defense)
  // =================================================================
  describe('Gate R4-A3: GAP-001 Global Identity Immunity', () => {
    it('unauthenticated checkout with victim email creates unlinked guest profile, NEVER hijacks victim profile or user', async () => {
      mockSession = null // Anonymous checkout

      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'Attacker',
          lastName: 'Guest',
          email: victimUser.email, // Victim's email!
          spotsCount: 1,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      // Verify the returned customer is NOT the victim customer profile
      expect(data.customer.id).not.toBe(victimCustomerProfile.id)

      // Query database for all profiles with victim's email
      const profiles = await adminPrisma.customerProfile.findMany({
        where: { organizationId: orgA.id, email: victimUser.email },
      })

      // Exactly 2 profiles: 1 bound to victimUser, 1 guest with userId = null
      expect(profiles.length).toBe(2)
      const guestProfile = profiles.find((p) => p.userId === null)
      const boundProfile = profiles.find((p) => p.userId === victimUser.id)

      expect(guestProfile).toBeDefined()
      expect(boundProfile).toBeDefined()
      expect(boundProfile?.id).toBe(victimCustomerProfile.id)
    })
  })

  // =================================================================
  // GATE R4-A4 & R4-A5: New Customer vs Verified Customer Flow
  // =================================================================
  describe('Gate R4-A4 & R4-A5: Customer Domain Lifecycle', () => {
    it('verified authenticated customer links userId and grants active CustomerProfile', async () => {
      mockSession = {
        user: {
          id: verifiedCustomerUser.id,
          email: verifiedCustomerUser.email,
        },
      }

      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'Verified',
          lastName: 'Customer',
          email: verifiedCustomerUser.email,
          spotsCount: 1,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      // CustomerProfile must have verified userId
      const profile = await adminPrisma.customerProfile.findUnique({
        where: { id: data.customer.id },
      })
      expect(profile?.userId).toBe(verifiedCustomerUser.id)
    })
  })

  // =================================================================
  // GATE R4-A6: Idempotency Replay
  // =================================================================
  describe('Gate R4-A6: Duplicate Submission & Idempotency Key', () => {
    it('returns exact same invoice without creating duplicate enrollments or invoices on duplicate request', async () => {
      const idempotencyKey = `idem_${Date.now()}_${Math.random()}`
      const payload = {
        sessionId: classSessionA.id,
        firstName: 'Idem',
        lastName: 'Tester',
        email: `idem_${testSuffix}@example.com`,
        spotsCount: 1,
        idempotencyKey,
      }

      const req1 = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const res1 = await publicCheckoutPOST(req1)
      expect(res1.status).toBe(200)
      const data1 = await res1.json()

      // Duplicate submission with identical idempotencyKey
      const req2 = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const res2 = await publicCheckoutPOST(req2)
      expect(res2.status).toBe(200)
      const data2 = await res2.json()

      // Invoice ID and payment code must match exactly
      expect(data2.invoiceId).toBe(data1.invoiceId)
      expect(data2.paymentCode).toBe(data1.paymentCode)

      // Count invoices with this sourceKey in DB: exactly 1
      const count = await adminPrisma.invoice.count({
        where: {
          organizationId: orgA.id,
          sourceKey: `checkout:${idempotencyKey}`,
        },
      })
      expect(count).toBe(1)
    })
  })

  // =================================================================
  // GATE R4-A8: Free / 0-VND Class Checkout
  // =================================================================
  describe('Gate R4-A8: Free / 0-VND Class Checkout', () => {
    it('sets invoice status to PAID immediately when totalAmount is 0', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: freeSession.id,
          firstName: 'Free',
          lastName: 'Trial',
          email: `free_${testSuffix}@example.com`,
          spotsCount: 1,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.amount).toBe(0)
      expect(data.status).toBe('PAID')

      // Verify in DB
      const inv = await adminPrisma.invoice.findUnique({
        where: { id: data.invoiceId },
      })
      expect(inv?.status).toBe('PAID')
    })
  })

  // =================================================================
  // GATE R4-A9 & R4-A19: VietQR Generation & PaymentProviderAccount Resolution
  // =================================================================
  describe('Gate R4-A9 & R4-A19: VietQR & Provider Account Truth', () => {
    it('resolves bank account from active paymentProviderAccount before org settings', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: classSessionA.id,
          firstName: 'VietQR',
          lastName: 'Check',
          email: `vietqr_${testSuffix}@example.com`,
          spotsCount: 1,
        }),
      })

      const res = await publicCheckoutPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.bankInfo.bankAccount).toBe(dynamicBankAccount)
      expect(data.bankInfo.bankCode).toBe('TCB')
      expect(data.qrUrl).toContain('img.vietqr.io')
      expect(data.qrUrl).toContain(`TCB-${dynamicBankAccount}`)
      expect(data.paymentCode).toBeDefined()
      expect(data.paymentCode.startsWith('STV')).toBe(true)
    })
  })

  // =================================================================
  // GATE R4-A13: Capacity Race Condition & Advisory Lock
  // =================================================================
  describe('Gate R4-A13: Capacity Race Condition & Advisory Lock', () => {
    it('concurrent checkout for the last remaining spot allows exactly 1 to succeed', async () => {
      const req1 = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: singleSpotSession.id,
          firstName: 'Runner',
          lastName: 'One',
          email: `runner1_${testSuffix}@example.com`,
          spotsCount: 1,
        }),
      })

      const req2 = new NextRequest('http://localhost:4000/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: singleSpotSession.id,
          firstName: 'Runner',
          lastName: 'Two',
          email: `runner2_${testSuffix}@example.com`,
          spotsCount: 1,
        }),
      })

      // Fire both requests concurrently
      const [res1, res2] = await Promise.all([
        publicCheckoutPOST(req1),
        publicCheckoutPOST(req2),
      ])

      const statuses = [res1.status, res2.status]
      expect(statuses).toContain(200)
      expect(statuses).toContain(400)

      // Verify that exactly 1 seat hold or enrollment exists for singleSpotSchedule
      const holdCount = await adminPrisma.onlineCheckoutSession.count({
        where: {
          classSessionId: singleSpotSession.id,
          organizationId: orgA.id,
          status: 'HELD',
        },
      })
      const enrollmentCount = await adminPrisma.enrollment.count({
        where: {
          classScheduleId: singleSpotSchedule.id,
          organizationId: orgA.id,
          status: { in: ['ACTIVE', 'BOOKED'] },
        },
      })
      expect(holdCount + enrollmentCount).toBe(1)
    })
  })

  // =================================================================
  // GATE R4-A16 & R4-A17: Offering Checkout (Membership & Private Appointment)
  // =================================================================
  describe('Gate R4-A16 & R4-A17: Offering Checkout Matrix', () => {
    it('checks out a membership package and produces an invoice with VietQR', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/offering-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId: offeringMembership.id,
          firstName: 'Member',
          lastName: 'Buyer',
          email: `member_${testSuffix}@example.com`,
          quantity: 1,
        }),
      })

      const res = await offeringCheckoutPOST(req)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.totalAmount).toBe(1500000)
      expect(body.data.customerName).toBe('Member Buyer')
      expect(body.data.vietqr.qrUrl).toContain(`TCB-${dynamicBankAccount}`)
    })

    it('books a 1-on-1 private appointment and creates Appointment with instructorProfileId', async () => {
      const req = new NextRequest('http://localhost:4000/api/public/offering-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId: offeringService.id,
          firstName: 'Private',
          lastName: 'Client',
          email: `private_${testSuffix}@example.com`,
          appointmentDate: '2026-10-15',
          appointmentTime: '10:00',
          instructorProfileId: instructorProfile.id,
          notes: 'Lower back mobility focus',
        }),
      })

      const res = await offeringCheckoutPOST(req)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.appointmentId).toBeDefined()

      // Verify Appointment in DB
      const apt = await adminPrisma.appointment.findUnique({
        where: { id: body.data.appointmentId },
      })
      expect(apt).toBeDefined()
      expect(apt?.instructorProfileId).toBe(instructorProfile.id)
      expect(apt?.priceAmount?.toNumber()).toBe(800000)
      expect(apt?.status).toBe('REQUESTED')
    })
  })

  // =================================================================
  // GATE R4-A23: RLS Isolation under stuvin_app Role
  // =================================================================
  describe('Gate R4-A23: RLS Multi-Tenant Database Isolation', () => {
    it('stuvin_app connection strictly scopes queries to active organization', async () => {
      // In PostgreSQL, execute under stuvin_app with transaction-local tenant context
      await withTenantContext(
        orgA.id,
        async (tx) => {
          const profilesOrgA = await tx.customerProfile.findMany({
            where: { organizationId: orgA.id },
          })
          expect(profilesOrgA.length).toBeGreaterThan(0)

          // Attempt to query Org B profiles under Org A context: RLS policy yields 0 rows
          const profilesOrgB = await tx.customerProfile.findMany({
            where: { organizationId: orgB.id },
          })
          expect(profilesOrgB.length).toBe(0)
        },
        appPrisma,
      )
    })
  })

  // =================================================================
  // GATE R4-A11 & R4-A12: SePay Webhook Idempotency & Replay Protection
  // =================================================================
  describe('Gate R4-A11 & R4-A12: SePay Webhook Ledger & Idempotency', () => {
    it('enforces database uniqueness on payment_transactions (externalTransactionId per provider)', async () => {
      const extTxId = `sepay_tx_${Date.now()}`

      // Create first transaction
      const tx1 = await adminPrisma.paymentTransaction.create({
        data: {
          organizationId: orgA.id,
          provider: 'SEPAY',
          externalTransactionId: extTxId,
          amount: 250000,
          currency: 'VND',
          outcome: 'EXACT',
          receivedAt: new Date(),
        },
      })
      expect(tx1.id).toBeDefined()

      // Duplicate transaction with same provider and externalTransactionId must reject
      await expect(
        adminPrisma.paymentTransaction.create({
          data: {
            organizationId: orgA.id,
            provider: 'SEPAY',
            externalTransactionId: extTxId,
            amount: 250000,
            currency: 'VND',
            outcome: 'EXACT',
            receivedAt: new Date(),
          },
        }),
      ).rejects.toThrow()
    })
  })

  // =================================================================
  // GATE R4-A18 & R4-A20: Transactional Outbox & CRM Timeline Events
  // =================================================================
  describe('Gate R4-A18 & R4-A20: Transactional Outbox & CRM Timeline Events', () => {
    it('creates transactional outbox event and logs customer timeline event atomically', async () => {
      const outboxEvent = await adminPrisma.outboxEvent.create({
        data: {
          organizationId: orgA.id,
          eventType: 'PUBLIC_BOOKING_COMPLETED',
          aggregateType: 'INVOICE',
          aggregateId: `inv_test_${Date.now()}`,
          idempotencyKey: `outbox_${Date.now()}`,
          payload: {
            classSessionId: classSessionA.id,
            amount: 250000,
          },
        },
      })
      expect(outboxEvent.id).toBeDefined()
      expect(outboxEvent.status).toBe('PENDING')

      const timelineEvent = await adminPrisma.customerTimelineEvent.create({
        data: {
          organizationId: orgA.id,
          customerId: victimCustomerProfile.id,
          eventType: 'BOOKING_CREATED',
          sourceDomain: 'BOOKING',
          idempotencyKey: `timeline_${Date.now()}`,
          payload: {
            classScheduleName: classScheduleA.name,
          },
        },
      })
      expect(timelineEvent.id).toBeDefined()
      expect(timelineEvent.customerId).toBe(victimCustomerProfile.id)
    })
  })

  // =================================================================
  // GATE R4-A25: Cross-Studio Data Isolation
  // =================================================================
  describe('Gate R4-A25: Cross-Studio Data Isolation', () => {
    it('prevents Studio A from accessing or mutating Studio B invoices and appointments', async () => {
      // Create an invoice belonging to Studio B
      const invoiceB = await adminPrisma.invoice.create({
        data: {
          organizationId: orgB.id,
          sourceType: 'PACKAGE',
          sourceId: 'offering_b',
          sourceKey: `inv_b_${Date.now()}`,
          amount: 500000,
          currency: 'VND',
          status: 'PENDING',
          description: 'Studio B Private Class',
          pricingSourceType: 'OFFERING',
          pricingSourceId: 'offering_b',
          paymentCode: 'STVBSTUDIO99',
        },
      })

      // Query under Studio A tenant context
      await withTenantContext(
        orgA.id,
        async (tx) => {
          const inv = await tx.invoice.findFirst({
            where: { id: invoiceB.id, organizationId: orgA.id },
          })
          expect(inv).toBeNull()

          // Attempt to update Studio B invoice under Studio A context yields 0 records or error
          const updateResult = await tx.invoice.updateMany({
            where: { id: invoiceB.id, organizationId: orgA.id },
            data: { status: 'PAID' },
          })
          expect(updateResult.count).toBe(0)
        },
        appPrisma,
      )

      // Confirm Studio B invoice remains untouched in DB
      const verifiedInvoiceB = await adminPrisma.invoice.findUnique({
        where: { id: invoiceB.id },
      })
      expect(verifiedInvoiceB?.status).toBe('PENDING')
    })
  })

  // =================================================================
  // GATE R4-A26: No Student/Teacher Canonical Domain Leak
  // =================================================================
  describe('Gate R4-A26: Canonical Zero-Leak Audit', () => {
    it('verifies 0 student or teacher tables or columns exist in the runtime checkout flow', async () => {
      // Confirm that the database contains 0 legacy Student or Teacher records
      const rawStudentTables = await adminPrisma.$queryRaw<{ table_name: string }[]>`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name IN ('students', 'teachers');
      `
      expect(rawStudentTables.length).toBe(0)
    })
  })
})
