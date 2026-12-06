/** Only Next headers are a framework fixture; signed sessions, customer access, checkout and Finance use PostgreSQL. */
import { randomUUID, createHmac } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, prisma, platformPrisma, type Prisma } from '@stuvin/db'
import { requirePermission } from '@stuvin/auth'
import { InvoiceCollectionService } from '@stuvin/finance'
const { requestContext } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { requestContext: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => requestContext.getStore() ?? new Headers() }))
import { POST, GET } from '../app/api/customer/package-purchases/route'
import { POST as compatibilityBuy } from '../app/api/customer/memberships/buy/route'
import { GET as catalog } from '../app/api/customer/memberships/route'
import { GET as studios } from '../app/api/customer/studios/route'
import { STUDIO_SCOPE_HEADERS } from '../lib/studio-scope-contract'

const database = 'stuvin_web_gate_bank_application_upgrade_20261026_10'
const ownership = 'STUVIN isolated bank application upgrade 2026-10-26; cloned only from owned plan_command_bootstrap_20261026_07'
const prefix = 'customer_pack_' + randomUUID().replaceAll('-', ''), orgs: string[] = [], users: string[] = []
let owner: PrismaClient, sequence = 0, allowed = false
const pending = new Set<Promise<unknown>>()
async function track<T>(promise: Promise<T>) { pending.add(promise); try { return await promise } finally { pending.delete(promise) } }
const invoke = <T>(req: NextRequest, run: () => Promise<T>) => requestContext.run(req.headers, run)
describe('STUVIN normal customer Credit Pack purchase and durable recovery', () => {
  beforeAll(async () => {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (process.env.TEST_USE_APP_ROLE !== 'true' || !urls.every((url, i) => url.username === ['stuvin', 'stuvin_app', 'stuvin_platform_admin'][i] && url.port === '5434' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname === '/' + database)) throw new Error('STUVIN customer purchase requires the exact owned clone and3roles')
    owner = new PrismaClient({ datasourceUrl: urls[0]!.toString() })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }]); allowed = true
  })
  afterAll(async () => {
    while (pending.size) await Promise.allSettled([...pending])
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: orgs } }
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where }); await tx.creditLedgerEntry.deleteMany({ where }); await tx.entitlement.deleteMany({ where })
      await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.onlineCheckoutSession.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.featureFlag.deleteMany({ where }); await tx.paymentProviderAccount.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.customerPortalAccess.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.session.deleteMany({ where: { userId: { in: users } } }); await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }, { timeout: 20000 }) } finally { await Promise.allSettled([owner?.$disconnect(), prisma.$disconnect(), platformPrisma.$disconnect()]) }
  })
  async function fixture(amount = '999999999999999.99', currency = 'USD') {
    const org = prefix + '_' + sequence++, user = org + '_buyer', admin = org + '_admin', sessionId = user + '_session', token = randomUUID()
    orgs.push(org); users.push(user, admin)
    const row = await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN customer purchase fixture', planTier: 'SCALE' } })
      await tx.user.createMany({ data: [user, admin].map(id => ({ id, email: id + '@example.invalid', name: 'STUVIN purchase user', emailVerified: true })) })
      await tx.membership.create({ data: { organizationId: org, userId: admin, role: 'ADMIN' } })
      await tx.session.create({ data: { id: sessionId, userId: user, token, expiresAt: new Date(Date.now() + 3600000) } })
      const customer = await tx.customerProfile.create({ data: { organizationId: org, userId: user, fullName: 'STUVIN buyer' } })
      await tx.customerPortalAccess.create({ data: { organizationId: org, userId: user, customerProfileId: customer.id, accessRole: 'SELF' } })
      const offering = await tx.offering.create({ data: { organizationId: org, name: 'STUVIN exact customer pack', type: 'CREDIT_PACK', status: 'ACTIVE', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23 } })
      const price = await tx.offeringPrice.create({ data: { organizationId: org, offeringId: offering.id, amount, currency, effectiveFrom: new Date(Date.now() - 1000) } })
      return { customer, offering, price }
    })
    const cookie = `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64'))}`
    const input = { organizationId: org, customerProfileId: row.customer.id, offeringId: row.offering.id, offeringPriceId: row.price.id, expectedOfferingVersion: row.offering.version, idempotencyKey: randomUUID() }
    function req(method: string, body: unknown = input, extra: Record<string, string> = {}, path = '/api/customer/package-purchases') {
      return new NextRequest('http://localhost:4000' + path, { method, headers: { host: 'localhost:4000', origin: 'http://localhost:4000', 'content-type': 'application/json', cookie, [STUDIO_SCOPE_HEADERS.organization]: org, [STUDIO_SCOPE_HEADERS.viewer]: user, ...extra }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) })
    }
    async function buy(body: unknown = input, extra: Record<string, string> = {}) { const request = req('POST', body, extra); return invoke(request, () => POST(request)) }
    async function lookup(extra: Record<string, string> = {}) { const request = req('GET', null, extra, '/api/customer/package-purchases?' + new URLSearchParams({ organizationId: org, idempotencyKey: input.idempotencyKey })); return invoke(request, () => GET(request)) }
    return { ...row, org, user, admin, sessionId, input, req, buy, lookup }
  }
  it('rejects unauthenticated, cross-origin and changed viewer/studio requests before creating obligations', () => track((async () => {
    const f = await fixture()
    for (const [extra, status] of [[{ cookie: '' }, 401], [{ origin: 'https://other.example' }, 403], [{ [STUDIO_SCOPE_HEADERS.viewer]: 'other' }, 409], [{ [STUDIO_SCOPE_HEADERS.organization]: 'other' }, 409]] as const) expect((await f.buy(f.input, extra)).status).toBe(status)
    expect((await f.buy({ ...f.input, amount: '0', completed: true })).status).toBe(400)
    const malformed = new NextRequest('http://localhost:4000/api/customer/package-purchases', { method: 'POST', headers: f.req('POST').headers, body: '{' })
    expect((await invoke(malformed, () => POST(malformed))).status).toBe(400)
    expect(await platformPrisma.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('creates one exact-price one-off purchase with no staff membership, recovers a lost response and replays after catalog changes', () => track((async () => {
    const f = await fixture()
    const requests = await Promise.all(Array.from({ length: 4 }, () => f.buy()))
    expect(requests.map(response => response.status)).toEqual([201, 201, 201, 201])
    const receipts = await Promise.all(requests.map(response => response.json()))
    expect(new Set(receipts.map(receipt => receipt.checkoutSessionId)).size).toBe(1)
    expect(receipts[0]).toMatchObject({ totalAmount: '999999999999999.9900', outstandingAmount: '999999999999999.9900', currency: 'USD', status: 'PENDING', entitlementStatus: 'PENDING', remainingCredits: 0, qrUrl: null, bankInfo: null })
    expect(await platformPrisma.memberSubscription.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await platformPrisma.invoice.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await platformPrisma.entitlement.count({ where: { organizationId: f.org } })).toBe(1)
    await owner.offering.update({ where: { id: f.offering.id }, data: { version: { increment: 1 }, creditsPerPeriod: 99 } })
    const recovered = await (await f.lookup()).json()
    expect(recovered).toMatchObject({ found: true, data: { checkoutSessionId: receipts[0].checkoutSessionId, initialCredits: 37 } })
    expect((await (await f.buy()).json()).checkoutSessionId).toBe(receipts[0].checkoutSessionId)
    await owner.offering.update({ where: { id: f.offering.id }, data: { status: 'ARCHIVED' } })
    const legacyRetry = f.req('POST', f.input, {}, '/api/customer/memberships/buy')
    const legacyResponse = await invoke(legacyRetry, () => compatibilityBuy(legacyRetry)); expect(legacyResponse.status).toBe(201); expect((await legacyResponse.json()).checkoutSessionId).toBe(receipts[0].checkoutSessionId)
    await owner.offering.update({ where: { id: f.offering.id }, data: { status: 'ACTIVE' } })
    const changed = await f.buy({ ...f.input, offeringPriceId: 'another-price' }); expect(changed.status).toBe(409)
    const request = f.req('GET', null, {}, '/api/customer/memberships?organizationId=' + f.org), result = await invoke(request, () => catalog(request)), data = await result.json()
    expect(result.status).toBe(200); expect(data.purchaseScope).toEqual({ organizationId: f.org, viewerUserId: f.user, customerProfileId: f.customer.id }); expect(data.catalog[0]).toMatchObject({ price: '999999999999999.9900', offeringPriceId: f.price.id })
  })()))
  it('returns only the verified outstanding VND amount in QR, then activates37credits for23days after full authorized cash collection', () => track((async () => {
    const f = await fixture('1000', 'VND')
    await owner.paymentProviderAccount.create({ data: { organizationId: f.org, provider: 'SEPAY', bankAccount: f.org, bankCode: 'MB' } })
    const response = await f.buy(), receipt = await response.json(); expect(response.status).toBe(201)
    expect(new URL(receipt.qrUrl).searchParams.get('amount')).toBe('1000')
    const collection = new InvoiceCollectionService(), authority = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    const partialQuote = await collection.quote(f.org, f.admin, receipt.invoiceId, authority)
    await collection.collect(f.org, f.admin, receipt.invoiceId, { amount: '400', currency: 'VND', paymentMethod: 'CASH', quoteHash: partialQuote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority)
    const partial = (await (await f.lookup()).json()).data
    expect(partial).toMatchObject({ outstandingAmount: '600.0000', entitlementStatus: 'PENDING', remainingCredits: 0 })
    expect(new URL(partial.qrUrl).searchParams.get('amount')).toBe('600')
    const quote = await collection.quote(f.org, f.admin, receipt.invoiceId, authority)
    await collection.collect(f.org, f.admin, receipt.invoiceId, { amount: '600', currency: 'VND', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority)
    const paid = (await (await f.lookup()).json()).data
    expect(paid).toMatchObject({ status: 'COMPLETED', entitlementStatus: 'ACTIVE', remainingCredits: 37, outstandingAmount: '0.0000', qrUrl: null })
    expect(new Date(paid.validUntil).getTime() - new Date(paid.validFrom).getTime()).toBe(23 * 86400000)
  })()))
  it('activates a free pack without fabricated payment and keeps the old Credit Pack buy endpoint on the same canonical path', () => track((async () => {
    const f = await fixture('0', 'VND'), request = f.req('POST', f.input, {}, '/api/customer/memberships/buy')
    const result = await invoke(request, () => compatibilityBuy(request)); expect(result.status).toBe(201)
    expect(await result.json()).toMatchObject({ status: 'COMPLETED', entitlementStatus: 'ACTIVE', remainingCredits: 37, qrUrl: null })
    expect(await platformPrisma.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await platformPrisma.memberSubscription.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('rejects stale catalog, future price, wrong product type and foreign profile without partial writes', () => track((async () => {
    const f = await fixture(), other = await fixture()
    expect((await f.buy({ ...f.input, customerProfileId: other.customer.id })).status).toBe(403)
    expect((await f.buy({ ...f.input, expectedOfferingVersion: 99 })).status).toBe(409)
    await owner.offeringPrice.update({ where: { id: f.price.id }, data: { effectiveFrom: new Date(Date.now() + 3600000) } })
    expect((await f.buy()).status).toBe(400)
    await owner.offering.update({ where: { id: f.offering.id }, data: { type: 'MEMBERSHIP' } })
    expect((await f.buy()).status).toBe(409)
    expect(await platformPrisma.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('rechecks revoked customer access and current signed session before returning a stored purchase', () => track((async () => {
    const f = await fixture(); expect((await f.buy()).status).toBe(201)
    await owner.customerPortalAccess.updateMany({ where: { organizationId: f.org }, data: { status: 'REVOKED' } })
    expect((await f.lookup()).status).toBe(403); expect((await f.buy()).status).toBe(403)
    await owner.session.update({ where: { id: f.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await f.lookup()).status).toBe(401)
    expect(await platformPrisma.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })()))
  it('respects an explicitly disabled customer portal while preserving read access to an existing receipt', () => track((async () => {
    const f = await fixture(); expect((await f.buy()).status).toBe(201)
    await owner.featureFlag.create({ data: { organizationId: f.org, key: 'feature_customer_portal_enabled', enabled: false } })
    expect((await f.buy({ ...f.input, idempotencyKey: randomUUID() })).status).toBe(403)
    expect((await f.lookup()).status).toBe(200)
    const historyRequest = f.req('GET', null, {}, '/api/customer/memberships?organizationId=' + f.org)
    const history = await invoke(historyRequest, () => catalog(historyRequest)); expect(history.status).toBe(200)
    expect(await history.json()).toMatchObject({ purchaseEnabled: false, catalog: [], purchaseScope: { organizationId: f.org, viewerUserId: f.user, customerProfileId: f.customer.id }, activeMemberships: [{ status: 'PENDING', remainingCredits: 0 }] })
    for (const [path, ids] of [['/api/customer/studios', []], ['/api/customer/studios?purpose=package-purchases', [f.org]]] as const) {
      const request = f.req('GET', null, {}, path)
      const response = await invoke(request, () => studios(request)); expect(response.status).toBe(200)
      expect((await response.json()).studios.map((studio: { id: string }) => studio.id)).toEqual(ids)
    }
    expect(await platformPrisma.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })()))
})
