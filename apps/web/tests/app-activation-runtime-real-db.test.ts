import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { customerFixture, isolatedCustomerFixtureEnabled } from './helpers/customer-fixture'
import { drainedTest } from './helpers/drained-test'
import { STUDIO_SCOPE_HEADERS, studioScopeHeaders } from '../lib/studio-scope-contract'

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { context: new AsyncLocalStorage<Headers>() }
})
// Supply the framework request context. Session, permissions, tenant and storage are real.
vi.mock('next/headers', () => ({ headers: async () => context.getStore() ?? new Headers() }))
import { PATCH } from '../app/api/apps/[appId]/route'
import { GET } from '../app/api/apps/route'

describe('application activation with real cookies, tenant role and PostgreSQL', () => {
  const { it, track, drain, afterPending } = drainedTest()
  const fixture = customerFixture(), foreign = customerFixture()
  const f = fixture.state, db = f.db
  const roleId = `app_manager_${f.organizationId}`
  const scope = { organizationId: f.organizationId }
  const allScopes = { organizationId: { in: [f.organizationId, foreign.state.organizationId] } }
  const settings = (permissions: string[]) => ({ customRoles: [{ id: roleId, name: 'STUVIN app manager', permissions }] })
  const role = (permissions: string[]) => db.organization.update({ where: { id: f.organizationId }, data: { settings: settings(permissions) } })
  const auditCount = () => db.auditLogBusiness.count({ where: { ...scope, entity: 'AppActivation' } })

  beforeAll(() => track((async () => {
    if (!isolatedCustomerFixtureEnabled) throw new Error('App integration fixtures require an isolated local clone')
    await fixture.setup()
    await foreign.setup()
    await db.membership.create({ data: { ...scope, userId: f.userId, role: 'ADMIN', customRoleId: roleId } })
  })()))
  beforeEach(() => afterPending(async () => {
    await db.$transaction([
      db.appActivation.deleteMany({ where: allScopes }),
      db.auditLogBusiness.deleteMany({ where: allScopes }),
      db.organization.update({ where: { id: f.organizationId }, data: { planTier: 'FREE', settings: settings(['org.settings.write']) } }),
    ])
  }))
  afterAll(async () => {
    await drain()
    await db.appActivation.deleteMany({ where: allScopes })
    await db.auditLogBusiness.deleteMany({ where: allScopes })
    await fixture.cleanup()
    await foreign.cleanup()
  })

  function headers(organizationId = f.organizationId, origin: string | null = 'http://localhost:4000') {
    const result = new Headers({ cookie: f.cookie, 'x-org-id': organizationId, ...studioScopeHeaders({ organizationId, viewerUserId: f.userId }) })
    if (origin !== null) result.set('origin', origin)
    return result
  }
  const change = (appId = 'app-tuitions', action = 'activate', options: { organizationId?: string; origin?: string | null; expectedOrganizationId?: string; expectedViewerUserId?: string } = {}) => {
    const requestHeaders = headers(options.organizationId ?? f.organizationId, options.origin === undefined ? 'http://localhost:4000' : options.origin)
    if (options.expectedOrganizationId !== undefined) requestHeaders.set(STUDIO_SCOPE_HEADERS.organization, options.expectedOrganizationId)
    if (options.expectedViewerUserId !== undefined) requestHeaders.set(STUDIO_SCOPE_HEADERS.viewer, options.expectedViewerUserId)
    const request = new NextRequest(`http://localhost:4000/api/apps/${appId}?action=${action}`, { method: 'PATCH', headers: requestHeaders })
    return context.run(requestHeaders, () => PATCH(request, { params: Promise.resolve({ appId }) }))
  }
  const read = () => {
    const requestHeaders = headers()
    const request = new NextRequest('http://localhost:4000/api/apps', { headers: requestHeaders })
    return context.run(requestHeaders, () => GET(request))
  }

  it('keeps Tuitions opt-in and free, serializes duplicate activation and records each actual change once', async () => {
    expect(await (await read()).json()).toMatchObject({ planTier: 'FREE', totalActive: 4, activeApps: { 'app-tuitions': false } })
    const responses = await Promise.all([change(), change()])
    expect(responses.map(response => response.status)).toEqual([200, 200])
    const acknowledgements = await Promise.all(responses.map(response => response.json()))
    for (const acknowledgement of acknowledgements) expect(acknowledgement).toMatchObject({ organizationId: f.organizationId, viewerUserId: f.userId, appId: 'app-tuitions', status: 'ACTIVE' })
    expect(acknowledgements.filter(result => result.changed)).toHaveLength(1)
    expect(responses[0]?.headers.get('cache-control')).toBe('private, no-store')
    expect(await db.appActivation.count({ where: scope })).toBe(1)
    expect(await auditCount()).toBe(1)
    expect(await (await read()).json()).toMatchObject({ totalActive: 5, activeApps: { 'app-tuitions': true, 'app-classes': true } })
    expect((await change('app-tuitions', 'deactivate')).status).toBe(200)
    expect((await change('app-tuitions', 'deactivate')).status).toBe(200)
    expect(await auditCount()).toBe(2)
    expect(await (await read()).json()).toMatchObject({ totalActive: 4, activeApps: { 'app-tuitions': false, 'app-classes': true } })
    expect(await db.invoice.count({ where: scope })).toBe(0)
    expect(await db.payment.count({ where: scope })).toBe(0)
    expect(await db.tuitionLedger.count({ where: scope })).toBe(0)
  })

  it('rejects cross-origin, missing-origin and inherited object names without writing app state or audit', async () => {
    expect((await change('app-tuitions', 'activate', { origin: null })).status).toBe(403)
    expect((await change('app-tuitions', 'activate', { origin: 'https://untrusted.example' })).status).toBe(403)
    for (const appId of ['constructor', '__proto__', 'unknown-app']) expect((await change(appId)).status).toBe(404)
    expect(await db.appActivation.count({ where: scope })).toBe(0)
    expect(await auditCount()).toBe(0)
  })

  it('uses current permissions even for an already active app and prevents selecting another tenant', async () => {
    expect((await change('app-tuitions', 'activate', { organizationId: foreign.state.organizationId })).status).toBe(403)
    expect(await db.appActivation.count({ where: { organizationId: foreign.state.organizationId } })).toBe(0)
    expect((await change()).status).toBe(200)
    await role([])
    expect((await change()).status).toBe(403)
    expect((await change('app-tuitions', 'deactivate')).status).toBe(403)
    expect(await db.appActivation.count({ where: { ...scope, deactivatedAt: null } })).toBe(1)
    expect(await auditCount()).toBe(1)
  })

  it('rejects a stale studio or actor before changing the resolved request tenant', async () => {
    for (const options of [{ expectedOrganizationId: foreign.state.organizationId }, { expectedViewerUserId: f.outsiderId }]) {
      const response = await change('app-tuitions', 'activate', options)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code: 'STUDIO_CONTEXT_CHANGED' })
    }
    const unbound = headers()
    unbound.delete(STUDIO_SCOPE_HEADERS.organization)
    unbound.delete(STUDIO_SCOPE_HEADERS.viewer)
    const request = new NextRequest('http://localhost:4000/api/apps/app-tuitions?action=activate', { method: 'PATCH', headers: unbound })
    expect((await context.run(unbound, () => PATCH(request, { params: Promise.resolve({ appId: 'app-tuitions' }) }))).status).toBe(409)
    expect(await db.appActivation.count({ where: allScopes })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: allScopes })).toBe(0)
  })

  it('retains plan and unavailable-app restrictions while allowing a downgraded studio to deactivate', async () => {
    const rejected = await change('app-marketing-automations')
    expect(rejected.status).toBe(402)
    expect(await rejected.json()).toMatchObject({ requiredPlan: 'PRO', currentPlan: 'FREE' })
    expect((await change('app-belt-tracking')).status).toBe(400)
    expect(await auditCount()).toBe(0)
    await db.appActivation.create({ data: { ...scope, appId: 'app-marketing-automations', activatedBy: f.userId } })
    expect((await change('app-marketing-automations', 'deactivate')).status).toBe(200)
    expect(await db.appActivation.count({ where: { ...scope, deactivatedAt: null } })).toBe(0)
    expect(await auditCount()).toBe(1)
  })

  it('honors verified platform authority and denies the same session once the root grant is revoked', async () => {
    await db.user.update({ where: { id: f.userId }, data: { isSuperAdmin: true } })
    try {
      expect((await change('app-tuitions', 'activate', { organizationId: foreign.state.organizationId })).status).toBe(200)
    } finally {
      await db.user.update({ where: { id: f.userId }, data: { isSuperAdmin: false } })
    }
    expect((await change('app-tuitions', 'deactivate', { organizationId: foreign.state.organizationId })).status).toBe(403)
    expect(await db.appActivation.count({ where: { organizationId: foreign.state.organizationId, deactivatedAt: null } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: foreign.state.organizationId, actorId: f.userId, entity: 'AppActivation' } })).toBe(1)
  })

  it('rolls back activation when the native audit insert fails', async () => {
    const owner = new PrismaClient()
    const name = `fixture_app_audit_${randomUUID().replaceAll('-', '')}`
    if (!/^customer_fixture_[a-f0-9]{32}$/.test(f.organizationId)) throw new Error('Invalid fixture organization')
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.organizationId}' AND NEW.entity='AppActivation' THEN RAISE EXCEPTION 'isolated application audit failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${name}()`)
      expect((await change()).status).toBe(500)
      expect(await db.appActivation.count({ where: scope })).toBe(0)
      expect(await auditCount()).toBe(0)
    } finally {
      try {
        await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON audit_logs_business`)
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`)
      } finally { await owner.$disconnect() }
    }
  })

  it('rechecks a revoked role after waiting for a concurrent organization change', async () => {
    const owner = new PrismaClient()
    let release!: () => void
    let ready!: (pid: number) => void
    const releaseGate = new Promise<void>(resolve => { release = resolve })
    const readyGate = new Promise<number>(resolve => { ready = resolve })
    let requestWork: Promise<Response> | undefined
    const blocker = owner.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`
      await tx.$queryRaw`SELECT id FROM organizations WHERE id=${f.organizationId} FOR UPDATE`
      await tx.organization.update({ where: { id: f.organizationId }, data: { settings: settings([]) } })
      ready(rows[0]!.pid)
      await releaseGate
    })
    try {
      const pid = await Promise.race([readyGate, blocker.then(() => { throw new Error('Blocker ended before becoming ready') })])
      requestWork = change()
      const deadline = Date.now() + 3000
      let waiting = false
      while (!waiting && Date.now() < deadline) {
        const rows = await owner.$queryRaw<{ waiting: boolean }[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND ${pid}::int=ANY(pg_blocking_pids(pid))) AS waiting`
        waiting = rows[0]?.waiting === true
        if (!waiting) await new Promise(resolve => setTimeout(resolve, 10))
      }
      expect(waiting, 'actual API transaction waits for the organization lock').toBe(true)
      release()
      await blocker
      expect((await requestWork).status).toBe(403)
      expect(await db.appActivation.count({ where: scope })).toBe(0)
      expect(await auditCount()).toBe(0)
    } finally {
      release()
      await Promise.allSettled([blocker, ...(requestWork ? [requestWork] : [])])
      await owner.$disconnect()
    }
  })
})
