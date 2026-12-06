import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { SpotfillerService } from '../src/automation/spotfiller.service.ts'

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

describe.skipIf(!isolatedDatabase)('Spotfiller real PostgreSQL dispatch and tenant isolation', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `spotfiller_gate_a_${nonce}`
  const orgB = `spotfiller_gate_b_${nonce}`
  let scheduleId = ''
  let sessionId = ''
  let secondSessionId = ''
  let noCapacitySessionId = ''
  let fullSessionId = ''
  let customerIds: string[] = []
  const userIds = [0, 1, 2].map((index) => `spotfiller_user_${index}_${nonce}`)
  const discountCode = `FILL${Date.now().toString(36).toUpperCase()}`
  const startAt = new Date(Date.now() + 4 * 3_600_000)
  const endAt = new Date(startAt.getTime() + 60 * 60_000)

  beforeAll(async () => {
    await admin.organization.createMany({ data: [
      { id: orgA, slug: orgA, name: 'Spotfiller Gate A' },
      { id: orgB, slug: orgB, name: 'Spotfiller Gate B' },
    ] })
    scheduleId = (await admin.classSchedule.create({ data: {
      organizationId: orgA, name: 'Private Class A', classType: 'PRIVATE_CLASS',
      isPrivate: true, maxCapacity: 4, startAt, endAt,
    } })).id
    sessionId = (await admin.classSession.create({ data: { organizationId: orgA, classScheduleId: scheduleId, startsAt: startAt, endsAt: endAt } })).id
    secondSessionId = (await admin.classSession.create({ data: {
      organizationId: orgA, classScheduleId: scheduleId,
      startsAt: new Date(startAt.getTime() + 60 * 60_000),
      endsAt: new Date(endAt.getTime() + 60 * 60_000),
    } })).id
    const noCapacitySchedule = await admin.classSchedule.create({ data: {
      organizationId: orgA, name: 'No Capacity', startAt, endAt,
    } })
    noCapacitySessionId = (await admin.classSession.create({ data: {
      organizationId: orgA, classScheduleId: noCapacitySchedule.id, startsAt: startAt, endsAt: endAt,
    } })).id
    const fullSchedule = await admin.classSchedule.create({ data: {
      organizationId: orgA, name: 'Full Class', maxCapacity: 1, startAt, endAt,
    } })
    fullSessionId = (await admin.classSession.create({ data: {
      organizationId: orgA, classScheduleId: fullSchedule.id, startsAt: startAt, endsAt: endAt,
    } })).id
    await admin.user.createMany({ data: userIds.map((id) => ({
      id, email: `${id}@test.local`, name: id,
    })) })
    const profiles = await Promise.all([0, 1, 2, 3].map((index) => admin.customerProfile.create({ data: {
      organizationId: orgA, fullName: `Customer ${index}`,
      ...(userIds[index] ? { userId: userIds[index] } : {}),
    } })))
    customerIds = profiles.map((profile) => profile.id)
    await admin.enrollment.createMany({ data: [
      { organizationId: orgA, customerProfileId: customerIds[0]!, classScheduleId: scheduleId, status: 'BOOKED' },
      { organizationId: orgA, customerProfileId: customerIds[1]!, classScheduleId: scheduleId, status: 'WAITLISTED' },
      { organizationId: orgA, customerProfileId: customerIds[2]!, classScheduleId: scheduleId, status: 'WAITLISTED' },
      { organizationId: orgA, customerProfileId: customerIds[3]!, classScheduleId: scheduleId, status: 'WAITLISTED' },
      { organizationId: orgA, customerProfileId: customerIds[0]!, classScheduleId: fullSchedule.id, classSessionId: fullSessionId, status: 'BOOKED' },
    ] })
    await admin.discount.create({ data: {
      organizationId: orgA, code: discountCode, type: 'PERCENTAGE', value: 25,
      isActive: true, validFrom: new Date(Date.now() - 3_600_000),
      validUntil: new Date(endAt.getTime() + 86_400_000),
      eligibleCustomerIds: [], eligibleOfferingIds: [], eligibleLocationIds: [],
    } })
  }, 30_000)

  afterAll(async () => {
    await admin.notification.deleteMany({ where: { organizationId: orgA, type: { startsWith: 'SPOTFILLER_' } } })
    await admin.auditLogBusiness.deleteMany({ where: { organizationId: orgA, action: 'spotfiller_dispatched' } })
    await admin.enrollment.deleteMany({ where: { organizationId: orgA } })
    await admin.classSession.deleteMany({ where: { organizationId: orgA } })
    await admin.classSchedule.deleteMany({ where: { organizationId: orgA } })
    await admin.discount.deleteMany({ where: { organizationId: orgA, code: discountCode } })
    await admin.customerProfile.deleteMany({ where: { organizationId: orgA, id: { in: customerIds } } })
    await admin.user.deleteMany({ where: { id: { in: userIds } } })
    await admin.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await Promise.all([admin.$disconnect(), app.$disconnect()])
  }, 30_000)

  const configured = { discountCode, discountPercent: 25, occupancyThresholdPercent: 60, cooldownHours: 0 }

  it('does not invent capacity for a class without a configured limit', async () => {
    const result = await SpotfillerService.evaluateClassSession(orgA, noCapacitySessionId, configured)
    expect(result.triggered).toBe(false)
    expect(result.reason).toBe('CAPACITY_NOT_CONFIGURED')
  })

  it('does not promise a discount when no valid code is configured', async () => {
    expect((await SpotfillerService.evaluateClassSession(orgA, sessionId)).reason).toBe('DISCOUNT_NOT_CONFIGURED')
    expect((await SpotfillerService.evaluateClassSession(orgA, sessionId, { ...configured, discountCode: 'MISSING' })).reason).toBe('DISCOUNT_NOT_ELIGIBLE')
  })

  it('writes one in-app offer per eligible waitlisted customer with a real discount', async () => {
    const result = await SpotfillerService.evaluateClassSession(orgA, sessionId, configured)
    expect(result.triggered).toBe(true)
    expect(result.recipientsCount).toBe(2)
    expect(result.availableSlots).toBe(3)
    const offers = await admin.notification.findMany({ where: {
      organizationId: orgA, type: 'SPOTFILLER_OFFER', sourceEventId: sessionId,
    } })
    expect(offers).toHaveLength(2)
    expect(offers.map((offer) => offer.recipientCustomerProfileId).sort()).toEqual(customerIds.slice(1, 3).sort())
    expect(offers.every((offer) => offer.body.includes(discountCode))).toBe(true)
    expect(await admin.auditLogBusiness.count({ where: { organizationId: orgA, action: 'spotfiller_dispatched', entityId: sessionId } })).toBe(1)
  })

  it('deduplicates a retry without creating extra customer notifications', async () => {
    const result = await SpotfillerService.evaluateClassSession(orgA, sessionId, configured)
    expect(result.triggered).toBe(false)
    expect(result.reason).toBe('ALREADY_DISPATCHED_FOR_SESSION')
    expect(await admin.notification.count({ where: { organizationId: orgA, type: 'SPOTFILLER_OFFER', sourceEventId: sessionId } })).toBe(2)
  })

  it('accepts only one winner across ten concurrent scan attempts', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      SpotfillerService.evaluateClassSession(orgA, secondSessionId, configured),
    ))
    expect(results.filter((result) => result.triggered)).toHaveLength(1)
    expect(await admin.notification.count({ where: { organizationId: orgA, type: 'SPOTFILLER_OFFER', sourceEventId: secondSessionId } })).toBe(2)
  }, 30_000)

  it('does not trigger a full session', async () => {
    const result = await SpotfillerService.evaluateClassSession(orgA, fullSessionId, configured)
    expect(result.triggered).toBe(false)
    expect(result.reason).toBe('CLASS_FULL')
  })

  it('shows upcoming sessions only in the current tenant under RLS', async () => {
    const own = await SpotfillerService.getUpcomingSessionsStatus(orgA, 8)
    const foreign = await SpotfillerService.getUpcomingSessionsStatus(orgB, 8)
    expect(own.some((session) => session.id === sessionId)).toBe(true)
    expect(foreign).toEqual([])
    expect(await app.notification.findFirst({ where: { organizationId: orgA, type: 'SPOTFILLER_OFFER' } })).toBeNull()
  })
})
