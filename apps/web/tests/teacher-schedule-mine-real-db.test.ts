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
  }
})

import { GET } from '../app/api/schedule/route'
import { GET as GETClasses } from '../app/api/instructor/classes/route'

describe.skipIf(!isolatedDatabase)('Teacher schedule and assigned classes with real PostgreSQL', () => {
  const db = new PrismaClient()
  const nonce = `${process.pid}_${Date.now()}`
  const organizationId = `teacher_schedule_${nonce}`
  const teacherAUserId = `teacher_a_${nonce}`
  const teacherBUserId = `teacher_b_${nonce}`
  const unlinkedUserId = `teacher_unlinked_${nonce}`
  let teacherAId = ''
  let teacherBId = ''
  let scheduleAId = ''
  let scheduleBId = ''
  let sessionAId = ''
  let sessionBId = ''
  let payRateId = ''

  beforeAll(async () => {
    currentOrganizationId = organizationId
    await db.organization.create({ data: { id: organizationId, slug: organizationId, name: 'Teacher Schedule Test' } })
    await db.user.createMany({
      data: [
        { id: teacherAUserId, name: 'Teacher A', email: `${teacherAUserId}@test.local` },
        { id: teacherBUserId, name: 'Teacher B', email: `${teacherBUserId}@test.local` },
        { id: unlinkedUserId, name: 'Unlinked', email: `${unlinkedUserId}@test.local` },
      ],
    })
    const teacherA = await db.instructorProfile.create({
      data: { organizationId, userId: teacherAUserId, fullName: 'Teacher A', specialties: [] },
    })
    const teacherB = await db.instructorProfile.create({
      data: { organizationId, userId: teacherBUserId, fullName: 'Teacher B', specialties: [] },
    })
    teacherAId = teacherA.id
    teacherBId = teacherB.id
    const start = new Date(Date.now() + 60_000)
    const end = new Date(start.getTime() + 3_600_000)
    const scheduleA = await db.classSchedule.create({
      data: { organizationId, instructorProfileId: teacherAId, name: 'Teacher A Class', startAt: start, endAt: end, maxCapacity: 4 },
    })
    const scheduleB = await db.classSchedule.create({
      data: { organizationId, instructorProfileId: teacherBId, name: 'Teacher B Class', startAt: start, endAt: end, maxCapacity: 4 },
    })
    scheduleAId = scheduleA.id
    scheduleBId = scheduleB.id
    const sessionA = await db.classSession.create({
      data: { organizationId, classScheduleId: scheduleAId, startsAt: start, endsAt: end },
    })
    const sessionB = await db.classSession.create({
      data: { organizationId, classScheduleId: scheduleBId, startsAt: start, endsAt: end },
    })
    sessionAId = sessionA.id
    sessionBId = sessionB.id
    const payRate = await db.payRate.create({
      data: {
        organizationId,
        instructorProfileId: teacherAId,
        type: 'PER_CLASS',
        amount: 200000,
        effectiveFrom: new Date(Date.now() - 86_400_000),
      },
    })
    payRateId = payRate.id
  })

  afterAll(async () => {
    await db.classSession.deleteMany({ where: { id: { in: [sessionAId, sessionBId].filter(Boolean) } } })
    await db.classSchedule.deleteMany({ where: { id: { in: [scheduleAId, scheduleBId].filter(Boolean) } } })
    if (payRateId) await db.payRate.deleteMany({ where: { id: payRateId } })
    await db.instructorProfile.deleteMany({ where: { id: { in: [teacherAId, teacherBId].filter(Boolean) } } })
    await db.user.deleteMany({ where: { id: { in: [teacherAUserId, teacherBUserId, unlinkedUserId] } } })
    await db.organization.deleteMany({ where: { id: organizationId } })
    await db.$disconnect()
  })

  async function getMine(userId: string, teacherId?: string) {
    currentUserId = userId
    const url = new URL('http://localhost/api/schedule?mine=true')
    if (teacherId) url.searchParams.set('teacherId', teacherId)
    const response = await GET(new NextRequest(url))
    expect(response.status).toBe(200)
    return response.json() as Promise<{
      data: Array<{ id: string }>
      meta: { instructorLinked: boolean; nextUpcomingSession: unknown }
    }>
  }

  it('shows only the signed-in instructor sessions despite a forged teacherId', async () => {
    const result = await getMine(teacherAUserId, teacherBId)
    expect(result.data.map((session) => session.id)).toEqual([sessionAId])
    expect(result.meta.instructorLinked).toBe(true)
  })

  it('returns an explicit unlinked state without another instructor schedule', async () => {
    const result = await getMine(unlinkedUserId, teacherBId)
    expect(result.data).toEqual([])
    expect(result.meta.instructorLinked).toBe(false)
    expect(result.meta.nextUpcomingSession).toBeNull()
  })

  it('lists only owned classes and the current pay rate', async () => {
    currentUserId = teacherAUserId
    const response = await GETClasses()
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.instructorLinked).toBe(true)
    expect(result.classes.map((item: { id: string }) => item.id)).toEqual([scheduleAId])
    expect(result.payRates).toEqual([{ type: 'PER_CLASS', amount: 200000 }])
  })

  it('does not reveal another instructor class or pay rate', async () => {
    currentUserId = teacherBUserId
    const response = await GETClasses()
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.classes.map((item: { id: string }) => item.id)).toEqual([scheduleBId])
    expect(result.payRates).toEqual([])
  })
})
