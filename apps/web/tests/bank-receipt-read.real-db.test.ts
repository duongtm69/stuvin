/** Real PostgreSQL/RLS/RBAC. Only request session and tenant resolution are declared fixtures. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
const state = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: state.org }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => state.authenticated ? { user: { id: state.actor } } : null } },
}))
import { GET } from '../app/api/finance/bank-receipts/route'
import { GET as invoiceDetails } from '../app/api/finance/invoices/[id]/route'

describe('Finance bank receipt read HTTP authority', () => {
  const { it, track, drain } = drainedTest(), prefix = `bank_read_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = []
  let db: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await db.$transaction(async tx => {
      const where = { organizationId: { in: organizations } }
      await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }) } finally { await db?.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_admin`, outsider = `${org}_outsider`
    organizations.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN bank read fixture' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN bank reader fixture' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.paymentTransaction.create({ data: { organizationId: org, provider: 'SEPAY', externalTransactionId: org,
        amount: '900719925474099', currency: 'VND', outcome: 'UNMATCHED', receivedAt: new Date(),
        rawPayload: { accountNumber: '1234567890123456', gateway: 'MB', token: 'STUVIN_PRIVATE_FIXTURE', content: 'STUVIN private transfer memo' } } })
    })
    Object.assign(state, { org, actor, authenticated: true }); return { org, actor, outsider }
  }
  const get = (query = '') => GET(new NextRequest('http://localhost/api/finance/bank-receipts'+query))
  async function invoice(org: string, amount = '100000') {
    const id = `${org}_invoice`, paymentCode = 'STV'+randomUUID().replaceAll('-','').slice(0,10).toUpperCase().replaceAll('0','Z').replaceAll('1','Y')
    return db.invoice.create({ data: { id, organizationId: org, sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id,
      description: 'STUVIN bank invoice read fixture', paymentCode, amount, currency: 'VND' } })
  }
  const detail = (id: string) => invoiceDetails(new NextRequest(`http://localhost/api/finance/invoices/${id}`),{ params: Promise.resolve({ id }) })
  it('returns 401 without a session and prevents caching', async () => {
    await fixture(); state.authenticated = false
    const response = await get()
    expect(response.status).toBe(401); expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })
  it('uses persisted tenant permissions and denies a real nonmember', async () => {
    const f = await fixture(); state.actor = f.outsider
    const response = await get()
    expect(response.status).toBe(403); expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(JSON.stringify(await response.json())).not.toContain(f.org)
  })
  it('keeps a member of another studio from reading this studio', async () => {
    const foreign = await fixture(), own = await fixture(); state.actor = foreign.actor
    expect((await get()).status).toBe(403)
    state.actor = own.actor
    const response = await get(), body = await response.json()
    expect(response.status).toBe(200); expect(body.pagination.total).toBe(1)
    expect(body.data[0].externalTransactionId).toBe(own.org); expect(JSON.stringify(body)).not.toContain(foreign.org)
  })
  it('returns explicit unverified state, exact decimal strings and only masked bank information', async () => {
    const f = await fixture(), response = await get(), body = await response.json()
    expect(response.status).toBe(200); expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(body).toMatchObject({ organizationId: f.org, actorId: f.actor, legacyUnverifiedCount: 1,
      data: [{ amount: '900719925474099.0000', status: 'UNVERIFIED', bankReceiptId: null, unappliedAmount: null, recordedAt: null, accountSuffix: '3456', customerName: null }] })
    for (const privateValue of ['1234567890123456','STUVIN_PRIVATE_FIXTURE','STUVIN private transfer memo','rawPayload','encryptedSecret','bodyHash','proofHash']) expect(JSON.stringify(body)).not.toContain(privateValue)
  })
  it('rejects injected tenant authority, unsupported filters and unbounded pages', async () => {
    await fixture()
    for (const query of ['?organizationId=foreign','?page=0','?pageSize=101','?page=1000001','?status=PAID','?search='+ 'x'.repeat(101)]) {
      const response = await get(query)
      expect(response.status).toBe(400); expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    }
  })
  it('filters review evidence and does not mistake legacy data for unapplied verified cash', async () => {
    await fixture()
    const review = await (await get('?status=REVIEW&pageSize=1')).json()
    expect(review.pagination).toMatchObject({ total: 1, pageSize: 1 }); expect(review.data[0].status).toBe('UNVERIFIED')
    const unapplied = await (await get('?status=UNAPPLIED')).json()
    expect(unapplied.pagination.total).toBe(0); expect(unapplied.legacyUnverifiedCount).toBe(1)
  })
  it('treats search as a literal string and returns an empty page without manufacturing data', async () => {
    await fixture()
    expect((await (await get('?search='+encodeURIComponent("%' OR 1=1 --"))).json()).pagination.total).toBe(0)
    const body = await (await get('?page=2&pageSize=1')).json()
    expect(body.pagination).toMatchObject({ page: 2, total: 1, totalPages: 1 }); expect(body.data).toEqual([])
  })
  it('reports pending bank evidence on an invoice so the drawer cannot request another full QR payment', async () => {
    const f = await fixture(), inv = await invoice(f.org)
    await db.paymentTransaction.updateMany({ where: { organizationId: f.org },data: { invoiceId: inv.id,paymentCode: inv.paymentCode } })
    const response = await detail(inv.id)
    expect(response.status).toBe(200); expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toMatchObject({ id: inv.id,bankReconciliation: { requiresReview: true,pendingTransactionCount: 1,reviewCaseCount: 0 } })
  })
  it('does not block an unrelated invoice or treat a fully applied legacy capture as pending bank money', async () => {
    const f = await fixture(), inv = await invoice(f.org,'900719925474099')
    expect(await (await detail(inv.id)).json()).toMatchObject({ bankReconciliation: { requiresReview: false,pendingTransactionCount: 0 } })
    const raw = await db.paymentTransaction.findFirstOrThrow({ where: { organizationId: f.org } })
    await db.paymentTransaction.update({ where: { id: raw.id },data: { invoiceId: inv.id,paymentCode: inv.paymentCode } })
    await db.payment.create({ data: { organizationId: f.org,invoiceId: inv.id,amount: raw.amount,provider: 'SEPAY',externalTransactionId: raw.externalTransactionId,receivedAt: raw.receivedAt } })
    expect(await (await detail(inv.id)).json()).toMatchObject({ bankReconciliation: { requiresReview: false,pendingTransactionCount: 0 } })
  })
  it('keeps invoice evidence within persisted read permission and the actual tenant', async () => {
    const foreign = await fixture(), inv = await invoice(foreign.org), own = await fixture()
    expect((await detail(inv.id)).status).toBe(404)
    state.actor = own.outsider
    expect((await detail(inv.id)).status).toBe(403)
    state.authenticated = false
    expect((await detail(inv.id)).status).toBe(401)
  })
})
