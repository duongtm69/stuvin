import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { platformPrisma, createTenantDb } from '@stuvin/db'
import { AttendanceService } from '../src/attendance.service.ts'
import { AttendanceRepository } from '../src/attendance.repository.ts'
import { AttendancePolicies } from '../src/attendance.policies.ts'
import { signSessionQrToken } from '@stuvin/crypto'
import type { TenantContext } from '../src/attendance.types.ts'

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip

describeIfDb(
  'P0-2: Attendance Shared Session Lock Contract & Concurrency Suite (Real PostgreSQL)',
  () => {
    let service: AttendanceService
  let repo: AttendanceRepository

  const secretKey = 'test_real_db_qr_secret_key_32_bytes_len'
  const keyResolver = (_ver: string) => secretKey

  const testSuffix = Date.now()
  const orgId = `org_att_race_${testSuffix}`
  const staffUserId = `usr_staff_${testSuffix}`
  const custUserId = `usr_cust_${testSuffix}`

  const staffCtx: TenantContext = {
    organizationId: orgId,
    userId: staffUserId,
    role: 'ADMIN',
    permissions: ['attendance.read', 'attendance.write', 'attendance.lock'],
  }

  const custCtx: TenantContext = {
    organizationId: orgId,
    userId: custUserId,
    role: 'INSTRUCTOR',
    permissions: ['attendance.read', 'attendance.write'],
  }

  let classScheduleId: string
  let classSessionId: string
  let studentId: string
  let customerProfileId: string

  const mockEvents = {
    publishAttendanceRecorded: vi.fn(),
    publishAttendanceLocked: vi.fn(),
  } as any

  const mockClassService = {
    isSessionValid: vi.fn().mockResolvedValue({ valid: true }),
    isStudentEnrolled: vi.fn().mockResolvedValue({ enrolled: true }),
  } as any

  beforeAll(async () => {
    repo = new AttendanceRepository(createTenantDb(orgId) as any)
    const policies = new AttendancePolicies()
    service = new AttendanceService(repo, policies, mockEvents, mockClassService)

    // Setup real database records in transaction using platformPrisma to bypass RLS for setup
    await platformPrisma.$transaction(async (tx) => {
      // Create users
      await tx.user.createMany({
        data: [
          { id: staffUserId, name: 'Staff Admin', email: `${staffUserId}@example.com` },
          { id: custUserId, name: 'Customer Student', email: `${custUserId}@example.com` },
        ],
      })

      // Create organization
      await tx.organization.create({
        data: {
          id: orgId,
          name: 'Race Test Studio',
          slug: `race-${testSuffix}`,
        },
      })

      // Create memberships
      await tx.membership.createMany({
        data: [
          { organizationId: orgId, userId: staffUserId, role: 'ADMIN' },
          { organizationId: orgId, userId: custUserId, role: 'INSTRUCTOR' },
        ],
      })

      // Create customer profile
      const custProfile = await tx.customerProfile.create({
        data: {
          organizationId: orgId,
          userId: custUserId,
          fullName: 'Nguyen Thi Race Parent',
          email: `${custUserId}@example.com`,
        },
      })
      customerProfileId = custProfile.id

      studentId = customerProfileId

      // Create staff & instructor
      const staff = await tx.staffProfile.create({
        data: {
          organizationId: orgId,
          fullName: 'Master Yoga Teacher',
          status: 'ACTIVE',
        },
      })
      const instructor = await tx.instructorProfile.create({
        data: {
          organizationId: orgId,
          staffProfileId: staff.id,
          fullName: 'Master Yoga Teacher',
          status: 'ACTIVE',
        },
      })

      // Create class schedule
      const now = new Date()
      const schedule = await tx.classSchedule.create({
        data: {
          organizationId: orgId,
          name: 'Yoga Concurrency Class',
          maxCapacity: 20,
          instructorProfileId: instructor.id,
          startAt: new Date(now.getTime() - 5 * 60 * 1000),
          endAt: new Date(now.getTime() + 55 * 60 * 1000),
        },
      })
      classScheduleId = schedule.id

      // Create active enrollment
      await tx.enrollment.create({
        data: {
          organizationId: orgId,
          customerProfileId,
          classScheduleId,
          status: 'ACTIVE',
        },
      })

      // Create class session
      const session = await tx.classSession.create({
        data: {
          organizationId: orgId,
          classScheduleId,
          startsAt: new Date(now.getTime() - 5 * 60 * 1000), // started 5 mins ago
          endsAt: new Date(now.getTime() + 55 * 60 * 1000), // ends in 55 mins
          status: 'ONGOING',
        },
      })
      classSessionId = session.id
    })
  })

  afterAll(async () => {
    // Teardown test records
    await platformPrisma.attendanceRecord.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.enrollment.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSession.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.classSchedule.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.instructorProfile.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.staffProfile.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerRelationship.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.membership.deleteMany({ where: { organizationId: orgId } })
    await platformPrisma.organization.deleteMany({ where: { id: orgId } })
    await platformPrisma.user.deleteMany({ where: { id: { in: [staffUserId, custUserId] } } })
  })

  it('1. self-check-in vs staff update', async () => {
    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    // Staff sets to LATE while student scans QR
    const [staffRes, custRes] = await Promise.all([
      service.recordAttendance(staffCtx, {
        classSessionId,
        classScheduleId,
        studentId,
        status: 'LATE',
        note: 'Staff marked late',
      }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
    ])

    expect(staffRes.success).toBe(true)
    expect(custRes.success).toBe(true)

    // Verify DB still has exactly 1 canonical record
    const dbRecords = await platformPrisma.attendanceRecord.findMany({
      where: {
        organizationId: orgId,
        classSessionId,
        customerProfileId: studentId,
        deletedAt: null,
      },
    })
    expect(dbRecords).toHaveLength(1)
  })

  it('2. self-check-in vs session cancellation', async () => {
    const cancelSession = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: cancelSession.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    // Concurrent check-in and session cancellation
    const checkInPromise = service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver })
    const cancelPromise = platformPrisma.$transaction(async (tx) => {
      // Shared session lock
      const rawTx = tx as unknown as { $executeRawUnsafe?: (q: string, ...v: unknown[]) => Promise<unknown> }
      if (typeof rawTx.$executeRawUnsafe === 'function') {
        await rawTx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `session_lock:${orgId}:${cancelSession.id}`)
      }
      return tx.classSession.update({
        where: { id: cancelSession.id },
        data: { status: 'CANCELLED' },
      })
    })

    const [checkInRes, _cancelRes] = await Promise.all([checkInPromise, cancelPromise])

    // Either check-in committed before cancellation (success: true) OR after (success: false, SESSION_CANCELLED)
    if (checkInRes.success) {
      expect(checkInRes.record).toBeDefined()
    } else {
      expect(checkInRes.reason).toBe('SESSION_CANCELLED')
    }
  })

  it('3. self-check-in vs payroll/attendance lock', async () => {
    const freshSession = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: freshSession.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    // First check in to create a record
    const preCheckIn = await service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver })
    expect(preCheckIn.success).toBe(true)

    // Concurrent payroll lock and self-check-in modification
    const [lockRes, postCheckInRes] = await Promise.all([
      service.lockSessionAttendance(staffCtx, {
        classSessionId: freshSession.id,
        lockedBy: staffUserId,
      }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
    ])

    expect(lockRes.lockedCount).toBeGreaterThanOrEqual(1)
    // If postCheckIn ran after lock, it returns RECORD_LOCKED or idempotently returns existing without modifying
    if (!postCheckInRes.success) {
      expect(postCheckInRes.reason).toBe('RECORD_LOCKED')
    } else {
      expect(postCheckInRes.statusChanged).toBe(false)
    }
  })

  it('4. no deadlock under reversed concurrent invocation', async () => {
    // Both worker A (Staff recordAttendance: Session lock -> Student lock)
    // and worker B (Student selfCheckIn: Session lock -> Student lock)
    // follow the identical deterministic lock ordering.
    const concurrentSession = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: concurrentSession.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    const promises = [
      service.recordAttendance(staffCtx, {
        classSessionId: concurrentSession.id,
        classScheduleId,
        studentId,
        status: 'PRESENT',
      }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.recordAttendance(staffCtx, {
        classSessionId: concurrentSession.id,
        classScheduleId,
        studentId,
        status: 'LATE',
      }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
    ]

    const settled = await Promise.allSettled(promises)
    const deadlocks = settled.filter((s) => s.status === 'rejected' && String(s.reason).includes('deadlock'))
    expect(deadlocks).toHaveLength(0)
  }, 20000)

  it('5. exactly one canonical attendance record', async () => {
    const sessionForCanonical = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: sessionForCanonical.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    // Fire 6 concurrent self check-ins
    const results = await Promise.all([
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
      service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver }),
    ])

    for (const r of results) {
      expect(r.success).toBe(true)
    }

    const records = await platformPrisma.attendanceRecord.findMany({
      where: {
        organizationId: orgId,
        classSessionId: sessionForCanonical.id,
        customerProfileId,
        deletedAt: null,
      },
    })
    expect(records).toHaveLength(1)
    expect(records[0]?.status).toBe('PRESENT')
  }, 20000)

  it('6. no write occurs after the financial lock wins', async () => {
    const sessionForFinancial = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    // Staff creates record and then financially locks it
    await service.recordAttendance(staffCtx, {
      classSessionId: sessionForFinancial.id,
      classScheduleId,
      studentId,
      status: 'ABSENT',
    })

    await service.lockSessionAttendance(staffCtx, {
      classSessionId: sessionForFinancial.id,
      lockedBy: staffUserId,
    })

    // Staff attempts to modify locked record -> RECORD_LOCKED
    const writeResult = await service.recordAttendance(staffCtx, {
      classSessionId: sessionForFinancial.id,
      classScheduleId,
      studentId,
      status: 'PRESENT',
    })
    expect(writeResult).toEqual({ success: false, reason: 'RECORD_LOCKED' })

    // Check-in attempts to modify locked record -> RECORD_LOCKED
    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: sessionForFinancial.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )
    const checkInResult = await service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver })
    expect(checkInResult).toEqual({ success: false, reason: 'RECORD_LOCKED' })

    // Ensure status in DB remained ABSENT (no write occurred)
    const record = await platformPrisma.attendanceRecord.findFirst({
      where: {
        organizationId: orgId,
        classSessionId: sessionForFinancial.id,
        customerProfileId: studentId,
      },
    })
    expect(record?.status).toBe('ABSENT')
  })

  it('7. cancellation winner prevents new check-in', async () => {
    const cancelledSession = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 5 * 60 * 1000),
        endsAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'CANCELLED',
      },
    })

    const { token } = signSessionQrToken(
      {
        organizationId: orgId,
        classSessionId: cancelledSession.id,
        locationId: 'loc_main',
        sessionVersion: 1,
      },
      secretKey,
    )

    const checkInResult = await service.selfCheckIn(custCtx, { qrToken: token }, { keyResolver })
    expect(checkInResult).toEqual({ success: false, reason: 'SESSION_CANCELLED' })

    const records = await platformPrisma.attendanceRecord.findMany({
      where: {
        organizationId: orgId,
        classSessionId: cancelledSession.id,
        customerProfileId: studentId,
      },
    })
    expect(records).toHaveLength(0)
  })

  it('8. all historical records remain readable', async () => {
    // If a session had attendance recorded before cancellation, its records remain readable
    const sessionWithHistory = await platformPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId,
        startsAt: new Date(Date.now() - 60 * 60 * 1000),
        endsAt: new Date(Date.now() - 10 * 60 * 1000),
        status: 'ONGOING',
      },
    })

    await service.recordAttendance(staffCtx, {
      classSessionId: sessionWithHistory.id,
      classScheduleId,
      studentId,
      status: 'PRESENT',
      note: 'Checked in before session cancellation',
    })

    // Now cancel the session
    await platformPrisma.classSession.update({
      where: { id: sessionWithHistory.id },
      data: { status: 'CANCELLED' },
    })

    // Query historical attendance records
    const records = await service.getSessionAttendance(staffCtx, sessionWithHistory.id)
    expect(records).toHaveLength(1)
    expect(records[0]?.status).toBe('PRESENT')
    expect(records[0]?.note).toBe('Checked in before session cancellation')
  })
}, 30000)
