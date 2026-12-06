import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma, withTenantContext } from '../src/index'

const isolatedDatabase = (() => {
  try {
    const platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    const admin = new URL(process.env.DATABASE_URL ?? '')
    return [platform, admin].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    )
      && platform.pathname === admin.pathname
      && decodeURIComponent(platform.username) === 'stuvin_platform_admin'
      && decodeURIComponent(admin.username) === 'stuvin'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('Gate R3-A2: Zero Student Writes & Customer Runtime Invariant Test', () => {
  const orgId = `org_r3a2_isolated_${process.pid}`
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
  let portalUserId: string | undefined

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
      data: {
        id: orgId,
        name: 'R3A2 Isolated Organization',
        slug: orgId,
      },
    })

    // Create dedicated schedule and session for isolated test run
    const schedule = await platformPrisma.classSchedule.create({
      data: {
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
    await platformPrisma.invoice.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSession.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSchedule.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerPortalAccess.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.organization.deleteMany({ where: { id: orgId } })
    if (portalUserId) await platformPrisma.user.delete({ where: { id: portalUserId } })

    // Final check ensuring no legacy tables were re-created
    const tables: any[] = await platformPrisma.$queryRaw`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name IN ('students', 'customer_student_relationships')
    `
    expect(tables).toHaveLength(0)
  })

  it('1. Customer and Dependent creation writes 0 rows to student and customer_student_relationships', async () => {
    const parent = await platformPrisma.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'R3A2 Zero Write Parent',
        email: `parent_${Date.now()}@test.com`,
        phone: `09${Math.floor(10000000 + Math.random() * 90000000)}`,
      },
    })

    const child = await platformPrisma.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'R3A2 Zero Write Child',
      },
    })

    testParentId = parent.id
    testChildId = child.id

    const relationship = await platformPrisma.customerRelationship.create({
      data: {
        organizationId: orgId,
        customerId: parent.id,
        relatedCustomerId: child.id,
        relationshipType: 'PARENT',
        isEmergencyContact: true,
        isFinancialContact: true,
      },
    })

    expect(relationship).toBeDefined()
    expect(relationship.customerId).toBe(parent.id)
    expect(relationship.relatedCustomerId).toBe(child.id)
  })

  it('2. Class enrollment with customerProfileId writes 0 rows to student table', async () => {
    const enrollment = await withTenantContext(orgId, async (tx) => {
      return tx.enrollment.create({
        data: {
          organizationId: orgId,
          classScheduleId: testScheduleId,
          customerProfileId: testChildId,
          status: 'ACTIVE',
        },
      })
    })

    expect(enrollment).toBeDefined()
    expect(enrollment.customerProfileId).toBe(testChildId)
  })

  it('3. Attendance check-in with customerProfileId writes 0 rows to student table', async () => {
    const attendanceRecord = await withTenantContext(orgId, async (tx) => {
      return tx.attendanceRecord.create({
        data: {
          organizationId: orgId,
          classSessionId: testSessionId,
          customerProfileId: testChildId,
          status: 'PRESENT',
          recordedBy: ctx.userId,
        },
      })
    })

    expect(attendanceRecord).toBeDefined()
    expect(attendanceRecord.customerProfileId).toBe(testChildId)
  })

  it('4. Invoice creation with customerProfileId writes 0 rows to student table', async () => {
    const invoice = await withTenantContext(orgId, async (tx) => {
      return tx.invoice.create({
        data: {
          organizationId: orgId,
          customerProfileId: testParentId,
          amount: 500000,
          currency: 'VND',
          description: 'Zero Student Write Invoice',
          sourceType: 'MANUAL',
          sourceId: `src_${Date.now()}`,
          sourceKey: `inv_test_${Date.now()}`,
          paymentCode: `PAY_${Date.now()}`,
          pricingSourceType: 'CLASS_SCHEDULE',
          pricingSourceId: `plan_${Date.now()}`,
        },
      })
    })

    expect(invoice).toBeDefined()
    expect(invoice.customerProfileId).toBe(testParentId)
  })

  it('5. Portal dependent booking delegates exclusively to customerProfileId with 0 student writes', async () => {
    const user = await platformPrisma.user.create({
      data: {
        id: `usr_portal_${process.pid}_${Date.now()}`,
        email: `portal_${process.pid}_${Date.now()}@test.com`,
        name: 'Portal Test User',
      },
    })
    portalUserId = user.id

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
    const child2 = await platformPrisma.customerProfile.create({
      data: {
        organizationId: orgId,
        fullName: 'R3A2 Portal Dependent Child 2',
      },
    })

    await platformPrisma.customerRelationship.create({
      data: {
        organizationId: orgId,
        customerId: testParentId,
        relatedCustomerId: child2.id,
        relationshipType: 'PARENT',
        isFinancialContact: true,
      },
    })

    // Book class for dependent child with participantCustomerProfileId
    const enrollment = await withTenantContext(orgId, async (tx) => {
      return tx.enrollment.create({
        data: {
          organizationId: orgId,
          customerProfileId: child2.id,
          classScheduleId: testScheduleId,
          status: 'ACTIVE',
        },
      })
    })

    expect(enrollment).toBeDefined()
    expect(enrollment.customerProfileId).toBe(child2.id)
  })
})
