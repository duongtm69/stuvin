import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { MemberSubscriptionService } from '@stuvin/finance'

const isolated = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
      && admin.pathname === app.pathname && app.username === 'stuvin_app' && process.env.TEST_USE_APP_ROLE === 'true'
  } catch { return false }
})()
let currentOrg = ''
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrg })) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...original,
    auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'billing_test_actor' } })) } },
    requirePermission: vi.fn(async () => undefined),
  }
})

import { GET as queue, POST as action } from '../app/api/finance/dunning/route'
import { POST as renew } from '../app/api/billing/subscriptions/renew/route'
import { GET as collectionQuote, POST as confirmPayment } from '../app/api/finance/invoices/[id]/confirm-payment/route'

describe.skipIf(!isolated)('Billing and dunning with PostgreSQL app role', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', '')
  const orgA = `billing_a_${suffix}`
  const orgB = `billing_b_${suffix}`
  const organizations = [orgA, orgB]
  let failedInvoiceId = ''
  let paidSubscriptionId = ''
  let missingPriceSubscriptionId = ''
  let zeroPriceSubscriptionId = ''

  const request = (body: unknown) => new NextRequest('http://localhost/api/billing/subscriptions/renew', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  beforeAll(async () => {
    currentOrg = orgA
    for (const id of organizations) await admin.organization.create({ data: { id, slug: id, name: 'Billing verification' } })
    const customer = await admin.customerProfile.create({ data: { organizationId: orgA, fullName: 'Billing verification member' } })
    const invoices = Array.from({ length: 55 }, (_, index) => ({
      organizationId: orgA, customerProfileId: customer.id,
      sourceType: 'MANUAL' as const, sourceId: `billing_test_${suffix}_${index}`, sourceKey: `billing_test_${suffix}_${index}`,
      pricingSourceType: 'MANUAL', pricingSourceId: `billing_test_${suffix}`, paymentCode: `BILL${suffix}${index}`,
      amount: 125000, currency: 'VND', description: 'Billing verification invoice',
      dueAt: index < 2 ? new Date(Date.now() - 86_400_000) : null,
    }))
    await admin.invoice.createMany({ data: invoices })
    const failed = await admin.invoice.findUniqueOrThrow({ where: { sourceKey: invoices[0]!.sourceKey } })
    failedInvoiceId = failed.id
    await admin.paymentAttempt.create({ data: {
      organizationId: orgA, invoiceId: failed.id, domain: 'MEMBER_COMMERCE', provider: 'STRIPE',
      amount: failed.amount, currency: 'VND', status: 'FAILED', errorCode: 'DECLINED',
      idempotencyKey: `billing_attempt_${suffix}`,
    } })
    for (const [kind, amount] of [['paid', 250000], ['missing', null], ['zero', 0]] as const) {
      const offering = await admin.offering.create({ data: { organizationId: orgA, name: `Plan ${kind}`, status: 'ACTIVE', type: 'MEMBERSHIP' } })
      const price = amount === null ? null : await admin.offeringPrice.create({ data: {
        organizationId: orgA, offeringId: offering.id, amount, currency: 'VND', status: 'ACTIVE', effectiveFrom: new Date(Date.now() - 86_400_000),
      } })
      const subscription = await admin.memberSubscription.create({ data: {
        organizationId: orgA, customerProfileId: customer.id, offeringId: offering.id, canonicalPriceId: price?.id ?? null,
        status: 'ACTIVE', currentPeriodStart: new Date(Date.now() - 31 * 86_400_000), currentPeriodEnd: new Date(Date.now() - 86_400_000),
        nextBillingAt: new Date(Date.now() - 86_400_000), billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE',
      } })
      if (kind === 'paid') paidSubscriptionId = subscription.id
      if (kind === 'missing') missingPriceSubscriptionId = subscription.id
      if (kind === 'zero') zeroPriceSubscriptionId = subscription.id
    }
  }, 30_000)

  afterAll(async () => {
    const where = { organizationId: { in: organizations } }
    await admin.auditLogBusiness.deleteMany({ where })
    await admin.creditLedgerEntry.deleteMany({ where })
    await admin.entitlement.deleteMany({ where })
    await admin.paymentAttempt.deleteMany({ where })
    await admin.outboxEvent.deleteMany({ where })
    await admin.payment.deleteMany({ where })
    await admin.paymentTransaction.deleteMany({ where })
    await admin.memberSubscriptionPeriod.deleteMany({ where })
    await admin.invoiceLine.deleteMany({ where: { invoice: where } })
    await admin.invoice.deleteMany({ where })
    await admin.memberSubscription.deleteMany({ where })
    await admin.offeringPrice.deleteMany({ where })
    await admin.offering.deleteMany({ where })
    await admin.customerProfile.deleteMany({ where })
    await admin.organization.deleteMany({ where: { id: { in: organizations } } })
    await admin.$disconnect()
  }, 30_000)

  it('counts the entire queue while returning at most 50 rows, and filters real failures', async () => {
    const response = await queue(new NextRequest('http://localhost/api/finance/dunning'))
    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.data.items).toHaveLength(50)
    expect(json.data.total).toBe(55)
    expect(json.data.summary).toEqual({ failedCount: 1, overdueCount: 1, pendingCount: 53 })
    const failed = await queue(new NextRequest('http://localhost/api/finance/dunning?status=FAILED'))
    expect((await failed.json()).data.items).toMatchObject([{ id: failedInvoiceId, status: 'FAILED', failureReason: 'DECLINED' }])
  }, 15_000)

  it('refuses to mark an unpaid invoice paid without a ledger entry', async () => {
    const response = await action(request({ invoiceId: failedInvoiceId, action: 'MARK_RESOLVED' }))
    expect(response.status).toBe(409)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: failedInvoiceId } })).status).toBe('PENDING')
    expect(await admin.payment.count({ where: { invoiceId: failedInvoiceId } })).toBe(0)
  }, 15_000)

  it('records an actual manual confirmation and its note before removing the invoice from the queue', async () => {
    const url = `http://localhost/api/finance/invoices/${failedInvoiceId}/confirm-payment`
    const quote = await collectionQuote(new NextRequest(url), { params: Promise.resolve({ id: failedInvoiceId }) })
    expect(quote.status).toBe(200)
    const value = await quote.json(), commandKey = randomUUID()
    const response = await confirmPayment(new NextRequest(url, { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'idempotency-key': commandKey },
      body: JSON.stringify({ amount: '125000', currency: 'VND', paymentMethod: 'BANK_TRANSFER_MANUAL', confirmed: true, quoteHash: value.quoteHash, commandKey, note: 'Received at the front desk' }) }), { params: Promise.resolve({ id: failedInvoiceId }) })
    expect(response.status).toBe(200)
    const payments = await admin.payment.findMany({ where: { invoiceId: failedInvoiceId } })
    expect(payments).toHaveLength(1)
    expect(Number(payments[0]!.amount)).toBe(125000)
    expect(payments[0]!.provider).toBe('MANUAL')
    expect(payments[0]!.metadata).toMatchObject({ note: 'Received at the front desk', confirmedBy: 'billing_test_actor' })
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: failedInvoiceId } })).status).toBe('PAID')
    const failed = await queue(new NextRequest('http://localhost/api/finance/dunning?status=FAILED'))
    expect((await failed.json()).data.items).toEqual([])
  }, 15_000)

  it('renews at the stored contract price and replays the same obligation', async () => {
    const first = await renew(request({ memberSubscriptionId: paidSubscriptionId }))
    expect(first.status).toBe(200)
    const firstBody = await first.json()
    const second = await renew(request({ memberSubscriptionId: paidSubscriptionId }))
    expect(second.status).toBe(200)
    expect((await second.json()).renewals[0].invoiceId).toBe(firstBody.renewals[0].invoiceId)
    const invoices = await admin.invoice.findMany({ where: { organizationId: orgA, sourceId: paidSubscriptionId } })
    expect(invoices).toHaveLength(1)
    expect(Number(invoices[0]!.amount)).toBe(250000)
    expect(invoices[0]!.status).toBe('PENDING')
    expect(await admin.payment.count({ where: { invoiceId: invoices[0]!.id } })).toBe(0)
  }, 15_000)

  it('rejects missing prices without creating a free invoice or billing period', async () => {
    const response = await renew(request({ memberSubscriptionId: missingPriceSubscriptionId }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'PRICE_NOT_FOUND' })
    expect(await admin.invoice.count({ where: { sourceId: missingPriceSubscriptionId } })).toBe(0)
    expect(await admin.memberSubscriptionPeriod.count({ where: { memberSubscriptionId: missingPriceSubscriptionId } })).toBe(0)
    await expect(new MemberSubscriptionService().createPeriodInvoice(
      orgA, missingPriceSubscriptionId, new Date('2026-11-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'),
    )).rejects.toMatchObject({ code: 'PRICE_NOT_FOUND' })
    const subscription = await admin.memberSubscription.findUniqueOrThrow({ where: { id: missingPriceSubscriptionId } })
    await admin.offeringPrice.create({ data: {
      organizationId: orgA, offeringId: subscription.offeringId, amount: 300000, currency: 'VND', effectiveFrom: new Date(Date.now() - 86_400_000),
    } })
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { canonicalPriceId: 'missing_contract_price' } })
    expect((await renew(request({ memberSubscriptionId: subscription.id }))).status).toBe(409)
    expect(await admin.invoice.count({ where: { sourceId: missingPriceSubscriptionId } })).toBe(0)
  }, 15_000)

  it('supports an explicit zero price without fabricating a payment', async () => {
    const response = await renew(request({ memberSubscriptionId: zeroPriceSubscriptionId }))
    expect(response.status).toBe(200)
    const invoiceId = (await response.json()).renewals[0].invoiceId
    const invoice = await admin.invoice.findUniqueOrThrow({ where: { id: invoiceId } })
    expect(Number(invoice.amount)).toBe(0)
    expect(invoice.status).toBe('PAID')
    expect(await admin.payment.count({ where: { invoiceId } })).toBe(0)
    expect(await admin.entitlement.count({ where: { memberSubscriptionId: zeroPriceSubscriptionId, status: 'ACTIVE', invoiceId } })).toBe(1)
  }, 15_000)

  it('keeps another tenant out of the queue and renewal target', async () => {
    currentOrg = orgB
    const response = await queue(new NextRequest('http://localhost/api/finance/dunning'))
    expect((await response.json()).data).toMatchObject({ items: [], total: 0 })
    expect((await renew(request({ memberSubscriptionId: paidSubscriptionId }))).status).toBe(404)
    currentOrg = orgA
  }, 15_000)
})
