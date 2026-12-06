/** Actual PostgreSQL/RLS/RBAC and route handlers. Session/tenant resolution are declared request fixtures. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { InvoiceRepository } from '@stuvin/finance'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

const state = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: state.org }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => state.authenticated ? { user: { id: state.actor } } : null } },
}))
import { GET as paymentHistory, POST as record } from '../app/api/finance/invoices/[id]/payments/route'
import { GET as invoiceList } from '../app/api/finance/invoices/route'
import { GET as invoiceDetail } from '../app/api/finance/invoices/[id]/route'
import { GET as quote, POST as confirm } from '../app/api/finance/invoices/[id]/confirm-payment/route'

describe('Manual invoice collection authority and persisted intent', () => {
  const { it, track, drain } = drainedTest(), prefix = `manual_collection_${randomUUID().replaceAll('-', '')}`
  const orgs: string[] = [], users: string[] = []
  let db: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [owned] = await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(owned?.ownership).toMatch(/^STUVIN isolated /); allowed = true
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try {
      if (allowed) await db.$transaction(async tx => {
        const where = { organizationId: { in: orgs } }
        await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
        await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where }); await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where });
        await tx.creditLedgerEntry.deleteMany({ where }); await tx.memberSubscriptionPeriod.deleteMany({ where }); await tx.entitlement.deleteMany({ where }); await tx.memberSubscription.deleteMany({ where }); await tx.offering.deleteMany({ where });
        await tx.paymentAttempt.deleteMany({ where }); await tx.onlineCheckoutSession.deleteMany({ where });
        await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
      })
    } finally { await db.$disconnect() }
  })
  async function fixture(amount = '100') {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`, outsider = `${org}_outsider`
    orgs.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN collection fixture', currency: 'USD' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN collection actor fixture' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN collection customer fixture' } })
      await tx.invoice.create({ data: { id: org, organizationId: org, customerProfileId: org, sourceType: 'MANUAL', sourceId: org, sourceKey: org,
        pricingSourceType: 'MANUAL', pricingSourceId: org, amount, currency: 'USD', paymentCode: org, description: 'STUVIN declared manual invoice' } })
    })
    Object.assign(state, { org, actor, authenticated: true }); return { org, actor, outsider }
  }
  function request(invoice: string, body: unknown, handler = record, key = (body && typeof body === 'object' && 'commandKey' in body ? String(body.commandKey) : randomUUID())) {
    const url = `http://localhost/api/finance/invoices/${invoice}/${handler === record ? 'payments' : 'confirm-payment'}`
    return handler(new NextRequest(url, { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify(body) }), { params: Promise.resolve({ id: invoice }) })
  }
  async function input(id: string, amount?: string) {
    const result = await quote(new NextRequest(`http://localhost/api/finance/invoices/${id}/confirm-payment`), { params: Promise.resolve({ id }) })
    expect(result.status).toBe(200)
    const value = await result.json()
    return { amount: amount ?? value.maximumAmount, currency: value.currency, paymentMethod: 'CASH' as const, confirmed: true as const, quoteHash: value.quoteHash, commandKey: randomUUID() }
  }
  it('does not accept a browser assertion that Stripe captured money', async () => {
    const f = await fixture()
    const response = await request(f.org, { amount: '100', provider: 'STRIPE', externalTransactionId: 'pi_forged', metadata: { providerPaymentIntentId: 'pi_forged' } })
    expect(response.status).toBe(400)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('never attaches this studio payment to a foreign studio invoice', async () => {
    const foreign = await fixture(), f = await fixture()
    const response = await request(foreign.org, { amount: '100', currency: 'USD', paymentMethod: 'CASH', confirmed: true, quoteHash: 'a'.repeat(64), commandKey: randomUUID() })
    expect(response.status).toBe(404)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('requires an explicit collection attestation rather than marking paid from a note alone', async () => {
    const f = await fixture()
    const response = await request(f.org, { note: 'STUVIN operator opens the dialog' }, confirm)
    expect(response.status).toBe(400)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PENDING')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('records partial and remaining actual cash once and replays across both endpoints after settlement', async () => {
    const f = await fixture(), first = await input(f.org, '40')
    const response = await request(f.org, first)
    expect(response.status).toBe(200)
    expect((await response.json()).invoice.status).toBe('PENDING')
    const last = await input(f.org)
    expect(last.amount).toBe('60.0000')
    const paid = await request(f.org, last, confirm)
    expect(paid.status).toBe(200); const receipt = await paid.json()
    expect(receipt.invoice.status).toBe('PAID'); expect(receipt.payment.provider).toBe('CASH')
    const retry = await request(f.org, last)
    expect(retry.status).toBe(200); expect(await retry.json()).toMatchObject({ replayed: true, payment: { id: receipt.payment.id } })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'INVOICE_MANUAL_PAYMENT_RECORDED' } })).toBe(2)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(2)
    expect((await db.payment.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } }))._sum.amount!.toString()).toBe('100')
  })
  it('keeps one receipt across 24 concurrent identical retry attempts', async () => {
    const f = await fixture(), payload = await input(f.org)
    const results = await Promise.all(Array.from({ length: 24 }, () => request(f.org, payload)))
    expect(results.map(r => r.status)).toEqual(Array(24).fill(200))
    const receipts = await Promise.all(results.map(r => r.json()))
    expect(new Set(receipts.map(r => r.payment.id)).size).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('allows only one of 24 distinct concurrent commands for the same outstanding balance', async () => {
    const f = await fixture(), payload = await input(f.org)
    const results = await Promise.all(Array.from({ length: 24 }, () => request(f.org, { ...payload, commandKey: randomUUID() })))
    expect(results.filter(r => r.status === 200)).toHaveLength(1)
    expect(results.filter(r => r.status === 409)).toHaveLength(23)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('rejects altered command reuse including a different manual method', async () => {
    const f = await fixture(), payload = await input(f.org, '40')
    expect((await request(f.org, payload)).status).toBe(200)
    for (const change of [{ amount: '41' }, { paymentMethod: 'BANK_TRANSFER_MANUAL' }, { note: 'changed' }])
      expect((await request(f.org, { ...payload, ...change }, confirm)).status).toBe(409)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('rejects stale quotes after a real receipt or invoice edit', async () => {
    const f = await fixture(), payload = await input(f.org, '40')
    expect((await request(f.org, payload)).status).toBe(200)
    expect((await request(f.org, { ...payload, commandKey: randomUUID() })).status).toBe(409)
    const fresh = await input(f.org)
    await db.invoice.update({ where: { id: f.org }, data: { description: 'STUVIN amended invoice' } })
    expect((await request(f.org, fresh)).status).toBe(409)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('rejects overcollection, foreign currency, fractional cents and a false attestation', async () => {
    const f = await fixture(), payload = await input(f.org)
    for (const [change, status] of [[{ amount: '100.01' }, 409], [{ currency: 'EUR' }, 409], [{ amount: '0.001' }, 400], [{ confirmed: false }, 400], [{ amount: 100 }, 400]] as const)
      expect((await request(f.org, { ...payload, ...change })).status).toBe(status)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('enforces real database RBAC, including permission revocation between quote and collect', async () => {
    const f = await fixture(), payload = await input(f.org)
    state.actor = f.outsider
    expect((await request(f.org, payload)).status).toBe(403)
    state.actor = f.actor
    await db.membership.deleteMany({ where: { organizationId: f.org, userId: f.actor } })
    expect((await request(f.org, payload)).status).toBe(403)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rejects a pending or unknown provider attempt and unapplied bank receipts', async () => {
    const f = await fixture(), payload = await input(f.org)
    const attempt = await db.paymentAttempt.create({ data: { organizationId: f.org, invoiceId: f.org, provider: 'STRIPE', amount: '100', currency: 'USD', status: 'UNKNOWN', idempotencyKey: f.org } })
    expect((await request(f.org, payload)).status).toBe(409)
    await db.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'FAILED' } })
    await db.paymentTransaction.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '20', currency: 'USD', provider: 'SEPAY', externalTransactionId: f.org, outcome: 'UNDERPAID', receivedAt: new Date() } })
    expect((await request(f.org, payload)).status).toBe(409)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('allocates partial receipts to installments atomically and completes the plan only at full collection', async () => {
    const f = await fixture()
    const plan = await db.paymentPlan.create({ data: { organizationId: f.org, customerProfileId: f.org, invoiceId: f.org, totalAmount: '100', status: 'ACTIVE',
      installments: { create: [1,2].map(n => ({ organizationId: f.org, installmentNumber: n, amount: '50', remainingAmount: '50', dueAt: new Date(2026, 9, n) })) } } })
    expect((await request(f.org, await input(f.org, '60'))).status).toBe(200)
    expect((await db.paymentPlanInstallment.findMany({ where: { planId: plan.id }, orderBy: { installmentNumber: 'asc' } })).map(r => r.remainingAmount.toString())).toEqual(['0','40'])
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('ACTIVE')
    expect((await request(f.org, await input(f.org))).status).toBe(200)
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('COMPLETED')
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(3)
    expect((await db.tuitionLedgerEntry.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } }))._sum.amount!.toString()).toBe('-100')
  })
  it('enforces same origin, bounded bodies, command agreement and private responses', async () => {
    const f = await fixture(), payload = await input(f.org)
    expect((await request(f.org, payload, confirm, randomUUID())).status).toBe(400)
    const url = `http://localhost/api/finance/invoices/${f.org}/confirm-payment`
    expect((await confirm(new NextRequest(url, { method: 'POST', headers: { origin: 'http://foreign.invalid' }, body: JSON.stringify(payload) }), { params: Promise.resolve({ id: f.org }) })).status).toBe(403)
    expect((await request(f.org, { ...payload, note: 'x'.repeat(9000) })).status).toBe(413)
    const response = await request(f.org, payload)
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('requires provider settlement for a provider-managed membership, even with no active payment attempt', async () => {
    const f = await fixture()
    const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN provider contract fixture', type: 'MEMBERSHIP', status: 'ACTIVE' } })
    const subscription = await db.memberSubscription.create({ data: { organizationId: f.org, customerProfileId: f.org, offeringId: offering.id,
      billingExecutionMode: 'PROVIDER_MANAGED', collectionMode: 'PROVIDER_SUBSCRIPTION', billingProvider: 'STRIPE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000) } })
    await db.invoice.update({ where: { id: f.org }, data: { sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id } })
    const response = await quote(new NextRequest(`http://localhost/api/finance/invoices/${f.org}/confirm-payment`), { params: Promise.resolve({ id: f.org }) })
    expect(response.status).toBe(409)
    expect((await request(f.org, { amount: '100', currency: 'USD', paymentMethod: 'CASH', confirmed: true, quoteHash: 'a'.repeat(64), commandKey: randomUUID() })).status).toBe(409)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rolls back invoice, receipt, raw transaction and outbox when the audit writer fails; the same command can then succeed', async () => {
    const f = await fixture(), payload = await input(f.org), name = `mc_fault_${randomUUID().replaceAll('-', '')}`
    expect(f.org).toMatch(/^manual_collection_[a-z0-9_]+$/)
    const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    try {
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${f.org}' THEN RAISE EXCEPTION 'STUVIN declared collection audit fault'; END IF; RETURN NEW; END $$`)
    try {
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${name}()`)
      expect((await request(f.org, payload)).status).toBe(500)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PENDING')
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON public.audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION public.${name}()`)
    }
    } finally { await owner.$disconnect() }
    expect((await request(f.org, payload)).status).toBe(200)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('activates a package and grants credits exactly once after the full balance is received', async () => {
    const f = await fixture()
    const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN manual package fixture', type: 'MEMBERSHIP', status: 'ACTIVE' } })
    await db.invoice.update({ where: { id: f.org }, data: { sourceType: 'PACKAGE', sourceId: offering.id } })
    const entitlement = await db.entitlement.create({ data: { organizationId: f.org, customerId: f.org, offeringId: offering.id, invoiceId: f.org, initialCredits: 10, remainingCredits: 0, status: 'PENDING' } })
    expect((await request(f.org, await input(f.org, '40'))).status).toBe(200)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).status).toBe('PENDING')
    const payload = await input(f.org)
    expect((await request(f.org, payload)).status).toBe(200)
    expect((await request(f.org, payload, confirm)).status).toBe(200)
    expect(await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toMatchObject({ status: 'ACTIVE', remainingCredits: 10 })
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org, type: 'CREDIT_GRANTED' } })).toBe(1)
  })

  it('shows recorded receipts and the correct customer in the tenant invoice list, detail and history', async () => {
    const foreign = await fixture(), f = await fixture(), payload = await input(f.org)
    expect((await request(f.org, payload)).status).toBe(200)
    const list = await invoiceList(new NextRequest('http://localhost/api/finance/invoices'))
    expect(list.status).toBe(200)
    const listed = await list.json()
    expect(listed.data.map((row: { id: string }) => row.id)).toEqual([f.org])
    expect(listed.data[0]).toMatchObject({ studentName: 'STUVIN collection customer fixture', status: 'PAID' })
    const detail = await invoiceDetail(new NextRequest(`http://localhost/api/finance/invoices/${f.org}`), { params: Promise.resolve({ id: f.org }) })
    expect(detail.status).toBe(200)
    expect(await detail.json()).toMatchObject({ customerProfileId: f.org, studentName: 'STUVIN collection customer fixture', status: 'PAID' })
    const history = await paymentHistory(new NextRequest(`http://localhost/api/finance/invoices/${f.org}/payments`), { params: Promise.resolve({ id: f.org }) })
    expect(history.status).toBe(200); expect(history.headers.get('cache-control')).toBe('private, no-store')
    expect((await history.json()).data).toHaveLength(1)
    const other = await paymentHistory(new NextRequest(`http://localhost/api/finance/invoices/${foreign.org}/payments`), { params: Promise.resolve({ id: foreign.org }) })
    expect(other.status).toBe(404)
  })

  it('preserves cents and outstanding balance beyond the safe integer range of minor units', async () => {
    const f = await fixture('900719925474099.91')
    expect((await request(f.org, await input(f.org, '0.01'))).status).toBe(200)
    const remaining = await input(f.org)
    expect(remaining.amount).toBe('900719925474099.9000')
    expect((await request(f.org, remaining)).status).toBe(200)
    expect((await db.payment.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } }))._sum.amount!.toFixed(4)).toBe('900719925474099.9100')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PAID')
  })

  it('invalidates the staff quote if package access terms change before receipt confirmation', async () => {
    const f = await fixture()
    const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN amended package fixture', type: 'MEMBERSHIP', status: 'ACTIVE' } })
    await db.invoice.update({ where: { id: f.org }, data: { sourceType: 'PACKAGE', sourceId: offering.id } })
    const entitlement = await db.entitlement.create({ data: { organizationId: f.org, customerId: f.org, offeringId: offering.id, invoiceId: f.org, initialCredits: 10, remainingCredits: 0, status: 'PENDING' } })
    const payload = await input(f.org)
    await db.entitlement.update({ where: { id: entitlement.id }, data: { initialCredits: 20, version: { increment: 1 } } })
    expect((await request(f.org, payload)).status).toBe(409)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).status).toBe('PENDING')
  })

  it('prevents the legacy full-amount settlement writer from adding a full receipt after a partial collection', async () => {
    const f = await fixture(), partial = await input(f.org, '40')
    expect((await request(f.org, partial)).status).toBe(200)
    const settled = await withTenantContext(f.org, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(f.org, {
      organizationId: f.org, amount: '100', provider: 'SEPAY', externalTransactionId: f.org, receivedAt: new Date(),
    }))
    expect(settled).toBeNull()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PENDING')
  })

  it('fences 24 simultaneous partial manual and legacy full settlements to one applied receipt', async () => {
    const f = await fixture(), payload = await input(f.org, '40')
    const results = await Promise.all(Array.from({ length: 24 }, (_, n) => n % 2 === 0
      ? request(f.org, { ...payload, commandKey: randomUUID() }).then(response => ({ manual: response.status }))
      : withTenantContext(f.org, tx => new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(f.org, {
        organizationId: f.org, amount: '100', provider: 'SEPAY', externalTransactionId: `${f.org}_${n}`, receivedAt: new Date(),
      })).then(result => ({ legacyApplied: Boolean(result) }))))
    expect(results.filter(result => ('manual' in result && result.manual === 200) || ('legacyApplied' in result && result.legacyApplied))).toHaveLength(1)
    const payments = await db.payment.findMany({ where: { organizationId: f.org } })
    expect(payments).toHaveLength(1)
    expect(['40', '100']).toContain(payments[0]!.amount.toString())
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe(payments[0]!.amount.eq(100) ? 'PAID' : 'PENDING')
  })

})
