import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let currentUserId = ''

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId, timezone: 'Asia/Ho_Chi_Minh' })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...original,
    auth: { api: { getSession: vi.fn(async () => ({ user: { id: currentUserId } })) } },
    requirePermission: vi.fn(async () => undefined),
    getUserPermissions: vi.fn(async () => ['attendance.read', 'attendance.write', 'class.read']),
  }
})

import { GET as listSessions } from '../app/api/instructor/attendance/route'
import { GET as getAttendance, POST as markAttendance } from '../app/api/instructor/attendance/[sessionId]/route'

describe.skipIf(!isolatedDatabase)('Instructor attendance with real PostgreSQL', () => {
  const db = new PrismaClient()
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `instructor_attendance_a_${nonce}`
  const orgB = `instructor_attendance_b_${nonce}`
  const userA = `instructor_attendance_user_a_${nonce}`
  const userB = `instructor_attendance_user_b_${nonce}`
  let instructorAId = ''
  let instructorBId = ''
  let scheduleAId = ''
  let scheduleBId = ''
  let sessionAId = ''
  let sessionBId = ''
  let customerAId = ''
  let enrollmentAId = ''
  let recurringScheduleId = ''
  let recurringFirstSessionId = ''
  let recurringSecondSessionId = ''
  let recurringEnrollmentId = ''
  let setupCompleted = false

  beforeAll(async () => {
    currentOrganizationId = orgA
    currentUserId = userA
    await db.organization.createMany({
      data: [
        { id: orgA, slug: orgA, name: 'Instructor Attendance A' },
        { id: orgB, slug: orgB, name: 'Instructor Attendance B' },
      ],
    })
    await db.user.createMany({
      data: [
        { id: userA, email: `${userA}@test.local`, name: 'Instructor A' },
        { id: userB, email: `${userB}@test.local`, name: 'Instructor B' },
      ],
    })
    instructorAId = (await db.instructorProfile.create({
      data: { organizationId: orgA, userId: userA, fullName: 'Instructor A', specialties: [] },
    })).id
    instructorBId = (await db.instructorProfile.create({
      data: { organizationId: orgA, userId: userB, fullName: 'Instructor B', specialties: [] },
    })).id
    const startsAt = new Date(Date.now() - 5 * 60_000)
    const endsAt = new Date(Date.now() + 55 * 60_000)
    scheduleAId = (await db.classSchedule.create({
      data: { organizationId: orgA, instructorProfileId: instructorAId, name: 'Private Class A', classType: 'PRIVATE_CLASS', maxCapacity: 3, startAt: startsAt, endAt: endsAt },
    })).id
    scheduleBId = (await db.classSchedule.create({
      data: { organizationId: orgA, instructorProfileId: instructorBId, name: 'Class B', maxCapacity: 4, startAt: startsAt, endAt: endsAt },
    })).id
    sessionAId = (await db.classSession.create({
      data: { organizationId: orgA, classScheduleId: scheduleAId, startsAt, endsAt },
    })).id
    sessionBId = (await db.classSession.create({
      data: { organizationId: orgA, classScheduleId: scheduleBId, startsAt, endsAt },
    })).id
    customerAId = (await db.customerProfile.create({
      data: { organizationId: orgA, fullName: 'Học viên A', phone: '0912345678' },
    })).id
    enrollmentAId = (await db.enrollment.create({
      data: { organizationId: orgA, customerProfileId: customerAId, classScheduleId: scheduleAId, classSessionId: sessionAId, status: 'BOOKED' },
    })).id
    setupCompleted = true
  }, 30_000)

  afterAll(async () => {
    if (!setupCompleted) {
      await db.$disconnect()
      return
    }
    await db.attendanceRecord.deleteMany({ where: { organizationId: orgA, classSessionId: sessionAId } })
    await db.attendanceRecord.deleteMany({ where: { organizationId: orgA, classSessionId: { in: [recurringFirstSessionId, recurringSecondSessionId].filter(Boolean) } } })
    await db.auditLogBusiness.deleteMany({ where: { organizationId: orgA, entity: 'Enrollment', entityId: enrollmentAId } })
    await db.enrollment.deleteMany({ where: { id: { in: [enrollmentAId, recurringEnrollmentId].filter(Boolean) } } })
    await db.customerProfile.deleteMany({ where: { id: customerAId } })
    await db.classSession.deleteMany({ where: { id: { in: [sessionAId, sessionBId, recurringFirstSessionId, recurringSecondSessionId].filter(Boolean) } } })
    await db.classSchedule.deleteMany({ where: { id: { in: [scheduleAId, scheduleBId, recurringScheduleId].filter(Boolean) } } })
    await db.instructorProfile.deleteMany({ where: { id: { in: [instructorAId, instructorBId].filter(Boolean) } } })
    await db.user.deleteMany({ where: { id: { in: [userA, userB] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.$disconnect()
  }, 30_000)

  it('lists only sessions assigned to the signed-in instructor', async () => {
    currentUserId = userA
    const response = await listSessions()
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.instructorLinked).toBe(true)
    expect(result.sessions.map((item: { id: string }) => item.id)).toEqual([sessionAId])
  })

  it('does not reveal another instructor session or another tenant session', async () => {
    currentUserId = userA
    expect((await getAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${sessionBId}`), {
      params: Promise.resolve({ sessionId: sessionBId }),
    })).status).toBe(404)
    currentOrganizationId = orgB
    expect((await getAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${sessionAId}`), {
      params: Promise.resolve({ sessionId: sessionAId }),
    })).status).toBe(404)
    currentOrganizationId = orgA
  })

  it('loads the real roster and records a BOOKED enrollment on its exact session', async () => {
    currentUserId = userA
    const detail = await getAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${sessionAId}`), {
      params: Promise.resolve({ sessionId: sessionAId }),
    })
    expect(detail.status).toBe(200)
    const roster = await detail.json()
    expect(roster.students).toEqual([expect.objectContaining({ customerProfileId: customerAId, name: 'Học viên A', status: 'PENDING' })])

    const response = await markAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${sessionAId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerProfileId: customerAId, status: 'PRESENT' }),
    }), { params: Promise.resolve({ sessionId: sessionAId }) })
    expect(response.status).toBe(200)
    const record = await db.attendanceRecord.findFirstOrThrow({
      where: { organizationId: orgA, classSessionId: sessionAId, customerProfileId: customerAId },
    })
    expect(record.status).toBe('PRESENT')
    expect(record.enrollmentId).toBe(enrollmentAId)
    expect((await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentAId } })).status).toBe('ATTENDED')
  })

  it('keeps a recurring course enrollment available for its next session', async () => {
    currentUserId = userA
    const firstStart = new Date(Date.now() - 10 * 60_000)
    const firstEnd = new Date(Date.now() + 50 * 60_000)
    const secondStart = new Date(firstStart.getTime() + 24 * 60 * 60 * 1000)
    const secondEnd = new Date(firstEnd.getTime() + 24 * 60 * 60 * 1000)
    recurringScheduleId = (await db.classSchedule.create({
      data: {
        organizationId: orgA,
        instructorProfileId: instructorAId,
        name: 'Khóa tập lặp lại',
        recurringRule: 'FREQ=DAILY;COUNT=2',
        scheduleType: 'RECURRING',
        startAt: firstStart,
        endAt: firstEnd,
      },
    })).id
    recurringFirstSessionId = (await db.classSession.create({
      data: { organizationId: orgA, classScheduleId: recurringScheduleId, startsAt: firstStart, endsAt: firstEnd },
    })).id
    recurringSecondSessionId = (await db.classSession.create({
      data: { organizationId: orgA, classScheduleId: recurringScheduleId, startsAt: secondStart, endsAt: secondEnd },
    })).id
    recurringEnrollmentId = (await db.enrollment.create({
      data: { organizationId: orgA, customerProfileId: customerAId, classScheduleId: recurringScheduleId, status: 'ACTIVE' },
    })).id

    const response = await markAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${recurringFirstSessionId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerProfileId: customerAId, status: 'PRESENT' }),
    }), { params: Promise.resolve({ sessionId: recurringFirstSessionId }) })
    expect(response.status).toBe(200)
    const enrollment = await db.enrollment.findUniqueOrThrow({ where: { id: recurringEnrollmentId } })
    expect(enrollment.status).toBe('ACTIVE')
    expect(enrollment.classSessionId).toBeNull()

    const nextSession = await getAttendance(new NextRequest(`http://localhost/api/instructor/attendance/${recurringSecondSessionId}`), {
      params: Promise.resolve({ sessionId: recurringSecondSessionId }),
    })
    expect(nextSession.status).toBe(200)
    expect((await nextSession.json()).students).toEqual([
      expect.objectContaining({ customerProfileId: customerAId, status: 'PENDING' }),
    ])
  })
})
