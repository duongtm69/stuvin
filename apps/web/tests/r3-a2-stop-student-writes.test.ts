import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma, withTenantContext, createTenantDb } from '@stuvin/db'
import { CustomerProfileService, CustomerRelationshipService } from '@stuvin/customer'
import { ClassRepository } from '@stuvin/class'
import { AttendanceRepository } from '@stuvin/attendance'
import { InvoiceRepository } from '@stuvin/finance'
import { PortalBookingService } from '@stuvin/portal'

describe('Gate R3-A2: Zero Student Writes & Customer Runtime Invariant Test', () => {
  const fixtureId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const orgId = `org_r3a2_${fixtureId}`
  const ctx = {
    organizationId: orgId,
    userId: 'usr_pilot_operator',
    role: 'ADMIN' as const,
    permissions: [
      'customer.create',
      'customer.write',
      'class.write',
      'attendance.write',
      'finance.invoice.create',
      'customer_portal.access',
      'customer_booking.create',
    ],
  }

  let testParentId: string
  let testChildId: string
  let testScheduleId: string
  let testSessionId: string
  let portalUserId: string

  beforeAll(async () => {
    // Verify that legacy tables 'students' and 'customer_student_relationships' are dropped
    const tables: any[] = await platformPrisma.$queryRaw`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name IN ('students', 'customer_student_relationships')
    `
    expect(tables).toHaveLength(0)
    expect((platformPrisma as any).student).toBeUndefined()
    expect((platformPrisma as any).customerStudentRelationship).toBeUndefined()

    await platformPrisma.organization.create({
      data: { id: orgId, name: 'R3A2 Customer Runtime Test', slug: `r3a2-${fixtureId}` },
    })
    const portalUser = await platformPrisma.user.create({
      data: { id: `usr_r3a2_${fixtureId}`, email: `r3a2_${fixtureId}@test.local`, name: 'R3A2 Portal User' },
    })
    portalUserId = portalUser.id

    // Create dedicated schedule and session for isolated test run
    const schedule = await platformPrisma.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        organizationId: orgId,
        name: 'R3A2 Isolated Schedule',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        maxCapacity: 100,
        status: 'SCHEDULED',
      },
    })
    testScheduleId = schedule.id

    const session = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId: schedule.id,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 3600000),
        status: 'SCHEDULED',
      },
    })
    testSessionId = session.id
  })

  afterAll(async () => {
    // Clean up isolated test data
    await platformPrisma.attendanceRecord.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.enrollment.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.outboxEvent.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.invoice.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSession.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSchedule.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerPortalAccess.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.user.deleteMany({ where: { id: portalUserId } })
    await platformPrisma.organization.deleteMany({ where: { id: orgId } })

    // Final check ensuring no legacy tables were re-created
    const tables: any[] = await platformPrisma.$queryRaw`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name IN ('students', 'customer_student_relationships')
    `
    expect(tables).toHaveLength(0)
  })

  it('1. Customer and Dependent creation writes 0 rows to student and customer_student_relationships', async () => {
    const parent = await CustomerProfileService.createProfile({
      organizationId: orgId,
      fullName: 'R3A2 Zero Write Parent',
      email: `parent_${Date.now()}@test.com`,
      phone: `09${Math.floor(10000000 + Math.random() * 90000000)}`,
    })

    const child = await CustomerProfileService.createProfile({
      organizationId: orgId,
      fullName: 'R3A2 Zero Write Child',
    })

    testParentId = parent.id
    testChildId = child.id

    const relationship = await CustomerRelationshipService.createRelationship({
      organizationId: orgId,
      customerId: parent.id,
      relatedCustomerId: child.id,
      relationshipType: 'PARENT',
      isEmergencyContact: true,
      isFinancialContact: true,
    })

    expect(relationship).toBeDefined()
    expect(relationship.customerId).toBe(parent.id)
    expect(relationship.relatedCustomerId).toBe(child.id)
  })

  it('2. Class enrollment with customerProfileId writes 0 rows to student table', async () => {
    const enrollment = await withTenantContext(orgId, async (tx) => {
      const classRepo = new ClassRepository(tx as any)
      return classRepo.createEnrollment(ctx, {
        classScheduleId: testScheduleId,
        customerProfileId: testChildId,
        status: 'ACTIVE',
      })
    })

    expect(enrollment).toBeDefined()
    expect(enrollment.customerProfileId).toBe(testChildId)
  })

  it('3. Attendance check-in with customerProfileId writes 0 rows to student table', async () => {
    const attendanceRecord = await withTenantContext(orgId, async (tx) => {
      const attRepo = new AttendanceRepository(tx as any)
      return attRepo.createRecord(ctx, {
        classSessionId: testSessionId,
        customerProfileId: testChildId,
        status: 'PRESENT',
        recordedBy: ctx.userId,
      })
    })

    expect(attendanceRecord).toBeDefined()
    expect(attendanceRecord.customerProfileId).toBe(testChildId)
  })

  it('4. Invoice creation with customerProfileId writes 0 rows to student table', async () => {
    const invoice = await withTenantContext(orgId, async (tx) => {
      const repo = new InvoiceRepository(tx as any)
      return repo.createWithPaymentCode({
        organizationId: orgId,
        customerProfileId: testParentId,
        amount: '500000',
        currency: 'VND',
        description: 'Zero Student Write Invoice',
        sourceType: 'MANUAL',
        sourceId: `src_${Date.now()}`,
        sourceKey: `inv_test_${Date.now()}`,
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: `plan_${Date.now()}`,
      })
    })

    expect(invoice).toBeDefined()
    expect(invoice.customerProfileId).toBe(testParentId)
  })

  it('5. Portal dependent booking delegates exclusively to customerProfileId with 0 student writes', async () => {
    // Provision portal access for parent customer profile
    await platformPrisma.customerPortalAccess.upsert({
      where: {
        organizationId_userId_customerProfileId: {
          organizationId: orgId,
          userId: portalUserId,
          customerProfileId: testParentId,
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        organizationId: orgId,
        userId: portalUserId,
        customerProfileId: testParentId,
        status: 'ACTIVE',
      },
    })

    // Create a second child profile for portal booking to avoid duplicate schedule enrollment
    const child2 = await CustomerProfileService.createProfile({
      organizationId: orgId,
      fullName: 'R3A2 Portal Dependent Child 2',
    })

    await CustomerRelationshipService.createRelationship({
      organizationId: orgId,
      customerId: testParentId,
      relatedCustomerId: child2.id,
      relationshipType: 'PARENT',
      isFinancialContact: true,
    })

    const portalDb = createTenantDb(orgId)
    const bookingService = new PortalBookingService(portalDb)

    // Book class for dependent child with participantCustomerProfileId
    const enrollment = await bookingService.bookClass(
      {
        organizationId: orgId,
        userId: portalUserId,
        permissions: ['customer_portal.access', 'customer_booking.create'],
      },
      {
        customerProfileId: testParentId,
        participantCustomerProfileId: child2.id,
        classScheduleId: testScheduleId,
        useCredit: false,
        idempotencyKey: `bk_${Date.now()}`,
      },
    )

    expect(enrollment).toBeDefined()
    expect(enrollment.customerProfileId).toBe(child2.id)
  })
})
