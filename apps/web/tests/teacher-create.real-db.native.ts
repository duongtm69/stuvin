import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { Prisma, PrismaClient } from '@stuvin/db'
import { createTeacher } from '../lib/teacher-create-service'
import { parseTeacherCreateInput, teacherCreateCanonicalJson, type TeacherCreateAuthority } from '../lib/teacher-create-contract'
import { drainedTest } from '../../../packages/portal/tests/helpers/drained-test'

// Actual PostgreSQL service tests. These declared Session rows are not password-login or HTTP proof.
// Intentionally fail missing allocation rather than reporting an all-skipped native gate as green.
describe('STUVIN Teacher CREATE owned PostgreSQL service gate', () => {
  const gate = drainedTest(), namespace = 'tc_native_' + randomUUID().replaceAll('-', '').slice(0, 16)
  const fixtures: Fixture[] = [], attempts = new Map<string, Set<string>>(), legacyStaff = new Set<string>(), legacyTeachers = new Set<string>()
  const clients: PrismaClient[] = []
  let owner: PrismaClient, observer: PrismaClient, appA: PrismaClient, appB: PrismaClient, platform: PrismaClient
  let allocated = false, dbName = '', ownership = '', appPids: number[] = []
  type Fixture = TeacherCreateAuthority & { membershipId: string }
  type Receipt = { id: string; organizationId: string; actorUserId: string; commandKey: string; canonicalPayload: string; instructorProfileId: string; staffProfileId: string; auditLogId: string; result: unknown; payloadHash: string }
  const payload = { fullName: '  STUVIN   Native Teacher  ', email: ' CONTACT@EXAMPLE.INVALID ', phone: ' +840000000 ', specialties: ['Yoga', 'Pilates', 'Yoga'], notes: ' Declared service fixture ' }
  const pause = () => new Promise<void>(resolve => setTimeout(resolve, 20))
  function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message) }

  function checkedUrl(name: string, role: string) {
    const raw = process.env[name]
    assert(raw, `Missing ${name}`)
    const url = new URL(raw)
    assert(['postgres:', 'postgresql:'].includes(url.protocol) && ['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '5434', 'Native gate requires allocated loopback PostgreSQL:5434')
    assert(decodeURIComponent(url.username) === role && decodeURIComponent(url.pathname.slice(1)) === dbName, `Wrong database/role for ${name}`)
    for (const [key, value] of url.searchParams) {
      assert(['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'].includes(key), `Unexpected connection option ${key}`)
      assert(key !== 'schema' || value === 'public', 'Only public schema is allowed')
    }
    // Separate one-connection clients make observed backend PIDs stable and allow real concurrency.
    url.searchParams.set('connection_limit', '1')
    return url.toString()
  }
  async function identity(db: PrismaClient, role: string) {
    const [row] = await db.$queryRaw<Array<{ db: string; comment: string | null; role: string; superuser: boolean; bypass: boolean; pid: number }>>`SELECT current_database() db,shobj_description(d.oid,'pg_database') comment,current_user role,r.rolsuper superuser,r.rolbypassrls bypass,pg_backend_pid() pid FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`
    assert(row?.db === dbName && row.comment === ownership && row.role === role, 'Allocated clone COMMENT/role mismatch')
    if (role === 'stuvin_app') assert(!row.superuser && !row.bypass, 'App must enforce RLS')
    if (role === 'stuvin_platform_admin') assert(!row.superuser && row.bypass, 'Platform metadata role mismatch')
    return row.pid
  }
  async function ownerCheck() { await identity(owner, 'stuvin') }
  beforeAll(async () => {
    assert(process.env.STUVIN_TEACHER_CREATE_NATIVE === 'true' && process.env.TEST_USE_APP_ROLE === 'true', 'Explicit native gate and app-role flags are required')
    dbName = process.env.STUVIN_TEACHER_CREATE_DATABASE ?? ''
    ownership = process.env.STUVIN_TEACHER_CREATE_OWNERSHIP ?? ''
    assert(/^stuvin_web_gate_teacher_create_[a-z0-9_]+$/u.test(dbName), 'Missing exact owned clone allocation')
    assert(ownership.startsWith('STUVIN isolated Teacher CREATE ') && ownership.length >= 40, 'Missing allocation ownership COMMENT')
    const make = (name: string, role: string) => { const client = new PrismaClient({ datasources: { db: { url: checkedUrl(name, role) } } }); clients.push(client); return client }
    owner = make('DATABASE_URL', 'stuvin'); observer = make('DATABASE_URL', 'stuvin')
    appA = make('APP_DATABASE_URL', 'stuvin_app'); appB = make('APP_DATABASE_URL', 'stuvin_app'); platform = make('PLATFORM_DATABASE_URL', 'stuvin_platform_admin')
    await ownerCheck(); await identity(observer, 'stuvin'); await identity(platform, 'stuvin_platform_admin')
    appPids = [await identity(appA, 'stuvin_app'), await identity(appB, 'stuvin_app')]
    assert(appPids[0] !== appPids[1], 'Concurrency requires separate app backends')
    const [schema] = await owner.$queryRaw<Array<{ forced: boolean; enabled: boolean; policies: number; foreignKeys: number; appSelect: boolean; appInsert: boolean; appUpdate: boolean; appDelete: boolean }>>`SELECT c.relforcerowsecurity forced,c.relrowsecurity enabled,(SELECT count(*)::int FROM pg_policy WHERE polrelid=c.oid) policies,(SELECT count(*)::int FROM pg_constraint WHERE conrelid=c.oid AND contype='f' AND convalidated) "foreignKeys",has_table_privilege('stuvin_app',c.oid,'SELECT') "appSelect",has_table_privilege('stuvin_app',c.oid,'INSERT') "appInsert",has_table_privilege('stuvin_app',c.oid,'UPDATE') "appUpdate",has_table_privilege('stuvin_app',c.oid,'DELETE') "appDelete" FROM pg_class c WHERE c.oid=to_regclass('public.teacher_create_commands')`
    assert(schema?.forced && schema.enabled && schema.policies === 2 && schema.foreignKeys === 5 && schema.appSelect && schema.appInsert && !schema.appUpdate && !schema.appDelete, 'Journal migration/RLS/grants are not the proposed native schema')
    const [functions] = await owner.$queryRaw<Array<{ count: number; invoker: boolean; path: boolean; appExecute: boolean; publicExecute: boolean }>>`SELECT count(*)::int count,bool_and(NOT p.prosecdef) invoker,bool_and('search_path=pg_catalog'=ANY(p.proconfig)) path,bool_and(has_function_privilege('stuvin_app',p.oid,'EXECUTE')) "appExecute",bool_or(EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) "publicExecute" FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('stuvin_teacher_create_actor','stuvin_guard_teacher_create_command')`
    assert(functions?.count === 2 && functions.invoker && functions.path && functions.appExecute && !functions.publicExecute, 'Journal authority/guard function security mismatch')
    await guardEnabled(owner)
    allocated = true
  }, 15_000)
  async function guardEnabled(tx: Prisma.TransactionClient) {
    const rows = await tx.$queryRaw<Array<{ enabled: string }>>`SELECT tgenabled::text enabled FROM pg_trigger WHERE tgrelid='public.teacher_create_commands'::regclass AND tgname='stuvin_teacher_create_command_immutable' AND NOT tgisinternal`
    assert(rows.length === 1 && rows[0]?.enabled === 'O', 'Expected ordinary enabled immutable journal trigger')
  }
  async function fixture(cap = 4): Promise<Fixture> {
    await ownerCheck()
    const id = namespace + '_f' + fixtures.length
    const f = { organizationId: id, userId: id + '_actor', sessionId: id + '_session', membershipId: id + '_member' }
    fixtures.push(f) // Register before any setup writes, including partial setup.
    await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id, slug: id, name: 'STUVIN Teacher native fixture', planTier: 'FREE' } })
      await tx.user.create({ data: { id: f.userId, name: 'STUVIN Native Actor', email: f.userId + '@example.invalid' } })
      await tx.session.create({ data: { id: f.sessionId, userId: f.userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3600_000) } })
      await tx.membership.create({ data: { id: f.membershipId, organizationId: id, userId: f.userId, role: 'ADMIN' } })
      await tx.platformSubscription.create({ data: { organizationId: id, planTier: 'FREE', status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400_000) } })
      for (const resourceKey of ['instructors', 'staff_accounts']) await tx.tenantQuotaOverride.create({ data: { organizationId: id, resourceKey, overrideLimit: cap, reason: 'STUVIN owned native fixture' } })
    })
    return f
  }
  function call(f: Fixture, key = randomUUID(), raw: unknown = payload, db = appA) {
    const identity = JSON.stringify([f.organizationId, f.userId, key])
    const declared = attempts.get(identity) ?? new Set<string>()
    declared.add(teacherCreateCanonicalJson(parseTeacherCreateInput(raw))); attempts.set(identity, declared)
    return gate.track(createTeacher(f, key, raw, db))
  }
  const receipts = (f: Fixture) => owner.$queryRaw<Receipt[]>`SELECT * FROM public.teacher_create_commands WHERE "organizationId"=${f.organizationId}`
  async function state(f: Fixture) {
    return {
      teachers: await owner.instructorProfile.findMany({ where: { organizationId: f.organizationId }, orderBy: { id: 'asc' } }),
      staff: await owner.staffProfile.findMany({ where: { organizationId: f.organizationId }, orderBy: { id: 'asc' } }),
      counters: await owner.usageCounter.findMany({ where: { organizationId: f.organizationId }, orderBy: { resourceKey: 'asc' } }),
      audits: await owner.auditLogBusiness.findMany({ where: { organizationId: f.organizationId }, orderBy: { id: 'asc' } }),
      journal: await receipts(f),
    }
  }
  async function exactEffects(f: Fixture, count: number) {
    const s = await state(f)
    expect(s.teachers).toHaveLength(count); expect(s.staff).toHaveLength(count)
    expect(s.journal).toHaveLength(count); expect(s.audits).toHaveLength(count)
    expect(s.counters.map(row => [row.resourceKey, row.used])).toEqual([['instructors', count], ['staff_accounts', count]])
    expect(s.staff.every(row => row.userId === null)).toBe(true); expect(s.teachers.every(row => row.userId === null)).toBe(true)
    return s
  }
  async function grants() { return [await owner.user.count(), await owner.account.count(), await owner.membership.count()] }
  async function quota(f: Fixture, cap: number) { await owner.tenantQuotaOverride.updateMany({ where: { organizationId: f.organizationId }, data: { overrideLimit: cap } }) }

  // Holds only the owned organization's mutex; app requests retain the real service implementation.
  async function blocked<T>(f: Fixture, start: () => Promise<T>[], whileBlocked?: () => Promise<void>): Promise<PromiseSettledResult<T>[]> {
    let release!: () => void, held!: () => void, blockerPid = 0
    const ready = new Promise<void>(resolve => { held = resolve }), hold = new Promise<void>(resolve => { release = resolve })
    const lock = gate.track(owner.$transaction(async tx => {
      blockerPid = (await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`)[0]!.pid
      await tx.$queryRaw`SELECT id FROM public.organizations WHERE id=${f.organizationId} FOR UPDATE`
      held(); await hold
    }, { timeout: 5000 }))
    let pending: Promise<T>[] = [], settled: PromiseSettledResult<T>[] = []
    // Attach rejection handlers immediately, before the observation loop.
    let outcomes: Promise<PromiseSettledResult<T>[]> | undefined, lockError: unknown
    try {
      await Promise.race([ready, lock.then(() => { throw new Error('Owned mutex ended before ready') })])
      pending = start(); outcomes = Promise.allSettled(pending)
      const deadline = Date.now() + 1800
      while (true) {
        const waits = await observer.$queryRaw<Array<{ pid: number; blockers: number[] }>>`SELECT pid,pg_blocking_pids(pid) blockers FROM pg_stat_activity WHERE pid IN (${appPids[0]!},${appPids[1]!}) AND wait_event_type='Lock'`
        if (waits.length === pending.length && waits.some(row => row.blockers.includes(blockerPid))) break
        assert(Date.now() < deadline, 'Did not observe all real app requests waiting behind the owned mutex')
        await pause()
      }
      await whileBlocked?.()
    } finally {
      release()
      const drained = await Promise.allSettled([lock, outcomes ?? Promise.resolve([])])
      if (drained[1]?.status === 'fulfilled') settled = drained[1].value as PromiseSettledResult<T>[]
      if (drained[0]?.status === 'rejected') lockError = drained[0].reason
    }
    if (lockError) throw lockError
    return settled
  }

  gate.it('commits both profiles, exact counters, audit and journal without any login grant', async () => {
    const f = await fixture(), before = await grants(), key = randomUUID(), result = await call(f, key)
    expect(result.replayed).toBe(false); expect(result.data).toMatchObject({ ...parseTeacherCreateInput(payload), bio: 'Declared service fixture', organizationId: f.organizationId, status: 'ACTIVE' })
    const s = await exactEffects(f, 1), receipt = s.journal[0]!
    expect(receipt).toMatchObject({ actorUserId: f.userId, commandKey: key, instructorProfileId: result.data.id, staffProfileId: result.data.staffProfileId, result: result.data })
    expect(receipt.payloadHash).toBe(createHash('sha256').update(receipt.canonicalPayload).digest('hex'))
    expect(s.audits[0]).toMatchObject({ id: receipt.auditLogId, actorId: f.userId, entityId: result.data.id, entity: 'InstructorProfile', action: 'teacher.created', metadata: { teacherCreateCommandId: receipt.id, staffProfileId: result.data.staffProfileId } })
    expect(await grants()).toEqual(before)
  })
  gate.it('replays the immutable original receipt when full and after limits are lowered', async () => {
    const f = await fixture(1), key = randomUUID(), first = await call(f, key)
    expect(await call(f, key)).toEqual({ ...first, replayed: true })
    await quota(f, 0)
    expect(await call(f, key)).toEqual({ ...first, replayed: true })
    await expect(call(f)).rejects.toMatchObject({ code: 'TEACHER_CREATE_QUOTA_EXCEEDED' })
    await exactEffects(f, 1)
  })
  gate.it('rejects a changed payload under the same command key without another effect', async () => {
    const f = await fixture(), key = randomUUID(); await call(f, key)
    await expect(call(f, key, { ...payload, fullName: 'Changed Teacher' })).rejects.toMatchObject({ code: 'TEACHER_CREATE_COMMAND_CONFLICT' })
    await exactEffects(f, 1)
  })
  gate.it('serializes two genuinely concurrent same-key calls into one effect and one replay', async () => {
    const f = await fixture(1), key = randomUUID()
    const results = await blocked(f, () => [call(f, key, payload, appA), call(f, key, payload, appB)])
    expect(results.every(row => row.status === 'fulfilled')).toBe(true)
    const values = results.map(row => { assert(row.status === 'fulfilled', 'Expected committed/replayed results'); return row.value })
    expect(values.map(row => row.replayed).sort()).toEqual([false, true]); expect(values[0]!.data).toEqual(values[1]!.data)
    await exactEffects(f, 1)
  })

  gate.it('admits exactly one of two distinct-key requests competing for the last slot', async () => {
    const f = await fixture(1)
    const results = await blocked(f, () => [call(f, randomUUID(), payload, appA), call(f, randomUUID(), payload, appB)])
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.filter(row => row.status === 'rejected')
    expect(rejected).toHaveLength(1); expect(rejected[0]).toMatchObject({ reason: { code: 'TEACHER_CREATE_QUOTA_EXCEEDED' } })
    await exactEffects(f, 1)
  })
  gate.it('counts actual nondeleted profiles and atomically corrects overcounted and undercounted usage', async () => {
    const f = await fixture(2), staffId = f.organizationId + '_legacy_staff', teacherId = f.organizationId + '_legacy_teacher'
    legacyStaff.add(staffId); legacyTeachers.add(teacherId)
    await owner.$transaction(async tx => {
      await tx.staffProfile.create({ data: { id: staffId, organizationId: f.organizationId, fullName: 'STUVIN Historical Contact', status: 'INACTIVE' } })
      await tx.instructorProfile.create({ data: { id: teacherId, organizationId: f.organizationId, staffProfileId: staffId, fullName: 'STUVIN Historical Contact', specialties: [], status: 'ARCHIVED' } })
      await tx.usageCounter.createMany({ data: [{ organizationId: f.organizationId, resourceKey: 'instructors', used: 999 }, { organizationId: f.organizationId, resourceKey: 'staff_accounts', used: 0 }] })
    })
    await call(f)
    const s = await state(f)
    expect(s.teachers).toHaveLength(2); expect(s.staff).toHaveLength(2); expect(s.journal).toHaveLength(1); expect(s.audits).toHaveLength(1)
    expect(s.counters.map(row => [row.resourceKey, row.used])).toEqual([['instructors', 2], ['staff_accounts', 2]])
    await expect(call(f)).rejects.toMatchObject({ code: 'TEACHER_CREATE_QUOTA_EXCEEDED' })
    expect(await state(f)).toEqual(s)
  })
  gate.it('rejects actual session expiry and revoked authority after an observed organization lock wait', async () => {
    const expired = await fixture(), revoked = await fixture()
    await owner.$executeRaw`UPDATE public.sessions SET "expiresAt"=clock_timestamp()+interval '1200 milliseconds' WHERE id=${expired.sessionId}`
    const beforeExpiry = await state(expired)
    const expiredResult = await blocked(expired, () => [call(expired)], async () => {
      const [initial] = await observer.$queryRaw<Array<{ valid: boolean }>>`SELECT "expiresAt">clock_timestamp() valid FROM public.sessions WHERE id=${expired.sessionId}`
      assert(initial?.valid, 'Session expired before observed wait; no crossing proof')
      const deadline = Date.now() + 2400
      while (true) {
        const [row] = await observer.$queryRaw<Array<{ expired: boolean }>>`SELECT "expiresAt"<=clock_timestamp() expired FROM public.sessions WHERE id=${expired.sessionId}`
        if (row?.expired) break
        assert(Date.now() < deadline, 'Database clock did not cross the real session expiry'); await pause()
      }
    })
    expect(expiredResult).toMatchObject([{ status: 'rejected', reason: { code: 'TEACHER_CREATE_SESSION_UNAVAILABLE' } }])
    expect(await state(expired)).toEqual(beforeExpiry)
    const beforeRevoke = await state(revoked)
    const revokedResult = await blocked(revoked, () => [call(revoked)], async () => {
      await observer.membership.update({ where: { id: revoked.membershipId }, data: { deletedAt: new Date() } })
    })
    expect(revokedResult).toMatchObject([{ status: 'rejected', reason: { code: 'TEACHER_CREATE_PERMISSION_REQUIRED' } }])
    expect(await state(revoked)).toEqual(beforeRevoke)
  }, 10_000)

  const fault = { trigger: namespace + '_fault', fn: namespace + '_fault_fn', sequence: namespace + '_fault_seq' }
  let faultRegistered = false
  async function dropFault() {
    if (!faultRegistered) return
    await ownerCheck()
    await owner.$transaction(async tx => {
      await tx.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${fault.trigger}" ON public.audit_logs_business`)
      await tx.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${fault.fn}"()`)
      await tx.$executeRawUnsafe(`DROP SEQUENCE IF EXISTS public."${fault.sequence}"`)
    })
    faultRegistered = false
  }
  gate.it('rolls back profiles, both counters and audit/journal at an observed owned audit fault', async () => {
    const f = await fixture(), key = randomUUID(), before = await state(f)
    await ownerCheck()
    assert(/^[a-z0-9_]+$/u.test(f.organizationId) && Object.values(fault).every(name => /^[a-z0-9_]{1,63}$/u.test(name)), 'Unsafe fixture identifier')
    faultRegistered = true
    try {
      await owner.$transaction(async tx => {
        await tx.$executeRawUnsafe(`CREATE SEQUENCE public."${fault.sequence}"`)
        await tx.$executeRawUnsafe(`GRANT USAGE,SELECT ON SEQUENCE public."${fault.sequence}" TO stuvin_app`)
        await tx.$executeRawUnsafe(`CREATE FUNCTION public."${fault.fn}"() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $body$ BEGIN IF NEW."organizationId"='${f.organizationId}' THEN PERFORM nextval('public.${fault.sequence}'::regclass); RAISE EXCEPTION 'TEACHER_CREATE_NATIVE_AUDIT_FAULT'; END IF; RETURN NEW; END $body$`)
        await tx.$executeRawUnsafe(`CREATE TRIGGER "${fault.trigger}" BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public."${fault.fn}"()`)
      })
      const outcome = await Promise.allSettled([call(f, key)])
      expect(outcome[0]?.status).toBe('rejected')
      // Nontransactional sequence proves this exact fault was reached after profile/counter writes.
      const evidence = await owner.$queryRawUnsafe<Array<{ last_value: bigint; is_called: boolean }>>(`SELECT last_value,is_called FROM public."${fault.sequence}"`)
      expect(evidence[0]?.is_called).toBe(true); expect(Number(evidence[0]?.last_value)).toBe(1)
      expect(await state(f)).toEqual(before)
    } finally { await dropFault() }
    expect((await call(f, key)).replayed).toBe(false)
    await exactEffects(f, 1)
  })

  async function cleanup() {
    await ownerCheck(); await dropFault()
    await owner.$transaction(async tx => {
      await guardEnabled(tx)
      const orgIds = fixtures.map(f => f.organizationId), userIds = fixtures.map(f => f.userId)
      const orgs = await tx.organization.findMany({ where: { id: { in: orgIds } } })
      assert(orgs.every(row => row.id.startsWith(namespace + '_f') && row.slug === row.id), 'Owned organization identity drift; retaining evidence')
      const commands = await tx.$queryRaw<Receipt[]>`SELECT * FROM public.teacher_create_commands WHERE "organizationId" IN (${Prisma.join(orgIds)})`
      const teacherIds = new Set(legacyTeachers), staffIds = new Set(legacyStaff), auditIds = new Set<string>()
      for (const row of commands) {
        const f = fixtures.find(item => item.organizationId === row.organizationId)
        assert(f && row.actorUserId === f.userId && attempts.get(JSON.stringify([row.organizationId, row.actorUserId, row.commandKey]))?.has(row.canonicalPayload), 'Unregistered command; retaining evidence')
        const result = row.result as { id?: unknown; staffProfileId?: unknown; organizationId?: unknown }
        assert(result?.id === row.instructorProfileId && result.staffProfileId === row.staffProfileId && result.organizationId === row.organizationId, 'Receipt binding drift; retaining evidence')
        teacherIds.add(row.instructorProfileId); staffIds.add(row.staffProfileId); auditIds.add(row.auditLogId)
      }
      const teachers = await tx.instructorProfile.findMany({ where: { organizationId: { in: orgIds } } })
      const staff = await tx.staffProfile.findMany({ where: { organizationId: { in: orgIds } } })
      const audits = await tx.auditLogBusiness.findMany({ where: { organizationId: { in: orgIds } } })
      assert(teachers.every(row => teacherIds.has(row.id) && row.userId === null && row.staffProfileId !== null && staffIds.has(row.staffProfileId)), 'Unregistered Teacher/profile relation; retaining evidence')
      assert(staff.every(row => staffIds.has(row.id) && row.userId === null), 'Unregistered Staff/login relation; retaining evidence')
      assert(audits.every(row => auditIds.has(row.id) && row.entity === 'InstructorProfile' && row.action === 'teacher.created'), 'Unregistered audit; retaining evidence')
      const members = await tx.membership.findMany({ where: { OR: [{ organizationId: { in: orgIds } }, { userId: { in: userIds } }] } })
      assert(members.every(row => fixtures.some(f => f.membershipId === row.id && f.userId === row.userId && f.organizationId === row.organizationId)), 'Unexpected membership; retaining evidence')
      const sessions = await tx.session.findMany({ where: { userId: { in: userIds } } })
      assert(sessions.every(row => fixtures.some(f => f.userId === row.userId && f.sessionId === row.id)), 'Unexpected session; retaining evidence')
      assert(await tx.account.count({ where: { userId: { in: userIds } } }) === 0, 'Unexpected credential grant; retaining evidence')
      const outsideLinks = await tx.instructorProfile.count({ where: { staffProfileId: { in: [...staffIds] }, organizationId: { notIn: orgIds } } })
      assert(outsideLinks === 0, 'Outside-namespace Staff relation; retaining evidence')
      const counters = await tx.usageCounter.findMany({ where: { organizationId: { in: orgIds } } })
      const overrides = await tx.tenantQuotaOverride.findMany({ where: { organizationId: { in: orgIds } } })
      assert([...counters, ...overrides].every(row => ['instructors', 'staff_accounts'].includes(row.resourceKey)), 'Unexpected quota metadata; retaining evidence')
      // Reject every unexpected FK child before deleting any parent: CASCADE/SET NULL must
      // never conceal an unrelated fixture row. Join every FK column against each
      // exact planned parent id; composite keys may start with organizationId.
      const subscriptions = await tx.platformSubscription.findMany({ where: { organizationId: { in: orgIds } } })
      const users = await tx.user.findMany({ where: { id: { in: userIds } } })
      const planned = new Map<string, Set<string>>([
        ['organizations', new Set(orgs.map(row => row.id))], ['users', new Set(users.map(row => row.id))],
        ['sessions', new Set(sessions.map(row => row.id))], ['memberships', new Set(members.map(row => row.id))],
        ['platform_subscriptions', new Set(subscriptions.map(row => row.id))], ['usage_counters', new Set(counters.map(row => row.id))],
        ['tenant_quota_overrides', new Set(overrides.map(row => row.id))], ['staff_profiles', new Set(staff.map(row => row.id))],
        ['instructor_profiles', new Set(teachers.map(row => row.id))], ['audit_logs_business', auditIds],
        ['teacher_create_commands', new Set(commands.map(row => row.id))],
      ])
      const references = await tx.$queryRaw<Array<{ parent: string; table: string; schema: string; columns: string[]; targets: string[] }>>`SELECT p.relname parent,c.relname "table",n.nspname schema,array_agg(ca.attname::text ORDER BY pair.position) columns,array_agg(pa.attname::text ORDER BY pair.position) targets FROM pg_constraint fk JOIN pg_class p ON p.oid=fk.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace JOIN pg_class c ON c.oid=fk.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL unnest(fk.conkey,fk.confkey) WITH ORDINALITY AS pair(child_number,parent_number,position) JOIN pg_attribute ca ON ca.attrelid=c.oid AND ca.attnum=pair.child_number JOIN pg_attribute pa ON pa.attrelid=p.oid AND pa.attnum=pair.parent_number WHERE fk.contype='f' AND pn.nspname='public' AND p.relname IN (${Prisma.join([...planned.keys()])}) GROUP BY fk.oid,p.relname,c.relname,n.nspname`
      const quote = (identifier: string) => '"' + identifier.replaceAll('"', '""') + '"'
      for (const reference of references) {
        const parentIds = [...planned.get(reference.parent)!]
        if (!parentIds.length) continue
        assert(reference.columns.length > 0 && reference.columns.length === reference.targets.length, 'Invalid FK column mapping; retaining evidence')
        const table = Prisma.raw(quote(reference.schema) + '.' + quote(reference.table)), parent = Prisma.raw('public.' + quote(reference.parent))
        const join = Prisma.raw(reference.columns.map((column, index) => 'child.' + quote(column) + '=parent.' + quote(reference.targets[index]!)).join(' AND '))
        const children = await tx.$queryRaw<Array<{ id: string | null }>>(Prisma.sql`SELECT to_jsonb(child)->>'id' id FROM ${table} child JOIN ${parent} parent ON ${join} WHERE parent.id IN (${Prisma.join(parentIds)})`)
        const allowed = planned.get(reference.table)
        assert(children.every(row => row.id !== null && allowed?.has(row.id)), 'Unexpected FK child; retaining evidence before parent deletion')
      }
      // Only this named immutable guard is disabled, only inside owner cleanup after all calls drain.
      // Constraints and RLS stay enabled. An exception rolls this transactional DDL back.
      await tx.$executeRawUnsafe('ALTER TABLE public.teacher_create_commands DISABLE TRIGGER stuvin_teacher_create_command_immutable')
      if (commands.length) await tx.$executeRaw`DELETE FROM public.teacher_create_commands WHERE id IN (${Prisma.join(commands.map(row => row.id))}) AND "organizationId" IN (${Prisma.join(orgIds)})`
      await tx.auditLogBusiness.deleteMany({ where: { id: { in: [...auditIds] }, organizationId: { in: orgIds } } })
      await tx.instructorProfile.deleteMany({ where: { id: { in: [...teacherIds] }, organizationId: { in: orgIds } } })
      await tx.staffProfile.deleteMany({ where: { id: { in: [...staffIds] }, organizationId: { in: orgIds } } })
      await tx.usageCounter.deleteMany({ where: { organizationId: { in: orgIds } } })
      await tx.tenantQuotaOverride.deleteMany({ where: { organizationId: { in: orgIds } } })
      await tx.platformSubscription.deleteMany({ where: { organizationId: { in: orgIds } } })
      await tx.membership.deleteMany({ where: { id: { in: fixtures.map(f => f.membershipId) } } })
      await tx.session.deleteMany({ where: { id: { in: fixtures.map(f => f.sessionId) } } })
      await tx.user.deleteMany({ where: { id: { in: userIds } } })
      await tx.organization.deleteMany({ where: { id: { in: orgIds } } })
      await tx.$executeRawUnsafe('ALTER TABLE public.teacher_create_commands ENABLE TRIGGER stuvin_teacher_create_command_immutable')
      await guardEnabled(tx)
    }, { timeout: 20_000 })
  }
  afterAll(async () => {
    const errors: unknown[] = []
    try { await gate.drain(); if (allocated && fixtures.length) await cleanup() } catch (error) { errors.push(error) }
    const disconnected = await Promise.allSettled(clients.map(client => client.$disconnect()))
    for (const result of disconnected) if (result.status === 'rejected') errors.push(result.reason)
    if (errors.length) throw new AggregateError(errors, 'Native cleanup/disconnect failed; preserve the owned clone for inspection')
  }, 30_000)
})
