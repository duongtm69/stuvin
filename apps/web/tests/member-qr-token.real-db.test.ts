/** Real Better Auth, loopback HTTP, app-role tenant transactions and token signature. No scan/consumer proof. */
import assert from 'node:assert/strict'
import { createHmac, randomUUID, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { openSync, closeSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, prisma, platformPrisma } from '@stuvin/db'
import { verifyMemberCheckInQrToken } from '@stuvin/crypto'
import { createApiClient } from '@stuvin/api-client'
import { hashPassword, passwordResetTokenDigest, resetPasswordWithToken } from '@stuvin/auth'
import { drainedTest } from '../../../packages/portal/tests/helpers/drained-test'
const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { context: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => context.getStore() ?? new Headers() }))
import { GET, POST } from '../app/api/customer/qr/token/route'
import { GET as nativeSession } from '../app/api/mobile/session/route'

function deferred() { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes }); return { promise, resolve } }
const secret = 'STUVIN-owned-member-QR-fixture-' + randomUUID()
describe('Member QR issuance through HTTP and owned PostgreSQL', () => {
  const { it, track, drain } = drainedTest(), prefix = 'member_qr_' + randomUUID().replaceAll('-', '')
  const orgs: string[] = [], users: string[] = [], verifications: string[] = []
  let owner: PrismaClient, server: Server, origin = '', allowed = false, sequence = 0
  let liveQrFixture: Awaited<ReturnType<typeof fixture>> | null = null
  const controlKey = randomUUID()
  beforeAll(() => track((async () => {
    const database = 'stuvin_web_gate_appointment_catalog_20261102_21'
    const ownership = 'STUVIN isolated appointment catalog 2026-11-02; clone21 from owned network_c1_20261028_19; schema135'
    assert.equal(process.env.TEST_USE_APP_ROLE, 'true')
    for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
      const url = new URL(process.env[key]!); assert.equal(url.username, role); assert.equal(url.port, '5434'); assert.equal(url.pathname, '/' + database); assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
    }
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }])
    expect(await prisma.$queryRaw`SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`).toEqual([{ current_user: 'stuvin_app', rolsuper: false, rolbypassrls: false }]); allowed = true
    vi.stubEnv('QR_SIGNING_SECRET', secret)
    server = createServer(async (incoming, outgoing) => {
      const headers = new Headers()
      for (const [name, value] of Object.entries(incoming.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      try {
        await context.run(headers, async () => {
          const request = new NextRequest(origin + incoming.url, { method: incoming.method ?? 'GET', headers })
          const path = new URL(request.url).pathname
          let result: Response
          if (path === '/api/mobile/session') result = await nativeSession(request)
          else if (path === '/api/customer/qr/token') result = await (request.method === 'POST' ? POST(request) : GET(request))
          else if (path === '/_fixture/member-qr-revoke' && request.method === 'POST' && liveQrFixture && request.headers.get('x-stuvin-fixture-control') === controlKey) {
            // Fixture state control only; revocation and all subsequent issuer reads use real PostgreSQL.
            const f = liveQrFixture
            expect(await owner.customerPortalAccess.updateMany({ where: { organizationId: f.org, userId: f.user, customerProfileId: f.profile.id }, data: { status: 'REVOKED' } })).toEqual({ count: 1 })
            result = Response.json({ revoked: true })
          } else result = Response.json({ error: 'Not found' }, { status: 404 })
          const cookies = result.headers.getSetCookie(); if (cookies.length) outgoing.setHeader('set-cookie', cookies)
          outgoing.writeHead(result.status, Object.fromEntries([...result.headers].filter(([key]) => key.toLowerCase() !== 'set-cookie'))); outgoing.end(Buffer.from(await result.arrayBuffer()))
        })
      } catch { outgoing.writeHead(500); outgoing.end('{}') }
    })
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    const address = server.address(); assert.ok(address && typeof address !== 'string'); origin = 'http://127.0.0.1:' + address.port
  })()))
  afterAll(async () => {
    await drain()
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    try {
      if (allowed) await owner.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL session_replication_role=replica`
        const tables = await tx.$queryRaw<Array<{ name: string }>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
        for (const { name } of tables) { assert.match(name, /^[a-z0-9_]+$/); await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, orgs) }
        await tx.verification.deleteMany({ where: { id: { in: verifications } } })
        await tx.account.deleteMany({ where: { userId: { in: users } } })
        await tx.session.deleteMany({ where: { userId: { in: users } } }); await tx.user.deleteMany({ where: { id: { in: users } } }); await tx.organization.deleteMany({ where: { id: { in: orgs } } })
      }, { timeout: 20000 })
    } finally {
      vi.unstubAllEnvs(); await Promise.all([owner?.$disconnect(), prisma.$disconnect(), platformPrisma.$disconnect()])
    }
  })
  async function fixture() {
    const org = prefix + '_' + sequence++, user = org + '_viewer', sessionId = user + '_session', rawToken = randomUUID()
    orgs.push(org); users.push(user)
    const profile = await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org.replaceAll('_', '-'), name: 'STUVIN QR Studio' } })
      await tx.user.create({ data: { id: user, name: 'STUVIN QR Viewer', email: user + '@example.invalid' } })
      await tx.session.create({ data: { id: sessionId, userId: user, token: rawToken, expiresAt: new Date(Date.now() + 3600000) } })
      const row = await tx.customerProfile.create({ data: { organizationId: org, userId: user, fullName: 'STUVIN Actual QR Member' } })
      await tx.customerPortalAccess.create({ data: { organizationId: org, userId: user, customerProfileId: row.id, accessRole: 'SELF' } })
      await tx.featureFlag.createMany({ data: ['feature_customer_portal_enabled', 'feature_mobile_qr_attendance_enabled'].map(key => ({ organizationId: org, key, enabled: true })) })
      return row
    })
    const signedCookie = (value: string) => `${value}.${encodeURIComponent(createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(value).digest('base64'))}`
    // A real signed non-remembered session prevents Better Auth auto-renewal from masking the expiry case.
    const cookie = `better-auth.session_token=${signedCookie(rawToken)}; better-auth.dont_remember=${signedCookie('true')}`
    const client = createApiClient({ baseUrl: origin, getHeaders: () => ({ Cookie: cookie, Origin: 'stuvin://', 'x-tenant-id': org, 'X-STUVIN-EXPECTED-SESSION-ID': 'stale-header' }) })
    const expectedScope = { organizationId: org, viewerUserId: user, viewerSessionId: sessionId }
    const request = (method = 'GET', headers: Record<string, string> = {}, query = '') => fetch(origin + '/api/customer/qr/token' + query, {
      method, headers: { cookie, origin: 'stuvin://', 'x-tenant-id': org, ...headers }, signal: AbortSignal.timeout(5000),
    })
    return { org, user, sessionId, profile, client, expectedScope, request, cookie }
  }
  it('issues only the current self profile with a real signature, exact scope and private headers', async () => {
    const f = await fixture(), result = await f.client.portal.getSignedQrToken({ expectedScope: f.expectedScope })
    expect(result).toMatchObject({ success: true, ...f.expectedScope, customerProfileId: f.profile.id, customerName: f.profile.fullName, organizationName: 'STUVIN QR Studio', ttlSeconds: 90 })
    const verified = verifyMemberCheckInQrToken(result.token, version => version === 'v1' ? secret : null, { expectedOrganizationId: f.org })
    expect(verified).toMatchObject({ customerId: f.profile.id, studentId: f.profile.id, purpose: 'MEMBER_CHECK_IN' })
    expect(verified.expiresAt - verified.issuedAt).toBe(90000)
    const response = await f.request(); expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('no-store, private')
    expect(await owner.attendanceRecord.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rejects conflicting/missing studio, repeated selection and stale account/session headers', async () => {
    const f = await fixture()
    for (const [headers, query, status] of [
      [{ 'x-tenant-id': '' }, '', 400], [{ 'x-org-id': 'foreign-org' }, '', 409],
      [{}, '?organizationId=' + f.org + '&organizationId=foreign-org', 400],
      [{ 'x-stuvin-expected-user-id': 'foreign-user' }, '', 409], [{ 'x-stuvin-expected-session-id': 'old-session' }, '', 409],
    ] as Array<[Record<string, string>, string, number]>) {
      const response = await f.request('GET', headers, query); expect(response.status).toBe(status); expect(await response.json()).not.toHaveProperty('token')
    }
    expect((await f.request('POST', { origin: 'https://foreign.example.invalid' })).status).toBe(403)
  })
  it('never selects another studio or links a profile by an email coincidence', async () => {
    const f = await fixture(), foreign = prefix + '_foreign_' + sequence++; orgs.push(foreign)
    await owner.organization.create({ data: { id: foreign, slug: foreign.replaceAll('_', '-'), name: 'STUVIN Foreign QR Studio' } })
    await owner.customerProfile.create({ data: { organizationId: foreign, fullName: 'STUVIN Same Email', email: f.user + '@example.invalid' } })
    const response = await f.request('GET', { 'x-tenant-id': foreign }); expect(response.status).toBe(403); expect(await response.json()).not.toHaveProperty('token')
  })
  it('rechecks grant, profile archive, feature and disabled identity before signing', async () => {
    const f = await fixture()
    await owner.customerPortalAccess.updateMany({ where: { organizationId: f.org }, data: { status: 'REVOKED' } }); expect((await f.request()).status).toBe(403)
    await owner.customerPortalAccess.updateMany({ where: { organizationId: f.org }, data: { status: 'ACTIVE' } })
    await owner.customerProfile.update({ where: { id: f.profile.id }, data: { archivedAt: new Date() } }); expect((await f.request()).status).toBe(403)
    await owner.customerProfile.update({ where: { id: f.profile.id }, data: { archivedAt: null } })
    await owner.featureFlag.updateMany({ where: { organizationId: f.org, key: 'feature_mobile_qr_attendance_enabled' }, data: { enabled: false } }); expect((await f.request()).status).toBe(403)
    await owner.featureFlag.updateMany({ where: { organizationId: f.org }, data: { enabled: true } })
    await owner.user.update({ where: { id: f.user }, data: { disabledAt: new Date() } }); expect([401, 403]).toContain((await f.request()).status)
  })
  it('rejects an expired session after waiting for a grant lock', async () => {
    const f = await fixture(), entered = deferred(), release = deferred()
    await owner.session.update({ where: { id: f.sessionId }, data: { expiresAt: new Date(Date.now() + 1500) } })
    const blocker = track(owner.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${f.org} FOR UPDATE`; entered.resolve(); await release.promise
    }))
    let pending: Promise<Response> | undefined
    try {
      await Promise.race([entered.promise, blocker.then(() => { throw new Error('Grant fixture ended before holding its lock') })]); pending = track(f.request())
      const deadline = Date.now() + 1000
      while (true) {
        const waiting = await owner.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND query LIKE '%customer_portal_accesses%'`
        if (waiting[0]!.count) break
        assert.ok(Date.now() < deadline, 'Actual QR issuer must wait on the held grant'); await new Promise(resolve => setTimeout(resolve, 10))
      }
      await new Promise(resolve => setTimeout(resolve, 1600)); release.resolve(); await blocker
      const response = await pending; expect(response.status).toBe(401); expect(await response.json()).not.toHaveProperty('token')
    } finally { release.resolve(); await Promise.allSettled([blocker, pending]) }
  })
  it('has no fallback signing secret in any environment', async () => {
    const f = await fixture(); vi.stubEnv('QR_SIGNING_SECRET', '')
    try { const response = await f.request(); expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: 'QR_SIGNING_SECRET_UNAVAILABLE' }) }
    finally { vi.stubEnv('QR_SIGNING_SECRET', secret) }
  })
  it('serializes an actual password reset before QR issuance without a user/session deadlock', async () => {
    const f = await fixture(), held = deferred(), release = deferred()
    const email = f.user + '@example.invalid', resetToken = 'rst_' + randomBytes(24).toString('hex')
    await owner.account.create({ data: { userId: f.user, accountId: f.user, providerId: 'credential', password: await hashPassword('STUVIN-Old-fixture-pass') } })
    const pointer = await owner.verification.create({ data: { identifier: 'reset_pwd_' + email, value: passwordResetTokenDigest(f.user, email, resetToken), expiresAt: new Date(Date.now() + 60000) } })
    verifications.push(pointer.id)
    let paused = false
    // Scheduling adapter only: run the actual query and hold the real user lock after its read.
    const controlled = prisma.$extends({ query: { user: { findUnique: async ({ args, query }) => {
      const row = await query(args)
      if (!paused && args.where.id === f.user) { paused = true; held.resolve(); await release.promise }
      return row
    } } } })
    const reset = track(resetPasswordWithToken({ email, token: resetToken, newPassword: 'STUVIN-New-fixture-pass' }, controlled as unknown as PrismaClient))
    let pending: Promise<Response> | undefined
    try {
      await Promise.race([held.promise, reset.then(() => { throw new Error('Actual reset completed before the scheduling gate') })]); pending = track(f.request())
      const deadline = Date.now() + 1000
      while (true) {
        const waiting = await owner.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND query LIKE '%FROM users%FOR SHARE%'`
        if (waiting[0]!.count) break
        assert.ok(Date.now() < deadline, 'QR must wait for the actual reset user lock'); await new Promise(resolve => setTimeout(resolve, 10))
      }
      release.resolve()
      expect(await reset).toEqual({ revokedSessions: 1 })
      const response = await pending; expect(response.status).toBe(401); expect(await response.json()).not.toHaveProperty('token')
      expect(await owner.session.count({ where: { userId: f.user } })).toBe(0)
    } finally { release.resolve(); await Promise.allSettled([reset, pending]) }
  })
  it('runs the actual Native QR screen and encoder against live HTTP with real grant revocation', async () => {
    const f = await fixture(); liveQrFixture = f
    const logPath = new URL(`../../../scratch/tuition-finance-20261020/member-qr-mobile-live-${f.org}-20261102.log`, import.meta.url)
    const artifactPath = new URL(`../../../scratch/tuition-finance-20261020/member-qr-mobile-live-${f.org}-20261102.json`, import.meta.url)
    const log = openSync(logPath, 'wx', 0o600)
    try {
      const vitest = join(dirname(createRequire(new URL('../../mobile/package.json', import.meta.url)).resolve('vitest/package.json')), 'vitest.mjs')
      const env: NodeJS.ProcessEnv = { ...process.env, EXPO_PUBLIC_API_URL: origin, EXPO_PUBLIC_AUTH_DOMAIN: new URL(origin).host,
        STUVIN_NATIVE_QR_FIXTURE: JSON.stringify({ base: origin, organizationId: f.org, viewerUserId: f.user, viewerSessionId: f.sessionId, customerProfileId: f.profile.id, cookie: f.cookie, controlKey, artifactPath: artifactPath.pathname }) }
      for (const key of Object.keys(env)) if (/^(DATABASE_URL|APP_DATABASE_URL|PLATFORM_DATABASE_URL|QR_SIGNING_SECRET|ATTENDANCE_QR_SECRET|BETTER_AUTH_SECRET|PLATFORM_ADMIN_ENCRYPTION_KEY|STUVIN_NATIVE_PURCHASE_FIXTURE)$/.test(key)) delete env[key]
      const child = spawn(process.execPath, [vitest, 'run', 'tests/member-qr-live-http.test.ts'], { cwd: new URL('../../mobile/', import.meta.url), env, stdio: ['ignore', log, log] })
      const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('exit', resolve) })
      expect(code, readFileSync(logPath, 'utf8')).toBe(0)
      const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as { token: string; uri: string; organizationId: string; customerProfileId: string }
      expect(artifact).toMatchObject({ organizationId: f.org, customerProfileId: f.profile.id })
      expect(verifyMemberCheckInQrToken(artifact.token, version => version === 'v1' ? secret : null, { expectedOrganizationId: f.org }).customerId).toBe(f.profile.id)
      expect(await owner.customerPortalAccess.findFirst({ where: { organizationId: f.org, userId: f.user }, select: { status: true } })).toEqual({ status: 'REVOKED' })
      console.log(JSON.stringify({ nativeLiveQrHttp: true, childExitCode: 0, actualGrantRevocation: true, sourceDatabaseConnected: false, businessApiMocked: false, nativeHostsAdapted: true, deviceCertified: false, logPath: logPath.pathname, artifactPath: artifactPath.pathname }))
    } finally { closeSync(log); liveQrFixture = null }
  }, 30_000)
})
