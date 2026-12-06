/**
 * Native service boundary oracle. Actual sessions and current permissions authorize the historical entity fixtures;
 * entity reads, writes, constraints, tenant RLS and outbox rollback use PostgreSQL.
 * No source database, HTTP server, provider or global RolePermission seed is used.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma, type TenantPrismaClient } from '@stuvin/db'
import { AppointmentService } from '../src/appointment.service.ts'
import type { TenantContext } from '../src/appointment.types.ts'

import { appointmentAllocation, appointmentAllocationSelected, appointmentStaffContext, clearAppointmentCatalog } from './helpers/appointment-native-fixture.ts'

const allocationRequested = appointmentAllocationSelected()
const isolatedConfiguration = appointmentAllocation

interface Entities {
  locationId: string; otherLocationId: string; offeringId: string; instructorId: string; replacementInstructorId: string;
  inactiveInstructorId: string; deletedInstructorId: string; inactiveStaffInstructorId: string; deletedStaffInstructorId: string;
  resourceId: string; replacementResourceId: string; inactiveResourceId: string; archivedResourceId: string;
  deletedResourceId: string; otherLocationResourceId: string
}

describe.skipIf(!allocationRequested)('Appointment entity boundaries — requires an approved isolated appointment PostgreSQL clone', () => {
  const runId = randomUUID().replaceAll('-', ''), prefix = `appt_entity_${runId}`
  const organizationIds = [`${prefix}_a`, `${prefix}_b`], userIds = [`${prefix}_actor_a`, `${prefix}_actor_b`]
  const slugs = [`appt-entity-${runId}-a`, `appt-entity-${runId}-b`]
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
  const nativeCase = (name: string, run: () => Promise<void>) => it(name, ({ signal }) => afterPending(run, signal), 30000)
  afterEach(drain)
  let owner: PrismaClient | undefined, app: PrismaClient | undefined, configuration: ReturnType<typeof isolatedConfiguration> | undefined
  let ready = false, sequence = 0, a: Entities, b: Entities, service: AppointmentService
  const ctx: TenantContext = { organizationId: organizationIds[0]!, userId: userIds[0]!, permissions: [] }

  async function assertOwnership() {
    const current = isolatedConfiguration()
    if (configuration && JSON.stringify(current) !== JSON.stringify(configuration)) throw new Error('STUVIN appointment fixture configuration changed')
    const rows = await owner!.$queryRaw<Array<{ database: string; role: string; ownership: string | null }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(oid,'pg_database') AS ownership
      FROM pg_database WHERE datname=current_database()`
    expect(rows).toHaveLength(1)
    expect(rows[0]!.database).toBe(current.database)
    expect(rows[0]!.role).toBe('stuvin')
    expect(rows[0]!.ownership).toBe(current.ownership)
  }
  async function seed(tx: Prisma.TransactionClient, index: number): Promise<Entities> {
    const organizationId = organizationIds[index]!, actorId = userIds[index]!
    await tx.organization.create({ data: { id: organizationId, slug: slugs[index]!, name: 'STUVIN appointment boundary fixture', timezone: 'Asia/Ho_Chi_Minh' } })
    await tx.user.create({ data: { id: actorId, email: `${actorId}@example.invalid`, name: 'STUVIN appointment boundary operator' } })
    await tx.membership.create({ data: { organizationId, userId: actorId, role: 'ADMIN' } })
    const location = await tx.location.create({ data: { organizationId, name: 'STUVIN appointment fixture location', address: 'Declared isolated fixture', timezone: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' } })
    const otherLocation = await tx.location.create({ data: { organizationId, name: 'STUVIN other appointment fixture location', status: 'ACTIVE' } })
    const offering = await tx.offering.create({ data: { organizationId, name: 'STUVIN appointment fixture service', type: 'SERVICE', status: 'ACTIVE' } })
    async function instructor(name: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE', deleted = false, inactiveStaff = false, deletedStaff = false) {
      const staff = await tx.staffProfile.create({ data: { organizationId, fullName: name, status: inactiveStaff ? 'INACTIVE' : 'ACTIVE', ...(deletedStaff ? { deletedAt: new Date() } : {}) } })
      return tx.instructorProfile.create({ data: { organizationId, staffProfileId: staff.id, fullName: name, status, ...(deleted ? { deletedAt: new Date() } : {}) } })
    }
    const original = await instructor('STUVIN original instructor'), replacement = await instructor('STUVIN replacement instructor')
    const inactive = await instructor('STUVIN inactive instructor', 'INACTIVE'), deleted = await instructor('STUVIN deleted instructor', 'ACTIVE', true)
    const inactiveStaff = await instructor('STUVIN inactive staff instructor', 'ACTIVE', false, true)
    const deletedStaff = await instructor('STUVIN deleted staff instructor', 'ACTIVE', false, false, true)
    const originalResource = await tx.resource.create({ data: { organizationId, locationId: location.id, name: 'STUVIN original resource', status: 'ACTIVE' } })
    const replacementResource = await tx.resource.create({ data: { organizationId, locationId: location.id, name: 'STUVIN replacement resource', status: 'ACTIVE' } })
    const inactiveResource = await tx.resource.create({ data: { organizationId, locationId: location.id, name: 'STUVIN maintenance resource', status: 'MAINTENANCE' } })
    const archivedResource = await tx.resource.create({ data: { organizationId, locationId: location.id, name: 'STUVIN archived resource', status: 'ARCHIVED' } })
    const deletedResource = await tx.resource.create({ data: { organizationId, locationId: location.id, name: 'STUVIN deleted resource', status: 'ACTIVE', deletedAt: new Date() } })
    const otherLocationResource = await tx.resource.create({ data: { organizationId, locationId: otherLocation.id, name: 'STUVIN resource at another location', status: 'ACTIVE' } })
    return { locationId: location.id, otherLocationId: otherLocation.id, offeringId: offering.id, instructorId: original.id, replacementInstructorId: replacement.id,
      inactiveInstructorId: inactive.id, deletedInstructorId: deleted.id, inactiveStaffInstructorId: inactiveStaff.id, deletedStaffInstructorId: deletedStaff.id,
      resourceId: originalResource.id, replacementResourceId: replacementResource.id, inactiveResourceId: inactiveResource.id, archivedResourceId: archivedResource.id,
      deletedResourceId: deletedResource.id, otherLocationResourceId: otherLocationResource.id }
  }
  beforeAll(() => afterPending(async () => {
    configuration = isolatedConfiguration()
    owner = new PrismaClient({ datasourceUrl: configuration.urls[0]! })
    const appUrl = new URL(configuration.urls[1]!)
    // A single runtime connection lets the race oracle identify its exact backend without instrumenting the service.
    appUrl.searchParams.set('connection_limit', '1')
    app = new PrismaClient({ datasourceUrl: appUrl.toString() })
    await assertOwnership()
    const role = await app.$queryRaw<Array<{ role: string; bypass: boolean }>>`
      SELECT current_user AS role,(rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname=current_user`
    expect(role).toEqual([{ role: 'stuvin_app', bypass: false }])
    ;[a, b] = await owner.$transaction(async tx => [await seed(tx, 0), await seed(tx, 1)], { timeout: 15000 })
    ready = true
    Object.assign(ctx, await appointmentStaffContext(owner, app, ctx.organizationId, ctx.userId))
    service = new AppointmentService(app as unknown as TenantPrismaClient)
  }), 30000)
  afterAll(async () => {
    await drain()
    try {
      if (ready) {
        await assertOwnership()
        await owner!.$transaction(async tx => {
          const organizations = await tx.organization.findMany({ where: { id: { in: organizationIds } }, select: { id: true, slug: true } })
          expect(organizations).toHaveLength(2)
          for (const row of organizations) expect(row.slug).toBe(slugs[organizationIds.indexOf(row.id)])
          await clearAppointmentCatalog(tx, organizationIds)
          const where = { organizationId: { in: organizationIds } }
          await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
          await tx.resource.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.instructorProfile.deleteMany({ where }); await tx.staffProfile.deleteMany({ where })
          await tx.location.deleteMany({ where }); await tx.session.deleteMany({ where: { userId: { in: userIds } } }); await tx.membership.deleteMany({ where }); await tx.organization.deleteMany({ where: { id: { in: organizationIds } } })
          await tx.user.deleteMany({ where: { id: { in: userIds }, email: { endsWith: '@example.invalid' } } })
        }, { timeout: 15000 })
        expect(await owner!.outboxEvent.count({ where: { organizationId: { in: organizationIds } } })).toBe(0)
      }
    } finally { await Promise.allSettled([owner?.$disconnect(), app?.$disconnect()]) }
  }, 30000)

  // Persisted pre-catalog requests exercise legacy entity transitions, not new quote-backed sales.
  async function appointment(options: { instructorId?: string; resourceIds?: string[] } = {}) {
    expect(ready).toBe(true)
    const startAt = new Date(Date.now() + 14 * 86400000 + sequence++ * 2 * 3600000)
    return owner!.appointment.create({ data: { organizationId: ctx.organizationId, offeringId: a.offeringId, instructorProfileId: options.instructorId ?? a.instructorId,
      locationId: a.locationId, status: 'REQUESTED', startAt, endAt: new Date(startAt.getTime() + 3600000), durationMinutes: 60,
      resources: { create: (options.resourceIds ?? [a.resourceId]).map(resourceId => ({ organizationId: ctx.organizationId, resourceId })) } } })
  }
  async function snapshot(id: string) {
    const value = await owner!.appointment.findUniqueOrThrow({ where: { id }, select: { organizationId: true, status: true, version: true, instructorProfileId: true,
      startAt: true, endAt: true, serviceSnapshot: true, resources: { select: { resourceId: true }, orderBy: { resourceId: 'asc' } } } })
    const events = await owner!.outboxEvent.count({ where: { organizationId: ctx.organizationId, payload: { path: ['appointmentId'], equals: id } } })
    return { ...value, events }
  }
  async function raceWithEntityUpdate(write: (tx: Prisma.TransactionClient) => Promise<unknown>, operation: () => Promise<unknown>) {
    const runtimePid = (await app!.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0]!.pid
    let release = () => {}, signalLocked = () => {}, failLocked = (_error: unknown) => {}, writerPid = 0, stop = false
    const unlocked = new Promise<void>(resolve => { release = resolve })
    const locked = new Promise<void>((resolve, reject) => { signalLocked = resolve; failLocked = reject })
    const writer = track(owner!.$transaction(async tx => {
      writerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`)[0]!.pid
      await write(tx); signalLocked(); await unlocked
    }, { timeout: 10000 }))
    void writer.catch(failLocked)
    await locked
    const outcome = track(operation().then(() => ({ accepted: true as const }), (error: unknown) => ({ accepted: false as const, error })))
    const waiting = track((async () => {
      const deadline = Date.now() + 4000
      while (!stop && Date.now() < deadline) {
        const blockers = (await owner!.$queryRaw<Array<{ blockers: number[] }>>`SELECT pg_blocking_pids(${runtimePid}::integer) AS blockers`)[0]!.blockers
        if (blockers.includes(writerPid)) return true
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      return false
    })())
    let blockedByEntityWriter = false
    try { blockedByEntityWriter = await Promise.race([waiting, outcome.then(() => false)]) }
    finally {
      stop = true; release()
      await Promise.allSettled([writer, waiting])
    }
    await writer
    const resolved = await outcome
    expect(blockedByEntityWriter, 'The runtime must wait for the entity writer before deciding whether it is active').toBe(true)
    expect(resolved.accepted).toBe(false)
    if (resolved.accepted) throw new Error('Appointment operation committed with an entity being deactivated')
    return resolved.error
  }

  for (const [label, target] of [
    ['another tenant', () => b.instructorId], ['inactive instructor', () => a.inactiveInstructorId],
    ['soft-deleted instructor', () => a.deletedInstructorId], ['inactive staff profile', () => a.inactiveStaffInstructorId],
    ['soft-deleted staff profile', () => a.deletedStaffInstructorId],
  ] as const) {
    nativeCase(`rejects confirmation with ${label} and preserves appointment, version, resources and outbox`, async () => {
      const current = await appointment(), before = await snapshot(current.id)
      await expect(service.confirmAppointment(ctx, current.id, { teacherId: target(), expectedVersion: current.version })).rejects.toThrow(/Teacher.*(?:inactive|not found|unavailable)|Instructor.*(?:inactive|not found|unavailable)/i)
      expect(await snapshot(current.id)).toEqual(before)
    })
  }
  nativeCase('rejects an unchanged instructor that is no longer active before confirmation', async () => {
    const current = await appointment({ instructorId: a.inactiveInstructorId }), before = await snapshot(current.id)
    await expect(service.confirmAppointment(ctx, current.id, { expectedVersion: current.version })).rejects.toThrow(/Teacher.*(?:inactive|not found|unavailable)|Instructor.*(?:inactive|not found|unavailable)/i)
    expect(await snapshot(current.id)).toEqual(before)
  })
  nativeCase('confirms a valid replacement instructor and snapshots the replacement name', async () => {
    const current = await appointment()
    const confirmed = await service.confirmAppointment(ctx, current.id, { instructorProfileId: a.replacementInstructorId, expectedVersion: current.version })
    expect(confirmed.instructorProfileId).toBe(a.replacementInstructorId)
    expect(confirmed.serviceSnapshot).toMatchObject({ teacherName: 'STUVIN replacement instructor' })
    const stored = await snapshot(current.id)
    expect(stored).toMatchObject({ status: 'CONFIRMED', version: current.version + 1, instructorProfileId: a.replacementInstructorId, events: 1 })
    expect(stored.serviceSnapshot).toMatchObject({ teacherName: 'STUVIN replacement instructor' })
  })
  for (const [label, target] of [
    ['another tenant', () => b.resourceId], ['another location', () => a.otherLocationResourceId],
    ['maintenance resource', () => a.inactiveResourceId], ['archived resource', () => a.archivedResourceId], ['soft-deleted resource', () => a.deletedResourceId],
  ] as const) {
    nativeCase(`rejects rescheduling with a resource from ${label} and preserves the original allocation`, async () => {
      const current = await appointment(), before = await snapshot(current.id)
      await expect(service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version,
        resourceIds: [target()] })).rejects.toThrow(/Resource.*(?:not found|not active|unavailable|location)/i)
      expect(await snapshot(current.id)).toEqual(before)
    })
  }
  nativeCase('rejects an unchanged resource that is no longer active before moving the appointment', async () => {
    const current = await appointment({ resourceIds: [a.inactiveResourceId] }), before = await snapshot(current.id)
    await expect(service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version })).rejects.toThrow(/Resource.*(?:not found|not active|unavailable|location)/i)
    expect(await snapshot(current.id)).toEqual(before)
  })
  nativeCase('reschedules with a valid same-location resource and replaces the original allocation atomically', async () => {
    const current = await appointment(), startAt = new Date(current.startAt.getTime() + 600000)
    const changed = await service.rescheduleAppointment(ctx, current.id, { startAt, expectedVersion: current.version, resourceIds: [a.replacementResourceId] })
    expect(changed.resources.map(row => row.resourceId)).toEqual([a.replacementResourceId])
    expect(await snapshot(current.id)).toMatchObject({ startAt, version: current.version + 1, resources: [{ resourceId: a.replacementResourceId }], events: 1 })
  })
  nativeCase('allows explicitly releasing resources while rescheduling', async () => {
    const current = await appointment()
    await service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version, resourceIds: [] })
    expect(await snapshot(current.id)).toMatchObject({ version: current.version + 1, resources: [], events: 1 })
  })
  nativeCase('waits for a concurrent instructor deactivation and rejects confirmation after the writer commits', async () => {
    const current = await appointment(), before = await snapshot(current.id)
    const error = await raceWithEntityUpdate(tx => tx.instructorProfile.update({ where: { id: a.replacementInstructorId }, data: { status: 'INACTIVE' } }),
      () => service.confirmAppointment(ctx, current.id, { teacherId: a.replacementInstructorId, expectedVersion: current.version }))
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/Teacher.*(?:inactive|not found|unavailable)|Instructor.*(?:inactive|not found|unavailable)/i)
    expect(await snapshot(current.id)).toEqual(before)
  })
  nativeCase('rejects rescheduling an unchanged instructor that is no longer active', async () => {
    const current = await appointment(), before = await snapshot(current.id)
    try {
      await owner!.instructorProfile.update({ where: { id: a.instructorId }, data: { status: 'INACTIVE' } })
      await expect(service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version })).rejects.toThrow(/Teacher.*(?:inactive|not found|unavailable)/i)
      expect(await snapshot(current.id)).toEqual(before)
    } finally { await owner!.instructorProfile.update({ where: { id: a.instructorId }, data: { status: 'ACTIVE' } }) }
  })
  nativeCase('waits for the unchanged instructor to finish deactivation before rescheduling', async () => {
    const current = await appointment(), before = await snapshot(current.id)
    try {
      const error = await raceWithEntityUpdate(tx => tx.instructorProfile.update({ where: { id: a.instructorId }, data: { status: 'INACTIVE' } }),
        () => service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version }))
      expect((error as Error).message).toMatch(/Teacher.*(?:inactive|not found|unavailable)/i)
      expect(await snapshot(current.id)).toEqual(before)
    } finally { await owner!.instructorProfile.update({ where: { id: a.instructorId }, data: { status: 'ACTIVE' } }) }
  })
  nativeCase('waits for venue archival before rescheduling and leaves time/resources/outbox unchanged', async () => {
    const current = await appointment(), before = await snapshot(current.id)
    try {
      const error = await raceWithEntityUpdate(tx => tx.location.update({ where: { id: a.locationId }, data: { status: 'ARCHIVED' } }),
        () => service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version }))
      expect((error as Error).message).toMatch(/ARCHIVED location/i)
      expect(await snapshot(current.id)).toEqual(before)
    } finally { await owner!.location.update({ where: { id: a.locationId }, data: { status: 'ACTIVE' } }) }
  })
  nativeCase('waits for concurrent resource maintenance and preserves the original allocation after the writer commits', async () => {
    const current = await appointment(), before = await snapshot(current.id)
    const error = await raceWithEntityUpdate(tx => tx.resource.update({ where: { id: a.replacementResourceId }, data: { status: 'MAINTENANCE' } }),
      () => service.rescheduleAppointment(ctx, current.id, { startAt: new Date(current.startAt.getTime() + 600000), expectedVersion: current.version, resourceIds: [a.replacementResourceId] }))
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/Resource.*(?:not found|not active|unavailable|location)/i)
    expect(await snapshot(current.id)).toEqual(before)
  })
})
