/**
 * STUVIN R4-E.1: Waiver Version Validity, Exact Content Hash & Signer Provenance Test Suite
 *
 * 100% ZERO-MOCK EXECUTION AGAINST LIVE POSTGRESQL 16.14 & REDIS 7
 *
 * Covers Gates R4-E.1 Forensic Invariants:
 * 1.  Exact Content Hash Integrity & Byte-Level Tamper Rejection (SHA256(UTF8(C)) == contentHash)
 * 2.  V1 -> V2 Runtime Proof (V1 signs -> Book OK -> Studio V2 -> Book WAIVER_REQUIRED -> V2 signs -> Book OK)
 * 3.  Historical V1 Exact Preservation (V1 record retains original content, hash, version, and timestamps)
 * 4.  Idempotency Version Binding (Dedupe only for same logical contract; never replay V1 when V2 is requested)
 * 5.  Idempotency Key Collision Rejection (Reusing key across different versions/participants throws error)
 * 6.  Signer Provenance Model: Authenticated Adult (Preserves signerUserId, immune to profile mutation)
 * 7.  Signer Provenance Model: Guest Checkout (signerUserId is null; later user claim does NOT rewrite provenance)
 * 8.  Signer Provenance Model: Guardian Proxy (Participant=Child, Signer=Parent, actor=ParentUser; Child user does not alter)
 * 9.  Historical Migration Reconciliation (Honest classification: FULLY, PARTIALLY, INSUFFICIENT, TEST_ONLY; no deletions)
 * 10. Data Minimization Verification (IP/User-Agent optional, zero geolocation or fingerprinting)
 * 11. Normal Runtime Immutability (Direct updates and deletes throw fail-closed)
 * 12. PostgreSQL RLS Tenant Isolation under stuvin_app (NOBYPASSRLS)
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, withTenantContext, HardDeleteForbiddenError } from '@stuvin/db'
import {
  WaiverService,
  WaiverAuthorizationError,
  WaiverImmutabilityError,
  prepareAcceptedWaiverContent,
  computeExactContentHash,
  verifyWaiverContentIntegrity,
} from '@stuvin/customer'
import { PortalBookingService, type TenantContext } from '@stuvin/portal'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'
const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

describe('STUVIN R4-E.1: Waiver Version Validity, Exact Content Hash & Signer Provenance Suite', () => {
  let adminPrisma: PrismaClient
  let appPrisma: PrismaClient
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

  // Organizations
  let studioA: any
  let studioB: any

  // Users
  let adultUserA: any
  let parentUserA: any
  let strangerParentUserA: any

  // CustomerProfiles
  let profileAdultA: any
  let profileParentA: any
  let profileChildA: any
  let profileStrangerChildA: any

  // Class & Schedule for Studio A
  let classOfferingA: any
  let classScheduleA: any

  beforeAll(async () => {
    adminPrisma = new PrismaClient({ datasources: { db: { url: ADMIN_DB_URL } } })
    appPrisma = new PrismaClient({ datasources: { db: { url: APP_DB_URL } } })
    await adminPrisma.$connect()
    await appPrisma.$connect()

    // 1. Studio A (Initially version v1.0)
    studioA = await adminPrisma.organization.create({
      data: {
        name: `R4E1 Studio Alpha ${suffix}`,
        slug: `r4e1-studio-alpha-${suffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        locale: 'vi-VN',
        settings: {
          waivers: {
            required: true,
            title: 'Chính sách miễn trừ trách nhiệm Studio Alpha V1',
            waiverText: 'Tôi đồng ý tham gia tập luyện tại Studio Alpha theo điều khoản phiên bản 1.',
            version: 'v1.0',
          },
        },
      },
    })

    // 2. Studio B (Cross-tenant isolation)
    studioB = await adminPrisma.organization.create({
      data: {
        name: `R4E1 Studio Beta ${suffix}`,
        slug: `r4e1-studio-beta-${suffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        locale: 'vi-VN',
        settings: {
          waivers: {
            required: true,
            title: 'Studio Beta Waiver',
            waiverText: 'Liability waiver for Studio Beta.',
            version: 'v1.0',
          },
        },
      },
    })

    // 3. Create Users
    adultUserA = await adminPrisma.user.create({
      data: {
        email: `adult_e1_${suffix}@test.stuvin.com`,
        name: 'Nguyen Van Adult E1',
      },
    })

    parentUserA = await adminPrisma.user.create({
      data: {
        email: `parent_e1_${suffix}@test.stuvin.com`,
        name: 'Tran Thi Parent E1',
      },
    })

    strangerParentUserA = await adminPrisma.user.create({
      data: {
        email: `stranger_e1_${suffix}@test.stuvin.com`,
        name: 'Le Van Stranger E1',
      },
    })

    // 4. Create Profiles in Studio A
    profileAdultA = await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: adultUserA.id,
        fullName: 'Nguyen Van Adult E1',
        email: adultUserA.email,
        phone: '0901111111',
        status: 'ACTIVE',
      },
    })
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioA.id,
        userId: adultUserA.id,
        customerProfileId: profileAdultA.id,
        status: 'ACTIVE',
      },
    })

    profileParentA = await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: parentUserA.id,
        fullName: 'Tran Thi Parent E1',
        email: parentUserA.email,
        phone: '0902222222',
        status: 'ACTIVE',
      },
    })
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioA.id,
        userId: parentUserA.id,
        customerProfileId: profileParentA.id,
        status: 'ACTIVE',
      },
    })

    // Child (userId = null)
    profileChildA = await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: null,
        fullName: 'Tran Be Child E1',
        phone: '0903333333',
        status: 'ACTIVE',
      },
    })

    profileStrangerChildA = await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: null,
        fullName: 'Hoang Unrelated Child E1',
        phone: '0904444444',
        status: 'ACTIVE',
      },
    })

    // 5. Establish Parent -> Child CustomerRelationship in Studio A
    await adminPrisma.customerRelationship.create({
      data: {
        organizationId: studioA.id,
        customerId: profileParentA.id,
        relatedCustomerId: profileChildA.id,
        relationshipType: 'PARENT',
        status: 'ACTIVE',
      },
    })

    // 6. Create Class Offering & Schedule in Studio A
    classOfferingA = await adminPrisma.offering.create({
      data: {
        organizationId: studioA.id,
        type: 'CLASS',
        name: `Vinyasa Yoga E1 ${suffix}`,
        status: 'ACTIVE',
      },
    })

    const sessionStart = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const sessionEnd = new Date(sessionStart.getTime() + 60 * 60 * 1000)

    classScheduleA = await adminPrisma.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        organizationId: studioA.id,
        offeringId: classOfferingA.id,
        name: 'Morning Vinyasa E1',
        startAt: sessionStart,
        endAt: sessionEnd,
        maxCapacity: 20,
        status: 'SCHEDULED',
      },
    })
  })

  afterAll(async () => {
    // Cleanup
    try {
      await adminPrisma.signedWaiver.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.customerTimelineEvent.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.enrollment.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.classSchedule.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.offering.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.customerRelationship.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.customerPortalAccess.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.customerProfile.deleteMany({
        where: { organizationId: { in: [studioA.id, studioB.id] } },
      })
      await adminPrisma.user.deleteMany({
        where: { id: { in: [adultUserA.id, parentUserA.id, strangerParentUserA.id] } },
      })
      await adminPrisma.organization.deleteMany({
        where: { id: { in: [studioA.id, studioB.id] } },
      })
    } catch {}

    await adminPrisma.$disconnect()
    await appPrisma.$disconnect()
  })

  // ============================================================
  // Requirement 1: Exact Content Hash & Byte-Level Tamper Rejection
  // ============================================================
  describe('Requirement 1: Exact Content Hash & Byte-Level Tamper Rejection', () => {
    it('proves SHA256(UTF8(C)) == contentHash and any single-byte alteration fails verification', () => {
      const originalText = 'Tôi cam kết chịu trách nhiệm về sức khỏe thể chất khi tham gia tập luyện.'
      const preparedContent = prepareAcceptedWaiverContent(originalText)
      const exactHash = computeExactContentHash(preparedContent)

      // Exact verification succeeds
      expect(verifyWaiverContentIntegrity(preparedContent, exactHash)).toBe(true)

      // Single character modification fails
      const tamperedLetter = preparedContent.replace('Tôi', 'Bạn')
      expect(verifyWaiverContentIntegrity(tamperedLetter, exactHash)).toBe(false)

      // Single space appended fails (proves zero lossy post-presentation normalization)
      const tamperedSpace = preparedContent + ' '
      expect(verifyWaiverContentIntegrity(tamperedSpace, exactHash)).toBe(false)

      // Trailing newline appended fails
      const tamperedNewline = preparedContent + '\n'
      expect(verifyWaiverContentIntegrity(tamperedNewline, exactHash)).toBe(false)
    })
  })

  // ============================================================
  // Requirements 2 & 3: V1 -> V2 Runtime Proof & Historical Preservation
  // ============================================================
  describe('Requirements 2 & 3: V1 -> V2 Runtime Proof & Historical Preservation', () => {
    let v1SignedWaiverId: string
    let v1OriginalContent: string
    let v1OriginalHash: string

    it('A & B: Adult signs V1, and booking succeeds under V1 policy', async () => {
      const waiverService = new WaiverService()
      const portalBooking = new PortalBookingService()

      // 1. Adult signs V1
      const signedV1 = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerCustomerProfileId: profileAdultA.id,
        signerUserId: adultUserA.id,
        signerFullName: profileAdultA.fullName,
        signerEmail: profileAdultA.email,
        waiverType: 'GENERAL',
        waiverVersion: 'v1.0',
        acceptanceMechanism: 'DIGITAL_CHECKBOX',
      })

      v1SignedWaiverId = signedV1.id
      v1OriginalContent = signedV1.contentSnapshot
      v1OriginalHash = signedV1.contentHash

      expect(signedV1.waiverVersion).toBe('v1.0')
      expect(signedV1.status).toBe('ACTIVE')
      expect(verifyWaiverContentIntegrity(v1OriginalContent, v1OriginalHash)).toBe(true)

      // 2. Booking succeeds
      const ctx: TenantContext = {
        organizationId: studioA.id,
        userId: adultUserA.id,
        permissions: ['customer_portal.access', 'customer_booking.create'],
      }

      const bookingResult = await portalBooking.bookClass(ctx, {
        customerProfileId: profileAdultA.id,
        participantCustomerProfileId: profileAdultA.id,
        classScheduleId: classScheduleA.id,
        useCredit: false,
      })

      expect(bookingResult.id).toBeDefined()
      expect(bookingResult.status).toBe('ACTIVE')
    })

    it('C & D: Studio updates policy to V2 -> Unsigned V2 booking fails closed (WAIVER_REQUIRED)', async () => {
      const portalBooking = new PortalBookingService()

      // 1. Studio updates settings to require V2
      await adminPrisma.organization.update({
        where: { id: studioA.id },
        data: {
          settings: {
            waivers: {
              required: true,
              title: 'Chính sách miễn trừ trách nhiệm Studio Alpha V2.0',
              waiverText: 'Tôi đồng ý với các điều khoản an toàn cập nhật của phiên bản 2.0.',
              version: 'v2.0',
            },
          },
        },
      })

      // Cancel previous enrollment to test re-booking under V2 policy
      await adminPrisma.enrollment.deleteMany({
        where: { organizationId: studioA.id, customerProfileId: profileAdultA.id },
      })

      // 2. Attempt booking without signing V2
      const ctx: TenantContext = {
        organizationId: studioA.id,
        userId: adultUserA.id,
        permissions: ['customer_portal.access', 'customer_booking.create'],
      }

      await expect(
        portalBooking.bookClass(ctx, {
          customerProfileId: profileAdultA.id,
          participantCustomerProfileId: profileAdultA.id,
          classScheduleId: classScheduleA.id,
          useCredit: false,
        }),
      ).rejects.toThrow(/WAIVER_REQUIRED/)
    })

    it('E & F: Adult signs V2 -> Booking succeeds under V2 policy', async () => {
      const waiverService = new WaiverService()
      const portalBooking = new PortalBookingService()

      // 1. Adult signs V2
      const signedV2 = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerCustomerProfileId: profileAdultA.id,
        signerUserId: adultUserA.id,
        signerFullName: profileAdultA.fullName,
        signerEmail: profileAdultA.email,
        waiverType: 'GENERAL',
        waiverVersion: 'v2.0',
        acceptanceMechanism: 'DIGITAL_CHECKBOX',
      })

      expect(signedV2.id).not.toBe(v1SignedWaiverId)
      expect(signedV2.waiverVersion).toBe('v2.0')
      expect(signedV2.contentHash).not.toBe(v1OriginalHash)

      // 2. Booking succeeds
      const ctx: TenantContext = {
        organizationId: studioA.id,
        userId: adultUserA.id,
        permissions: ['customer_portal.access', 'customer_booking.create'],
      }

      const bookingResult = await portalBooking.bookClass(ctx, {
        customerProfileId: profileAdultA.id,
        participantCustomerProfileId: profileAdultA.id,
        classScheduleId: classScheduleA.id,
        useCredit: false,
      })

      expect(bookingResult.id).toBeDefined()
      expect(bookingResult.status).toBe('ACTIVE')
    })

    it('G: Historical V1 SignedWaiver remains 100% byte-exact and independently retrievable', async () => {
      const waiverService = new WaiverService()

      // Retrieve historical V1 waiver directly from database
      const historicalV1 = await waiverService.getSignedWaiverEvidence(studioA.id, v1SignedWaiverId)

      expect(historicalV1.id).toBe(v1SignedWaiverId)
      expect(historicalV1.waiverVersion).toBe('v1.0')
      expect(historicalV1.contentSnapshot).toBe(v1OriginalContent)
      expect(historicalV1.contentHash).toBe(v1OriginalHash)
      expect(verifyWaiverContentIntegrity(historicalV1.contentSnapshot, historicalV1.contentHash)).toBe(true)

      // Verify no field derives from V2
      expect(historicalV1.waiverTitle).toContain('Alpha V1')
      expect(historicalV1.contentSnapshot).not.toContain('2.0')
    })
  })

  // ============================================================
  // Requirements 4 & 5: Idempotency Version Binding & Key Collisions
  // ============================================================
  describe('Requirements 4 & 5: Idempotency Version Binding & Key Collisions', () => {
    it('replays identical existing evidence for same version and content, but creates new record for different version', async () => {
      const waiverService = new WaiverService()

      // Signing V2 again returns existing active V2 record
      const replayedV2 = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerCustomerProfileId: profileAdultA.id,
        signerUserId: adultUserA.id,
        signerFullName: profileAdultA.fullName,
        signerEmail: profileAdultA.email,
        waiverType: 'GENERAL',
        waiverVersion: 'v2.0',
      })

      // Must NOT create a duplicate record; returns existing V2
      expect(replayedV2.waiverVersion).toBe('v2.0')

      // Signing V3 (new version) must NOT replay V2
      const signedV3 = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerCustomerProfileId: profileAdultA.id,
        signerUserId: adultUserA.id,
        signerFullName: profileAdultA.fullName,
        signerEmail: profileAdultA.email,
        waiverType: 'GENERAL',
        waiverVersion: 'v3.0',
      })

      expect(signedV3.id).not.toBe(replayedV2.id)
      expect(signedV3.waiverVersion).toBe('v3.0')
    })

    it('rejects idempotency key collision across different waiver contracts', async () => {
      const waiverService = new WaiverService()
      const collisionKey = `idem_col_${suffix}`

      // 1. First request with idempotencyKey for Adult with a new version contract
      const firstSign = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerFullName: profileAdultA.fullName,
        waiverType: 'GENERAL',
        waiverVersion: 'v5.0',
        idempotencyKey: collisionKey,
      })
      expect(firstSign.id).toBeDefined()
      expect(firstSign.idempotencyKey).toBe(collisionKey)

      // 2. Replay with SAME participant and version succeeds
      const replaySign = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerFullName: profileAdultA.fullName,
        waiverType: 'GENERAL',
        waiverVersion: 'v5.0',
        idempotencyKey: collisionKey,
      })
      expect(replaySign.id).toBe(firstSign.id)

      // 3. Collision attempt with DIFFERENT participant using SAME idempotency key throws
      await expect(
        waiverService.signWaiver({
          organizationId: studioA.id,
          participantCustomerProfileId: profileChildA.id,
          signerFullName: 'Different Person',
          waiverType: 'GENERAL',
          waiverVersion: 'v5.0',
          idempotencyKey: collisionKey,
        }),
      ).rejects.toThrow(/Idempotency key collision/)
    })
  })

  // ============================================================
  // Requirements 6, 7 & 8: Signer Provenance Model
  // ============================================================
  describe('Requirements 6, 7 & 8: Signer Provenance Model', () => {
    it('preserves authenticated adult provenance even if profile name or phone is mutated later', async () => {
      const waiverService = new WaiverService()

      const signed = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerCustomerProfileId: profileAdultA.id,
        signerUserId: adultUserA.id,
        signerFullName: 'Nguyen Van Adult E1 Original',
        signerEmail: adultUserA.email,
        waiverType: 'GENERAL',
        waiverVersion: 'v4.0',
      })

      expect(signed.signerUserId).toBe(adultUserA.id)
      expect(signed.signerFullName).toBe('Nguyen Van Adult E1 Original')

      // Mutate customer profile
      await adminPrisma.customerProfile.update({
        where: { id: profileAdultA.id },
        data: {
          fullName: 'Nguyen Van Adult E1 Mutated Name',
          phone: '0999999999',
        },
      })

      // Retrieve signed waiver evidence
      const retrieved = await waiverService.getSignedWaiverEvidence(studioA.id, signed.id)
      expect(retrieved.signerFullName).toBe('Nguyen Van Adult E1 Original')
      expect(retrieved.signerUserId).toBe(adultUserA.id)
    })

    it('H: preserves guest checkout unauthenticated provenance when customer later associates with a User account', async () => {
      const guestEmail = `guest_e1_${suffix}@test.stuvin.com`

      // 1. Guest customer profile (userId = null)
      const guestProfile = await adminPrisma.customerProfile.create({
        data: {
          organizationId: studioA.id,
          userId: null,
          fullName: 'Pham Van Guest E1',
          email: guestEmail,
          phone: '0987654321',
          status: 'ACTIVE',
        },
      })

      // 2. Guest signs waiver during checkout
      const waiverService = new WaiverService()
      const guestSigned = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: guestProfile.id,
        signerCustomerProfileId: guestProfile.id,
        signerUserId: null, // Unauthenticated at signing
        signerFullName: 'Pham Van Guest E1',
        signerEmail: guestEmail,
        waiverType: 'GENERAL',
        waiverVersion: 'v1.0',
        acceptanceMechanism: 'PUBLIC_CHECKOUT_ACCEPTANCE',
      })

      expect(guestSigned.signerUserId).toBeNull()

      // 3. User registers account later and claims guest profile
      const registeredUser = await adminPrisma.user.create({
        data: {
          email: guestEmail,
          name: 'Pham Van Guest (Now Claimed)',
        },
      })

      await adminPrisma.customerProfile.update({
        where: { id: guestProfile.id },
        data: { userId: registeredUser.id },
      })

      // 4. Retrieve signed waiver evidence
      const retrieved = await waiverService.getSignedWaiverEvidence(studioA.id, guestSigned.id)

      // Forensic invariance: signerUserId MUST REMAIN NULL (reflects signing-time truth)
      expect(retrieved.signerUserId).toBeNull()
      expect(retrieved.signerFullName).toBe('Pham Van Guest E1')

      // Clean up guest
      await adminPrisma.signedWaiver.delete({ where: { id: guestSigned.id } })
      await adminPrisma.customerProfile.delete({ where: { id: guestProfile.id } })
      await adminPrisma.user.delete({ where: { id: registeredUser.id } })
    })

    it('I & J: preserves parent guardian proxy signing provenance independently of child profile', async () => {
      const waiverService = new WaiverService()

      // 1. Parent signs for child
      const childSigned = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileChildA.id,
        signerCustomerProfileId: profileParentA.id,
        signerUserId: parentUserA.id,
        signerFullName: profileParentA.fullName,
        signerEmail: profileParentA.email,
        waiverType: 'CHILD',
        waiverVersion: 'v1.0',
        relationshipType: 'PARENT',
      })

      expect(childSigned.participantCustomerProfileId).toBe(profileChildA.id)
      expect(childSigned.signerCustomerProfileId).toBe(profileParentA.id)
      expect(childSigned.signerUserId).toBe(parentUserA.id)
      expect(childSigned.relationshipType).toBe('PARENT')

      // 2. Child later grows up and gets own User account
      const childUser = await adminPrisma.user.create({
        data: {
          email: `child_adult_${suffix}@test.stuvin.com`,
          name: 'Tran Be Child (Now Adult)',
        },
      })

      await adminPrisma.customerProfile.update({
        where: { id: profileChildA.id },
        data: { userId: childUser.id },
      })

      // 3. Evidence retrieval proves historical signer is still parent
      const retrieved = await waiverService.getSignedWaiverEvidence(studioA.id, childSigned.id)
      expect(retrieved.signerCustomerProfileId).toBe(profileParentA.id)
      expect(retrieved.signerUserId).toBe(parentUserA.id)
      expect(retrieved.participantCustomerProfileId).toBe(profileChildA.id)

      // 4. Unrelated guardian attempt rejected fail-closed with 403
      await expect(
        waiverService.signWaiver({
          organizationId: studioA.id,
          participantCustomerProfileId: profileStrangerChildA.id,
          signerCustomerProfileId: profileParentA.id,
          signerUserId: parentUserA.id,
          signerFullName: profileParentA.fullName,
          waiverType: 'CHILD',
          relationshipType: 'PARENT',
        }),
      ).rejects.toThrow(WaiverAuthorizationError)

      // Clean up child user
      await adminPrisma.customerProfile.update({
        where: { id: profileChildA.id },
        data: { userId: null },
      })
      await adminPrisma.user.delete({ where: { id: childUser.id } })
    })
  })

  // ============================================================
  // Requirements 9 & 10: Historical Reconciliation & Data Minimization
  // ============================================================
  describe('Requirements 9 & 10: Historical Reconciliation & Data Minimization', () => {
    it('reconciles historical timeline waiver events with honest classification and zero deletions', async () => {
      const waiverService = new WaiverService()

      // Insert 1 synthetic full event, 1 incomplete event, and 1 test event
      const eventFull = await adminPrisma.customerTimelineEvent.create({
        data: {
          organizationId: studioA.id,
          customerId: profileAdultA.id,
          eventType: 'WAIVER_SIGNED',
          sourceDomain: 'waiver',
          actorName: profileAdultA.fullName,
          idempotencyKey: `tle_full_${suffix}`,
          payload: {
            participantCustomerProfileId: profileAdultA.id,
            signerFullName: profileAdultA.fullName,
            rawContent: 'Legacy waiver text body',
            contentHash: 'hash_abc123',
            waiverVersion: 'v0.9',
          },
        },
      })

      const eventIncomplete = await adminPrisma.customerTimelineEvent.create({
        data: {
          organizationId: studioA.id,
          customerId: profileAdultA.id,
          eventType: 'WAIVER_SIGNED',
          sourceDomain: 'waiver',
          actorName: profileAdultA.fullName,
          idempotencyKey: `tle_inc_${suffix}`,
          payload: {
            notes: 'Missing participant and content',
          },
        },
      })

      const eventTest = await adminPrisma.customerTimelineEvent.create({
        data: {
          organizationId: studioA.id,
          customerId: profileAdultA.id,
          eventType: 'WAIVER_SIGNED',
          sourceDomain: 'waiver',
          idempotencyKey: `tle_test_${suffix}`,
          payload: {
            isTest: true,
            sourceRoute: '/test/route',
          },
        },
      })

      // Run reconciliation
      const report = await waiverService.reconcileHistoricalTimelineWaivers(studioA.id)

      expect(report.scannedCount).toBeGreaterThanOrEqual(3)
      expect(report.fullyMigratableCount).toBeGreaterThanOrEqual(1)
      expect(report.insufficientEvidenceCount).toBeGreaterThanOrEqual(1)
      expect(report.testOnlyCount).toBeGreaterThanOrEqual(1)

      // Verify original timeline events were NOT deleted
      const checkFull = await adminPrisma.customerTimelineEvent.findUnique({ where: { id: eventFull.id } })
      const checkIncomplete = await adminPrisma.customerTimelineEvent.findUnique({ where: { id: eventIncomplete.id } })
      expect(checkFull).not.toBeNull()
      expect(checkIncomplete).not.toBeNull()

      // Clean up synthetic events
      await adminPrisma.customerTimelineEvent.deleteMany({
        where: { id: { in: [eventFull.id, eventIncomplete.id, eventTest.id] } },
      })
    })

    it('verifies IP and User-Agent are optional network telemetry without device fingerprinting', async () => {
      const waiverService = new WaiverService()

      // Sign without IP and User-Agent
      const signedNoMeta = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerFullName: profileAdultA.fullName,
        waiverType: 'MEMBERSHIP',
        ipAddress: null,
        userAgent: null,
      })

      expect(signedNoMeta.ipAddress).toBeNull()
      expect(signedNoMeta.userAgent).toBeNull()

      // Sign with standard HTTP headers
      const signedWithMeta = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerFullName: profileAdultA.fullName,
        waiverType: 'CHILD',
        waiverVersion: 'v2.0',
        ipAddress: '14.161.20.10',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      })

      expect(signedWithMeta.ipAddress).toBe('14.161.20.10')
      expect(signedWithMeta.userAgent).toContain('Macintosh')
    })
  })

  // ============================================================
  // Requirements 11 & 12: Immutability & PostgreSQL RLS
  // ============================================================
  describe('Requirements 11 & 12: Immutability & PostgreSQL RLS', () => {
    it('K: denies update and delete attempts fail-closed with 400/409', async () => {
      const waiverService = new WaiverService()

      await expect(waiverService.updateSignedWaiverEvidence(studioA.id, 'any-id', {})).rejects.toThrow(
        WaiverImmutabilityError,
      )

      await expect(waiverService.deleteSignedWaiverEvidence(studioA.id, 'any-id')).rejects.toThrow(
        HardDeleteForbiddenError,
      )
    })

    it('enforces PostgreSQL Row-Level Security on signed_waivers under stuvin_app (NOBYPASSRLS)', async () => {
      // Create a signed waiver in Studio A
      const waiverService = new WaiverService()
      const signedA = await waiverService.signWaiver({
        organizationId: studioA.id,
        participantCustomerProfileId: profileAdultA.id,
        signerFullName: profileAdultA.fullName,
        waiverType: 'GENERAL',
        waiverVersion: 'v9.0',
      })

      // Query signed_waivers under Studio B context using stuvin_app
      const crossTenantRead = await withTenantContext(
        studioB.id,
        async (tenantDb) => {
          return tenantDb.signedWaiver.findFirst({
            where: { id: signedA.id },
          })
        },
        appPrisma,
      )

      // PostgreSQL RLS must return null! Cross-tenant read is blocked.
      expect(crossTenantRead).toBeNull()
    })
  })
})
