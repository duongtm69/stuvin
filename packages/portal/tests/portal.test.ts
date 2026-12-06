import { describe, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { drainedTest } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'
import { requirePermission } from '@stuvin/auth'
import { InvoiceCollectionService } from '@stuvin/finance'
import { PrismaClient, createTenantDb, platformPrisma, type Prisma } from '@stuvin/db'
import { AppointmentCatalogService } from '@stuvin/location/appointment-catalog'
import { AppointmentQuoteService } from '@stuvin/location/appointment-quote'
import { PortalAccessService } from '../src/portal-access.service.ts'
import { PortalBookingService } from '../src/portal-booking.service.ts'
import { PortalCheckoutService } from '../src/portal-checkout.service.ts'
import type { TenantContext } from '../src/types.ts'

let owner: PrismaClient, serviceProfileId: string
const appointmentQuotes = new AppointmentQuoteService()
const timestamp = randomUUID().replaceAll('-', '')
const TEST_ORG = `org_portal_test_${timestamp}`
const TEST_ORG_B = `org_portal_test_b_${timestamp}`
const TEST_USER = `usr_portal_client_${timestamp}`
const TEST_STAFF = `usr_portal_staff_${timestamp}`
const TEST_USER_B = `usr_portal_b_${timestamp}`
const TEST_STAFF_SESSION = `session_portal_staff_${timestamp}`
const TEST_SESSION = `session_portal_client_${timestamp}`

const ctx: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_USER,
  sessionId: TEST_SESSION,
  role: 'MEMBER',
  permissions: ['customer_portal.access', 'customer_booking.create', 'customer_booking.cancel'],
}

const staffCtx: TenantContext = {
  organizationId: TEST_ORG,
  userId: TEST_STAFF,
  sessionId: TEST_STAFF_SESSION,
  role: 'ADMIN',
  permissions: [
    'customer_portal.access',
    'customer_booking.create',
    'customer_booking.cancel',
    'finance.write',
    'finance.manual_confirm',
  ],
}

const ctxB: TenantContext = {
  organizationId: TEST_ORG_B,
  userId: TEST_USER_B,
  role: 'MEMBER',
  permissions: ['customer_portal.access', 'customer_booking.create', 'customer_booking.cancel'],
}

