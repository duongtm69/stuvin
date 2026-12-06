import { createHmac, randomUUID } from 'node:crypto'
import { PrismaClient, type TenantPrismaClient } from '@stuvin/db'
import { AppointmentService } from '../../src/appointment.service.ts'
import type { RequestAppointmentInput, TenantContext } from '../../src/appointment.types.ts'

import { appointmentAllocation, appointmentAllocationSelected, appointmentStaffContext, appointmentQuoteFixture, clearAppointmentCatalog } from './appointment-native-fixture.ts'

export const appointmentParticipantAllocationSelected = appointmentAllocationSelected()
const configuration = () => appointmentAllocation().urls

/** Exact allocation, two random tenants, no global role seeds; runtime service always uses stuvin_app. */
export function createAppointmentParticipantFixture() {
  const nonce = randomUUID().replaceAll('-', ''), prefix = `appt_participant_${nonce}`
  const organizationIds = [`${prefix}_a`, `${prefix}_b`], userIds = [`${prefix}_actor_a`, `${prefix}_actor_b`]
  const slugs = [`appt-participant-${nonce}-a`, `appt-participant-${nonce}-b`]
  const profiles = {
    active: `${prefix}_active`, buyer: `${prefix}_buyer`, inactive: `${prefix}_inactive`, deleted: `${prefix}_deleted`,
    archived: `${prefix}_archived`, archivedAt: `${prefix}_archived_at`, foreign: `${prefix}_foreign`,
    raceParticipant: `${prefix}_race_participant`, raceBuyer: `${prefix}_race_buyer`, replay: `${prefix}_replay`,
  }
  let owner: PrismaClient | undefined, app: PrismaClient | undefined, urls: string[] | undefined, ready = false, sequence = 0
  let service: AppointmentService, locationId = '', offeringId = '', instructorId = '', maintenanceResourceId = ''
  const ctx: TenantContext = { organizationId: organizationIds[0]!, userId: userIds[0]!, permissions: [] }
  const pending = new Set<Promise<unknown>>()
  const track = async <T>(operation: Promise<T>): Promise<T> => {
    pending.add(operation)
    try { return await operation } finally { pending.delete(operation) }
  }
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]) }
  const afterPending = <T>(run: () => Promise<T>, signal?: AbortSignal) => {
    const previous = [...pending]
    return track(Promise.resolve().then(async () => {
      await Promise.allSettled(previous)
      signal?.throwIfAborted()
      return run()
    }))
  }
  async function assertAllocation() {
    const current = configuration(), { database, ownership } = appointmentAllocation()
    if (urls && JSON.stringify(current) !== JSON.stringify(urls)) throw new Error('STUVIN appointment participant allocation changed')
    const [actual] = await owner!.$queryRaw<Array<{ database: string; role: string; ownership: string | null }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(oid,'pg_database') AS ownership FROM pg_database WHERE datname=current_database()`
    if (!actual || actual.database !== database || actual.role !== 'stuvin' || actual.ownership !== ownership) throw new Error('STUVIN appointment participant clone ownership does not match its allocated identity')
  }
  async function setup() {
    urls = configuration()
    owner = new PrismaClient({ datasourceUrl: urls[0]! })
    const appUrl = new URL(urls[1]!); appUrl.searchParams.set('connection_limit', '1')
    app = new PrismaClient({ datasourceUrl: appUrl.toString() })
    await assertAllocation()
    const [role] = await app.$queryRaw<Array<{ role: string; bypass: boolean; database: string }>>`
      SELECT current_user AS role,(rolsuper OR rolbypassrls) AS bypass,current_database() AS database FROM pg_roles WHERE rolname=current_user`
    if (!role || role.role !== 'stuvin_app' || role.bypass || role.database !== appointmentAllocation().database) throw new Error('STUVIN appointment runtime requires its actual non-bypass tenant role')
    await owner.$transaction(async tx => {
      for (let index = 0; index < 2; index++) {
        await tx.organization.create({ data: { id: organizationIds[index]!, slug: slugs[index]!, name: 'STUVIN appointment participant fixture', planTier: 'SCALE', timezone: 'Asia/Ho_Chi_Minh' } })
        await tx.user.create({ data: { id: userIds[index]!, email: `${userIds[index]}@example.invalid`, name: 'STUVIN appointment participant operator', emailVerified: true } })
        await tx.membership.create({ data: { organizationId: organizationIds[index]!, userId: userIds[index]!, role: 'ADMIN' } })
      }
      await tx.customerProfile.createMany({ data: Object.entries(profiles).map(([kind, id]) => ({
        id, organizationId: kind === 'foreign' ? organizationIds[1]! : ctx.organizationId, fullName: `STUVIN ${kind} participant fixture`,
        status: kind === 'inactive' ? 'INACTIVE' as const : kind === 'archived' ? 'ARCHIVED' as const : 'ACTIVE' as const,
        ...(kind === 'deleted' ? { deletedAt: new Date() } : {}), ...(kind === 'archivedAt' ? { archivedAt: new Date() } : {}),
      })) })
      locationId = (await tx.location.create({ data: { organizationId: ctx.organizationId, name: 'STUVIN participant fixture location', status: 'ACTIVE' } })).id
      offeringId = (await tx.offering.create({ data: { organizationId: ctx.organizationId, name: 'STUVIN participant fixture service', type: 'SERVICE', status: 'ACTIVE' } })).id
      instructorId = (await tx.instructorProfile.create({ data: { organizationId: ctx.organizationId, fullName: 'STUVIN participant fixture instructor', status: 'ACTIVE' } })).id
      maintenanceResourceId = (await tx.resource.create({ data: { organizationId: ctx.organizationId, locationId, name: 'STUVIN maintenance fixture resource', status: 'MAINTENANCE' } })).id
    }, { timeout: 15000 })
    ready = true
    Object.assign(ctx, await appointmentStaffContext(owner, app, ctx.organizationId, ctx.userId))
    const quotes = appointmentQuoteFixture(owner, app, ctx)
    await quotes.configure(offeringId)
    service = quotes.service(new AppointmentService(app as unknown as TenantPrismaClient))
  }
  async function cleanup() {
    await drain()
    try {
      if (ready) {
        await assertAllocation()
        await owner!.$transaction(async tx => {
          const found = await tx.organization.findMany({ where: { id: { in: organizationIds } }, select: { id: true, slug: true } })
          if (found.length !== 2 || found.some(row => row.slug !== slugs[organizationIds.indexOf(row.id)])) throw new Error('STUVIN appointment participant fixture graph ownership changed')
          await clearAppointmentCatalog(tx, organizationIds)
          const where = { organizationId: { in: organizationIds } }
          await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
          await tx.resource.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.instructorProfile.deleteMany({ where }); await tx.location.deleteMany({ where })
          await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where }); await tx.session.deleteMany({ where: { userId: { in: userIds } } })
          await tx.organization.deleteMany({ where: { id: { in: organizationIds } } }); await tx.user.deleteMany({ where: { id: { in: userIds }, email: { endsWith: '@example.invalid' } } })
        }, { timeout: 15000 })
      }
    } finally { await Promise.allSettled([owner?.$disconnect(), app?.$disconnect()]) }
  }
  function input(aliases: Partial<RequestAppointmentInput> = {}): RequestAppointmentInput {
    if (!ready) throw new Error('STUVIN appointment participant fixture is not ready')
    return { offeringId, instructorProfileId: instructorId, locationId,
      startAt: new Date(Math.ceil((Date.now() + 14 * 86400000) / 900000) * 900000 + sequence++ * 2 * 3600000), durationMinutes: 60, ...aliases }
  }
  async function counts() {
    const where = { organizationId: { in: organizationIds } }
    const [appointments, resources, outbox] = await Promise.all([owner!.appointment.count({ where }), owner!.appointmentResource.count({ where }), owner!.outboxEvent.count({ where })])
    return { appointments, resources, outbox }
  }
  async function sessionCookie(userId = ctx.userId) {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('STUVIN appointment API fixtures require the isolated authentication secret')
    const token = randomUUID()
    await owner!.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3600000) } })
    return `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}`
  }
  async function raceArchive(profileId: string, requested: RequestAppointmentInput) {
    const runtimePid = (await app!.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0]!.pid
    let release = () => {}, signal = () => {}, fail = (_error: unknown) => {}, writerPid = 0, stop = false
    const unlocked = new Promise<void>(resolve => { release = resolve }), locked = new Promise<void>((resolve, reject) => { signal = resolve; fail = reject })
    const writer = track(owner!.$transaction(async tx => {
      writerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0]!.pid
      await tx.customerProfile.update({ where: { id: profileId }, data: { status: 'ARCHIVED', archivedAt: new Date() } })
      signal(); await unlocked
    }, { timeout: 10000 }))
    void writer.catch(fail)
    await locked
    const outcome = track(service.requestAppointment(ctx, requested).then(() => ({ accepted: true as const }), (error: unknown) => ({ accepted: false as const, error })))
    const waiting = track((async () => {
      const deadline = Date.now() + 4000
      while (!stop && Date.now() < deadline) {
        const blockers = (await owner!.$queryRaw<Array<{ blockers: number[] }>>`SELECT pg_blocking_pids(${runtimePid}::integer) AS blockers`)[0]!.blockers
        if (blockers.includes(writerPid)) return true
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      return false
    })())
    let blocked = false
    try { blocked = await Promise.race([waiting, outcome.then(() => false)]) }
    finally { stop = true; release(); await Promise.allSettled([writer, waiting]) }
    await writer
    return { blocked, outcome: await outcome }
  }
  return {
    profiles, ctx, organizationIds, userIds, track, drain, afterPending, setup, cleanup, input, counts, sessionCookie, raceArchive,
    get service() { return service }, get owner() { if (!owner) throw new Error('STUVIN fixture owner is unavailable'); return owner },
    get maintenanceResourceId() { return maintenanceResourceId }, get instructorId() { return instructorId },
  }
}
