import React from 'react'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, prisma } from '@stuvin/db'

const { context } = vi.hoisted(() => ({ context: { organizationId: '' } }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND') }, useRouter: () => ({ refresh() {} }) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ getTenantContext: async () => context.organizationId ? context : null }))

import BookSessionPage, { generateMetadata } from '../app/book/[sessionId]/page'
import { POST as checkout } from '../app/api/public/checkout/route'
import { PublicCheckoutView } from '../components/public/public-checkout-view'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Public Booking with actual tenant PostgreSQL and rendered checkout', () => {
  const suffix = randomUUID().replaceAll('-', ''), org = `public_booking_${suffix}`, userId = `public_booking_user_${suffix}`, fault = `booking_read_${suffix}`
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL ?? '' }), scope = { organizationId: org }
  let pendingSetup: Promise<void> | undefined
  let scheduleId = '', sessionId = '', overrideRoomId = '', overrideLocationId = '', holdId = ''
  const input = (id = sessionId) => ({ params: Promise.resolve({ sessionId: id }) })
  const read = () => BookSessionPage(input())
  const render = async () => renderToStaticMarkup(React.createElement(PublicCheckoutView, (await read()).props))
  async function clearFault() {
    await owner.$executeRawUnsafe(`DROP POLICY IF EXISTS ${fault} ON online_checkout_sessions`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
  }
  async function buildFixture() {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN Booking Verification', timezone: 'America/New_York', currency: 'VND', logo: 'https://example.invalid/studio-logo.png' } })
    await db.user.create({ data: { id: userId, name: 'STUVIN Booking Member', email: `${userId}@example.invalid` } })
    const location = await db.location.create({ data: { organizationId: org, name: 'STUVIN Location A', address: 'Stored address A' } })
    const second = await db.location.create({ data: { organizationId: org, name: 'STUVIN Location B', address: 'Stored address B' } }); overrideLocationId = second.id
    const room = await db.room.create({ data: { organizationId: org, locationId: location.id, name: 'Stored Room A' } })
    overrideRoomId = (await db.room.create({ data: { organizationId: org, locationId: second.id, name: 'Stored Room B' } })).id
    const staff = await db.staffProfile.create({ data: { organizationId: org, userId, fullName: 'STUVIN Coach', notes: 'PRIVATE STAFF NOTE MUST NOT BE EXPOSED' } })
    const instructor = await db.instructorProfile.create({ data: { organizationId: org, staffProfileId: staff.id, fullName: 'STUVIN Coach' } })
    const startsAt = new Date(Date.now() + 86400000), endsAt = new Date(startsAt.getTime() + 600000)
    scheduleId = (await db.classSchedule.create({ data: { organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 6, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: 350000, enrollmentFeeCurrency: 'VND', instructorProfileId: instructor.id, roomId: room.id, locationId: location.id } })).id
    sessionId = (await db.classSession.create({ data: { organizationId: org, classScheduleId: scheduleId, startsAt, endsAt } })).id
    for (const status of ['ACTIVE', 'BOOKED', 'WAITLISTED', 'CANCELLED'] as const) {
      const customer = await db.customerProfile.create({ data: { organizationId: org, fullName: 'STUVIN Booking Fixture' } })
      await db.enrollment.create({ data: { organizationId: org, customerProfileId: customer.id, classScheduleId: scheduleId, classSessionId: sessionId, status } })
    }
    holdId = (await db.onlineCheckoutSession.create({ data: { organizationId: org, userId, customerProfileId: (await db.customerProfile.findFirstOrThrow({ where: scope })).id, classSessionId: sessionId, classScheduleId: scheduleId, sessionType: 'CLASS_ENROLLMENT', status: 'HELD', holdExpiresAt: new Date(Date.now() + 3600000), totalAmount: 350000, itemSnapshot: {} } })).id
  }
  beforeAll(() => { pendingSetup = buildFixture(); return pendingSetup })
  beforeEach(() => { context.organizationId = org })
  afterAll(async () => {
    await pendingSetup?.catch(() => {})
    await clearFault()
    await db.onlineCheckoutSession.deleteMany({ where: scope }); await db.enrollment.deleteMany({ where: scope })
    await db.classSession.deleteMany({ where: scope }); await db.classSchedule.deleteMany({ where: scope })
    await db.instructorProfile.deleteMany({ where: scope }); await db.staffProfile.deleteMany({ where: scope })
    await db.room.deleteMany({ where: scope }); await db.location.deleteMany({ where: scope }); await db.customerProfile.deleteMany({ where: scope })
    await db.user.deleteMany({ where: { id: userId } }); await db.organization.deleteMany({ where: { id: org } }); await owner.$disconnect()
  })
  it('uses Private Class capacity, confirmed enrollments and active holds; preserves actual duration', async () => {
    const data = (await read()).props.data
    expect(data.session).toMatchObject({ id: sessionId, maxCapacity: 6, enrolledCount: 3, spotsLeft: 3, durationMinutes: 10, priceAmount: 350000, description: null })
    expect(data.teacher).toMatchObject({ fullName: 'STUVIN Coach', bio: null }); expect(JSON.stringify(data)).not.toContain('PRIVATE STAFF NOTE')
    const html = await render(); expect(html).toContain('Còn 3 / 6 chỗ trống'); expect(html).toContain('America/New_York'); expect(html).not.toContain('GMT+7')
  })
  it('rejects missing and mismatched tenant sessions', async () => {
    await expect(BookSessionPage(input('missing'))).rejects.toThrow('NEXT_NOT_FOUND')
    context.organizationId = 'other-studio'; await expect(read()).rejects.toThrow('NEXT_NOT_FOUND')
  })
  it('resolves the occurrence room override and its actual location', async () => {
    await db.classSession.update({ where: { id: sessionId }, data: { overrideRoomId } })
    try { expect((await read()).props.data.location).toMatchObject({ id: overrideLocationId, name: 'STUVIN Location B • Stored Room B', address: 'Stored address B' }) }
    finally { await db.classSession.update({ where: { id: sessionId }, data: { overrideRoomId: null } }) }
  })
  it('keeps missing instructor/location/description empty and hides manually sent addresses', async () => {
    const original = await db.classSchedule.findUniqueOrThrow({ where: { id: scheduleId } })
    await db.classSchedule.update({ where: { id: scheduleId }, data: { instructorProfileId: null, roomId: null, locationId: null } })
    try {
      const data = (await read()).props.data; expect(data.teacher).toBeNull(); expect(data.location).toMatchObject({ id: null, name: null, address: null })
      const html = await render(); expect(html).toContain('Chưa chỉ định huấn luyện viên'); expect(html).toContain('Chưa có thông tin địa điểm'); expect(html).not.toContain('loc_main')
      await db.classSchedule.update({ where: { id: scheduleId }, data: { roomId: original.roomId, locationId: original.locationId, manuallySendLocation: true } })
      expect((await read()).props.data.location).toMatchObject({ id: null, name: null, address: null, providedAfterBooking: true })
    } finally { await db.classSchedule.update({ where: { id: scheduleId }, data: { instructorProfileId: original.instructorProfileId, roomId: original.roomId, locationId: original.locationId, manuallySendLocation: false } }) }
  })
  it('represents unlimited capacity without inventing a finite seat count', async () => {
    await db.classSchedule.update({ where: { id: scheduleId }, data: { maxCapacity: null } })
    try {
      expect((await read()).props.data.session).toMatchObject({ maxCapacity: null, spotsLeft: null, enrolledCount: 3 })
      const html = await render(); expect(html).toContain('Không giới hạn số chỗ'); expect(html).not.toContain('999999')
    } finally { await db.classSchedule.update({ where: { id: scheduleId }, data: { maxCapacity: 6 } }) }
  })
  it('excludes expired holds and disables a fully occupied occurrence', async () => {
    await db.onlineCheckoutSession.update({ where: { id: holdId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } })
    await db.classSchedule.update({ where: { id: scheduleId }, data: { maxCapacity: 2 } })
    try { expect((await read()).props.data.session.spotsLeft).toBe(0); expect(await render()).toContain('Lớp học đã hết chỗ') }
    finally {
      await db.classSchedule.update({ where: { id: scheduleId }, data: { maxCapacity: 6 } })
      await db.onlineCheckoutSession.update({ where: { id: holdId }, data: { holdExpiresAt: new Date(Date.now() + 3600000) } })
    }
  })
  it('blocks unconfigured pricing in UI/API without persisting a false free booking', async () => {
    await db.classSchedule.update({ where: { id: scheduleId }, data: { enrollmentFeeAmount: null } })
    const counts = async () => Promise.all([db.customerProfile.count({ where: scope }), db.enrollment.count({ where: scope }), db.invoice.count({ where: scope }), db.verification.count()])
    try {
      expect((await read()).props.data.session.priceAmount).toBeNull(); expect(await render()).toContain('Studio chưa mở bán buổi học')
      const before = await counts()
      const result = await checkout(new NextRequest('http://localhost:4000/api/public/checkout', { method: 'POST', body: JSON.stringify({ sessionId, firstName: 'STUVIN', lastName: 'Guest', email: `checkout-${suffix}@example.invalid` }) }))
      expect(result.status).toBe(409); expect(await result.json()).toMatchObject({ code: 'PRICING_NOT_CONFIGURED' }); expect(await counts()).toEqual(before)
      await db.classSchedule.update({ where: { id: scheduleId }, data: { enrollmentFeeAmount: 0 } })
      expect((await read()).props.data.session.priceAmount).toBe(0); expect(await render()).not.toContain('Studio chưa mở bán buổi học')
    } finally { await db.classSchedule.update({ where: { id: scheduleId }, data: { enrollmentFeeAmount: 350000 } }) }
  })
  it('does not expose canceled, completed or past occurrences as bookable', async () => {
    for (const status of ['CANCELLED', 'COMPLETED'] as const) {
      await db.classSession.update({ where: { id: sessionId }, data: { status } })
      try { await expect(read()).rejects.toThrow('NEXT_NOT_FOUND'); expect(await generateMetadata(input())).toEqual({ title: 'Đặt Chỗ Buổi Học | STUVIN' }) }
      finally { await db.classSession.update({ where: { id: sessionId }, data: { status: 'SCHEDULED' } }) }
    }
    const original = await db.classSession.findUniqueOrThrow({ where: { id: sessionId } })
    await db.classSession.update({ where: { id: sessionId }, data: { startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() - 1800000) } })
    try { await expect(read()).rejects.toThrow('NEXT_NOT_FOUND') }
    finally { await db.classSession.update({ where: { id: sessionId }, data: { startsAt: original.startsAt, endsAt: original.endsAt } }) }
    for (const status of ['CANCELLED', 'COMPLETED'] as const) {
      await db.classSchedule.update({ where: { id: scheduleId }, data: { status } })
      try {
        await expect(read()).rejects.toThrow(/NEXT_NOT_FOUND|BOOKING_SCHEDULE_/)
        const result = await checkout(new NextRequest('http://localhost:4000/api/public/checkout', { method: 'POST', body: JSON.stringify({ sessionId, firstName: 'STUVIN', lastName: 'Guest', email: `terminal-${suffix}@example.invalid` }) }))
        expect(result.status).toBe(409); expect(await result.json()).toMatchObject({ code: `BOOKING_SCHEDULE_${status}` })
      } finally { await db.classSchedule.update({ where: { id: scheduleId }, data: { status: 'SCHEDULED' } }) }
    }
  })
  it('propagates a real occupancy read failure instead of showing available seats', async () => {
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'STUVIN isolated occupancy read fault'; END $$`)
    await owner.$executeRawUnsafe(`CREATE POLICY ${fault} ON online_checkout_sessions AS RESTRICTIVE FOR SELECT TO stuvin_app USING ("organizationId" <> '${org}' OR ${fault}())`)
    try { await expect(read()).rejects.toThrow(/isolated occupancy read fault|transaction is aborted/) }
    finally { await clearFault() }
    expect((await read()).props.data.session.spotsLeft).toBe(3)
  })
})
