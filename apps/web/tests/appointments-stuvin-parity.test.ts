import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'
import { AppointmentService } from '@stuvin/location'
import { AppointmentBoardService } from '@stuvin/location/appointment-board'
import { AppointmentBoardConfigurationService } from '@stuvin/location/appointment-board-configuration'
import { AppointmentCatalogService } from '@stuvin/location/appointment-catalog'
import { AppointmentQuoteService } from '@stuvin/location/appointment-quote'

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

describe.skipIf(!isolatedDatabase)('Appointment catalog and lifecycle on real PostgreSQL', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `appointment_gate_a_${nonce}`
  const orgB = `appointment_gate_b_${nonce}`
  const userId = `appointment_actor_${nonce}`
  const sessionId = `appointment_session_${nonce}`
  const boardId = `board_${randomUUID().replaceAll('-', '')}`
  let locationId = ''
  let roomId = ''
  let staffId = ''
  let instructorId = ''
  let customerId = ''
  let offeringId = ''
  let catalogServiceId = ''
  let referenceAppointmentId = ''
  const ctx = {
    organizationId: orgA,
    userId,
    sessionId,
    role: 'ADMIN',
    permissions: ['appointment.read', 'appointment.manage'],
  }

  beforeAll(async () => {
    await admin.organization.createMany({ data: [
      { id: orgA, slug: orgA.replaceAll('_', '-'), name: 'Appointment Gate A', timezone: 'UTC', settings: { appointmentBoards: [{ id: 'private', name: 'Private Session', slotInterval: 60, serviceIds: [] }] } },
      { id: orgB, slug: orgB.replaceAll('_', '-'), name: 'Appointment Gate B', timezone: 'UTC' },
    ] })
    await admin.user.create({ data: { id: userId, email: `${userId}@example.invalid`, name: 'STUVIN Appointment Operator' } })
    await admin.session.create({ data: { id: sessionId, userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })
    await admin.membership.create({ data: { organizationId: orgA, userId, role: 'ADMIN' } })
    await admin.featureFlag.create({ data: { organizationId: orgA, key: 'feature_appointments_enabled', enabled: true } })
    locationId = (await admin.location.create({ data: { organizationId: orgA, name: 'Main Studio' } })).id
    roomId = (await admin.room.create({ data: { organizationId: orgA, locationId, name: 'Treatment Room', capacity: 4 } })).id
    staffId = (await admin.staffProfile.create({ data: { organizationId: orgA, fullName: 'Teacher A' } })).id
    instructorId = (await admin.instructorProfile.create({ data: { organizationId: orgA, staffProfileId: staffId, fullName: 'Teacher A', specialties: ['Yoga'] } })).id
    customerId = (await admin.customerProfile.create({ data: { organizationId: orgA, fullName: 'Customer A' } })).id
    const authority = { organizationId: orgA, userId, sessionId, actorKind: 'STAFF' as const }
    const catalog = await new AppointmentCatalogService(app).saveService(authority, {
      expectedVersion: 0,
      name: `Private Yoga ${nonce}`,
      durationMinutes: 60,
      price: '450000',
      currency: 'VND',
      status: 'ACTIVE',
      isAllLocations: true,
      addons: [],
    })
    catalogServiceId = catalog.id
    offeringId = catalog.offeringId
    await new AppointmentBoardService(app).execute(authority, {
      commandKey: randomUUID(),
      intent: { operation: 'CREATE', id: boardId, expectedVersion: 0, value: { name: 'Private Session', slotInterval: 60, color: '#123ABC', serviceIds: [offeringId] } },
    }, 'CREATE')
    const windows = Array.from({ length: 7 }, (_, index) => ({ day: index + 1, startMinute: 0, endMinute: 1440 }))
    await new AppointmentBoardConfigurationService(app).save(authority, {
      commandKey: randomUUID(),
      intent: { boardId, expectedBoardVersion: 1, expectedVersion: 0, value: { timezone: 'UTC', isPublic: true, instructors: [{ id: instructorId, windows }], locations: [{ id: locationId, windows }], services: [{ id: offeringId, windows }] } },
    })
    referenceAppointmentId = (await admin.appointment.create({ data: {
      organizationId: orgA,
      offeringId,
      instructorProfileId: instructorId,
      customerProfileId: customerId,
      locationId,
      roomId,
      status: 'COMPLETED',
      startAt: new Date('2026-01-15T10:00:00Z'),
      endAt: new Date('2026-01-15T11:00:00Z'),
      durationMinutes: 60,
    } })).id
  }, 30_000)

  afterAll(async () => {
    await admin.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables = await tx.$queryRaw<Array<{ name: string }>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for (const { name } of tables) {
        await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, [orgA, orgB])
      }
      await tx.session.deleteMany({ where: { userId } })
      await tx.user.deleteMany({ where: { id: userId } })
      await tx.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    }, { timeout: 20_000 })
    await Promise.all([admin.$disconnect(), app.$disconnect()])
  }, 30_000)

  it('lists real appointments with customer, offering, teacher, and location relations', async () => {
    const appointments = await withTenantContext(orgA, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.listAppointments(ctx)
    }, app)
    const appointment = appointments.find((item) => item.id === referenceAppointmentId)
    expect(appointment?.customerProfile?.id).toBe(customerId)
    expect(appointment?.offering?.id).toBe(offeringId)
    expect(appointment?.instructorProfile?.id).toBe(instructorId)
    expect(appointment?.location?.id).toBe(locationId)
  })

  it('reads saved appointment board and active service price from PostgreSQL', async () => {
    const result = await withTenantContext(orgA, async (tx) => ({
      org: await tx.organization.findUnique({ where: { id: orgA } }),
      offering: await tx.offering.findUnique({ where: { id: offeringId }, include: { prices: true } }),
    }), app)
    const settings = result.org?.settings as { appointmentBoards?: Array<{ name: string; slotInterval: number }> } | null
    expect(settings?.appointmentBoards?.[0]?.name).toBe('Private Session')
    expect(settings?.appointmentBoards?.[0]?.slotInterval).toBe(60)
    expect(result.offering?.type).toBe('SERVICE')
    expect(result.offering?.prices[0]?.amount.toString()).toBe('450000')
  })

  it('requests, assigns an available room, confirms, and completes a real appointment', async () => {
    const startsAt = new Date(Date.now() + 7 * 86_400_000)
    startsAt.setUTCHours(10, 0, 0, 0)
    const authority = { organizationId: orgA, userId, sessionId, actorKind: 'STAFF' as const }
    const quote = await new AppointmentQuoteService(app).create(authority, {
      boardId,
      serviceId: catalogServiceId,
      instructorId,
      locationId,
      roomId: null,
      resourceIds: [],
      addons: [],
      startAt: startsAt.toISOString(),
    })
    const requested = await withTenantContext(orgA, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.requestAppointment(ctx, {
        offeringId,
        instructorProfileId: instructorId,
        customerProfileId: customerId,
        locationId,
        startAt: startsAt.toISOString(),
        durationMinutes: 60,
        catalogQuoteId: quote.id,
        catalogQuoteHash: quote.hash,
      })
    }, app)
    expect(requested.status).toBe('REQUESTED')

    const available = await withTenantContext(orgA, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.getAvailableRoomsForAppointment(ctx, requested.id)
    }, app)
    expect(available.availableRooms.some((room) => room.id === roomId && room.isAvailable)).toBe(true)

    const confirmed = await withTenantContext(orgA, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.confirmAppointment(ctx, requested.id, { roomId, expectedVersion: requested.version })
    }, app)
    expect(confirmed.status).toBe('CONFIRMED')
    expect(confirmed.roomId).toBe(roomId)
    expect(confirmed.priceAmount?.toString()).toBe('450000')

    const completed = await withTenantContext(orgA, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.completeAppointment(ctx, confirmed.id, confirmed.version)
    }, app)
    expect(completed.status).toBe('COMPLETED')
    expect(completed.completedAt).not.toBeNull()
  }, 30_000)

  it('hides another studio’s appointments and rejects a forged ID', async () => {
    const hidden = await withTenantContext(orgB, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.listAppointments({ ...ctx, organizationId: orgB })
    }, app)
    expect(hidden).toEqual([])
    await expect(withTenantContext(orgB, async (tx) => {
      const service = new AppointmentService(tx as never)
      return service.getAppointment({ ...ctx, organizationId: orgB }, referenceAppointmentId)
    }, app)).rejects.toThrow(/not found/i)
  })
})
