/** Real PostgreSQL/RLS/RBAC; only session/tenant resolution are declared request fixtures. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { withFinanceAuditFault } from './helpers/finance-audit-fault'
import { drainedTest } from './helpers/drained-test'
const state = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: state.org }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => state.authenticated ? { user: { id: state.actor } } : null } },
}))
import { POST } from '../app/api/finance/invoices/route'
import { GET } from '../app/api/finance/invoices/manual-creation/route'
import { GET as overview } from '../app/api/finance/overview/route'
import { GET as listInvoices } from '../app/api/finance/invoices/route'
import { ManualInvoiceService } from '@stuvin/finance'

describe('Manual invoice issuance authority and durable intent', () => {
  const { it, track, drain } = drainedTest(), prefix = `manual_issue_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = []
  let db: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try { if (allowed) await db.$transaction(async tx => {
      const where = { organizationId: { in: organizations } }
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }) } finally { await db.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`, outsider = `${org}_outsider`
    organizations.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN manual issuance fixture', currency: 'USD', timezone: 'Asia/Ho_Chi_Minh' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN issuance actor fixture' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN issuance payer fixture' } })
    })
    Object.assign(state, { org, actor, authenticated: true }); return { org, actor, outsider }
  }
  function request(body: unknown, key = randomUUID()) {
    return POST(new NextRequest('http://localhost/api/finance/invoices', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body) }))
  }
  async function intent(customerProfileId: string, amount = '100.00', currency = 'USD') {
    const response = await GET(new NextRequest(`http://localhost/api/finance/invoices/manual-creation?customerProfileId=${customerProfileId}&currency=${currency}`))
    expect(response.status).toBe(200)
    const quote = await response.json()
    return { customerProfileId, amount, currency, description: 'STUVIN agreed manual charge', quoteHash: quote.quoteHash as string, commandKey: randomUUID(), confirmed: true as const }
  }
  async function issue(input: Awaited<ReturnType<typeof intent>> & { dueAt?: string }) { return request(input, input.commandKey) }
  it('creates a legitimate staff obligation with audit/outbox and no payment or entitlement', async () => {
    const f = await fixture(), input = await intent(f.org)
    const response = await issue(input)
    expect(response.status).toBe(201)
    const { data } = await response.json()
    expect(data).toMatchObject({ organizationId: f.org, customerProfileId: f.org, amount: '100', currency: 'USD', sourceType: 'MANUAL', pricingSourceType: 'MANUAL', status: 'PENDING' })
    expect(data.sourceId).toBe(data.sourceKey)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'MANUAL_INVOICE_CREATED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.manual_invoice_created' } })).toBe(1)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })
  it('rejects client-supplied commercial source and amount-as-number', async () => {
    const f = await fixture(), input = await intent(f.org)
    for (const body of [{ ...input, sourceType: 'PACKAGE', sourceId: 'foreign_package' }, { ...input, amount: 100 }])
      expect((await request(body, input.commandKey)).status).toBe(400)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('preserves an exact decimal-string amount above the safe integer boundary for minor units', async () => {
    const f = await fixture(), input = await intent(f.org, '900719925474099.91')
    const response = await issue(input)
    expect(response.status).toBe(201)
    expect((await response.json()).data.amount).toBe('900719925474099.91')
  })
  it('24 simultaneous retries create one obligation and one event', async () => {
    const f = await fixture(), input = await intent(f.org)
    const responses = await Promise.all(Array.from({ length: 24 }, () => issue(input)))
    expect(responses.filter(r => r.status === 201)).toHaveLength(1)
    expect(responses.filter(r => r.status === 200)).toHaveLength(23)
    const results = await Promise.all(responses.map(r => r.json()))
    expect(new Set(results.map(r => r.data.id)).size).toBe(1)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('refuses a changed intent under an already committed command', async () => {
    const f = await fixture(), input = await intent(f.org)
    expect((await issue(input)).status).toBe(201)
    for (const change of [{ amount: '101' }, { description: 'STUVIN changed charge' }, { dueAt: '2026-11-01T12:00:00Z' }, { currency: 'VND' }]) {
      const response = await issue({ ...input, ...change })
      expect(response.status).toBe(409)
      expect((await response.json()).code).toBe('INVOICE_COMMAND_CONFLICT')
    }
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('replays the original command after the customer is archived without creating fresh debt', async () => {
    const f = await fixture(), input = await intent(f.org)
    const first = await (await issue(input)).json()
    await db.customerProfile.update({ where: { id: f.org }, data: { archivedAt: new Date() } })
    const replay = await issue(input)
    expect(replay.status).toBe(200)
    expect((await replay.json()).data.id).toBe(first.data.id)
    expect((await issue({ ...input, commandKey: randomUUID() })).status).toBe(409)
  })
  it('rejects stale customer terms between quote and creation', async () => {
    const f = await fixture(), input = await intent(f.org)
    await db.customerProfile.update({ where: { id: f.org }, data: { fullName: 'STUVIN updated payer', version: { increment: 1 } } })
    const response = await issue(input)
    expect(response.status).toBe(409)
    expect((await response.json()).code).toBe('INVOICE_QUOTE_CHANGED')
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not disclose or bill a customer in another studio', async () => {
    const foreign = await fixture(); await fixture()
    const response = await GET(new NextRequest(`http://localhost/api/finance/invoices/manual-creation?customerProfileId=${foreign.org}&currency=USD`))
    expect(response.status).toBe(404)
    const forged = { customerProfileId: foreign.org, amount: '100', currency: 'USD', description: 'STUVIN foreign payer', quoteHash: 'a'.repeat(64), commandKey: randomUUID(), confirmed: true }
    expect((await request(forged, forged.commandKey)).status).toBe(404)
    expect(await db.invoice.count({ where: { organizationId: state.org } })).toBe(0)
  })
  it('rechecks actual membership before allowing creation or replay', async () => {
    const f = await fixture(), input = await intent(f.org)
    expect((await issue(input)).status).toBe(201)
    await db.membership.deleteMany({ where: { organizationId: f.org, userId: f.actor } })
    expect((await issue(input)).status).toBe(403)
    expect((await issue({ ...input, commandKey: randomUUID() })).status).toBe(403)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('checks finance authority inside the service transaction', async () => {
    const f = await fixture(), input = await intent(f.org)
    await expect(new ManualInvoiceService().create(f.org, f.actor, input, async () => { throw new Error('STUVIN revoked authority fixture') })).rejects.toThrow('STUVIN revoked authority fixture')
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('allows an explicit invoice currency with its precision and rejects invalid amounts', async () => {
    const f = await fixture()
    for (const [currency, valid, invalid] of [['VND', '150000', '1.5'], ['KWD', '1.234', '1.2345'], ['USD', '1.23', '1.234']]) {
      const input = await intent(f.org, valid!, currency!)
      expect((await issue(input)).status).toBe(201)
      expect((await issue({ ...input, amount: invalid!, commandKey: randomUUID() })).status).toBe(400)
    }
    for (const amount of ['0', '-1', '1e2', 'NaN', '9999999999999999', '1.00001']) {
      const input = await intent(f.org, amount)
      expect((await issue(input)).status).toBe(400)
    }
  })
  it('records the exact offset due date and rejects invalid dates', async () => {
    const f = await fixture(), input = { ...await intent(f.org), dueAt: '2026-11-01T19:30:00+07:00' }
    const response = await issue(input)
    expect(response.status).toBe(201)
    expect((await response.json()).data.dueAt).toBe('2026-11-01T12:30:00.000Z')
    for (const dueAt of ['2026-02-30T12:00:00Z', '2026-11-01T19:30:00', 'invalid'])
      expect((await issue({ ...input, commandKey: randomUUID(), dueAt })).status).toBe(400)
  })
  it('rejects cross-origin, mismatched keys, oversized bodies and unauthenticated writes', async () => {
    const f = await fixture(), input = await intent(f.org)
    expect((await request(input)).status).toBe(400)
    expect((await POST(new NextRequest('http://localhost/api/finance/invoices', { method: 'POST', headers: { origin: 'https://foreign.invalid' }, body: JSON.stringify(input) }))).status).toBe(403)
    expect((await request({ ...input, description: 'x'.repeat(9000) }, input.commandKey)).status).toBe(413)
    state.authenticated = false
    expect((await issue(input)).status).toBe(401)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('overview reads all invoices beyond page one, subtracts partial cash and does not infer cash from PAID', async () => {
    const f = await fixture(), input = await intent(f.org), created = await (await issue(input)).json()
    const id = created.data.id as string
    await db.invoice.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ organizationId: f.org, customerProfileId: f.org, sourceType: 'MANUAL' as const, sourceId: `${f.org}_${i}`, sourceKey: `${f.org}_${i}`, pricingSourceType: 'MANUAL', pricingSourceId: f.org, description: 'STUVIN overview invoice fixture', paymentCode: `${f.org}_${i}`, amount: '100', currency: 'USD', ...(i < 2 ? { dueAt: new Date(Date.now() - 86400_000) } : {}) })) })
    await db.payment.create({ data: { organizationId: f.org, invoiceId: id, amount: '40', provider: 'CASH', receivedAt: new Date(), externalTransactionId: f.org } })
    await db.invoice.create({ data: { organizationId: f.org, customerProfileId: f.org, sourceType: 'MANUAL', sourceId: `${f.org}_paid`, sourceKey: `${f.org}_paid`, pricingSourceType: 'MANUAL', pricingSourceId: f.org, description: 'STUVIN overview invoice fixture', paymentCode: `${f.org}_paid`, amount: '1000', currency: 'USD', status: 'PAID' } })
    const response = await overview(new NextRequest('http://localhost/api/finance/overview'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ organizationId: f.org, overdueCount: 2, basis: 'RECORDED_CASH_V1', currencies: [{ currency: 'USD', recordedCash: '40.0000', outstanding: '6060.0000', pendingCount: 61, cashReviewCount: 0, outstandingReviewCount: 0 }] })
    const page = await listInvoices(new NextRequest('http://localhost/api/finance/invoices?page=3&pageSize=20'))
    expect(page.status).toBe(200)
    expect(await page.json()).toMatchObject({ pagination: { total: 62, totalPages: 4, page: 3 } })
    const search = await listInvoices(new NextRequest(`http://localhost/api/finance/invoices?search=${f.org}_59`))
    expect((await search.json()).pagination.total).toBe(1)
  })
  it('overview separates exact money in different currencies and excludes foreign cash', async () => {
    const foreign = await fixture(), foreignInvoice = await (await issue(await intent(foreign.org))).json()
    await db.payment.create({ data: { organizationId: foreign.org, invoiceId: foreignInvoice.data.id, amount: '99', provider: 'CASH', receivedAt: new Date(), externalTransactionId: foreign.org } })
    const f = await fixture()
    for (const [currency, amount] of [['VND', '123456789123456'], ['USD', '900719925474099.91'], ['KWD', '1.234']])
      expect((await issue(await intent(f.org, amount!, currency!))).status).toBe(201)
    const result = await (await overview(new NextRequest('http://localhost/api/finance/overview'))).json()
    expect(result.currencies).toEqual([
      { currency: 'KWD', recordedCash: '0.0000', cashReviewCount: 0, unappliedBankBalance: '0.0000', unappliedBankCount: 0, bankReviewCount: 0, outstanding: '1.2340', pendingCount: 1, outstandingReviewCount: 0 },
      { currency: 'USD', recordedCash: '0.0000', cashReviewCount: 0, unappliedBankBalance: '0.0000', unappliedBankCount: 0, bankReviewCount: 0, outstanding: '900719925474099.9100', pendingCount: 1, outstandingReviewCount: 0 },
      { currency: 'VND', recordedCash: '0.0000', cashReviewCount: 0, unappliedBankBalance: '0.0000', unappliedBankCount: 0, bankReviewCount: 0, outstanding: '123456789123456.0000', pendingCount: 1, outstandingReviewCount: 0 },
    ])
  })
  it('overview leaves cash and outstanding unknown when persisted evidence is invalid', async () => {
    const f = await fixture(), created = await (await issue(await intent(f.org))).json()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: created.data.id, amount: '-10', provider: 'CASH', receivedAt: new Date(), externalTransactionId: f.org } })
    const response = await overview(new NextRequest('http://localhost/api/finance/overview'))
    expect(response.status).toBe(200)
    const [currency] = (await response.json()).currencies
    expect(currency).toMatchObject({ currency: 'USD', recordedCash: null, outstanding: null, pendingCount: 1, outstandingReviewCount: 1 })
    expect(currency.cashReviewCount).toBeGreaterThan(0)
  })
  it('validates invoice filters and retains actual tenant permissions for the overview', async () => {
    const f = await fixture()
    for (const query of ['status=NOT_A_STATUS', 'page=-1', 'pageSize=101', 'page=1.5'])
      expect((await listInvoices(new NextRequest(`http://localhost/api/finance/invoices?${query}`))).status).toBe(400)
    await db.membership.deleteMany({ where: { organizationId: f.org, userId: f.actor } })
    expect((await overview(new NextRequest('http://localhost/api/finance/overview'))).status).toBe(403)
  })

  it('rolls back the obligation and outbox when the database refuses audit; the same command can then succeed', async () => {
    const f = await fixture(), input = await intent(f.org)
    await withFinanceAuditFault(f.org, async () => {
      expect((await issue(input)).status).toBe(500)
      expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(0)
    })
    expect((await issue(input)).status).toBe(201)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('accepts the actual studio Host when Next.js nextUrl uses loopback and rejects a different subdomain', async () => {
    const f = await fixture(), input = await intent(f.org)
    const headers = { host: 'studio-a.localhost:4000', origin: 'http://studio-a.localhost:4000', 'content-type': 'application/json', 'idempotency-key': input.commandKey }
    const response = await POST(new NextRequest('http://localhost:4000/api/finance/invoices', { method: 'POST', headers, body: JSON.stringify(input) }))
    expect(response.status).toBe(201)
    const other = { ...input, commandKey: randomUUID() }
    expect((await POST(new NextRequest('http://localhost:4000/api/finance/invoices', { method: 'POST', headers: { ...headers, origin: 'http://studio-b.localhost:4000', 'idempotency-key': other.commandKey }, body: JSON.stringify(other) }))).status).toBe(403)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })

})
