/** Real Board/quote/HELD lifecycle and app-role PostgreSQL; no runtime or clock mocks. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, prisma, createTenantDb, withTenantContext } from '@stuvin/db'
import { getUserPermissions } from '@stuvin/auth'
import { drainedTest } from '../../portal/tests/helpers/drained-test'
import { AppointmentBoardService } from '../src/appointment-board.service'
import { AppointmentBoardConfigurationService } from '../src/appointment-board-configuration.service'
import { AppointmentCatalogService } from '../src/appointment-catalog.service'
import { AppointmentQuoteService } from '../src/appointment-quote'
import { AppointmentService } from '../src/appointment.service'

describe('Appointment confirmation deadlines after actual calendar lock waits', () => {
  const { it, drain, track } = drainedTest()
  const prefix = 'appointment_deadline_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = []
  let owner: PrismaClient, app: PrismaClient, calendarBlocker: PrismaClient, allowed = false, sequence = 0, runtimePid: number

  beforeAll(async () => {
    const database = 'stuvin_web_gate_appointment_catalog_boards_20261102_22'
    const ownership = 'STUVIN isolated appointment catalog boards 2026-11-02; clone22 from owned appointment_catalog_20261102_21; baseline schema137'
    expect(process.env.TEST_USE_APP_ROLE).toBe('true')
    for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
      const url = new URL(process.env[key]!)
      expect(url.username).toBe(role); expect(url.port).toBe('5434')
      expect(url.pathname).toBe('/' + database); expect(['127.0.0.1', 'localhost']).toContain(url.hostname)
    }
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    calendarBlocker = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }])
    const url = new URL(process.env.APP_DATABASE_URL!)
    // One private app connection makes the blocking backend observable without instrumenting the service.
    url.searchParams.set('connection_limit', '1')
    app = new PrismaClient({ datasourceUrl: url.toString() })
    expect(await app.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{ role: 'stuvin_app', rolsuper: false, rolbypassrls: false }])
    runtimePid = (await app.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
    expect((await owner.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0]!.count).toBe(142)
    allowed = true
  })

  afterAll(async () => {
    await drain()
    try {
      if (allowed) await owner.$transaction(async tx => {
        expect(organizations.every(id => id.startsWith(prefix + '_'))).toBe(true)
        await tx.$executeRaw`SET LOCAL session_replication_role=replica`
        const tables = await tx.$queryRaw<Array<{ name: string }>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
        for (const { name } of tables) {
          expect(name).toMatch(/^[a-z0-9_]+$/)
          await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, organizations)
        }
        await tx.session.deleteMany({ where: { userId: { in: users } } })
        await tx.account.deleteMany({ where: { userId: { in: users } } })
        await tx.user.deleteMany({ where: { id: { in: users } } })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } })
      }, { timeout: 20000 })
    } finally { await Promise.all([owner?.$disconnect(), calendarBlocker?.$disconnect(), app?.$disconnect(), prisma.$disconnect()]) }
  })

  async function fixture() {
    const organizationId = prefix + '_' + sequence++, userId = organizationId + '_actor', sessionId = userId + '_session'
    organizations.push(organizationId); users.push(userId)
    const { instructor, location } = await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: organizationId, slug: organizationId.replaceAll('_', '-'), name: 'STUVIN appointment deadline fixture', timezone: 'UTC' } })
      await tx.user.create({ data: { id: userId, email: userId + '@example.invalid', name: 'STUVIN appointment operator' } })
      await tx.session.create({ data: { id: sessionId, userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })
      await tx.membership.create({ data: { organizationId, userId, role: 'ADMIN' } })
      await tx.featureFlag.create({ data: { organizationId, key: 'feature_appointments_enabled', enabled: true } })
      const staff = await tx.staffProfile.create({ data: { organizationId, fullName: 'STUVIN deadline instructor' } })
      const instructor = await tx.instructorProfile.create({ data: { organizationId, staffProfileId: staff.id, fullName: staff.fullName } })
      const location = await tx.location.create({ data: { organizationId, name: 'STUVIN deadline venue' } })
      return { instructor, location }
    })
    const authority = { organizationId, userId, sessionId, actorKind: 'STAFF' as const }
    const catalog = await new AppointmentCatalogService().saveService(authority, { expectedVersion: 0, name: 'STUVIN quoted deadline service', durationMinutes: 60, price: '25.00', currency: 'USD', status: 'ACTIVE', isAllLocations: true, addons: [] })
    const boardId = 'board_' + randomUUID().replaceAll('-', '')
    await new AppointmentBoardService().execute(authority, { commandKey: randomUUID(), intent: { operation: 'CREATE', id: boardId, expectedVersion: 0, value: { name: 'STUVIN deadline Board', slotInterval: 30, color: '#123ABC', serviceIds: [catalog.offeringId] } } }, 'CREATE')
    const windows = Array.from({ length: 7 }, (_, index) => ({ day: index + 1, startMinute: 0, endMinute: 1440 }))
    await new AppointmentBoardConfigurationService().save(authority, { commandKey: randomUUID(), intent: { boardId, expectedBoardVersion: 1, expectedVersion: 0, value: { timezone: 'UTC', isPublic: true, instructors: [{ id: instructor.id, windows }], locations: [{ id: location.id, windows }], services: [{ id: catalog.offeringId, windows }] } } })
    const startAt = new Date(Date.now() + 3 * 86400000); startAt.setUTCMinutes(0, 0, 0)
    const quote = await new AppointmentQuoteService().create(authority, { boardId, serviceId: catalog.id, instructorId: instructor.id, locationId: location.id, roomId: null, resourceIds: [], addons: [], startAt: startAt.toISOString() })
    const permissions = await withTenantContext(organizationId, tx => getUserPermissions(userId, organizationId, tx))
    const ctx = { organizationId, userId, sessionId, role: 'ADMIN', permissions }
    const service = new AppointmentService(createTenantDb(organizationId, app))
    const requested = await service.requestAppointment(ctx, { offeringId: catalog.offeringId, instructorProfileId: instructor.id, locationId: location.id, startAt, durationMinutes: 60, catalogQuoteId: quote.id, catalogQuoteHash: quote.hash })
    const held = await service.holdAppointment(ctx, requested.id, { expectedVersion: requested.version, holdDurationMinutes: 15 })
    return { organizationId, instructor, ctx, service, held, quote }
  }

  const snapshot = async (id: string, organizationId: string) => ({
    appointment: await owner.appointment.findUniqueOrThrow({ where: { id } }),
    events: await owner.outboxEvent.findMany({ where: { organizationId }, orderBy: { id: 'asc' } }),
  })

  type Fixture = Awaited<ReturnType<typeof fixture>>
  async function afterCalendarDeadline(f: Fixture, kind: 'HOLD' | 'SESSION', operation: () => Promise<unknown>) {
    let release!: () => void, acquired!: () => void, rejectAcquired!: (error: unknown) => void, blockerPid = 0
    const unlock = new Promise<void>(resolve => { release = resolve })
    const locked = new Promise<void>((resolve, reject) => { acquired = resolve; rejectAcquired = reject })
    const blocker = track(calendarBlocker.$transaction(async tx => {
      blockerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${f.organizationId}:teacher:${f.instructor.id}`}))`
      acquired(); await unlock
    }))
    void blocker.catch(rejectAcquired)
    let outcome: Promise<{ accepted: true } | { accepted: false; error: unknown }> | undefined
    let before: Awaited<ReturnType<typeof snapshot>> | undefined
    try {
      await locked
      // Declared deadline fixture only: booking/HELD above use actual app-role services.
      // Set the deadline before the operation acquires its session/appointment SHARE/row locks.
      const [deadline] = kind === 'HOLD'
        ? await owner.$queryRaw<Array<{ expiresAt: Date }>>`UPDATE appointments SET "holdExpiresAt"=(clock_timestamp() AT TIME ZONE 'UTC')+interval '1200 milliseconds' WHERE id=${f.held.id} AND "organizationId"=${f.organizationId} RETURNING "holdExpiresAt" AS "expiresAt"`
        : await owner.$queryRaw<Array<{ expiresAt: Date }>>`UPDATE sessions SET "expiresAt"=(clock_timestamp() AT TIME ZONE 'UTC')+interval '1200 milliseconds' WHERE id=${f.ctx.sessionId} AND "userId"=${f.ctx.userId} RETURNING "expiresAt"`
      expect(deadline).toBeDefined()
      before = await snapshot(f.held.id, f.organizationId)
      expect(Date.now()).toBeLessThan(deadline!.expiresAt.getTime())
      outcome = track(operation().then(() => ({ accepted: true as const }), (error: unknown) => ({ accepted: false as const, error })))
      let observed = false
      while (Date.now() < deadline!.expiresAt.getTime()) {
        const [row] = await owner.$queryRaw<Array<{ blockers: number[] }>>`SELECT pg_blocking_pids(${runtimePid}::int) blockers`
        if (row!.blockers.includes(blockerPid)) { observed = true; break }
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      expect(observed, 'The actual app backend must wait on the owned teacher lock before the deadline expires').toBe(true)
      while (true) {
        const [row] = kind === 'HOLD'
          ? await owner.$queryRaw<Array<{ expired: boolean }>>`SELECT "holdExpiresAt"<=(clock_timestamp() AT TIME ZONE 'UTC') expired FROM appointments WHERE id=${f.held.id}`
          : await owner.$queryRaw<Array<{ expired: boolean }>>`SELECT "expiresAt"<=(clock_timestamp() AT TIME ZONE 'UTC') expired FROM sessions WHERE id=${f.ctx.sessionId}`
        if (row!.expired) break
        await new Promise(resolve => setTimeout(resolve, 20))
      }
    } finally {
      release(); await blocker
    }
    expect(outcome).toBeDefined()
    return { result: await outcome!, before }
  }

  it('rejects a HELD confirmation when its deadline elapses while blocked on the real teacher calendar lock', async () => {
    const f = await fixture()
    const { result, before } = await afterCalendarDeadline(f, 'HOLD', () => f.service.confirmAppointment(f.ctx, f.held.id, { expectedVersion: f.held.version }))
    expect(result.accepted).toBe(false)
    if (result.accepted) throw new Error('Appointment confirmation accepted an expired hold after its calendar lock wait')
    expect(result.error).toMatchObject({ code: 'HOLD_EXPIRED' })
    expect(await snapshot(f.held.id, f.organizationId)).toEqual(before)
  })

  for (const action of ['confirm', 'reschedule'] as const) {
    it(`rejects ${action} when the current session expires during the actual teacher calendar lock wait`, async () => {
      const f = await fixture()
      const operation = action === 'confirm'
        ? () => f.service.confirmAppointment(f.ctx, f.held.id, { expectedVersion: f.held.version })
        : () => f.service.rescheduleAppointment(f.ctx, f.held.id, { startAt: new Date(f.held.startAt.getTime() + 3600000), expectedVersion: f.held.version })
      const { result, before } = await afterCalendarDeadline(f, 'SESSION', operation)
      expect(result.accepted).toBe(false)
      if (result.accepted) throw new Error(`Appointment ${action} accepted an expired session after its calendar lock wait`)
      expect(result.error).toMatchObject({ code: 'APPOINTMENT_CATALOG_SESSION_UNAVAILABLE' })
      expect(await snapshot(f.held.id, f.organizationId)).toEqual(before)
    })
  }

  it('confirms a still-valid real quoted hold and preserves its bound commercial snapshot', async () => {
    const f = await fixture()
    const before = await owner.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: f.quote.id } })
    const confirmed = await f.service.confirmAppointment(f.ctx, f.held.id, { expectedVersion: f.held.version })
    expect(confirmed).toMatchObject({ status: 'CONFIRMED', version: f.held.version + 1, holdExpiresAt: null, catalogQuoteId: f.quote.id, currency: 'USD' })
    expect(confirmed.priceAmount?.toString()).toBe('25')
    expect(await owner.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: f.quote.id } })).toEqual(before)
    expect(await owner.outboxEvent.count({ where: { organizationId: f.organizationId, eventType: 'appointment.confirmed' } })).toBe(1)
  })
})
