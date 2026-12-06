/** Next headers are a declared framework fixture; signed sessions, PostgreSQL, RLS and catalog mutations are real. */
import { randomUUID, createHmac } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, prisma, platformPrisma } from '@stuvin/db'

const { requestContext } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { requestContext: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => requestContext.getStore() ?? new Headers() }))
import { POST as create } from '../app/api/offerings/route'
import { PUT as update, DELETE as archive } from '../app/api/offerings/[offeringId]/route'
import { POST as replacePrice } from '../app/api/offerings/[offeringId]/prices/route'
import { POST as duplicate } from '../app/api/offerings/[offeringId]/duplicate/route'
import { POST as activate } from '../app/api/offerings/[offeringId]/activate/route'
import { STUDIO_SCOPE_HEADERS } from '../lib/studio-scope-contract'

const database = 'stuvin_web_gate_bank_application_upgrade_20261026_10'
const ownership = 'STUVIN isolated bank application upgrade 2026-10-26; cloned only from owned plan_command_bootstrap_20261026_07'
const selected = process.env.TEST_USE_APP_ROLE === 'true' && (() => { try { return new URL(process.env.DATABASE_URL ?? '').pathname === '/' + database } catch { return false } })()
const prefix = 'catalog_api_' + randomUUID().replaceAll('-', ''), orgs: string[] = [], users: string[] = []
let owner: PrismaClient, sequence = 0, allowed = false
const pending = new Set<Promise<unknown>>()
const track = async <T>(promise: Promise<T>) => { pending.add(promise); try { return await promise } finally { pending.delete(promise) } }
describe.skipIf(!selected)('STUVIN catalog API current authority and atomic price boundaries', () => {
  beforeAll(async () => {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (!urls.every((url, i) => url.username === ['stuvin', 'stuvin_app', 'stuvin_platform_admin'][i] && url.port === '5434' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname === '/' + database)) throw new Error('STUVIN catalog API needs exact owned clone and3roles')
    owner = new PrismaClient({ datasourceUrl: urls[0]!.toString() })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }]); allowed = true
  })
  afterAll(async () => {
    while (pending.size) await Promise.allSettled([...pending])
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: orgs } }
      await tx.auditLogBusiness.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.usageCounter.deleteMany({ where }); await tx.membership.deleteMany({ where }); await tx.session.deleteMany({ where: { userId: { in: users } } }); await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }, { timeout: 20000 }) } finally { await Promise.allSettled([owner?.$disconnect(), prisma.$disconnect(), platformPrisma.$disconnect()]) }
  })
  async function fixture() {
    const org = prefix + '_' + sequence++, user = org + '_actor', sessionId = user + '_session', token = randomUUID(); orgs.push(org); users.push(user)
    await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN catalog API fixture', planTier: 'SCALE' } })
      await tx.user.create({ data: { id: user, email: user + '@example.invalid', name: 'STUVIN catalog API operator', emailVerified: true } })
      await tx.membership.create({ data: { organizationId: org, userId: user, role: 'ADMIN' } })
      await tx.session.create({ data: { id: sessionId, userId: user, token, expiresAt: new Date(Date.now() + 3600000) } })
    })
    const cookie = `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64'))}`
    function req(method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
      return new NextRequest('http://localhost' + path, { method, headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', 'x-org-id': org, 'x-org-slug': org, cookie, [STUDIO_SCOPE_HEADERS.organization]: org, [STUDIO_SCOPE_HEADERS.viewer]: user, ...headers }, body: JSON.stringify(body) })
    }
    return { org, user, sessionId, req }
  }
  const body = { name: 'STUVIN API exact pack', type: 'CREDIT_PACK', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23, price: '999999999999999.99', currency: 'USD' }
  const invoke = <T>(req: NextRequest, run: () => Promise<T>) => requestContext.run(req.headers, run)
  it('rejects missing authentication, cross-origin and a stale workspace/viewer before writing', () => track((async () => {
    const f = await fixture()
    for (const [headers, status] of [[{ cookie: '' }, 401], [{ origin: 'https://other.example' }, 403], [{ [STUDIO_SCOPE_HEADERS.organization]: 'other' }, 409], [{ [STUDIO_SCOPE_HEADERS.viewer]: 'other' }, 409]] as const) {
      const req = f.req('POST', '/api/offerings', body, headers); expect((await invoke(req, () => create(req))).status).toBe(status)
    }
    expect(await platformPrisma.offering.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('creates and updates exact money/configuration in the actual route and rejects stale versions atomically', () => track((async () => {
    const f = await fixture(), req = f.req('POST', '/api/offerings', body), response = await invoke(req, () => create(req))
    expect(response.status).toBe(201); const row = (await response.json()).data
    expect(row).toMatchObject({ organizationId: f.org, status: 'ACTIVE', creditsPerPeriod: 37, intervalCount: 23 }); expect(row.prices[0].amount).toBe('999999999999999.99')
    const params = { params: Promise.resolve({ offeringId: row.id }) }
    const bad = f.req('PUT', '/api/offerings/' + row.id, { expectedVersion: 1, name: 'STUVIN invalid', price: '0.001', currency: 'USD' })
    expect((await invoke(bad, () => update(bad, params))).status).toBe(400)
    const good = f.req('PUT', '/api/offerings/' + row.id, { expectedVersion: 1, name: 'STUVIN changed', price: '123.456', currency: 'BHD' })
    expect((await invoke(good, () => update(good, params))).status).toBe(200)
    expect((await invoke(good, () => update(f.req('PUT', '/api/offerings/' + row.id, { expectedVersion: 1, name: 'STUVIN stale', price: '1' }), params))).status).toBe(409)
    expect((await platformPrisma.offering.findUniqueOrThrow({ where: { id: row.id } })).name).toBe('STUVIN changed')
    expect(await platformPrisma.offeringPrice.count({ where: { organizationId: f.org, offeringId: row.id } })).toBe(2)
  })()))
  it('uses the same current authority for the standalone price and duplicate routes', () => track((async () => {
    const f = await fixture(), req = f.req('POST', '/api/offerings', body), response = await invoke(req, () => create(req)), row = (await response.json()).data
    const params = { params: Promise.resolve({ offeringId: row.id }) }, price = f.req('POST', `/api/offerings/${row.id}/prices`, { expectedVersion: 1, amount: '123.456', currency: 'BHD' })
    const result = await invoke(price, () => replacePrice(price, params)); expect(result.status).toBe(201); expect((await result.json()).data.amount).toBe('123.456')
    const copy = f.req('POST', `/api/offerings/${row.id}/duplicate`, { expectedVersion: 2 }), copied = await invoke(copy, () => duplicate(copy, params))
    expect(copied.status).toBe(201); const copyData = (await copied.json()).data; expect(copyData.status).toBe('DRAFT'); expect(copyData.prices[0].amount).toBe('123.456')
    const copyParams = { params: Promise.resolve({ offeringId: copyData.id }) }
    const publish = f.req('POST', `/api/offerings/${copyData.id}/activate`, { expectedVersion: 1 })
    const published = await invoke(publish, () => activate(publish, copyParams)); expect(published.status).toBe(200); expect((await published.json()).data.status).toBe('ACTIVE')
    const remove = f.req('DELETE', `/api/offerings/${copyData.id}`, { expectedVersion: 2 })
    expect((await invoke(remove, () => archive(remove, copyParams))).status).toBe(200)
    expect((await platformPrisma.offering.findUniqueOrThrow({ where: { id: copyData.id } })).status).toBe('ARCHIVED')
    await owner.session.update({ where: { id: f.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    const expired = f.req('POST', `/api/offerings/${row.id}/prices`, { expectedVersion: 2, amount: '1' }); expect((await invoke(expired, () => replacePrice(expired, params))).status).toBe(401)
  })()))
})
