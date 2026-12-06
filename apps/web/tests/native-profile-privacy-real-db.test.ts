import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, prisma, withUserContext } from '@stuvin/db'
import { hashPassword } from '@stuvin/auth'
import { getRedisClient } from '@stuvin/redis'
import { readNativeProfile } from '../lib/native-profile'
import { POST, GET } from '../app/api/customer/account/deletion-request/route'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Native profile and privacy requests through real tenant/user RLS and authentication', () => {
  const suffix = randomUUID().replaceAll('-', ''), org = `profile_a_${suffix}`, otherOrg = `profile_b_${suffix}`
  const user = `profile_user_${suffix}`, outsider = `profile_other_${suffix}`, users = [user, outsider]
  const password = `STUVIN-${suffix}`, cookies = new Map<string, string>()
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  let customerId = '', offeringId = '', hash = ''
  async function account(id: string) {
    await db.user.create({ data: { id, name: 'STUVIN Profile Member', email: `${id}@example.invalid`, emailVerified: true, accounts: { create: { accountId: id, providerId: 'credential', password: hash } } } })
    const token = randomUUID()
    await db.session.create({ data: { userId: id, token, expiresAt: new Date(Date.now() + 3_600_000) } })
    const secret = process.env.BETTER_AUTH_SECRET || 'dev_secret_replace_in_production'
    cookies.set(id, `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}`)
  }
  const request = (id = user, body?: unknown, origin = 'stuvin://') => new NextRequest('http://localhost:4000/api/customer/account/deletion-request', { method: body === undefined ? 'GET' : 'POST', headers: { cookie: cookies.get(id) ?? '', origin, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    hash = await hashPassword(password)
    await Promise.all(users.map(account))
    await db.organization.createMany({ data: [org, otherOrg].map(id => ({ id, slug: id, name: 'STUVIN Profile Studio', settings: { business: { email: 'configured@example.invalid', phone: '+84000000000' } } })) })
    customerId = (await db.customerProfile.create({ data: { organizationId: org, userId: user, fullName: 'STUVIN Profile Member' } })).id
    const foreignCustomer = await db.customerProfile.create({ data: { organizationId: otherOrg, userId: user, fullName: 'STUVIN Other Studio Profile' } })
    const start = new Date(Date.now() - 3_600_000), end = new Date(Date.now() - 1_800_000)
    const schedule = await db.classSchedule.create({ data: { organizationId: org, name: 'STUVIN attendance fixture', startAt: start, endAt: end } })
    for (const [index, status] of (['PRESENT','LATE','ABSENT','EXCUSED','PENDING'] as const).entries()) {
      const session = await db.classSession.create({ data: { organizationId: org, classScheduleId: schedule.id, startsAt: new Date(start.getTime() - index * 86_400_000), endsAt: new Date(end.getTime() - index * 86_400_000) } })
      await db.attendanceRecord.create({ data: { organizationId: org, classSessionId: session.id, customerProfileId: customerId, status, recordedBy: user } })
    }
    offeringId = (await db.offering.create({ data: { organizationId: org, name: 'STUVIN credit pack', type: 'CREDIT_PACK', status: 'ACTIVE', entitlementType: 'CREDIT_BASED' } })).id
    for (const data of [{ remainingCredits: 7 }, { remainingCredits: 100, validUntil: new Date(Date.now() - 60_000) }, { remainingCredits: 40, validFrom: new Date(Date.now() + 86_400_000) }, { remainingCredits: 30, status: 'PENDING' as const }]) await db.entitlement.create({ data: { organizationId: org, customerId, offeringId, status: 'ACTIVE', ...data } })
    const frozen = await db.entitlement.create({ data: { organizationId: org, customerId, offeringId, status: 'ACTIVE', remainingCredits: 50 } })
    await db.membershipFreeze.create({ data: { organizationId: org, membershipId: frozen.id, startDate: start } })
    const program = await db.loyaltyProgram.create({ data: { organizationId: org, name: 'STUVIN actual rewards' } })
    await db.loyaltyAccount.create({ data: { organizationId: org, customerId, programId: program.id, currentPoints: 230 } })
    await db.entitlement.create({ data: { organizationId: otherOrg, customerId: foreignCustomer.id, offeringId: (await db.offering.create({ data: { organizationId: otherOrg, name: 'STUVIN other credits', type: 'CREDIT_PACK' } })).id, status: 'ACTIVE', remainingCredits: 999 } })
  })
  afterAll(async () => {
    const where = { organizationId: { in: [org, otherOrg] } }
    await db.platformPrivacyRequest.deleteMany({ where: { subjectUserId: { in: users } } })
    await db.membershipFreeze.deleteMany({ where }); await db.entitlement.deleteMany({ where })
    await db.appointment.deleteMany({ where }); await db.location.deleteMany({ where })
    await db.attendanceRecord.deleteMany({ where }); await db.classSession.deleteMany({ where }); await db.classSchedule.deleteMany({ where })
    await db.loyaltyAccount.deleteMany({ where }); await db.loyaltyProgram.deleteMany({ where }); await db.offering.deleteMany({ where })
    await db.customerProfile.deleteMany({ where }); await db.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } }); await db.user.deleteMany({ where: { id: { in: users } } })
    await getRedisClient().del(...users.map(id => `stuvin:rl:/account/deletion-request:${id}`))
    await owner.$disconnect()
  })
  it('uses actual attendance and currently usable credits/loyalty without merging another studio', async () => {
    const result = await readNativeProfile(user, org)
    expect(result.statistics).toEqual({ visitsCount: 2, availableCredits: 7, unlimitedCredits: false, loyaltyPoints: 230 })
    expect(result.contact).toEqual({ email: 'configured@example.invalid', phone: '+84000000000' })
    expect((await readNativeProfile(user, otherOrg)).statistics).toMatchObject({ availableCredits: 999, loyaltyPoints: null })
    expect((await readNativeProfile(user)).statistics).toBeNull()
    await expect(readNativeProfile(outsider, org)).rejects.toMatchObject({ statusCode: 403 })
  })
  it('represents unlimited access without fabricating a finite credit balance and denies archived profiles', async () => {
    const unlimited = await db.entitlement.create({ data: { organizationId: org, customerId, offeringId, status: 'ACTIVE', remainingCredits: null } })
    try { expect((await readNativeProfile(user, org)).statistics).toMatchObject({ availableCredits: 7, unlimitedCredits: true }) }
    finally { await db.entitlement.delete({ where: { id: unlimited.id } }) }
    await db.customerProfile.update({ where: { id: customerId }, data: { status: 'ARCHIVED' } })
    try { await expect(readNativeProfile(user, org)).rejects.toMatchObject({ statusCode: 403 }) }
    finally { await db.customerProfile.update({ where: { id: customerId }, data: { status: 'ACTIVE' } }) }
  })
  it('counts completed appointments once and excludes cancelled/deleted visits', async () => {
    const location = await db.location.create({ data: { organizationId: org, name: 'STUVIN appointment fixture' } })
    const startAt = new Date(Date.now() - 3_600_000), endAt = new Date(Date.now() - 1_800_000)
    const schedule = await db.classSchedule.create({ data: { organizationId: org, name: 'STUVIN excluded attendance', startAt, endAt } })
    for (const cancelled of [true, false]) {
      const offset = cancelled ? 0 : 86_400_000
      const session = await db.classSession.create({ data: { organizationId: org, classScheduleId: schedule.id, startsAt: new Date(startAt.getTime() - offset), endsAt: new Date(endAt.getTime() - offset), ...(cancelled ? { status: 'CANCELLED' } : {}) } })
      await db.attendanceRecord.create({ data: { organizationId: org, classSessionId: session.id, customerProfileId: customerId, status: 'PRESENT', recordedBy: user, ...(!cancelled ? { deletedAt: new Date() } : {}) } })
    }
    try {
      for (const data of [{ status: 'COMPLETED' as const }, { status: 'CANCELLED' as const }, { status: 'COMPLETED' as const, deletedAt: new Date() }]) await db.appointment.create({ data: { organizationId: org, customerId, customerProfileId: customerId, offeringId, locationId: location.id, startAt, endAt, durationMinutes: 30, ...data } })
      expect((await readNativeProfile(user, org)).statistics?.visitsCount).toBe(3)
    } finally {
      await db.appointment.deleteMany({ where: { organizationId: org, locationId: location.id } })
      await db.location.delete({ where: { id: location.id } })
      await db.attendanceRecord.deleteMany({ where: { classSession: { classScheduleId: schedule.id } } })
      await db.classSession.deleteMany({ where: { classScheduleId: schedule.id } })
      await db.classSchedule.delete({ where: { id: schedule.id } })
    }
  })
  it('requires a valid session, trusted origin, password and self-only payload before creating a request', async () => {
    expect((await POST(request('missing', { password }))).status).toBe(401)
    expect((await POST(request(user, { password }, 'https://untrusted.example.invalid'))).status).toBe(403)
    expect((await POST(request(user, { password, subjectUserId: outsider }))).status).toBe(400)
    expect((await POST(request(user, { password: 'wrong-password' }))).status).toBe(400)
    expect((await POST(new NextRequest('http://localhost:4000/api/customer/account/deletion-request', { method: 'POST', headers: { cookie: cookies.get(user)!, origin: 'stuvin://', 'content-type': 'application/json' }, body: '{' }))).status).toBe(400)
    expect(await db.platformPrivacyRequest.count({ where: { subjectUserId: user } })).toBe(0)
  })
  it('persists one receipt across concurrent requests, reloads it and leaves account/credits unchanged', async () => {
    const responses = await Promise.all(Array.from({ length: 3 }, () => POST(request(user, { password, reason: 'Customer requested review' }))))
    expect(responses.map(response => response.status).sort()).toEqual([200,200,201])
    const receipts = await Promise.all(responses.map(response => response.json()))
    expect(new Set(receipts.map(body => body.data.id)).size).toBe(1)
    const reloaded = await GET(request())
    expect((await reloaded.json()).data).toMatchObject({ id: receipts[0]!.data.id, status: 'REQUESTED', requestType: 'DELETE' })
    expect(await db.platformPrivacyRequest.count({ where: { subjectUserId: user } })).toBe(1)
    expect(await db.user.findUnique({ where: { id: user } })).toMatchObject({ disabledAt: null })
    expect((await readNativeProfile(user, org)).statistics?.availableCredits).toBe(7)
  })
  it('enforces subject RLS and denies status escalation, other-user reads and tenant injection', async () => {
    const own = await db.platformPrivacyRequest.findFirstOrThrow({ where: { subjectUserId: user } })
    expect(await withUserContext(outsider, tx => tx.platformPrivacyRequest.findUnique({ where: { id: own.id } }))).toBeNull()
    expect(await prisma.platformPrivacyRequest.findUnique({ where: { id: own.id } })).toBeNull()
    await expect(withUserContext(outsider, tx => tx.platformPrivacyRequest.create({ data: { subjectUserId: user, requestedBy: outsider, requestType: 'DELETE' } }))).rejects.toThrow()
    await expect(withUserContext(outsider, tx => tx.platformPrivacyRequest.create({ data: { subjectUserId: outsider, requestedBy: outsider, requestType: 'DELETE', status: 'COMPLETED' } }))).rejects.toThrow()
    await expect(withUserContext(user, tx => tx.platformPrivacyRequest.update({ where: { id: own.id }, data: { status: 'APPROVED' } }))).rejects.toThrow()
  })
  it('requires shared throttling and refuses a request during a Redis failure', async () => {
    const evalCall = vi.spyOn(getRedisClient(), 'eval').mockRejectedValueOnce(new Error('Isolated Redis outage'))
    try {
      const response = await POST(request(outsider, { password }))
      expect(response.status).toBe(503)
      expect(await db.platformPrivacyRequest.count({ where: { subjectUserId: outsider } })).toBe(0)
    } finally { evalCall.mockRestore() }
  })
  it('throttles password attempts through real Redis and denies receipt access after account disablement', async () => {
    for (let attempt = 0; attempt < 5; attempt++) expect((await POST(request(outsider, { password: 'wrong-password' }))).status).toBe(400)
    const throttled = await POST(request(outsider, { password }))
    expect(throttled.status).toBe(429)
    expect(throttled.headers.get('retry-after')).toBe('60')
    expect(await db.platformPrivacyRequest.count({ where: { subjectUserId: outsider } })).toBe(0)
    await db.user.update({ where: { id: user }, data: { disabledAt: new Date() } })
    try { expect((await GET(request())).status).toBe(401) }
    finally { await db.user.update({ where: { id: user }, data: { disabledAt: null } }) }
  })
})
