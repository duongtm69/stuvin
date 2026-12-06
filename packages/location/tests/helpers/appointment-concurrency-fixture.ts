import { randomUUID } from 'node:crypto'
import { expect, it as register } from 'vitest'
import { PrismaClient, type Prisma, type TenantPrismaClient } from '@stuvin/db'
import { AppointmentService } from '../../src/appointment.service.ts'
import type { TenantContext } from '../../src/appointment.types.ts'

import { appointmentAllocation, appointmentAllocationSelected, appointmentStaffContext, appointmentQuoteFixture, clearAppointmentCatalog } from './appointment-native-fixture.ts'

export const appointmentConcurrencyAllocationRequested = appointmentAllocationSelected
const isolatedConfiguration = appointmentAllocation

async function rolePermissionFingerprint(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<Array<{ count: number; hash: string }>>`
    SELECT count(*)::int AS count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) AS hash
    FROM (SELECT md5(to_jsonb(r)::text) AS h FROM role_permissions r) rows`
  expect(rows).toHaveLength(1)
  return rows[0]!
}

/** Native concurrency oracle only. Actual sessions and current permissions authorize all commands; runtime writes and tenant isolation use the actual app role/RLS.
 * The outer owner remains responsible for every-table census and resource allocation.
 */
export function createAppointmentConcurrencyFixture() {
  const runId = randomUUID().replaceAll('-', ''), organizationId = `appt_concurrency_${runId}`
  const userId = `${organizationId}_actor`, slug = `appt-concurrency-${runId}`, email = `${userId}@example.invalid`
  const context: TenantContext = { organizationId, userId, role: 'ADMIN',
    permissions: [] }
  const pending = new Set<Promise<unknown>>()
  const track = async <T>(operation: Promise<T>) => {
    pending.add(operation)
    try { return await operation } finally { pending.delete(operation) }
  }
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]) }
  const afterPending = <T>(run: () => Promise<T>, signal?: AbortSignal) => {
    const prior = [...pending]
    return track(Promise.resolve().then(async () => {
      await Promise.allSettled(prior)
      signal?.throwIfAborted()
      return run()
    }))
  }
  let owner: PrismaClient | undefined, app: PrismaClient | undefined
  let configuration: ReturnType<typeof isolatedConfiguration> | undefined, seeded = false
  let roleBaseline: Awaited<ReturnType<typeof rolePermissionFingerprint>> | undefined

  async function assertOwnership() {
    const current = isolatedConfiguration()
    expect(current).toEqual(configuration)
    const rows = await owner!.$queryRaw<Array<{ database: string; role: string; ownership: string | null }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(oid,'pg_database') AS ownership
      FROM pg_database WHERE datname=current_database()`
    expect(rows).toEqual([{ database: current.database, role: 'stuvin', ownership: current.ownership }])
  }
  async function assertNamespace(tx: Prisma.TransactionClient) {
    expect(await tx.organization.findUnique({ where: { id: organizationId }, select: { slug: true } })).toEqual({ slug })
    expect(await tx.user.findUnique({ where: { id: userId }, select: { email: true } })).toEqual({ email })
  }
  async function clearGraph(tx: Prisma.TransactionClient) {
    await clearAppointmentCatalog(tx, [organizationId])
    const where = { organizationId }
    await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where })
    await tx.outboxEvent.deleteMany({ where }); await tx.resource.deleteMany({ where })
    await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where })
    await tx.room.deleteMany({ where }); await tx.instructorProfile.deleteMany({ where })
    await tx.staffProfile.deleteMany({ where }); await tx.location.deleteMany({ where })
  }
  async function initialize() {
    configuration = isolatedConfiguration()
    owner = new PrismaClient({ datasourceUrl: configuration.urls[0]! })
    app = new PrismaClient({ datasourceUrl: configuration.urls[1]! })
    await assertOwnership()
    expect(await app.$queryRaw<Array<{ database: string; role: string; bypass: boolean }>>`
      SELECT current_database() AS database,current_user AS role,(rolsuper OR rolbypassrls) AS bypass
      FROM pg_roles WHERE rolname=current_user`)
      .toEqual([{ database: configuration.database, role: 'stuvin_app', bypass: false }])
    const rls = await owner.$queryRaw<Array<{ name: string; enabled: boolean; forced: boolean }>>`
      SELECT c.relname AS name,c.relrowsecurity AS enabled,c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN
        ('appointments','appointment_resources','offerings','locations','rooms','resources','staff_profiles','instructor_profiles','outbox_events')`
    expect(rls).toHaveLength(9)
    expect(rls.every(row => row.enabled && row.forced)).toBe(true)
    roleBaseline = await rolePermissionFingerprint(owner)
    await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: organizationId, slug, name: 'STUVIN appointment concurrency fixture' } })
      await tx.user.create({ data: { id: userId, email, name: 'STUVIN appointment concurrency operator' } })
      await tx.membership.create({ data: { organizationId, userId, role: 'ADMIN' } })
      await tx.location.create({ data: { organizationId, name: 'STUVIN tenant isolation sentinel', status: 'ACTIVE' } })
    })
    seeded = true
    // The same existing row is invisible without tenant context and visible only
    // inside a transaction-local tenant setting, on the real stuvin_app client.
    expect(await app.location.count({ where: { organizationId } })).toBe(0)
    await app.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id',${organizationId},true)`
      expect(await tx.location.count({ where: { organizationId } })).toBe(1)
    })
    expect(await app.location.count({ where: { organizationId } })).toBe(0)
    Object.assign(context, await appointmentStaffContext(owner, app, organizationId, userId))
    const quotes = appointmentQuoteFixture(owner, app, context)
    const service = quotes.service(new AppointmentService(app as unknown as TenantPrismaClient))
    const trackedService = new Proxy(service, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property, target)
        if (typeof value !== 'function') return value
        return (...args: unknown[]) => {
          const result: unknown = Reflect.apply(value, target, args)
          return result && typeof (result as { then?: unknown }).then === 'function' ? track(Promise.resolve(result)) : result
        }
      },
    })
    return { owner, service: trackedService }
  }
  async function reset() {
    expect(seeded).toBe(true)
    await assertOwnership()
    await owner!.$transaction(async tx => {
      await assertNamespace(tx)
      expect(await rolePermissionFingerprint(tx)).toEqual(roleBaseline)
      await clearGraph(tx)
    })
  }
  async function dispose() {
    await drain()
    try {
      if (seeded) {
        await assertOwnership()
        await owner!.$transaction(async tx => {
          await assertNamespace(tx)
          expect(await rolePermissionFingerprint(tx)).toEqual(roleBaseline)
          await clearGraph(tx)
          await tx.session.deleteMany({ where: { userId } })
          await tx.membership.deleteMany({ where: { organizationId, userId } })
          expect(await tx.organization.deleteMany({ where: { id: organizationId, slug } })).toEqual({ count: 1 })
          expect(await tx.user.deleteMany({ where: { id: userId, email } })).toEqual({ count: 1 })
          expect(await rolePermissionFingerprint(tx)).toEqual(roleBaseline)
        })
      }
    } finally {
      await Promise.all([owner?.$disconnect(), app?.$disconnect()])
    }
  }
  return { organizationId, context, initialize, reset, dispose, drain, afterPending,
    it(name: string, run: () => Promise<void>) { register(name, test => afterPending(run, test.signal)) } }
}
