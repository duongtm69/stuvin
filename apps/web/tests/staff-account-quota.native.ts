/** Declared PostgreSQL fixtures; no HTTP/session-login/provider delivery certification. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'
import { requestPermissionStore } from '@stuvin/auth'
import { createStaffAccount, type StaffAccountAuthority } from '../lib/staff-account-create'
import { createTeacher } from '../lib/teacher-create-service'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

describe('STUVIN Staff Accounts quota shares the Teacher CREATE transaction boundary', () => {
  const { it, drain } = drainedTest()
  const prefix = 'staff_quota_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = []
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
  const admin = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
  const app = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL! })
  let ready = false, sequence = 0

  beforeAll(async () => {
    assertIsolatedDatabase()
    const database = new URL(process.env.APP_DATABASE_URL!).pathname.slice(1)
    const ownership = 'STUVIN isolated teacher create 2026-11-17; clone25 from owned tuition_reversal_20261117_24; baseline schema143; proposal DDL only'
    expect(database).toBe('stuvin_web_gate_teacher_create_20261117_25')
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)
      .toEqual([{ database, ownership }])
    expect(await app.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`)
      .toEqual([{ role: 'stuvin_app', rolsuper: false, rolbypassrls: false }])
    expect(await owner.$queryRaw`SELECT to_regclass('public.teacher_create_commands') IS NOT NULL AS installed`)
      .toEqual([{ installed: true }])
    ready = true
  })
  afterAll(async () => {
    await drain()
    try {
      if (ready) await owner.$transaction(async tx => {
        // Only this declared namespace, after every business promise has drained.
        expect(organizations.every(id => id.startsWith(prefix + '_'))).toBe(true)
        await tx.$executeRaw`SET LOCAL session_replication_role=replica`
        const tables = await tx.$queryRaw<Array<{ name: string }>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
        for (const { name } of tables) {
          expect(name).toMatch(/^[a-z0-9_]+$/)
          await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, organizations)
        }
        await tx.session.deleteMany({ where: { userId: { in: users } } })
        await tx.account.deleteMany({ where: { userId: { in: users } } })
        await tx.user.deleteMany({ where: { OR: [{ id: { in: users } }, { email: { startsWith: prefix + '_' } }] } })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } })
      })
    } finally { await Promise.allSettled([owner.$disconnect(), admin.$disconnect(), app.$disconnect()]) }
  })
  async function graph(staffLimit = 1, instructorLimit = 1) {
    if (!ready) throw new Error('Owned-clone preflight must precede fixture mutation')
    const org = prefix + '_' + sequence++, userId = org + '_actor'
    organizations.push(org); users.push(userId)
    await admin.organization.create({ data: { id: org, slug: org, name: 'STUVIN staff quota fixture', planTier: 'FREE', settings: {} } })
    await admin.user.create({ data: { id: userId, email: userId + '@example.invalid', name: 'STUVIN fixture administrator' } })
    const membership = await admin.membership.create({ data: { organizationId: org, userId, role: 'ADMIN' } })
    const session = await admin.session.create({ data: { userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })
    for (const [resourceKey, overrideLimit] of [['staff_accounts', staffLimit], ['instructors', instructorLimit]] as const) {
      await admin.tenantQuotaOverride.create({ data: { organizationId: org, resourceKey, overrideLimit, reason: 'STUVIN declared quota admission fixture' } })
      await admin.usageCounter.create({ data: { organizationId: org, resourceKey, used: 0 } })
    }
    return { actor: { organizationId: org, userId, sessionId: session.id } satisfies StaffAccountAuthority, membershipId: membership.id }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  const input = (g: Graph, suffix = 'target', role = 'FRONT_DESK') => ({ email: `${g.actor.organizationId}_${suffix}@example.invalid`, fullName: 'STUVIN new staff', role })
  const create = (g: Graph, suffix?: string, role?: string) => createStaffAccount(g.actor, input(g, suffix, role), app)
  async function state(g: Graph) {
    const organizationId = g.actor.organizationId
    return {
      staff: await admin.staffProfile.count({ where: { organizationId, deletedAt: null } }),
      instructors: await admin.instructorProfile.count({ where: { organizationId, deletedAt: null } }),
      members: await admin.membership.count({ where: { organizationId, deletedAt: null } }),
      invitations: await admin.invitation.count({ where: { organizationId } }),
      audits: await admin.auditLogBusiness.count({ where: { organizationId } }),
      usage: await admin.usageCounter.findMany({ where: { organizationId }, select: { resourceKey: true, used: true }, orderBy: { resourceKey: 'asc' } }),
    }
  }
  const quotaFailure = (result: PromiseSettledResult<unknown>) => {
    expect(result.status).toBe('rejected')
    if (result.status !== 'rejected') throw new Error('Quota command unexpectedly committed')
    expect(result.reason).toMatchObject({ code: expect.stringMatching(/^(STAFF_CREATE_QUOTA_EXCEEDED|TEACHER_CREATE_QUOTA_EXCEEDED)$/), status: 409 })
  }

  it('serializes eight distinct Staff requests at the actual last available profile slot', async () => {
    const g = await graph()
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, index) => create(g, 'parallel_' + index)))
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    results.filter(row => row.status === 'rejected').forEach(quotaFailure)
    expect(await state(g)).toEqual({ staff: 1, instructors: 0, members: 2, invitations: 1, audits: 1,
      usage: [{ resourceKey: 'instructors', used: 0 }, { resourceKey: 'staff_accounts', used: 1 }] })
  })
  it('shares the actual last staff slot with a concurrent Teacher CREATE command', async () => {
    const g = await graph()
    const results = await Promise.allSettled([
      create(g),
      createTeacher(g.actor, randomUUID(), { fullName: 'STUVIN contact teacher', email: null, phone: null, specialties: [], notes: null }, app),
    ])
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    results.filter(row => row.status === 'rejected').forEach(quotaFailure)
    const actual = await state(g)
    expect(actual.staff).toBe(1); expect(actual.instructors).toBeLessThanOrEqual(1)
    expect(actual.audits).toBe(1)
    expect(actual.usage).toEqual([{ resourceKey: 'instructors', used: actual.instructors }, { resourceKey: 'staff_accounts', used: 1 }])
  })
  it('uses actual profiles even when a stale counter understates the consumed quota', async () => {
    const g = await graph()
    await admin.staffProfile.create({ data: { organizationId: g.actor.organizationId, fullName: 'STUVIN existing contact' } })
    const before = await state(g)
    await expect(create(g)).rejects.toMatchObject({ code: 'STAFF_CREATE_QUOTA_EXCEEDED' })
    expect(await state(g)).toEqual(before)
    expect(await admin.user.findUnique({ where: { email: input(g).email } })).toBeNull()
  })
  it('checks instructor admission too and leaves no user/invitation/member when its limit is zero', async () => {
    const g = await graph(3, 0), before = await state(g)
    await expect(create(g, 'instructor', 'INSTRUCTOR')).rejects.toMatchObject({ code: 'STAFF_CREATE_QUOTA_EXCEEDED' })
    expect(await state(g)).toEqual(before)
    expect(await admin.user.findUnique({ where: { email: input(g, 'instructor').email } })).toBeNull()
  })
  it('allows a front-desk profile without consuming an instructor slot', async () => {
    const g = await graph(1, 0)
    await create(g)
    expect(await state(g)).toMatchObject({ staff: 1, instructors: 0 })
  })
  it('reuses a same-role pending invitation instead of creating another token row', async () => {
    const g = await graph(), value = input(g)
    const pending = await admin.invitation.create({ data: { organizationId: g.actor.organizationId, invitedBy: g.actor.userId, email: value.email, role: 'FRONT_DESK', token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })
    await create(g)
    expect(await admin.invitation.findMany({ where: { organizationId: g.actor.organizationId }, select: { id: true } })).toEqual([{ id: pending.id }])
  })
  it('rolls back provision when a pending invitation has a different canonical role', async () => {
    const g = await graph(), value = input(g)
    await admin.invitation.create({ data: { organizationId: g.actor.organizationId, invitedBy: g.actor.userId, email: value.email, role: 'INSTRUCTOR', token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })
    const before = await state(g)
    await expect(create(g)).rejects.toMatchObject({ code: 'STAFF_CREATE_INVITATION_CONFLICT' })
    expect(await state(g)).toEqual(before)
    expect(await admin.user.findUnique({ where: { email: value.email } })).toBeNull()
  })
  it('rolls back invitation, identity, profiles, settings and counters when the atomic audit fails', async () => {
    const g = await graph(), before = await state(g)
    const settings = (await admin.organization.findUniqueOrThrow({ where: { id: g.actor.organizationId }, select: { settings: true } })).settings
    const fault = 'staff_quota_fault_' + randomUUID().replaceAll('-', '')
    expect(fault).toMatch(/^staff_quota_fault_[a-f0-9]{32}$/)
    expect(g.actor.organizationId).toMatch(/^staff_quota_[a-f0-9]{32}_[0-9]+$/)
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'STAFF_QUOTA_DECLARED_AUDIT_FAULT'; END $$`)
    try {
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW WHEN (NEW."organizationId"='${g.actor.organizationId}') EXECUTE FUNCTION public.${fault}()`)
      try { await expect(create(g)).rejects.toThrow(/STAFF_QUOTA_DECLARED_AUDIT_FAULT/) }
      finally { await owner.$executeRawUnsafe(`DROP TRIGGER ${fault} ON public.audit_logs_business`) }
    } finally { await owner.$executeRawUnsafe(`DROP FUNCTION public.${fault}()`) }
    expect(await state(g)).toEqual(before)
    expect((await admin.organization.findUniqueOrThrow({ where: { id: g.actor.organizationId }, select: { settings: true } })).settings).toEqual(settings)
    expect(await admin.user.findUnique({ where: { email: input(g).email } })).toBeNull()
  })
  it('restores the same deleted membership and staff without duplicating its surviving instructor', async () => {
    const g = await graph()
    const first = await create(g, 'restored', 'INSTRUCTOR')
    const teacher = await admin.instructorProfile.findFirstOrThrow({ where: { organizationId: g.actor.organizationId } })
    await withTenantContext(g.actor.organizationId, async tx => {
      await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${g.actor.organizationId} FOR UPDATE`
      await tx.membership.update({ where: { id: first.id }, data: { deletedAt: new Date(), deletedBy: g.actor.userId } })
      await tx.staffProfile.updateMany({ where: { organizationId: g.actor.organizationId, userId: first.userId }, data: { deletedAt: new Date(), deletedBy: g.actor.userId } })
    }, app)
    const restored = await create(g, 'restored', 'INSTRUCTOR')
    expect(restored.id).toBe(first.id); expect(restored.userId).toBe(first.userId)
    expect(await admin.staffProfile.count({ where: { organizationId: g.actor.organizationId } })).toBe(1)
    expect(await admin.instructorProfile.findMany({ where: { organizationId: g.actor.organizationId }, select: { id: true } })).toEqual([{ id: teacher.id }])
    expect(await state(g)).toMatchObject({ staff: 1, instructors: 1, members: 2, invitations: 1,
      usage: [{ resourceKey: 'instructors', used: 1 }, { resourceKey: 'staff_accounts', used: 1 }] })
  })
  it('does not restore or change a disabled target identity', async () => {
    const g = await graph(), value = input(g), id = g.actor.organizationId + '_disabled'
    users.push(id)
    await admin.user.create({ data: { id, email: value.email, name: 'STUVIN disabled target', disabledAt: new Date() } })
    const before = await state(g), target = await admin.user.findUniqueOrThrow({ where: { id } })
    await expect(create(g)).rejects.toMatchObject({ code: 'STAFF_CREATE_TARGET_DISABLED' })
    expect(await state(g)).toEqual(before)
    expect(await admin.user.findUnique({ where: { id } })).toEqual(target)
  })
  it('does not bind a restored membership to conflicting staff or instructor identities', async () => {
    for (const kind of ['staff', 'instructor'] as const) {
      const g = await graph(), first = await create(g, 'identity', 'INSTRUCTOR')
      await admin.membership.update({ where: { id: first.id }, data: { deletedAt: new Date() } })
      await admin.staffProfile.update({ where: { id: 'staff_' + first.id }, data: { deletedAt: new Date(), ...(kind === 'staff' ? { userId: g.actor.userId } : {}) } })
      if (kind === 'instructor') await admin.instructorProfile.updateMany({ where: { staffProfileId: 'staff_' + first.id }, data: { userId: g.actor.userId } })
      const before = await state(g)
      await expect(create(g, 'identity', 'INSTRUCTOR')).rejects.toMatchObject({ code: 'STAFF_CREATE_IDENTITY_CONFLICT' })
      expect(await state(g)).toEqual(before)
      expect((await admin.membership.findUniqueOrThrow({ where: { id: first.id } })).userId).toBe(first.userId)
    }
  })
  it('does not let a members manager grant ADMIN through a built-in alias or a custom role', async () => {
    const g = await graph(3, 3)
    await admin.organization.update({ where: { id: g.actor.organizationId }, data: { settings: { customRoles: [
      { id: 'quota_manager', permissions: ['org.members.manage'] },
      { id: 'quota_admin', permissions: ['org.admin'] },
    ] } } })
    await admin.membership.update({ where: { id: g.membershipId }, data: { role: 'OPERATOR', customRoleId: 'quota_manager' } })
    const before = await state(g)
    for (const role of ['ADMIN', 'OWNER', 'quota_admin'])
      await expect(create(g, 'denied_' + role, role)).rejects.toMatchObject({ code: 'PRIVILEGE_ESCALATION_DENIED' })
    expect(await state(g)).toEqual(before)
    await create(g, 'permitted_staff', 'FRONT_DESK')
    expect(await state(g)).toMatchObject({ staff: 1, members: 2 })
  })
  it('does not trust a cached ADMIN grant after actual membership revocation', async () => {
    const g = await graph(), before = await state(g), previous = requestPermissionStore.getStore()
    requestPermissionStore.enterWith(new Map([[g.actor.userId + ':' + g.actor.organizationId, ['*']]]))
    try {
      await admin.membership.update({ where: { id: g.membershipId }, data: { deletedAt: new Date() } })
      await expect(create(g)).rejects.toMatchObject({ code: 'STAFF_CREATE_PERMISSION_REQUIRED' })
      const after = await state(g)
      expect({ ...after, members: before.members }).toEqual(before)
    } finally { requestPermissionStore.enterWith(previous ?? new Map()) }
  })
  it('rejects an expired session after an observed organization-lock wait', async () => {
    const g = await graph(), before = await state(g)
    const expiresAt = Date.now() + 1300
    await admin.session.update({ where: { id: g.actor.sessionId }, data: { expiresAt: new Date(expiresAt) } })
    let held!: () => void, release!: () => void, pid = 0
    const locked = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const blocker = owner.$transaction(async tx => {
      pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
      await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${g.actor.organizationId} FOR UPDATE`
      held(); await hold
    })
    let pending: Promise<PromiseSettledResult<unknown>> | undefined
    try {
      await Promise.race([locked, blocker.then(() => { throw new Error('Blocker ended before lock observation') })])
      pending = create(g).then(value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }))
      const deadline = Date.now() + 800
      while (!(await owner.$queryRaw<Array<{ pid: number }>>`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND ${pid}=ANY(pg_blocking_pids(pid))`).length) {
        if (Date.now() >= deadline) throw new Error('The actual staff transaction never waited on its mutex')
        await new Promise(resolve => setTimeout(resolve, 15))
      }
      while (Date.now() <= expiresAt) await new Promise(resolve => setTimeout(resolve, 15))
    } finally { release(); await Promise.allSettled([blocker, ...(pending ? [pending] : [])]) }
    expect(await pending).toMatchObject({ status: 'rejected', reason: { code: 'STAFF_CREATE_SESSION_UNAVAILABLE' } })
    expect(await state(g)).toEqual(before)
  })
  it('uses the current target identity after an observed wait and another committed account update', async () => {
    // This proves the public service's wait/update boundary with real PostgreSQL;
    // it does not instrument the narrower discovery-to-row-lock gap.
    for (const kind of ['disabled', 'email', 'name'] as const) {
      const g = await graph(), value = input(g), targetId = g.actor.organizationId + '_target'
      users.push(targetId)
      await admin.user.create({ data: { id: targetId, email: value.email, name: 'STUVIN previous account name' } })
      let held!: () => void, release!: () => void, pid = 0
      const locked = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
      const blocker = owner.$transaction(async tx => {
        pid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
        await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${g.actor.organizationId} FOR UPDATE`
        held(); await hold
      })
      let pending: Promise<PromiseSettledResult<Awaited<ReturnType<typeof createStaffAccount>>>> | undefined
      try {
        await Promise.race([locked, blocker.then(() => { throw new Error('Blocker ended before lock observation') })])
        pending = create(g).then(result => ({ status: 'fulfilled', value: result }), reason => ({ status: 'rejected', reason }))
        const deadline = Date.now() + 800
        while (!(await owner.$queryRaw<Array<{ pid: number }>>`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND ${pid}=ANY(pg_blocking_pids(pid))`).length) {
          if (Date.now() >= deadline) throw new Error('Target-update case never observed the actual organization mutex wait')
          await new Promise(resolve => setTimeout(resolve, 15))
        }
        await admin.user.update({ where: { id: targetId }, data: kind === 'disabled'
          ? { disabledAt: new Date() }
          : kind === 'email' ? { email: value.email.replace('@', '_moved@'), name: 'STUVIN moved identity' }
            : { name: 'STUVIN current account name' } })
      } finally { release(); await Promise.allSettled([blocker, ...(pending ? [pending] : [])]) }
      const result = await pending
      if (kind === 'disabled') {
        expect(result).toMatchObject({ status: 'rejected', reason: { code: 'STAFF_CREATE_TARGET_DISABLED' } })
        expect(await state(g)).toMatchObject({ staff: 0, instructors: 0, members: 1, invitations: 0, audits: 0 })
      } else {
        expect(result?.status).toBe('fulfilled')
        if (result?.status !== 'fulfilled') throw new Error('Current target identity was not provisioned')
        expect(result.value.email).toBe(value.email)
        if (kind === 'email') {
          expect(result.value.userId).not.toBe(targetId)
          expect((await admin.user.findUniqueOrThrow({ where: { id: targetId } })).email).toBe(value.email.replace('@', '_moved@'))
        } else {
          expect(result.value.userId).toBe(targetId)
          expect(result.value.name).toBe('STUVIN current account name')
        }
      }
    }
  })
})
