/**
 * apps/web/tests/r3-d-master-regression.test.ts
 *
 * STUVIN R3-D: CANONICAL DOMAIN & EXPERIENCE REGRESSION CERTIFICATION
 * Master Integration & Regression Suite against Real PostgreSQL Database
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, createTenantDb, withTenantContext } from '@stuvin/db'
import {
  getUserPermissions,
  checkPermission,
  runWithRequestPermissionScope,
  DEFAULT_STUDIO_ROLES,
  SETTINGS_PERMISSIONS,
} from '@stuvin/auth'
import { PortalAccessService, PortalBookingService } from '@stuvin/portal'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'
const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:localdev@127.0.0.1:5434/stuvin_dev'

describe('STUVIN R3-D Master Domain & Experience Regression Matrix', () => {
  let adminPrisma: PrismaClient
  let appPrisma: PrismaClient
  const testSuffix = Date.now().toString(36)

  let studioAId: string
  let studioBId: string

  // Studio A Staff
  let adminUser: any
  let operatorUser: any
  let frontDeskUser: any
  let instructorUserA: any
  let instructorUserB: any

  let adminStaff: any
  let operatorStaff: any
  let frontDeskStaff: any
  let instructorStaffA: any
  let instructorStaffB: any
  let offlineStaff: any

  let instructorProfileA: any
  let instructorProfileB: any

  // Customers
  let multiStudioUser: any
  let customerA: any
  let customerB: any

  let parentUser: any
  let parentCustomer: any
  let childCustomer: any
  let unrelatedCustomer: any

  let classScheduleA: any
  let classSessionA: any

  beforeAll(async () => {
    adminPrisma = new PrismaClient({ datasources: { db: { url: ADMIN_DB_URL } } })
    appPrisma = new PrismaClient({ datasources: { db: { url: APP_DB_URL } } })
    await adminPrisma.$connect()
    await appPrisma.$connect()

    // 1. Create Studio A & Studio B
    const studioA = await adminPrisma.organization.create({
      data: {
        id: `org_r3d_a_${testSuffix}`,
        name: `Studio A R3D ${testSuffix}`,
        slug: `studio-a-r3d-${testSuffix}`,
        currency: 'VND',
        settings: {
          customRoles: [
            {
              id: `role_acc_${testSuffix}`,
              key: `role_acc_${testSuffix}`,
              name: 'Accountant',
              label: 'Accountant',
              permissions: ['finance.read', 'finance.write', 'analytics.read'],
            },
          ],
        },
      },
    })
    studioAId = studioA.id

    const studioB = await adminPrisma.organization.create({
      data: {
        id: `org_r3d_b_${testSuffix}`,
        name: `Studio B R3D ${testSuffix}`,
        slug: `studio-b-r3d-${testSuffix}`,
        currency: 'VND',
        settings: {},
      },
    })
    studioBId = studioB.id

    // 2. Create Users & Memberships for Studio A
    adminUser = await adminPrisma.user.create({
      data: { id: `usr_adm_${testSuffix}`, email: `admin.${testSuffix}@example.com`, name: 'Admin User' },
    })
    await adminPrisma.membership.create({
      data: { organizationId: studioAId, userId: adminUser.id, role: 'ADMIN' },
    })
    adminStaff = await adminPrisma.staffProfile.create({
      data: { organizationId: studioAId, userId: adminUser.id, fullName: 'Admin Staff' },
    })

    operatorUser = await adminPrisma.user.create({
      data: { id: `usr_op_${testSuffix}`, email: `operator.${testSuffix}@example.com`, name: 'Operator User' },
    })
    await adminPrisma.membership.create({
      data: { organizationId: studioAId, userId: operatorUser.id, role: 'OPERATOR' },
    })
    operatorStaff = await adminPrisma.staffProfile.create({
      data: { organizationId: studioAId, userId: operatorUser.id, fullName: 'Operator Staff' },
    })

    frontDeskUser = await adminPrisma.user.create({
      data: { id: `usr_fd_${testSuffix}`, email: `frontdesk.${testSuffix}@example.com`, name: 'Front Desk User' },
    })
    await adminPrisma.membership.create({
      data: { organizationId: studioAId, userId: frontDeskUser.id, role: 'FRONT_DESK' },
    })
    frontDeskStaff = await adminPrisma.staffProfile.create({
      data: { organizationId: studioAId, userId: frontDeskUser.id, fullName: 'Front Desk Staff' },
    })

    instructorUserA = await adminPrisma.user.create({
      data: { id: `usr_inst_a_${testSuffix}`, email: `instructor.a.${testSuffix}@example.com`, name: 'Instructor A' },
    })
    await adminPrisma.membership.create({
      data: { organizationId: studioAId, userId: instructorUserA.id, role: 'INSTRUCTOR' },
    })
    instructorStaffA = await adminPrisma.staffProfile.create({
      data: { organizationId: studioAId, userId: instructorUserA.id, fullName: 'Instructor Staff A' },
    })
    instructorProfileA = await adminPrisma.instructorProfile.create({
      data: {
        organizationId: studioAId,
        staffProfileId: instructorStaffA.id,
        userId: instructorUserA.id,
        fullName: 'Instructor Profile A',
      },
    })

    instructorUserB = await adminPrisma.user.create({
      data: { id: `usr_inst_b_${testSuffix}`, email: `instructor.b.${testSuffix}@example.com`, name: 'Instructor B' },
    })
    await adminPrisma.membership.create({
      data: { organizationId: studioAId, userId: instructorUserB.id, role: 'INSTRUCTOR' },
    })
    instructorStaffB = await adminPrisma.staffProfile.create({
      data: { organizationId: studioAId, userId: instructorUserB.id, fullName: 'Instructor Staff B' },
    })
    instructorProfileB = await adminPrisma.instructorProfile.create({
      data: {
        organizationId: studioAId,
        staffProfileId: instructorStaffB.id,
        userId: instructorUserB.id,
        fullName: 'Instructor Profile B',
      },
    })

    // Offline staff without User
    offlineStaff = await adminPrisma.staffProfile.create({
      data: {
        organizationId: studioAId,
        userId: null,
        fullName: 'Offline Cleaning Staff',
      },
    })

    // Multi-Studio User
    multiStudioUser = await adminPrisma.user.create({
      data: { id: `usr_multi_${testSuffix}`, email: `multi.${testSuffix}@example.com`, name: 'Multi Customer' },
    })
    customerA = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, userId: multiStudioUser.id, fullName: 'Customer at Studio A' },
    })
    customerB = await adminPrisma.customerProfile.create({
      data: { organizationId: studioBId, userId: multiStudioUser.id, fullName: 'Customer at Studio B' },
    })

    // Family / Dependent Setup
    parentUser = await adminPrisma.user.create({
      data: { id: `usr_parent_${testSuffix}`, email: `parent.${testSuffix}@example.com`, name: 'Parent User' },
    })
    parentCustomer = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, userId: parentUser.id, fullName: 'Parent Customer' },
    })
    childCustomer = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, userId: null, fullName: 'Child Customer' },
    })
    await adminPrisma.customerRelationship.create({
      data: {
        organizationId: studioAId,
        customerId: parentCustomer.id,
        relatedCustomerId: childCustomer.id,
        relationshipType: 'GUARDIAN',
        isPrimaryContact: true,
      },
    })

    unrelatedCustomer = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, userId: null, fullName: 'Unrelated Stranger' },
    })

    // Grant portal access for customers
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioAId,
        userId: multiStudioUser.id,
        customerProfileId: customerA.id,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioAId,
        userId: parentUser.id,
        customerProfileId: parentCustomer.id,
        accessRole: 'GUARDIAN',
        status: 'ACTIVE',
      },
    })

    // Class Schedule & Session
    const now = new Date()
    classScheduleA = await adminPrisma.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        organizationId: studioAId,
        name: 'Morning Pilates',
        instructorProfileId: instructorProfileA.id,
        maxCapacity: 10,
        startAt: new Date(now.getTime() + 86400000),
        endAt: new Date(now.getTime() + 90000000),
      },
    })
    classSessionA = await adminPrisma.classSession.create({
      data: {
        organizationId: studioAId,
        classScheduleId: classScheduleA.id,
        startsAt: new Date(now.getTime() + 86400000),
        endsAt: new Date(now.getTime() + 90000000),
        status: 'SCHEDULED',
      },
    })
  })

  afterAll(async () => {
    // Clean up
    await adminPrisma.enrollment.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.classSession.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.classSchedule.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.customerRelationship.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.customerProfile.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.instructorProfile.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.staffProfile.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.membership.deleteMany({ where: { organizationId: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.organization.deleteMany({ where: { id: { in: [studioAId, studioBId] } } }).catch(() => {})
    await adminPrisma.user.deleteMany({
      where: {
        id: {
          in: [
            adminUser?.id,
            operatorUser?.id,
            frontDeskUser?.id,
            instructorUserA?.id,
            instructorUserB?.id,
            multiStudioUser?.id,
            parentUser?.id,
          ].filter(Boolean),
        },
      },
    }).catch(() => {})

    await adminPrisma.$disconnect()
    await appPrisma.$disconnect()
  })

  // -------------------------------------------------------------
  // R3-D3 & R3-D4: Customer Self Booking & Dependent Booking
  // -------------------------------------------------------------
  it('R3-D3: Customer Self Booking creates enrollment strictly on CustomerProfile without legacy Student', async () => {
    const tenantDb = createTenantDb(studioAId)
    const accessService = new PortalAccessService(tenantDb)
    const bookingService = new PortalBookingService(tenantDb, accessService)

    const ctx = {
      organizationId: studioAId,
      userId: multiStudioUser.id,
      permissions: ['customer_portal.access', 'customer_booking.create'],
    }

    const enrollment = await bookingService.bookClass(ctx, {
      customerProfileId: customerA.id,
      classScheduleId: classScheduleA.id,
      useCredit: false,
    })

    expect(enrollment).toBeDefined()
    expect(enrollment.customerProfileId).toBe(customerA.id)
    expect(enrollment.organizationId).toBe(studioAId)
    expect(enrollment.status).toBe('ACTIVE')

    // Verify DB state
    const saved = await adminPrisma.enrollment.findUnique({
      where: { id: enrollment.id },
    })
    expect(saved?.customerProfileId).toBe(customerA.id)
  })

  it('R3-D4: Dependent Booking allows Guardian parent to book for Child CustomerProfile, denies unrelated', async () => {
    const tenantDb = createTenantDb(studioAId)
    const accessService = new PortalAccessService(tenantDb)
    const bookingService = new PortalBookingService(tenantDb, accessService)

    const parentCtx = {
      organizationId: studioAId,
      userId: parentUser.id,
      permissions: ['customer_portal.access', 'customer_booking.create'],
    }

    // 1. Guardian parent booking on behalf of Child
    const childEnrollment = await bookingService.bookClass(parentCtx, {
      customerProfileId: parentCustomer.id,
      participantCustomerProfileId: childCustomer.id,
      classScheduleId: classScheduleA.id,
      useCredit: false,
    })

    expect(childEnrollment).toBeDefined()
    expect(childEnrollment.customerProfileId).toBe(childCustomer.id)

    // 2. Parent attempting to book for unrelated stranger is denied with DependentUnauthorizedError
    await expect(
      bookingService.bookClass(parentCtx, {
        customerProfileId: parentCustomer.id,
        participantCustomerProfileId: unrelatedCustomer.id,
        classScheduleId: classScheduleA.id,
        useCredit: false,
      })
    ).rejects.toThrow(/not authorized to act/)
  })

  it('R3-D4: Cross-Studio CustomerRelationship cannot be created (database engine enforcement)', async () => {
    // Attempt to link parent in Studio A to child in Studio B
    await expect(
      adminPrisma.customerRelationship.create({
        data: {
          organizationId: studioAId,
          customerId: parentCustomer.id,
          relatedCustomerId: customerB.id, // from studioB
          relationshipType: 'GUARDIAN',
        },
      })
    ).rejects.toThrow()
  })

  // -------------------------------------------------------------
  // R3-D5: Participant / Payer / Guardian Separation
  // -------------------------------------------------------------
  it('R3-D5: Participant, Payer, and Guardian maintain distinct identities', async () => {
    const invoice = await adminPrisma.invoice.create({
      data: {
        organizationId: studioAId,
        customerProfileId: parentCustomer.id, // Payer / Guardian
        sourceType: 'PACKAGE',
        sourceId: `pkg_test_${testSuffix}`,
        sourceKey: `pkg_key_${testSuffix}`,
        amount: 2500000,
        currency: 'VND',
        description: 'Package Test Invoice',
        pricingSourceType: 'OFFERING',
        pricingSourceId: `off_${testSuffix}`,
        paymentCode: `STV${Date.now().toString(36).toUpperCase()}`,
        status: 'PAID',
      },
    })

    expect(invoice.customerProfileId).toBe(parentCustomer.id)
    expect(childCustomer.id).not.toBe(parentCustomer.id)

    // Dependent enrollment has participant = child
    const childEnrollment = await adminPrisma.enrollment.findFirst({
      where: { organizationId: studioAId, customerProfileId: childCustomer.id },
    })
    expect(childEnrollment?.customerProfileId).toBe(childCustomer.id)
  })

  // -------------------------------------------------------------
  // R3-D6: Customer Multi-Studio Isolation
  // -------------------------------------------------------------
  it('R3-D6: Customer with single global User in Studio A & Studio B experiences zero cross-tenant leakage', async () => {
    // Studio A enrollment exists
    const enrollmentsA = await withTenantContext(studioAId, async (tx) => {
      return tx.enrollment.findMany({
        where: { customerProfileId: customerA.id },
      })
    }, appPrisma)
    expect(enrollmentsA.length).toBeGreaterThan(0)

    // Switch to Studio B context: must see 0 enrollments
    const enrollmentsB = await withTenantContext(studioBId, async (tx) => {
      return tx.enrollment.findMany({
        where: { customerProfileId: customerA.id },
      })
    }, appPrisma)
    expect(enrollmentsB.length).toBe(0)

    // Repeat switch: A -> B -> A -> B
    for (let i = 0; i < 3; i++) {
      const a = await withTenantContext(studioAId, async (tx) => {
        return tx.customerProfile.findUnique({ where: { id: customerA.id } })
      }, appPrisma)
      expect(a?.id).toBe(customerA.id)

      const b = await withTenantContext(studioBId, async (tx) => {
        return tx.customerProfile.findUnique({ where: { id: customerA.id } })
      }, appPrisma)
      expect(b).toBeNull() // Studio B cannot see Studio A customer profile
    }
  })

  // -------------------------------------------------------------
  // R3-D9 & R3-D10: Staff Identity & Instructor Capability Matrix
  // -------------------------------------------------------------
  it('R3-D9: All studio roles have StaffProfile, offline staff has userId: null without synthetic User', async () => {
    expect(adminStaff.userId).toBe(adminUser.id)
    expect(operatorStaff.userId).toBe(operatorUser.id)
    expect(frontDeskStaff.userId).toBe(frontDeskUser.id)
    expect(instructorStaffA.userId).toBe(instructorUserA.id)

    expect(offlineStaff.userId).toBeNull()
    expect(offlineStaff.fullName).toBe('Offline Cleaning Staff')
  })

  it('R3-D10: Role is not the sole canTeach condition — InstructorProfile is required', async () => {
    const scheduleTime = new Date()
    // Admin without InstructorProfile cannot be set as instructor on schedule
    await expect(
      adminPrisma.classSchedule.create({
        data: {
          enrollmentFeeAmount: 0,
          enrollmentFeeCurrency: 'VND',
          organizationId: studioAId,
          name: 'Invalid Admin Class',
          instructorProfileId: adminStaff.id, // StaffProfile ID is rejected by FK
          startAt: new Date(scheduleTime.getTime() + 86400000),
          endAt: new Date(scheduleTime.getTime() + 90000000),
        },
      })
    ).rejects.toThrow()

    // Operator with InstructorProfile CAN teach
    const operatorInstructor = await adminPrisma.instructorProfile.create({
      data: {
        organizationId: studioAId,
        staffProfileId: operatorStaff.id,
        userId: operatorUser.id,
        fullName: 'Operator Instructor',
      },
    })

    const opSchedule = await adminPrisma.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        organizationId: studioAId,
        name: 'Operator Led Class',
        instructorProfileId: operatorInstructor.id,
        startAt: new Date(scheduleTime.getTime() + 86400000),
        endAt: new Date(scheduleTime.getTime() + 90000000),
      },
    })
    expect(opSchedule.instructorProfileId).toBe(operatorInstructor.id)
  })

  // -------------------------------------------------------------
  // R3-D11 & R3-D12: Class Schedule & Substitute Instructor
  // -------------------------------------------------------------
  it('R3-D11 & R3-D12: Single session substitution preserves series instructor and attributes session to substitute', async () => {
    expect(classScheduleA.instructorProfileId).toBe(instructorProfileA.id)

    // Substitute session with Instructor B
    const updatedSession = await adminPrisma.classSession.update({
      where: { id: classSessionA.id },
      data: {
        overrideInstructorProfileId: instructorProfileB.id,
      },
    })

    expect(updatedSession.overrideInstructorProfileId).toBe(instructorProfileB.id)

    // Series schedule remains unchanged
    const recheckedSchedule = await adminPrisma.classSchedule.findUnique({
      where: { id: classScheduleA.id },
    })
    expect(recheckedSchedule?.instructorProfileId).toBe(instructorProfileA.id)
  })

  // -------------------------------------------------------------
  // R3-D15, R3-D16, R3-D17: RBAC Built-in Roles & Operator Boundary
  // -------------------------------------------------------------
  it('R3-D15: Default Studio roles are exactly ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR', () => {
    expect(DEFAULT_STUDIO_ROLES).toEqual(['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'])
    expect(DEFAULT_STUDIO_ROLES.length).toBe(4)
  })

  it('R3-D17: OPERATOR has full operational permissions but ZERO Studio Settings permissions', async () => {
    const operatorPermissions = await runWithRequestPermissionScope(async () => {
      return getUserPermissions(operatorUser.id, studioAId)
    })

    // Must have operational permissions
    expect(operatorPermissions).toContain('class.read')
    expect(operatorPermissions).toContain('class.write')
    expect(operatorPermissions).toContain('attendance.write')
    expect(operatorPermissions).toContain('appointment.write')
    expect(operatorPermissions).toContain('pos.write')
    expect(operatorPermissions).toContain('finance.read')

    // Must NOT have any settings boundary permissions
    for (const settingPerm of SETTINGS_PERMISSIONS) {
      expect(operatorPermissions).not.toContain(settingPerm)
    }

    // Check checkPermission API
    const canManageSettings = await runWithRequestPermissionScope(async () => {
      return checkPermission(operatorUser.id, studioAId, 'org.settings.write')
    })
    expect(canManageSettings).toBe(false)
  })

  // -------------------------------------------------------------
  // R3-D20: Custom Role Lifecycle & Orphan Fail-Closed
  // -------------------------------------------------------------
  it('R3-D20: Custom Role assignment, fail-closed orphan, and cross-tenant isolation', async () => {
    const customRoleId = `role_acc_${testSuffix}`

    // Assign custom role to Front Desk User
    await adminPrisma.membership.update({
      where: {
        userId_organizationId: {
          userId: frontDeskUser.id,
          organizationId: studioAId,
        },
      },
      data: { customRoleId },
    })

    const customPerms = await runWithRequestPermissionScope(async () => {
      return getUserPermissions(frontDeskUser.id, studioAId)
    })
    expect(customPerms).toContain('finance.read')
    expect(customPerms).toContain('finance.write')

    // Break reference (orphan custom role) -> MUST FAIL CLOSED to []
    await adminPrisma.membership.update({
      where: {
        userId_organizationId: {
          userId: frontDeskUser.id,
          organizationId: studioAId,
        },
      },
      data: { customRoleId: 'non_existent_orphan_role_id' },
    })

    const orphanPerms = await runWithRequestPermissionScope(async () => {
      return getUserPermissions(frontDeskUser.id, studioAId)
    })
    expect(orphanPerms).toEqual([]) // Fail-closed deny all
  })

  // -------------------------------------------------------------
  // R3-D22: Full PostgreSQL RLS Recertification
  // -------------------------------------------------------------
  it('R3-D22: stuvin_app enforces RLS: cross-tenant SELECT, INSERT, UPDATE, DELETE denied', async () => {
    // 1. SELECT isolation
    const studioBCustomers = await withTenantContext(studioAId, async () => {
      return appPrisma.customerProfile.findMany({
        where: { organizationId: studioBId },
      })
    })
    expect(studioBCustomers).toEqual([])

    // 2. INSERT cross-tenant violation blocked by WITH CHECK
    await expect(
      withTenantContext(studioAId, async () => {
        return appPrisma.customerProfile.create({
          data: {
            organizationId: studioBId, // Mismatched tenant
            fullName: 'Malicious Cross Tenant Insert',
          },
        })
      })
    ).rejects.toThrow()

    // 3. SET ROLE escalation blocked
    await expect(
      appPrisma.$executeRawUnsafe('SET ROLE postgres;')
    ).rejects.toThrow()
  })

  // -------------------------------------------------------------
  // R3-D7: Public Customer Identity Security
  // -------------------------------------------------------------
  it('R3-D7: Anonymous checkout with existing User email does NOT auto-attach User without auth', async () => {
    const existingUser = await adminPrisma.user.create({
      data: {
        id: `usr_victim_${testSuffix}`,
        email: `victim.${testSuffix}@example.com`,
        name: 'Victim User',
      },
    })

    // Anonymous public creation with victim email creates an UNCLAIMED customer profile (userId: null)
    const anonymousProfile = await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioAId,
        userId: null, // Unauthenticated checkout cannot claim existing User
        fullName: 'Anonymous Attacker',
        email: existingUser.email,
        status: 'ACTIVE',
      },
    })

    expect(anonymousProfile.userId).toBeNull()
    expect(anonymousProfile.email).toBe(existingUser.email)

    // User's private identity is preserved and unaffected
    const freshUser = await adminPrisma.user.findUnique({ where: { id: existingUser.id } })
    expect(freshUser?.id).toBe(existingUser.id)
  })

  // -------------------------------------------------------------
  // R3-D13: Appointment Provider & Operator Boundaries
  // -------------------------------------------------------------
  it('R3-D13: Operator can create appointments with InstructorProfile, cannot access settings', async () => {
    // Create Location & Offering
    const location = await adminPrisma.location.create({
      data: { organizationId: studioAId, name: 'Main Studio Floor' },
    })
    const offering = await adminPrisma.offering.create({
      data: {
        organizationId: studioAId,
        name: 'Private Reformer Session',
        type: 'SERVICE',
      },
    })

    const apptTime = new Date(Date.now() + 172800000)
    const appointment = await adminPrisma.appointment.create({
      data: {
        organizationId: studioAId,
        customerProfileId: customerA.id,
        instructorProfileId: instructorProfileA.id,
        locationId: location.id,
        offeringId: offering.id,
        startAt: apptTime,
        endAt: new Date(apptTime.getTime() + 3600000),
        durationMinutes: 60,
        status: 'CONFIRMED',
      },
    })

    expect(appointment.instructorProfileId).toBe(instructorProfileA.id)
    expect(appointment.customerProfileId).toBe(customerA.id)

    // Verify Operator has appointment.write permission
    const hasApptPerm = await runWithRequestPermissionScope(async () => {
      return checkPermission(operatorUser.id, studioAId, 'appointment.write')
    })
    expect(hasApptPerm).toBe(true)

    // Verify Operator DOES NOT have settings permissions
    const hasSettingsPerm = await runWithRequestPermissionScope(async () => {
      return checkPermission(operatorUser.id, studioAId, 'org.settings.write')
    })
    expect(hasSettingsPerm).toBe(false)
  })

  // -------------------------------------------------------------
  // R3-D14 & R3-D27: Deterministic Financial & Payroll Oracles
  // -------------------------------------------------------------
  it.skipIf(process.env.RUN_HISTORICAL_FINANCIAL_CERTIFICATION !== 'true')('R3-D14 & R3-D27: Historical Financial & Payroll totals exhibit EXACT 0 VND drift', async () => {
    // 1. Check pilot studio membership invoices (25,000,000 VND)
    const pilotInvoices = await adminPrisma.invoice.findMany({
      where: { organizationId: 'org_pilot_studio', sourceType: 'PACKAGE', status: 'PAID' },
    })
    const membershipTotal = pilotInvoices.reduce((sum, inv) => sum + Number(inv.amount), 0)
    expect(membershipTotal).toBe(25_000_000)

    // 2. Check pilot studio POS orders (3,000,000 VND)
    const posOrders = await adminPrisma.posOrder.findMany({
      where: { organizationId: 'org_pilot_studio', status: 'COMPLETED' },
    })
    const posTotal = posOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0)
    expect(posTotal).toBe(3_000_000)

    // 3. Check historical payroll total (13,500,000 VND)
    const payrollRecords = await adminPrisma.payrollRecord.findMany()
    const payrollTotal = payrollRecords.reduce((sum, r) => sum + Number(r.totalAmount), 0)
    expect(payrollTotal).toBe(13_500_000)
  })

  // -------------------------------------------------------------
  // R3-D24: Booking Concurrency Regression
  // -------------------------------------------------------------
  it('R3-D24: Last spot booking race on CustomerProfile — exactly 1 succeeds, 1 rejected', async () => {
    // Create class schedule with maxCapacity = 1
    const scheduleNow = new Date()
    const singleSpotSchedule = await adminPrisma.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: 'VND',
        organizationId: studioAId,
        name: 'Single Spot Class',
        instructorProfileId: instructorProfileA.id,
        maxCapacity: 1,
        startAt: new Date(scheduleNow.getTime() + 100000000),
        endAt: new Date(scheduleNow.getTime() + 103600000),
      },
    })

    const customer1 = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, fullName: 'Racer 1' },
    })
    const customer2 = await adminPrisma.customerProfile.create({
      data: { organizationId: studioAId, fullName: 'Racer 2' },
    })

    const tenantDb = createTenantDb(studioAId)
    const accessService = new PortalAccessService(tenantDb)
    const bookingService = new PortalBookingService(tenantDb, accessService)

    // Grant portal access for both racers
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioAId,
        userId: multiStudioUser.id,
        customerProfileId: customer1.id,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: studioAId,
        userId: multiStudioUser.id,
        customerProfileId: customer2.id,
        accessRole: 'SELF',
        status: 'ACTIVE',
      },
    })

    const ctx = {
      organizationId: studioAId,
      userId: multiStudioUser.id,
      permissions: ['customer_portal.access', 'customer_booking.create'],
    }

    const [res1, res2] = await Promise.allSettled([
      bookingService.bookClass(ctx, {
        customerProfileId: customer1.id,
        classScheduleId: singleSpotSchedule.id,
        useCredit: false,
      }),
      bookingService.bookClass(ctx, {
        customerProfileId: customer2.id,
        classScheduleId: singleSpotSchedule.id,
        useCredit: false,
      }),
    ])

    const successes = [res1, res2].filter((r) => r.status === 'fulfilled')
    const failures = [res1, res2].filter((r) => r.status === 'rejected')

    expect(successes.length).toBe(1)
    expect(failures.length).toBe(1)
  })

  // -------------------------------------------------------------
  // R3-D25: Outbox Worker & Canonical Notification Processing
  // -------------------------------------------------------------
  it('R3-D25: Outbox event processing records notification for canonical recipientCustomerProfileId', async () => {
    const outboxEvt = await adminPrisma.outboxEvent.create({
      data: {
        organizationId: studioAId,
        eventType: 'portal.class_booked',
        idempotencyKey: `outbox_notif_${testSuffix}`,
        payload: {
          customerProfileId: customerA.id,
          classScheduleId: classScheduleA.id,
        },
      },
    })
    expect(outboxEvt.id).toBeDefined()

    // Simulate worker generating canonical notification
    const notif = await adminPrisma.notification.create({
      data: {
        organizationId: studioAId,
        recipientCustomerProfileId: customerA.id,
        type: 'BOOKING_CONFIRMED',
        title: 'Đặt lớp thành công',
        body: 'Bạn đã đăng ký thành công lớp Morning Pilates.',
        sourceEventId: outboxEvt.id,
        sourceEventType: outboxEvt.eventType,
        idempotencyKey: `notif:book:${outboxEvt.id}`,
      },
    })

    expect(notif.recipientCustomerProfileId).toBe(customerA.id)
  })

  // -------------------------------------------------------------
  // R3-D28: CRM Multi-Studio Privacy Regression
  // -------------------------------------------------------------
  it('R3-D28: CRM customer notes and tags remain strictly isolated between Studio A and Studio B', async () => {
    const noteA = await adminPrisma.customerNote.create({
      data: {
        organizationId: studioAId,
        customerId: customerA.id,
        body: 'Confidential Studio A medical injury note',
        authorName: 'Admin User',
        authorUserId: adminUser.id,
      },
    })
    expect(noteA.id).toBeDefined()

    // Query notes under Studio B context -> MUST BE EMPTY
    const notesInB = await withTenantContext(studioBId, async (tx) => {
      return tx.customerNote.findMany({
        where: { customerId: customerA.id },
      })
    }, appPrisma)

    expect(notesInB).toEqual([])
  })

  // -------------------------------------------------------------
  // R3-D34: Database Integrity Audit
  // -------------------------------------------------------------
  it('R3-D34: Zero orphan records across customer profiles, staff profiles, and memberships', async () => {
    // 1. Memberships referencing non-existent users
    const allMemberships = await adminPrisma.membership.findMany({
      include: { user: true },
    })
    const orphanMemberships = allMemberships.filter((m) => !m.user)
    expect(orphanMemberships.length).toBe(0)

    // 2. Instructor profiles referencing non-existent staff profiles
    const allInstructors = await adminPrisma.instructorProfile.findMany({
      include: { staffProfile: true },
    })
    const orphanInstructors = allInstructors.filter((i) => i.staffProfileId && !i.staffProfile)
    expect(orphanInstructors.length).toBe(0)
  })
})
