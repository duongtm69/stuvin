import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'
import { createClassScheduleSchema } from '@stuvin/class'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('Class schedule PostgreSQL parity and tenant isolation', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `class_gate_a_${nonce}`
  const orgB = `class_gate_b_${nonce}`
  let instructorId = ''
  let locationId = ''
  let roomId = ''
  let workshopId = ''
  let privateId = ''
  let courseId = ''
  let semesterId = ''

  beforeAll(async () => {
    await admin.organization.createMany({ data: [
      { id: orgA, slug: orgA, name: 'Class Gate A' },
      { id: orgB, slug: orgB, name: 'Class Gate B' },
    ] })
    instructorId = (await admin.instructorProfile.create({
      data: { organizationId: orgA, fullName: 'Instructor A', specialties: ['Pilates'] },
    })).id
    locationId = (await admin.location.create({ data: { organizationId: orgA, name: 'Location A' } })).id
    roomId = (await admin.room.create({ data: { organizationId: orgA, locationId, name: 'Room A', capacity: 15 } })).id
  }, 30_000)

  afterAll(async () => {
    await admin.classSession.deleteMany({ where: { organizationId: orgA, classScheduleId: { in: [workshopId, privateId, courseId, semesterId].filter(Boolean) } } })
    await admin.classSchedule.deleteMany({ where: { organizationId: orgA, id: { in: [workshopId, privateId, courseId, semesterId].filter(Boolean) } } })
    await admin.room.deleteMany({ where: { id: roomId } })
    await admin.location.deleteMany({ where: { id: locationId } })
    await admin.instructorProfile.deleteMany({ where: { id: instructorId } })
    await admin.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await Promise.all([admin.$disconnect(), app.$disconnect()])
  }, 30_000)

  it('links real instructor, location, and room records to the studio', async () => {
    const result = await withTenantContext(orgA, async (tx) => ({
      instructor: await tx.instructorProfile.findUnique({ where: { id: instructorId } }),
      location: await tx.location.findUnique({ where: { id: locationId }, include: { rooms: true } }),
    }), app)
    expect(result.instructor?.id).toBe(instructorId)
    expect(result.location?.rooms.map((room) => room.id)).toContain(roomId)
  })

  it('persists a one-off workshop with price, tags, room, and one occurrence', async () => {
    const startsAt = new Date('2026-11-15T09:00:00Z')
    const endsAt = new Date('2026-11-15T11:00:00Z')
    const created = await withTenantContext(orgA, async (tx) => {
      const schedule = await tx.classSchedule.create({ data: {
        organizationId: orgA,
        name: 'Sound Bath Workshop',
        instructorProfileId: instructorId,
        startAt: startsAt,
        endAt: endsAt,
        maxCapacity: 15,
        locationId,
        roomId,
        enrollmentFeeAmount: 500000,
        enrollmentFeeCurrency: 'VND',
        classType: 'WORKSHOP',
        scheduleType: 'ONE_OFF',
        enableWaitlist: true,
        payRateAmount: 800000,
        tags: ['Workshop', 'Sound Bath'],
      } })
      await tx.classSession.create({ data: {
        organizationId: orgA, classScheduleId: schedule.id, startsAt, endsAt,
      } })
      return schedule
    }, app)
    workshopId = created.id
    expect(created.classType).toBe('WORKSHOP')
    expect(created.tags).toContain('Sound Bath')
    expect(created.enrollmentFeeAmount?.toString()).toBe('500000')
    expect(created.payRateAmount?.toString()).toBe('800000')
    expect(await withTenantContext(orgA, (tx) => tx.classSession.count({ where: { classScheduleId: workshopId } }), app)).toBe(1)
  })

  it('persists a recurring Private Class with four seats and three occurrences', async () => {
    const startAt = new Date('2026-11-02T18:00:00Z')
    const endAt = new Date('2026-11-02T19:00:00Z')
    const recurringRule = 'FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261130T190000Z'
    const created = await withTenantContext(orgA, async (tx) => {
      const schedule = await tx.classSchedule.create({ data: {
        organizationId: orgA,
        name: 'Private Pilates Rehabilitation',
        instructorProfileId: instructorId,
        startAt,
        endAt,
        maxCapacity: 4,
        classType: 'PRIVATE_CLASS',
        scheduleType: 'RECURRING',
        recurringRule,
        isPrivate: true,
        allowPayLater: true,
      } })
      await tx.classSession.createMany({ data: [2, 4, 6].map((day) => ({
        organizationId: orgA,
        classScheduleId: schedule.id,
        startsAt: new Date(Date.UTC(2026, 10, day, 18)),
        endsAt: new Date(Date.UTC(2026, 10, day, 19)),
      })) })
      return schedule
    }, app)
    privateId = created.id
    expect(created.isPrivate).toBe(true)
    expect(created.maxCapacity).toBe(4)
    expect(await withTenantContext(orgA, (tx) => tx.classSession.count({ where: { classScheduleId: privateId } }), app)).toBe(3)
  })

  it('prevents the other studio from reading workshop and Private Class records', async () => {
    const foreign = await withTenantContext(orgB, (tx) => tx.classSchedule.findMany({
      where: { id: { in: [workshopId, privateId] } },
    }), app)
    expect(foreign).toEqual([])
    expect(await app.classSchedule.findUnique({ where: { id: privateId } })).toBeNull()
  })

  it('validates and persists COURSE and SEMESTER class types', async () => {
    for (const classType of ['COURSE', 'SEMESTER'] as const) {
      const startAt = new Date(classType === 'COURSE' ? '2026-11-20T08:00:00Z' : '2026-11-20T10:00:00Z')
      const endAt = new Date(startAt.getTime() + 90 * 60_000)
      const valid = createClassScheduleSchema.parse({
        name: `${classType} 2026`, instructorProfileId: instructorId,
        startAt, endAt, scheduleType: 'ONE_OFF', classType,
        enrollmentFeeAmount: '3500000', enrollmentFeeCurrency: 'VND',
      })
      const schedule = await withTenantContext(orgA, (tx) => tx.classSchedule.create({ data: {
        organizationId: orgA,
        name: valid.name,
        instructorProfileId: instructorId,
        startAt,
        endAt,
        classType,
        scheduleType: 'ONE_OFF',
        enrollmentFeeAmount: 3500000,
        enrollmentFeeCurrency: 'VND',
      } }), app)
      if (classType === 'COURSE') courseId = schedule.id
      else semesterId = schedule.id
      expect(schedule.classType).toBe(classType)
    }
  })
})