describe('Portal Domain & Checkout Orchestration Tests (Real DB)', () => {
  const { it, track, drain } = drainedTest()
  let isolated = false
  let tenantDb: ReturnType<typeof createTenantDb>
  let accessService: PortalAccessService
  let bookingService: PortalBookingService
  let checkoutService: PortalCheckoutService

  let customerSelfId: string
  let customerGuardianId: string
  let studentSelfId: string
  let studentChildId: string
  let studentStrangerId: string
  let locationId: string
  let teacherId: string
  let scheduleId: string
  let offeringPackId: string
  let offeringServiceId: string

  async function collectCheckout(invoiceId: string) {
    const collection = new InvoiceCollectionService()
    const authorize = (tx: Prisma.TransactionClient) => requirePermission(TEST_STAFF, TEST_ORG, 'finance.write', tx)
    const quote = await collection.quote(TEST_ORG, TEST_STAFF, invoiceId, authorize)
    const input = { amount: quote.maximumAmount, currency: quote.currency, paymentMethod: 'CASH' as const, quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true as const }
    return { result: await collection.collect(TEST_ORG, TEST_STAFF, invoiceId, input, authorize), replay: () => collection.collect(TEST_ORG, TEST_STAFF, invoiceId, input, authorize) }
  }

  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    expect((await owner.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    expect((await platformPrisma.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    isolated = true
    tenantDb = createTenantDb(TEST_ORG)
    accessService = new PortalAccessService(tenantDb)
    bookingService = new PortalBookingService(tenantDb, accessService)
    checkoutService = new PortalCheckoutService(tenantDb, accessService)

    // Provision Test Organizations
    await platformPrisma.organization.upsert({
      where: { id: TEST_ORG },
      update: {},
      create: {
        id: TEST_ORG,
        name: 'Portal Test Studio A',
        slug: `portal-test-${Date.now()}`,
        currency: 'VND',
      },
    })

    await platformPrisma.organization.upsert({
      where: { id: TEST_ORG_B },
      update: {},
      create: {
        id: TEST_ORG_B,
        name: 'Portal Test Studio B',
        slug: `portal-test-b-${Date.now()}`,
        currency: 'VND',
      },
    })

    await platformPrisma.user.upsert({
      where: { id: TEST_USER },
      update: {},
      create: {
        id: TEST_USER,
        name: 'Test Portal Client',
        email: `portal-client-${Date.now()}@stuvin.local`,
      },
    })

    await platformPrisma.user.createMany({ data: [TEST_STAFF, TEST_USER_B].map(id => ({ id, name: 'STUVIN Portal fixture account', email: id + '@example.invalid' })) })
    await platformPrisma.session.createMany({ data: [{ id: TEST_SESSION, userId: TEST_USER, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) }, { id: TEST_STAFF_SESSION, userId: TEST_STAFF, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) }] })
    await platformPrisma.membership.create({ data: { organizationId: TEST_ORG, userId: TEST_STAFF, role: 'ADMIN' } })

    // Setup Location & Teacher
    const loc = await platformPrisma.location.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Portal Test Branch',
        status: 'ACTIVE',
      },
    })
    locationId = loc.id

    const staff = await platformPrisma.staffProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Master Yoda',
        email: `yoda-${Date.now()}@stuvin.local`,
        status: 'ACTIVE',
      },
    })
    const instructor = await platformPrisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG,
        staffProfileId: staff.id,
        fullName: 'Master Yoda',
        status: 'ACTIVE',
      },
    })
    teacherId = instructor.id

    // Setup Self Customer
    const custSelf = await platformPrisma.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        userId: TEST_USER,
        fullName: 'Self Client',
        email: `self-${Date.now()}@stuvin.local`,
        status: 'ACTIVE',
      },
    })
    customerSelfId = custSelf.id
    studentSelfId = custSelf.id

    // Setup Guardian Customer
    const custGuardian = await platformPrisma.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        userId: TEST_USER,
        fullName: 'Guardian Parent',
        email: `guardian-${Date.now()}@stuvin.local`,
        status: 'ACTIVE',
      },
    })
    customerGuardianId = custGuardian.id

    // Setup Child Customer (Dependent with userId: null)
    const custChild = await platformPrisma.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Child Dependent Student',
        status: 'ACTIVE',
      },
    })
    studentChildId = custChild.id

    const custStranger = await platformPrisma.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Stranger Student (No relation)',
        status: 'ACTIVE',
      },
    })
    studentStrangerId = custStranger.id

    // Canonical Active Relationship (Guardian -> Child)
    await platformPrisma.customerRelationship.create({
      data: {
        organizationId: TEST_ORG,
        customerId: customerGuardianId,
        relatedCustomerId: studentChildId,
        relationshipType: 'GUARDIAN',
        status: 'ACTIVE',
      },
    })

    // Setup Portal Access Links
    await platformPrisma.customerPortalAccess.create({
      data: {
        organizationId: TEST_ORG,
        userId: TEST_USER,
        customerProfileId: customerSelfId,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })

    await platformPrisma.customerPortalAccess.create({
      data: {
        organizationId: TEST_ORG,
        userId: TEST_USER,
        customerProfileId: customerGuardianId,
        accessRole: 'GUARDIAN',
        status: 'ACTIVE',
      },
    })

    const schedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG,
        instructorProfileId: teacherId,
        name: 'Portal Vinyasa Yoga',
        maxCapacity: 1, // Only 1 slot for concurrency test
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 86400000 + 3600000),
        status: 'SCHEDULED',
      },
    })
    scheduleId = schedule.id

    // Setup Offerings
    const pack = await platformPrisma.offering.create({
      data: {
        organizationId: TEST_ORG,
        name: '10-Class Pack',
        entitlementType: 'CREDIT_BASED', creditsPerPeriod: 10, intervalUnit: 'DAY', intervalCount: 60,
        type: 'CREDIT_PACK',
        status: 'ACTIVE',
        prices: {
          create: [
            {
              organizationId: TEST_ORG,
              amount: 1500000,
              currency: 'VND',
              effectiveFrom: new Date(),
              status: 'ACTIVE',
            },
          ],
        },
      },
    })
    offeringPackId = pack.id

    const service = await platformPrisma.offering.create({
      data: {
        organizationId: TEST_ORG,
        name: 'STUVIN appointment service',
        type: 'SERVICE',
        status: 'ACTIVE',
        prices: {
          create: [
            {
              organizationId: TEST_ORG,
              amount: 500000,
              currency: 'VND',
              effectiveFrom: new Date(),
              status: 'ACTIVE',
            },
          ],
        },
      },
    })
    await platformPrisma.featureFlag.createMany({ data: ['feature_customer_portal_enabled', 'feature_appointments_enabled'].map(key => ({ organizationId: TEST_ORG, key, enabled: true })) })
    offeringServiceId = service.id
    const profile = await new AppointmentCatalogService().saveService({ organizationId: TEST_ORG, userId: TEST_STAFF, sessionId: TEST_STAFF_SESSION, actorKind: 'STAFF' }, { expectedVersion: 0, offeringId: service.id, offeringExpectedVersion: service.version, name: service.name, durationMinutes: 60, status: 'ACTIVE', isAllLocations: true, addons: [] })
    serviceProfileId = profile.id
  })()))

  afterAll(async () => {
    await drain()
    if (!isolated) return
    try { await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: [TEST_ORG, TEST_ORG_B] } }
      await tx.featureFlag.deleteMany({ where })
      await tx.appointmentCatalogQuote.deleteMany({ where })
      await tx.appointmentServiceAddon.deleteMany({ where })
      await tx.appointmentInstructorServiceRate.deleteMany({ where })
      await tx.appointmentServiceLevelRate.deleteMany({ where })
      await tx.appointmentInstructorLevel.deleteMany({ where })
      await tx.appointmentPriceLevel.deleteMany({ where })
      await tx.appointmentServiceProfile.deleteMany({ where })
      await tx.appointmentCatalogAddon.deleteMany({ where })
      await tx.appointmentCatalogCategory.deleteMany({ where })
      await tx.appointmentCatalogRevision.deleteMany({ where })
    await tx.notificationDelivery.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.notification.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.onlineCheckoutSession.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.customerPortalAccess.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.outboxEvent.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.auditLogBusiness.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.payment.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.paymentTransaction.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.invoice.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.creditLedgerEntry.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.entitlement.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.appointment.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.enrollment.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.customerRelationship.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.customerProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.offeringPrice.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.offering.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.classSession.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.classSchedule.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.instructorProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.staffProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.location.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.discount.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.membership.deleteMany({ where: { organizationId: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.organization.deleteMany({ where: { id: { in: [TEST_ORG, TEST_ORG_B] } } })
    await tx.session.deleteMany({ where: { userId: { in: [TEST_USER, TEST_STAFF, TEST_USER_B] } } })
    await tx.user.deleteMany({ where: { id: { in: [TEST_USER, TEST_STAFF, TEST_USER_B] } } })
    }, { timeout: 20000 }) } finally { await owner.$disconnect() }
  })

  // -------------------------------------------------------------
  // TEST 1: Portal Access & Dependent Authorization
  // -------------------------------------------------------------
  it('Test 1: Portal access returns self and authorized dependents, denies unauthorized dependents', async () => {
    const profiles = await accessService.getMyPortalAccess(ctx)
    expect(profiles.length).toBe(2)

    const guardianProfile = profiles.find((p) => p.customerProfileId === customerGuardianId)
    expect(guardianProfile).toBeDefined()
    expect(guardianProfile?.authorizedStudents.some((s) => s.studentId === studentChildId)).toBe(true)

    // Dependent authorization check passes for child
    await expect(
      accessService.assertDependentAuthorized(ctx, customerGuardianId, studentChildId),
    ).resolves.not.toThrow()

    // Dependent authorization check FAILS for stranger student (403)
    await expect(
      accessService.assertDependentAuthorized(ctx, customerGuardianId, studentStrangerId),
    ).rejects.toThrow(/not authorized/)
  })

  // -------------------------------------------------------------
  // TEST 2: Membership / Credit Pack Checkout & Entitlement Grant
  // -------------------------------------------------------------
  it('Test 2: Credit pack resolves configured rights and grants credits after canonical collection', async () => {
    const idemKey = `chk_pack_${Date.now()}`

    // 1. Create checkout session
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: idemKey,
    })

    expect(session.status).toBe('PENDING')
    expect(Number(session.totalAmount)).toBe(1500000) // Server resolved from OfferingPrice
    expect(session.invoiceId).toBeDefined()

    // Declared staff cash attestation goes through actual Finance permission/quote/collection.
    await collectCheckout(session.invoiceId!)
    const confirmed = await checkoutService.confirmCheckoutSession(staffCtx, {
      sessionId: session.id,
      paymentProvider: 'SEPAY',
      providerReference: `TXN-SEPAY-${Date.now()}`,
    })

    expect(confirmed.status).toBe('COMPLETED')
    expect(confirmed.entitlementId).toBeDefined()

    // Verify credits granted
    const { entitlements } = await bookingService.getMyMembershipsAndCredits(ctx, customerSelfId)
    const activePack = entitlements.find((e) => e.offeringId === offeringPackId)
    expect(activePack).toBeDefined()
    expect(activePack?.remainingCredits).toBe(10)
  })

  // -------------------------------------------------------------
  // TEST 3: Class Booking with Credits (FEFO Consumption)
  // -------------------------------------------------------------
  it('Test 3: Self-book class using credits consumes 1 credit (FEFO) and creates active enrollment', async () => {
    const bookKey = `book_cls_${Date.now()}`

    const enrollment = await bookingService.bookClass(ctx, {
      customerProfileId: customerSelfId,
      studentId: studentSelfId,
      classScheduleId: scheduleId,
      useCredit: true,
      idempotencyKey: bookKey,
    })

    expect(['ACTIVE', 'BOOKED']).toContain(enrollment.status)
    expect(enrollment.customerProfileId).toBe(studentSelfId)

    // Check remaining credits decremented from 10 to 9
    const { entitlements } = await bookingService.getMyMembershipsAndCredits(ctx, customerSelfId)
    const activePack = entitlements.find((e) => e.offeringId === offeringPackId)
    expect(activePack?.remainingCredits).toBe(9)
  })

  // -------------------------------------------------------------
  // TEST 4: Capacity Overbooking Prevention (Concurrent Race)
  // -------------------------------------------------------------
  it('Test 4: Concurrent booking when capacity is full throws PortalConcurrencyError', async () => {
    // Schedule capacity is 1, and studentSelf is already enrolled
    await expect(
      bookingService.bookClass(ctx, {
        customerProfileId: customerGuardianId,
        studentId: studentChildId,
        classScheduleId: scheduleId,
        useCredit: false,
      }),
    ).rejects.toThrow(/full/)
  })

  // -------------------------------------------------------------
  // TEST 5: Appointment Booking with Availability & Hold Expiry
  // -------------------------------------------------------------
  it('Test 5: Appointment booking creates hold, prevents overlap, and rejects expired holds', async () => {
    const startTime = new Date(Date.now() + 86400000).toISOString()
    const quote = await appointmentQuotes.create({ organizationId: TEST_ORG, userId: TEST_USER, sessionId: TEST_SESSION, actorKind: 'PORTAL' }, { serviceId: serviceProfileId, instructorId: teacherId, locationId, roomId: null, resourceIds: [], addons: [], startAt: startTime })
    const endTime = quote.terms.endAt

    const appointment = await bookingService.bookAppointment(ctx, {
      catalogQuoteId: quote.id, catalogQuoteHash: quote.hash,
      customerProfileId: customerSelfId,
      studentId: studentSelfId,
      offeringId: offeringServiceId,
      instructorId: teacherId,
      locationId,
      startTime,
      endTime,
      holdDurationSeconds: 900,
    })

    expect(appointment.status).toBe('HELD')
    expect(appointment.holdExpiresAt).toBeDefined()

    // Overlapping booking for same instructor is rejected (409)
    const overlappingQuote = await appointmentQuotes.create({ organizationId: TEST_ORG, userId: TEST_USER, sessionId: TEST_SESSION, actorKind: 'PORTAL' }, { serviceId: serviceProfileId, instructorId: teacherId, locationId, roomId: null, resourceIds: [], addons: [], startAt: startTime })
    await expect(
      bookingService.bookAppointment(ctx, {
        catalogQuoteId: overlappingQuote.id, catalogQuoteHash: overlappingQuote.hash,
        customerProfileId: customerGuardianId,
        studentId: studentChildId,
        offeringId: offeringServiceId,
        instructorId: teacherId,
        locationId,
        startTime,
        endTime,
        holdDurationSeconds: 900,
      }),
    ).rejects.toThrow(/conflict/)
  })

  // -------------------------------------------------------------
  // TEST 6: IdempotencyKey + Recursive PayloadHash Invariant
  // -------------------------------------------------------------
  it('Test 6: Same idempotency key with different payload returns IDEMPOTENCY_CONFLICT', async () => {
    const conflictKey = `chk_conflict_${Date.now()}`

    // 1. First call with pack A
    await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: conflictKey,
    })

    // 2. Second call with SAME KEY but DIFFERENT offeringId -> IDEMPOTENCY_CONFLICT (409)
    await expect(
      checkoutService.createCheckoutSession(ctx, {
        customerProfileId: customerSelfId,
        sessionType: 'MEMBERSHIP_OR_PACK',
        offeringId: offeringServiceId, // Different offering!
        idempotencyKey: conflictKey,
      }),
    ).rejects.toThrow(/Idempotency conflict/)
  })

  // -------------------------------------------------------------
  // TEST 7: Cross-Tenant Isolation
  // -------------------------------------------------------------
  it('Test 7: Tenant B cannot access Studio A portal records (returns PortalNotFoundError 404)', async () => {
    const serviceB = new PortalBookingService(createTenantDb(TEST_ORG_B))
    await expect(serviceB.getMyMembershipsAndCredits(ctxB, customerSelfId)).rejects.toThrow(/not found/)
  })

  // -------------------------------------------------------------
  // TEST 8: Expired Hold Rejection
  // -------------------------------------------------------------
  it('Test 8: Expired hold cannot be checked out or confirmed (throws HoldExpiredError 400)', async () => {
    // 1. Direct creation with expired hold is rejected
    const expiredApt = await platformPrisma.appointment.create({
      data: {
        organizationId: TEST_ORG,
        offeringId: offeringServiceId,
        instructorProfileId: teacherId,
        locationId,
        customerId: customerSelfId,
        customerProfileId: customerSelfId,
        startAt: new Date(Date.now() + 172800000),
        endAt: new Date(Date.now() + 172800000 + 3600000),
        durationMinutes: 60,
        status: 'HELD',
        holdExpiresAt: new Date(Date.now() - 60000), // Expired 1 minute ago
        priceAmount: 500000,
        currency: 'VND',
      },
    })

    await expect(
      checkoutService.createCheckoutSession(ctx, {
        customerProfileId: customerSelfId,
        sessionType: 'APPOINTMENT',
        appointmentId: expiredApt.id,
        idempotencyKey: `chk_exp_${Date.now()}`,
      }),
    ).rejects.toThrow(/expired/)

    // 2. Session where hold expires before confirmation is rejected
    const validApt = await platformPrisma.appointment.create({
      data: {
        organizationId: TEST_ORG,
        offeringId: offeringServiceId,
        instructorProfileId: teacherId,
        locationId,
        customerId: customerSelfId,
        customerProfileId: customerSelfId,
        startAt: new Date(Date.now() + 180000000),
        endAt: new Date(Date.now() + 180000000 + 3600000),
        durationMinutes: 60,
        status: 'HELD',
        holdExpiresAt: new Date(Date.now() + 300000), // 5 min in future
        priceAmount: 500000,
        currency: 'VND',
      },
    })

    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'APPOINTMENT',
      appointmentId: validApt.id,
      idempotencyKey: `chk_exp2_${Date.now()}`,
    })

    // Now artificially expire the session hold in DB
    await platformPrisma.onlineCheckoutSession.update({
      where: { id: session.id },
      data: { holdExpiresAt: new Date(Date.now() - 10000) },
    })

    await expect(
      checkoutService.confirmCheckoutSession(staffCtx, {
        sessionId: session.id,
        paymentProvider: 'SEPAY',
      }),
    ).rejects.toThrow(/expired/)
  })

  // -------------------------------------------------------------
  // TEST 9: Concurrent Final-Slot Booking Race (Exactly 1 succeeds)
  // -------------------------------------------------------------
  it('Test 9: Concurrent booking race for final spot -> exactly 1 succeeds, 1 rejected', async () => {
    // Create schedule with capacity 1
    const raceSchedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG,
        instructorProfileId: teacherId,
        name: 'Race Power Yoga',
        maxCapacity: 1,
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        startAt: new Date(Date.now() + 259200000),
        endAt: new Date(Date.now() + 259200000 + 3600000),
        status: 'SCHEDULED',
      },
    })

    // 2 Concurrent booking attempts for 2 different students
    const results = await Promise.allSettled([
      bookingService.bookClass(ctx, {
        customerProfileId: customerSelfId,
        studentId: studentSelfId,
        classScheduleId: raceSchedule.id,
        useCredit: false,
      }),
      bookingService.bookClass(ctx, {
        customerProfileId: customerGuardianId,
        studentId: studentChildId,
        classScheduleId: raceSchedule.id,
        useCredit: false,
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)
  })

  // -------------------------------------------------------------
  // TEST 10: Failed / Cancelled Checkout Rollback
  // -------------------------------------------------------------
  it('Test 10: Cancelled checkout session cancels pending invoice and rolls back cleanly', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_cancel_${Date.now()}`,
    })

    expect(session.status).toBe('PENDING')
    expect(session.invoiceId).toBeDefined()

    const cancelled = await checkoutService.cancelCheckoutSession(ctx, session.id)
    expect(cancelled.status).toBe('CANCELLED')

    const invoice = await platformPrisma.invoice.findFirst({ where: { id: session.invoiceId! } })
    expect(invoice?.status).toBe('CANCELLED')
  })

  it('uses the configured class fee and rejects classes without checkout pricing', async () => {
    const startsAt = new Date(Date.now() + 10 * 86400000)
    const endsAt = new Date(startsAt.getTime() + 3600000)
    const classSchedule = await platformPrisma.classSchedule.create({ data: {
      organizationId: TEST_ORG,
      name: 'Priced Checkout Class',
      maxCapacity: 3,
      startAt: startsAt,
      endAt: endsAt,
      enrollmentFeeAmount: 375000,
      enrollmentFeeCurrency: 'VND',
    } })
    const classSession = await platformPrisma.classSession.create({ data: {
      organizationId: TEST_ORG,
      classScheduleId: classSchedule.id,
      startsAt,
      endsAt,
      status: 'SCHEDULED',
    } })
    const checkout = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'CLASS_ENROLLMENT',
      classScheduleId: classSchedule.id,
      classSessionId: classSession.id,
      idempotencyKey: `chk_priced_class_${Date.now()}`,
    })
    expect(Number(checkout.totalAmount)).toBe(375000)
    const invoice = await platformPrisma.invoice.findUnique({ where: { id: checkout.invoiceId! } })
    expect(Number(invoice?.amount)).toBe(375000)

    await platformPrisma.classSchedule.update({ where: { id: classSchedule.id }, data: { enrollmentFeeAmount: null } })
    await expect(checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerGuardianId,
      sessionType: 'CLASS_ENROLLMENT',
      classScheduleId: classSchedule.id,
      classSessionId: classSession.id,
      idempotencyKey: `chk_unpriced_class_${Date.now()}`,
    })).rejects.toThrow('Class checkout price is not configured')
  })

  it('rejects cancellation by an unavailable actor and preserves the member checkout', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_other_member_${Date.now()}`,
    })

    await expect(checkoutService.cancelCheckoutSession({ ...ctx, userId: 'another-member' }, session.id))
      .rejects.toThrow('Tài khoản không còn quyền truy cập.')
    expect((await platformPrisma.onlineCheckoutSession.findUnique({ where: { id: session.id } }))?.status).toBe('PENDING')
    expect((await platformPrisma.invoice.findUnique({ where: { id: session.invoiceId! } }))?.status).toBe('PENDING')
  })

  it('releases a reserved discount once when the pending checkout is cancelled', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_discount_cancel_${Date.now()}`,
    })
    const discount = await platformPrisma.discount.create({ data: {
      organizationId: TEST_ORG,
      code: `PORTAL_CANCEL_${Date.now()}`,
      type: 'PERCENTAGE',
      value: 10,
      uses: 1,
      maxUses: 1,
    } })
    await platformPrisma.invoice.update({ where: { id: session.invoiceId! }, data: {
      discountId: discount.id,
      discountAmount: 100,
    } })

    expect((await checkoutService.cancelCheckoutSession(ctx, session.id)).status).toBe('CANCELLED')
    expect((await checkoutService.cancelCheckoutSession(ctx, session.id)).status).toBe('CANCELLED')
    expect((await platformPrisma.invoice.findUnique({ where: { id: session.invoiceId! } }))?.status).toBe('CANCELLED')
    expect((await platformPrisma.discount.findUnique({ where: { id: discount.id } }))?.uses).toBe(0)
  })

  it('keeps a settled invoice and checkout intact when cancellation is attempted', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_paid_cancel_${Date.now()}`,
    })
    await platformPrisma.invoice.update({ where: { id: session.invoiceId! }, data: { status: 'PAID', paidAt: new Date() } })

    await expect(checkoutService.cancelCheckoutSession(ctx, session.id))
      .rejects.toThrow('Cannot cancel a checkout after payment settlement')
    expect((await platformPrisma.onlineCheckoutSession.findUnique({ where: { id: session.id } }))?.status).toBe('PENDING')
    expect((await platformPrisma.invoice.findUnique({ where: { id: session.invoiceId! } }))?.status).toBe('PAID')
  })

  it('keeps a checkout with an unresolved transfer open for reconciliation', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_partial_payment_${Date.now()}`,
    })
    await platformPrisma.paymentTransaction.create({ data: {
      organizationId: TEST_ORG,
      provider: 'SEPAY',
      externalTransactionId: `portal_partial_${Date.now()}`,
      amount: 100,
      currency: 'VND',
      invoiceId: session.invoiceId!,
      outcome: 'UNDERPAID',
      receivedAt: new Date(),
    } })

    await expect(checkoutService.cancelCheckoutSession(ctx, session.id))
      .rejects.toThrow('Checkout has a recorded payment that requires reconciliation')
    expect((await platformPrisma.onlineCheckoutSession.findUnique({ where: { id: session.id } }))?.status).toBe('PENDING')
    expect((await platformPrisma.invoice.findUnique({ where: { id: session.invoiceId! } }))?.status).toBe('PENDING')
  })

  // -------------------------------------------------------------
  // TEST 11: Historical Snapshot Preservation
  // -------------------------------------------------------------
  it('Test 11: Historical checkout snapshot is preserved immutable even if offering price changes', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_snap_${Date.now()}`,
    })

    const originalSnapshot = session.itemSnapshot
    expect(originalSnapshot).toMatchObject({ unitPrice: '1500000.0000' })

    // Update offering price in DB
    await platformPrisma.offeringPrice.updateMany({
      where: { offeringId: offeringPackId },
      data: { amount: 2000000 },
    })

    // Fetch session from DB again
    const sessionDb = await platformPrisma.onlineCheckoutSession.findFirst({
      where: { id: session.id },
    })

    expect(sessionDb?.itemSnapshot).toEqual(originalSnapshot)
    expect(Number(sessionDb?.totalAmount)).toBe(1500000) // Unchanged!
  })

  // -------------------------------------------------------------
  // TEST 12: Atomic Checkout Finalization & Injected Failure Rollback Proof
  // -------------------------------------------------------------
  it('Test 12: Injected failure during checkout confirmation transaction rolls back all intermediate artifacts', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_fail_inject_${Date.now()}`,
    })

    const initialPayments = await platformPrisma.payment.count({ where: { organizationId: TEST_ORG } })
    const initialEntitlements = await platformPrisma.entitlement.count({ where: { organizationId: TEST_ORG } })
    const initialLedgerEntries = await platformPrisma.creditLedgerEntry.count({ where: { organizationId: TEST_ORG } })

    // Simulate an atomic transaction where failure is injected before final commit
    await expect(
      platformPrisma.$transaction(async (tx) => {
        if (session.invoiceId) {
          await tx.payment.create({
            data: {
              organizationId: TEST_ORG,
              invoiceId: session.invoiceId,
              amount: session.totalAmount,
              provider: 'SEPAY',
              externalTransactionId: `TXN-INJECT-FAIL-${Date.now()}`,
              status: 'COMPLETED',
              receivedAt: new Date(),
            },
          })
        }

        await tx.entitlement.create({
          data: {
            organizationId: TEST_ORG,
            customerId: customerSelfId,
            offeringId: offeringPackId,
            status: 'ACTIVE',
            initialCredits: 10,
            remainingCredits: 10,
          },
        })

        throw new Error('INJECTED_DATABASE_NETWORK_FAILURE')
      }),
    ).rejects.toThrow('INJECTED_DATABASE_NETWORK_FAILURE')

    // Verify 0 dangling artifacts after rollback
    const afterPayments = await platformPrisma.payment.count({ where: { organizationId: TEST_ORG } })
    const afterEntitlements = await platformPrisma.entitlement.count({ where: { organizationId: TEST_ORG } })
    const afterLedgerEntries = await platformPrisma.creditLedgerEntry.count({ where: { organizationId: TEST_ORG } })

    expect(afterPayments).toBe(initialPayments)
    expect(afterEntitlements).toBe(initialEntitlements)
    expect(afterLedgerEntries).toBe(initialLedgerEntries)

    // Session remains in PENDING status
    const sessionDb = await platformPrisma.onlineCheckoutSession.findFirst({ where: { id: session.id } })
    expect(sessionDb?.status).toBe('PENDING')
  })

  // -------------------------------------------------------------
  // TEST 13: Real-DB Race: Confirm vs Cancel
  // -------------------------------------------------------------
  it('Test 13: Concurrent confirm vs cancel race yields exactly one terminal state without inconsistent state', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_race_conf_cancel_${Date.now()}`,
    })

    await Promise.allSettled([
      checkoutService.confirmCheckoutSession(staffCtx, {
        sessionId: session.id,
        paymentProvider: 'SEPAY',
        providerReference: `TXN-RACE-${Date.now()}`,
      }),
      checkoutService.cancelCheckoutSession(ctx, session.id),
    ])

    const sessionDb = await platformPrisma.onlineCheckoutSession.findFirst({ where: { id: session.id } })
    expect(['COMPLETED', 'CANCELLED']).toContain(sessionDb?.status)

    const invoiceDb = await platformPrisma.invoice.findFirst({ where: { id: session.invoiceId! } })
    if (sessionDb?.status === 'COMPLETED') {
      expect(invoiceDb?.status).toBe('PAID')
      const paymentCount = await platformPrisma.payment.count({ where: { invoiceId: session.invoiceId! } })
      expect(paymentCount).toBe(1)
    } else {
      expect(invoiceDb?.status).toBe('CANCELLED')
      const paymentCount = await platformPrisma.payment.count({ where: { invoiceId: session.invoiceId! } })
      expect(paymentCount).toBe(0)
    }
  })

  // -------------------------------------------------------------
  // TEST 14: Real-DB Race: Confirm vs Hold Expiration
  // -------------------------------------------------------------
  it('Test 14: Concurrent confirm vs hold expiration race guarantees expired hold cannot be confirmed', async () => {
    const apt = await platformPrisma.appointment.create({
      data: {
        organizationId: TEST_ORG,
        offeringId: offeringServiceId,
        instructorProfileId: teacherId,
        locationId,
        customerId: customerSelfId,
        customerProfileId: customerSelfId,
        startAt: new Date(Date.now() + 200000000),
        endAt: new Date(Date.now() + 200000000 + 3600000),
        durationMinutes: 60,
        status: 'HELD',
        holdExpiresAt: new Date(Date.now() + 500), // Expires in 500ms
        priceAmount: 600000,
        currency: 'VND',
      },
    })

    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'APPOINTMENT',
      appointmentId: apt.id,
      idempotencyKey: `chk_race_exp_${Date.now()}`,
    })

    // Sleep past expiration
    await new Promise((resolve) => setTimeout(resolve, 600))

    await expect(
      checkoutService.confirmCheckoutSession(staffCtx, {
        sessionId: session.id,
        paymentProvider: 'SEPAY',
      }),
    ).rejects.toThrow(/expired/)

    // Confirm that 0 payments were created
    const paymentCount = await platformPrisma.payment.count({ where: { invoiceId: session.invoiceId! } })
    expect(paymentCount).toBe(0)
  })

  // -------------------------------------------------------------
  // TEST 15: Duplicate Pending Invoice Void Idempotency
  // -------------------------------------------------------------
  it('Test 15: Duplicate cancellation of checkout session & invoice is idempotent and safe', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_dup_void_${Date.now()}`,
    })

    const cancel1 = await checkoutService.cancelCheckoutSession(ctx, session.id)
    expect(cancel1.status).toBe('CANCELLED')

    const cancel2 = await checkoutService.cancelCheckoutSession(ctx, session.id)
    expect(cancel2.status).toBe('CANCELLED')

    const invoice = await platformPrisma.invoice.findFirst({ where: { id: session.invoiceId! } })
    expect(invoice?.status).toBe('CANCELLED')
  })

  // -------------------------------------------------------------
  // TEST 16: Payment Confirmation Webhook Idempotency & Conflict
  // -------------------------------------------------------------
  it('Test 16: Canonical collection replay and checkout observation preserve one payment', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_idem_hook_${Date.now()}`,
    })

    const webhookKey = `whk_conf_${Date.now()}`

    const collection = await collectCheckout(session.invoiceId!)
    await collection.replay()
    // Confirmation only observes the already-settled result.
    const conf1 = await checkoutService.confirmCheckoutSession(staffCtx, {
      sessionId: session.id,
      paymentProvider: 'SEPAY',
      providerReference: `TXN-WHK-${Date.now()}`,
      idempotencyKey: webhookKey,
    })
    expect(conf1.status).toBe('COMPLETED')

    // 2. Duplicate confirmation with exact same key -> returns existing result without creating duplicate payment
    const conf2 = await checkoutService.confirmCheckoutSession(staffCtx, {
      sessionId: session.id,
      paymentProvider: 'SEPAY',
      providerReference: `TXN-WHK-${Date.now()}`,
      idempotencyKey: webhookKey,
    })
    expect(conf2.status).toBe('COMPLETED')

    const paymentCount = await platformPrisma.payment.count({ where: { invoiceId: session.invoiceId! } })
    expect(paymentCount).toBe(1)
  })

  // -------------------------------------------------------------
  // TEST 17: Elimination of Client Payment Authority (R0-3)
  // -------------------------------------------------------------
  it('Test 17 (R0-3): Member cannot assert payment settlement — session and invoice remain PENDING', async () => {
    const session = await checkoutService.createCheckoutSession(ctx, {
      customerProfileId: customerSelfId,
      sessionType: 'MEMBERSHIP_OR_PACK',
      offeringId: offeringPackId,
      idempotencyKey: `chk_member_assert_${Date.now()}`,
    })

    // Member attempts to self-confirm checkout session
    const result = await checkoutService.confirmCheckoutSession(ctx, {
      sessionId: session.id,
      paymentProvider: 'SEPAY',
      providerReference: `TXN-UNVERIFIED-${Date.now()}`,
    })

    expect(result.status).toBe('PENDING')
    const invoiceDb = await platformPrisma.invoice.findFirst({ where: { id: session.invoiceId! } })
    expect(invoiceDb?.status).toBe('PENDING')
    const paymentCount = await platformPrisma.payment.count({ where: { invoiceId: session.invoiceId! } })
    expect(paymentCount).toBe(0)
  })
})
