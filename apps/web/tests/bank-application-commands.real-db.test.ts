/** Actual sessions, HMAC ingress, permissions, tenant RLS and money. Framework headers are declared request fixtures. */
import { createHmac, randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma, PrismaClient, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { getUserPermissions, requirePermission } from '@stuvin/auth'
import { PortalCheckoutService } from '@stuvin/portal'
import { encrypt } from '@stuvin/crypto'
import { EventBus } from '@stuvin/events'
import { FinanceService, InvoiceRepository, PaymentRepository, PaymentProviderAccountRepository, PaymentTransactionRepository,
  SepayAdapter, BankApplicationService, PaymentPlanService, readRecordedCashReport } from '@stuvin/finance'
import type { BankApplicationInput } from '@stuvin/finance/bank-application-contract'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
import { STUDIO_SCOPE_HEADERS } from '../lib/studio-scope-contract'

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  return { context: new AsyncLocalStorage<Headers>() }
})
vi.mock('next/headers', () => ({ headers: async () => context.getStore() ?? new Headers() }))
import { GET as options } from '../app/api/finance/bank-receipts/[id]/application-options/route'
import { GET as quote } from '../app/api/finance/bank-receipts/[id]/applications/quote/route'
import { POST as apply } from '../app/api/finance/bank-receipts/[id]/applications/route'
import { POST as cancelCommand } from '../app/api/finance/bank-receipts/[id]/applications/cancel/route'
import { GET as commandStatus } from '../app/api/finance/bank-receipts/[id]/applications/commands/[key]/route'
import { GET as manualQuote, POST as manualCollect } from '../app/api/finance/invoices/[id]/confirm-payment/route'

describe('Bank application staff commands with actual session and PostgreSQL authority', () => {
  const { it, track, drain } = drainedTest(), prefix = 'bank_cmd_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = [], faults: Array<{ name: string; table: string }> = []
  const secret = 'STUVIN declared bank command credential', key = Buffer.alloc(32, 31)
  let db: PrismaClient, owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! }); owner = new PrismaClient()
    expect((await db.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  async function dropFault(fault: { name: string; table: string }) {
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault.name} ON ${fault.table}`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault.name}()`)
  }
  afterAll(async () => {
    await drain()
    try { if (allowed) {
      for (const fault of faults) await dropFault(fault)
      await owner.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL session_replication_role=replica`
        const where = { organizationId: { in: organizations } }
        await tx.bankApplicationCancellation.deleteMany({ where })
        await tx.bankReceiptApplication.deleteMany({ where }); await tx.paymentPlanCommand.deleteMany({ where })
        await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where })
        await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
        await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where })
        await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
        await tx.creditLedgerEntry.deleteMany({ where }); await tx.entitlement.deleteMany({ where }); await tx.memberSubscriptionPeriod.deleteMany({ where })
        await tx.memberSubscription.deleteMany({ where }); await tx.paymentAttempt.deleteMany({ where })
        await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.onlineCheckoutSession.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.enrollment.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
        await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where })
        await tx.offering.deleteMany({ where }); await tx.location.deleteMany({ where })
        await tx.paymentProviderAccount.deleteMany({ where }); await tx.customerPortalAccess.deleteMany({ where }); await tx.featureFlag.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
        await tx.session.deleteMany({ where: { userId: { in: users } } })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
      }, { maxWait: 10000, timeout: 20000 })
    } } finally { await db?.$disconnect(); await owner?.$disconnect() }
  })
  async function cookie(userId: string) {
    const token = randomUUID()
    await db.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3600000) } })
    return `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64'))}`
  }
  async function fixture(amount = 150000) {
    const org = prefix + '_' + sequence++, actor = org + '_actor', outsider = org + '_outsider', payer = org + '_payer'
    const suffix = randomUUID().replaceAll('-', ''), bankAccount = '98' + BigInt('0x' + suffix).toString().slice(0, 18), accountId = org + '_account'
    organizations.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN bank command fixture', planTier: 'SCALE', currency: 'VND' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, name: 'STUVIN bank command operator', email: id + '@example.invalid' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: payer, organizationId: org, fullName: 'STUVIN bank command payer' } })
      await tx.paymentProviderAccount.create({ data: { id: accountId, organizationId: org, provider: 'SEPAY', bankAccount, bankCode: 'MB',
        encryptedSecret: encrypt(secret, key, 'fixture-v1', { organizationId: org, provider: 'SEPAY', providerAccountId: accountId }) } })
    })
    const routing = db as unknown as TenantPrismaClient
    const service = new FinanceService(new InvoiceRepository(routing), new PaymentRepository(routing), new PaymentProviderAccountRepository(routing), new SepayAdapter(), new EventBus(), key,
      new PaymentTransactionRepository(routing), (organizationId, run) => withTenantContext(organizationId, tx => {
        const tenant = tx as unknown as TenantPrismaClient
        return run({ invoiceRepo: new InvoiceRepository(tenant), paymentRepo: new PaymentRepository(tenant), transactionRepo: new PaymentTransactionRepository(tenant) })
      }))
    const timestamp = String(Math.floor(Date.now() / 1000)), receivedAt = new Date(Date.now() - 86400000)
    const body = Buffer.from(JSON.stringify({ id: Number.parseInt(suffix.slice(0, 10), 16), gateway: 'MB', accountNumber: bankAccount,
      transferType: 'in', transferAmount: amount, transactionDate: receivedAt.toISOString(), content: 'STUVIN unmatched bank command fixture' }))
    expect(await service.handleSepayWebhook(body, { 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex') }))
      .toMatchObject({ outcome: 'not_found' })
    const receipt = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: org } })
    return { org, actor, outsider, payer, receipt, cookie: await cookie(actor), outsiderCookie: await cookie(outsider) }
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>
  async function invoice(f: Fixture, amount = '100000', payer = f.payer) {
    const id = randomUUID()
    return db.invoice.create({ data: { id, organizationId: f.org, customerProfileId: payer, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
      pricingSourceType: 'MANUAL', pricingSourceId: id, amount, currency: 'VND', paymentCode: id, description: 'STUVIN bank command obligation' } })
  }
  function headers(f: Fixture, session = f.cookie, origin = 'http://localhost') {
    return new Headers({ cookie: session, origin, 'x-org-id': f.org, 'content-type': 'application/json',
      [STUDIO_SCOPE_HEADERS.organization]: f.org, [STUDIO_SCOPE_HEADERS.viewer]: f.actor })
  }
  function getOptions(f: Fixture) {
    const h = headers(f)
    return context.run(h, () => options(new NextRequest('http://localhost/api/finance/bank-receipts/' + f.receipt.id + '/application-options', { headers: h }), { params: Promise.resolve({ id: f.receipt.id }) }))
  }
  function getQuote(f: Fixture, invoiceId: string) {
    const h = headers(f)
    return context.run(h, () => quote(new NextRequest('http://localhost/api/finance/bank-receipts/' + f.receipt.id + '/applications/quote?invoiceId=' + invoiceId, { headers: h }), { params: Promise.resolve({ id: f.receipt.id }) }))
  }
  async function input(f: Fixture, invoiceId: string, amount?: string): Promise<BankApplicationInput> {
    const response = await getQuote(f, invoiceId)
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200)
    const q = await response.json()
    return { invoiceId, amount: amount ?? q.maximumAmount, currency: q.currency, customerProfileId: q.customerProfile.id,
      quoteHash: q.quoteHash, commandKey: randomUUID(), confirmed: true, confirmedOwner: true, note: 'STUVIN declared payer confirmation for bank application' }
  }
  function post(f: Fixture, body: unknown, origin = 'http://localhost', idempotency?: string) {
    const h = headers(f, f.cookie, origin)
    h.set('idempotency-key', idempotency ?? (body && typeof body === 'object' && 'commandKey' in body ? String(body.commandKey) : ''))
    return context.run(h, () => apply(new NextRequest('http://localhost/api/finance/bank-receipts/' + f.receipt.id + '/applications', {
      method: 'POST', headers: h, body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: f.receipt.id }) }))
  }
  function status(f: Fixture, commandKey: string) {
    const h = headers(f)
    return context.run(h, () => commandStatus(new NextRequest('http://localhost/api/finance/bank-receipts/' + f.receipt.id + '/applications/commands/' + commandKey, { headers: h }),
      { params: Promise.resolve({ id: f.receipt.id, key: commandKey }) }))
  }
  function cancel(f: Fixture, body: BankApplicationInput, cancellationReason = 'STUVIN declared correction before recording money') {
    const h = headers(f); h.set('idempotency-key', body.commandKey)
    return context.run(h, () => cancelCommand(new NextRequest('http://localhost/api/finance/bank-receipts/' + f.receipt.id + '/applications/cancel', {
      method: 'POST', headers: h, body: JSON.stringify({ ...body, cancelled: true, cancellationReason }),
    }), { params: Promise.resolve({ id: f.receipt.id }) }))
  }
  const count = (f: Fixture) => db.bankReceiptApplication.count({ where: { organizationId: f.org } })
  const planFor = (f: Fixture, invoiceId: string) => withTenantContext(f.org, async tx => {
    const service = new PaymentPlanService(tx), ctx = { organizationId: f.org, userId: f.actor, role: 'ADMIN', permissions: [] as string[] }
    const created = await service.createPaymentPlan(ctx, { invoiceId, numberOfInstallments: 2 })
    return service.activatePaymentPlan(ctx, created.id, created.version)
  })
  async function appointmentCheckout() {
    const f = await fixture(100000)
    const appointment = await db.$transaction(async tx => {
      await tx.customerProfile.update({ where: { id: f.payer }, data: { userId: f.actor } })
      await tx.customerPortalAccess.create({ data: { organizationId: f.org, userId: f.actor, customerProfileId: f.payer, accessRole: 'SELF' } })
      await tx.featureFlag.createMany({ data: ['feature_customer_portal_enabled', 'feature_appointments_enabled'].map(key => ({ organizationId: f.org, key, enabled: true })) })
      const offering = await tx.offering.create({ data: { organizationId: f.org, name: 'STUVIN bank appointment service', type: 'SERVICE', status: 'ACTIVE' } })
      const location = await tx.location.create({ data: { organizationId: f.org, name: 'STUVIN bank appointment location' } })
      const startAt = new Date(Date.now() + 86400000)
      return tx.appointment.create({ data: { organizationId: f.org, customerId: f.payer, customerProfileId: f.payer, offeringId: offering.id, locationId: location.id,
        startAt, endAt: new Date(startAt.getTime() + 3600000), durationMinutes: 60, status: 'HELD', holdExpiresAt: new Date(Date.now() + 600000), priceAmount: '100000', currency: 'VND' } })
    })
    const session = await db.session.findFirstOrThrow({ where: { userId: f.actor, expiresAt: { gt: new Date() } } })
    const permissions = await withTenantContext(f.org, tx => getUserPermissions(f.actor, f.org, tx))
    const checkout = await new PortalCheckoutService().createCheckoutSession({ organizationId: f.org, userId: f.actor, sessionId: session.id, role: 'ADMIN', permissions },
      { sessionType: 'APPOINTMENT', appointmentId: appointment.id, customerProfileId: f.payer, idempotencyKey: randomUUID() })
    return { ...f, appointment, checkout }
  }
  it('applies actual bank money to an appointment checkout once without package rights or early calendar fulfillment', async () => {
    const f = await appointmentCheckout(), invoiceId = f.checkout.invoiceId!
    const available = await getOptions(f)
    expect(available.status).toBe(200)
    expect((await available.json()).data).toEqual(expect.arrayContaining([expect.objectContaining({ invoiceId, maximumAmount: '100000.0000' })]))
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    const body = await input(f, invoiceId), response = await post(f, body)
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(201)
    const committed = (await response.json()).data
    const replay = await post(f, body)
    expect(replay.status).toBe(200)
    expect((await replay.json()).data).toEqual({ ...committed, replayed: true })
    expect(await count(f)).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    const payment = await db.payment.findUniqueOrThrow({ where: { id: committed.paymentId } })
    expect(payment.amount.toFixed(4)).toBe('100000.0000')
    expect(payment.provider).toBe('SEPAY')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe('PAID')
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'appointment.payment_fulfillment' } })).toBe(1)
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout.id } })).status).toBe('HELD')
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('HELD')
  })
  it('rejects bank application after an appointment price changes beyond the quoted checkout contract', async () => {
    const f = await appointmentCheckout(), invoiceId = f.checkout.invoiceId!, body = await input(f, invoiceId)
    await db.appointment.update({ where: { id: f.appointment.id }, data: { priceAmount: '110000' } })
    expect((await post(f, body)).status).toBe(409)
    expect(await count(f)).toBe(0)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe('PENDING')
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout.id } })).status).toBe('HELD')
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'appointment.payment_fulfillment' } })).toBe(0)
    const available = await getOptions(f)
    expect(available.status).toBe(200)
    expect((await available.json()).receipt.availableAmount).toBe('100000.0000')
  })
  it('uses real sessions and current membership instead of trusting the studio header', async () => {
    const f = await fixture(), own = await invoice(f)
    expect((await getOptions({ ...f, cookie: '' })).status).toBe(401)
    expect((await getOptions({ ...f, cookie: f.outsiderCookie, actor: f.outsider })).status).toBe(403)
    const foreign = await fixture()
    expect((await getOptions({ ...f, cookie: foreign.cookie, actor: foreign.actor })).status).toBe(403)
    await db.user.update({ where: { id: f.actor }, data: { disabledAt: new Date() } })
    expect([401,403]).toContain((await getQuote(f, own.id)).status)
    expect(await count(f)).toBe(0)
  })
  it('returns only actual same-studio eligible invoices and keeps the response private', async () => {
    const f = await fixture(), own = await invoice(f), foreign = await fixture(); await invoice(foreign)
    const response = await getOptions(f), value = await response.json()
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(value).toMatchObject({ organizationId: f.org, viewerUserId: f.actor, receipt: { amount: '150000.0000', availableAmount: '150000.0000', customerProfileId: null },
      data: [{ invoiceId: own.id, maximumAmount: '100000.0000', currency: 'VND' }], history: [] })
    expect(JSON.stringify(value)).not.toContain(foreign.org); expect(JSON.stringify(value)).not.toContain('encryptedSecret')
  })
  it('requires Origin, bounded strict JSON, matching command identity and explicit owner confirmation', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    expect((await post(f, body, 'https://foreign.example')).status).toBe(403)
    expect((await post(f, body, 'http://localhost', randomUUID())).status).toBe(400)
    for (const extra of [{ amount: 100000 }, { amount: '1.5' }, { confirmedOwner: false }, { confirmed: false }, { currency: 'USD' }, { organizationId: f.org }])
      expect((await post(f, { ...body, ...extra })).status).toBe(400)
    expect((await post(f, { ...body, note: 'x'.repeat(9000) })).status).toBe(413)
    expect(await count(f)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('applies part of received cash with one journal, audit and outbox and preserves the bank capture date', async () => {
    const f = await fixture(), own = await invoice(f, '200000'), body = await input(f, own.id, '100000'), response = await post(f, body)
    expect(response.status).toBe(201)
    const result = (await response.json()).data
    expect(result).toMatchObject({ invoiceId: own.id, amount: '100000.0000', receiptBalanceAfter: '50000.0000', invoiceBalanceAfter: '100000.0000', invoiceStatus: 'PENDING', replayed: false })
    const payment = await db.payment.findUniqueOrThrow({ where: { id: result.paymentId } })
    expect(payment.receivedAt).toEqual(f.receipt.receivedAt)
    expect(new Date(result.appliedAt).getTime()).toBeGreaterThan(f.receipt.receivedAt.getTime() + 3600000)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await count(f)).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_APPLICATION_COMMITTED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, aggregateId: payment.id } })).toBe(1)
    const report = await withTenantContext(f.org, tx => readRecordedCashReport(tx, { organizationId: f.org, currency: 'VND', from: new Date(f.receipt.receivedAt.getTime() - 1000), to: new Date(Date.now() + 1000) }))
    expect(report.gross.toString()).toBe('150000'); expect(report.unappliedBankBalance?.toString()).toBe('50000')
  })
  it('uses one receipt for two invoices of the same confirmed payer without making a second raw capture', async () => {
    const f = await fixture(), first = await invoice(f), second = await invoice(f, '50000')
    expect((await post(f, await input(f, first.id))).status).toBe(201)
    const response = await post(f, await input(f, second.id)); expect(response.status).toBe(201)
    expect((await response.json()).data).toMatchObject({ receiptBalanceAfter: '0.0000', invoiceStatus: 'PAID' })
    expect(await count(f)).toBe(2); expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.invoice.count({ where: { organizationId: f.org, status: 'PAID' } })).toBe(2)
    const value = await (await getOptions(f)).json()
    expect(value.receipt).toMatchObject({ customerProfileId: f.payer, availableAmount: '0.0000' }); expect(value.history).toHaveLength(2)
  })
  it('prevents changing owner for the remaining cash and blocks foreign receipt or invoice bindings', async () => {
    const f = await fixture(), first = await invoice(f), foreign = await fixture(), foreignInvoice = await invoice(foreign)
    expect((await getQuote(f, foreignInvoice.id)).status).toBe(404)
    expect((await getOptions({ ...f, receipt: foreign.receipt })).status).toBe(404)
    expect((await post(f, await input(f, first.id))).status).toBe(201)
    const other = f.org + '_other'; await db.customerProfile.create({ data: { id: other, organizationId: f.org, fullName: 'STUVIN other owner' } })
    const second = await invoice(f, '50000', other)
    expect((await getQuote(f, second.id)).status).toBe(409)
    expect(await count(f)).toBe(1); expect((await db.invoice.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('PENDING')
  })
  it('rejects a stale invoice quote before any monetary write and reports the command as not committed', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    await db.invoice.update({ where: { id: own.id }, data: { amount: '120000' } })
    expect((await post(f, body)).status).toBe(409); expect(await count(f)).toBe(0)
    expect(await (await status(f, body.commandKey)).json()).toEqual({ state: 'NOT_COMMITTED' })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('replays the stored result after a lost response and refuses changed reuse of the same command', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    expect((await post(f, body)).status).toBe(201)
    const response = await post(f, body); expect(response.status).toBe(200)
    const result = (await response.json()).data; expect(result.replayed).toBe(true)
    expect((await (await status(f, body.commandKey)).json()).data).toEqual(result)
    expect((await post(f, { ...body, amount: '50000' })).status).toBe(409)
    expect(await count(f)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('serializes 24 identical retries into one durable result', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const responses = await Promise.all(Array.from({ length: 24 }, () => post(f, body)))
    expect(responses.filter(response => response.status === 201)).toHaveLength(1)
    expect(responses.filter(response => response.status === 200)).toHaveLength(23)
    const results = await Promise.all(responses.map(async response => (await response.json()).data))
    expect(new Set(results.map(result => result.applicationId)).size).toBe(1)
    expect(await count(f)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  }, 30000)
  it('serializes 24 distinct commands against the same receipt and rejects stale competing quotes', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const responses = await Promise.all(Array.from({ length: 24 }, () => post(f, { ...body, commandKey: randomUUID() })))
    expect(responses.filter(response => response.status === 201)).toHaveLength(1)
    expect(responses.filter(response => response.status === 409)).toHaveLength(23)
    expect(await count(f)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  }, 30000)
  for (const table of ['audit_logs_business', 'outbox_events']) it('rolls back every money and plan write if ' + table + ' fails, then retries the original intent', async () => {
    const f = await fixture(), own = await invoice(f), plan = await planFor(f, own.id)
    const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN atomic bank benefit fixture', type: 'CREDIT_PACK', status: 'ACTIVE' } })
    await db.invoice.update({ where: { id: own.id }, data: { sourceType: 'PACKAGE', sourceId: offering.id } })
    const entitlement = await db.entitlement.create({ data: { organizationId: f.org, customerId: f.payer, offeringId: offering.id, invoiceId: own.id,
      initialCredits: 10, remainingCredits: 0, status: 'PENDING' } })
    const confirmed = await input(f, own.id)
    const fault = { name: 'bank_cmd_fault_' + randomUUID().replaceAll('-', ''), table }; faults.push(fault)
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault.name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' THEN RAISE EXCEPTION 'STUVIN declared bank command fault'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault.name} BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fault.name}()`)
    const response = await post(f, confirmed)
    expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: 'BANK_APPLICATION_RETRY_REQUIRED' })
    expect(await count(f)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PENDING')
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_APPLICATION_COMMITTED' } })).toBe(0)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.tuitionLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).toMatchObject({ status: 'ACTIVE', version: plan.version })
    expect(await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toMatchObject({ status: 'PENDING', remainingCredits: 0 })
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
    await dropFault(fault)
    expect((await post(f, confirmed)).status).toBe(201)
  })
  it('does not take over an active provider attempt', async () => {
    const f = await fixture(), own = await invoice(f)
    await db.paymentAttempt.create({ data: { organizationId: f.org, invoiceId: own.id, provider: 'STRIPE', amount: '100000', currency: 'VND', status: 'UNKNOWN', idempotencyKey: randomUUID() } })
    expect((await getQuote(f, own.id)).status).toBe(409); expect(await count(f)).toBe(0)
  })
  it('fences current permissions in the transaction and refuses privileged database identities', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const revoked = new BankApplicationService(async tx => {
      await tx.membership.updateMany({ where: { organizationId: f.org, userId: f.actor }, data: { deletedAt: new Date() } })
      await requirePermission(f.actor, f.org, 'finance.write', tx)
    })
    await expect(revoked.apply(f.org, f.actor, f.receipt.id, body)).rejects.toThrow()
    const privileged = new BankApplicationService(async () => {}, owner)
    await expect(privileged.apply(f.org, f.actor, f.receipt.id, body)).rejects.toMatchObject({ code: 'BANK_APPLICATION_TENANT_ROLE_REQUIRED' })
    expect(await count(f)).toBe(0)
  })
  it('allocates actual bank money across installments and settles at application time', async () => {
    const f = await fixture(), own = await invoice(f)
    const plan = await planFor(f, own.id)
    const first = await post(f, await input(f, own.id, '50000')); expect(first.status).toBe(201)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('ACTIVE')
    const second = await post(f, await input(f, own.id, '50000')); expect(second.status).toBe(201)
    const result = (await second.json()).data
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('COMPLETED')
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.tuitionLedgerEntry.count({ where: { organizationId: f.org, type: 'CREDIT_PAYMENT' } })).toBe(2)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).paidAt?.toISOString()).toBe(result.appliedAt)
    const installments = await db.paymentPlanInstallment.findMany({ where: { organizationId: f.org } })
    expect(installments.every(row => row.paidAt && row.paidAt > f.receipt.receivedAt)).toBe(true)
  })
  it('grants package credits only at full settlement and does not grant them twice on replay', async () => {
    const f = await fixture(), own = await invoice(f)
    const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN bank-funded package', type: 'CREDIT_PACK', status: 'ACTIVE' } })
    await db.invoice.update({ where: { id: own.id }, data: { sourceType: 'PACKAGE', sourceId: offering.id, pricingSourceType: 'OFFERING', pricingSourceId: offering.id } })
    const entitlement = await db.entitlement.create({ data: { organizationId: f.org, customerId: f.payer, offeringId: offering.id, invoiceId: own.id,
      initialCredits: 10, remainingCredits: 0, status: 'PENDING' } })
    expect((await post(f, await input(f, own.id, '50000'))).status).toBe(201)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).status).toBe('PENDING')
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
    const body = await input(f, own.id, '50000')
    expect((await post(f, body)).status).toBe(201); expect((await post(f, body)).status).toBe(200)
    expect(await db.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toMatchObject({ status: 'ACTIVE', remainingCredits: 10 })
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org, type: 'CREDIT_GRANTED' } })).toBe(1)
  })
  it('keeps a tuition booking pending until full bank application and records its actual activation time', async () => {
    const f = await fixture(), own = await invoice(f, '150000'), starts = new Date(Date.now() + 86400000)
    const schedule = await db.classSchedule.create({ data: { organizationId: f.org, name: 'STUVIN bank-funded class', startAt: starts,
      endAt: new Date(starts.getTime() + 3600000), maxCapacity: 4, enrollmentFeeAmount: '150000', enrollmentFeeCurrency: 'VND' } })
    const enrollment = await db.enrollment.create({ data: { organizationId: f.org, customerProfileId: f.payer, classScheduleId: schedule.id, status: 'BOOKED',
      enrollmentFeeAmountSnapshot: '150000', enrollmentFeeCurrencySnapshot: 'VND', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    await db.invoice.update({ where: { id: own.id }, data: { sourceType: 'ENROLLMENT', sourceId: enrollment.id, sourceKey: `enrollment:${enrollment.id}:activation`,
      pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    expect((await post(f, await input(f, own.id, '50000'))).status).toBe(201)
    expect((await db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).status).toBe('BOOKED')
    const response = await post(f, await input(f, own.id, '100000')); expect(response.status).toBe(201)
    const result = (await response.json()).data
    const active = await db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } })
    expect(active.status).toBe('ACTIVE'); expect(active.activatedAt?.toISOString()).toBe(result.appliedAt)
    expect(await db.attendanceRecord.count({ where: { organizationId: f.org } })).toBe(0)
  })
  for (const status of ['EXPIRED', 'FAILED', 'CANCELLED'] as const) it(`does not activate tuition through a linked ${status} online checkout`, async () => {
    const f = await fixture(), own = await invoice(f), starts = new Date(Date.now() + 86400000)
    const schedule = await db.classSchedule.create({ data: { organizationId: f.org, name: 'STUVIN linked checkout class', startAt: starts,
      endAt: new Date(starts.getTime() + 3600000), maxCapacity: 4, enrollmentFeeAmount: '100000', enrollmentFeeCurrency: 'VND' } })
    const enrollment = await db.enrollment.create({ data: { organizationId: f.org, customerProfileId: f.payer, classScheduleId: schedule.id, status: 'BOOKED',
      enrollmentFeeAmountSnapshot: '100000', enrollmentFeeCurrencySnapshot: 'VND', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    await db.invoice.update({ where: { id: own.id }, data: { sourceType: 'ENROLLMENT', sourceId: enrollment.id,
      sourceKey: `enrollment:${enrollment.id}:activation`, pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    const body = await input(f, own.id)
    await db.onlineCheckoutSession.create({ data: { organizationId: f.org, userId: f.actor, customerProfileId: f.payer,
      invoiceId: own.id, classScheduleId: schedule.id, sessionType: 'CLASS_ENROLLMENT', status, totalAmount: '100000', currency: 'VND',
      itemSnapshot: { classScheduleId: schedule.id, totalAmount: '100000', currency: 'VND' } } })
    expect((await getQuote(f, own.id)).status).toBe(409)
    expect((await post(f, body)).status).toBe(409)
    expect(await db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).toMatchObject({ status: 'BOOKED', activatedAt: null })
    expect(await count(f)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({ status: 'PENDING', paidAt: null })
  })
  for (const method of ['bank', 'manual'] as const) for (const identity of ['explicit', 'offering', 'customer', 'pricing-source', 'deleted'] as const)
    it(`keeps ${method} settlement appointment authority scoped to ${identity} identity`, async () => {
      const f = await fixture(), own = await invoice(f)
      const location = await db.location.create({ data: { organizationId: f.org, name: 'STUVIN settlement identity location' } })
      const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN settlement identity service', type: 'SERVICE' } })
      const appointment = await db.appointment.create({ data: { organizationId: f.org, customerProfileId: f.payer, customerId: f.payer,
        locationId: location.id, offeringId: offering.id, startAt: new Date('2027-01-01T03:00:00Z'), endAt: new Date('2027-01-01T04:00:00Z'), durationMinutes: 60 } })
      await db.invoice.update({ where: { id: own.id }, data: { sourceType: 'PACKAGE', sourceId: appointment.id,
        pricingSourceType: identity === 'offering' ? 'OFFERING' : 'APPOINTMENT', pricingSourceId: identity === 'pricing-source' ? randomUUID() : appointment.id } })
      if (identity === 'customer') {
        const other = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN other booking customer' } })
        await db.appointment.update({ where: { id: appointment.id }, data: { customerProfileId: other.id, customerId: other.id } })
      }
      if (identity === 'deleted') await db.appointment.update({ where: { id: appointment.id }, data: { deletedAt: new Date() } })
      if (method === 'bank') expect((await post(f, await input(f, own.id))).status).toBe(201)
      else {
        const h = headers(f), params = { params: Promise.resolve({ id: own.id }) }
        const q = await context.run(h, () => manualQuote(new NextRequest(`http://localhost/api/finance/invoices/${own.id}/confirm-payment`, { headers: h }), params))
        expect(q.status).toBe(200)
        const body = { amount: '100000', currency: 'VND', paymentMethod: 'CASH', confirmed: true, commandKey: randomUUID(), quoteHash: (await q.json()).quoteHash }
        h.set('idempotency-key', body.commandKey)
        const response = await context.run(h, () => manualCollect(new NextRequest(`http://localhost/api/finance/invoices/${own.id}/confirm-payment`, { method: 'POST', headers: h, body: JSON.stringify(body) }), params))
        expect(response.status, JSON.stringify(await response.clone().json())).toBe(200)
      }
      expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
      expect(await db.outboxEvent.count({ where: { organizationId: f.org, idempotencyKey: 'appointment-payment:' + own.id } })).toBe(identity === 'offering' ? 0 : 1)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PAID')
      expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: own.id } })).toBe(1)
    })
  it('retains the original partial result after later bank and manual settlement changes the invoice', async () => {
    const f = await fixture(), own = await invoice(f, '200000'), body = await input(f, own.id, '100000')
    const original = (await (await post(f, body)).json()).data
    expect((await post(f, await input(f, own.id, '50000'))).status).toBe(201)
    const h = headers(f), params = { params: Promise.resolve({ id: own.id }) }
    const q = await context.run(h, () => manualQuote(new NextRequest(`http://localhost/api/finance/invoices/${own.id}/confirm-payment`, { headers: h }), params))
    expect(q.status).toBe(200); const current = await q.json(); expect(current.maximumAmount).toBe('50000.0000')
    const manual = { amount: '50000', currency: 'VND', paymentMethod: 'CASH', confirmed: true, commandKey: randomUUID(), quoteHash: current.quoteHash }
    h.set('idempotency-key', manual.commandKey)
    const paid = await context.run(h, () => manualCollect(new NextRequest(`http://localhost/api/finance/invoices/${own.id}/confirm-payment`, {
      method: 'POST', headers: h, body: JSON.stringify(manual),
    }), params))
    expect(paid.status).toBe(200); expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PAID')
    const replay = await post(f, body); expect(replay.status).toBe(200)
    expect((await replay.json()).data).toEqual({ ...original, replayed: true })
    expect(await count(f)).toBe(2); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(3)
  })
  it('closes an unrecorded intent durably and rejects every late apply or changed cancellation retry', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const response = await cancel(f, body); expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ state: 'CANCELLED', data: { receiptId: f.receipt.id, commandKey: body.commandKey, replayed: false } })
    const replay = await cancel(f, body); expect(replay.status).toBe(200)
    expect((await replay.json()).data.replayed).toBe(true)
    expect((await status(f, body.commandKey)).status).toBe(200)
    expect(await (await status(f, body.commandKey)).json()).toMatchObject({ state: 'CANCELLED' })
    expect((await post(f, body)).status).toBe(409)
    expect((await cancel(f, body, 'STUVIN changed cancellation reason')).status).toBe(409)
    expect(await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await count(f)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_APPLICATION_COMMAND_CANCELLED' } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PENDING')
    const corrected = await input(f, own.id, '50000')
    expect((await post(f, corrected)).status).toBe(201); expect((await post(f, body)).status).toBe(409)
    expect(await count(f)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('returns an already committed payment when cancellation arrives late and never reverses it', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const original = (await (await post(f, body)).json()).data
    const response = await cancel(f, body); expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'COMMITTED', data: { ...original, replayed: true } })
    expect(await count(f)).toBe(1); expect(await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PAID')
  })
  it('serializes 24 apply and cancellation competitors into exactly one terminal command state', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const responses = await Promise.all(Array.from({ length: 24 }, (_, index) => index % 2 ? cancel(f, body) : post(f, body)))
    expect(responses.filter(response => response.status === 201)).toHaveLength(1)
    expect(responses.every(response => [200,201,409].includes(response.status))).toBe(true)
    const applications = await count(f), cancellations = await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })
    expect(applications + cancellations).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(applications)
    const resolved = await (await status(f, body.commandKey)).json()
    expect(resolved.state).toBe(applications ? 'COMMITTED' : 'CANCELLED')
  }, 30000)
  it('rejects a cancelled command at the database boundary even if a writer bypasses the service check', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    expect((await cancel(f, body)).status).toBe(201)
    const closed = await db.bankApplicationCancellation.findFirstOrThrow({ where: { organizationId: f.org } })
    await expect(withTenantContext(f.org, async tx => {
      const id = randomUUID(), amount = new Prisma.Decimal('100000')
      const payment = await tx.payment.create({ data: { organizationId: f.org, invoiceId: own.id, provider: 'SEPAY', amount,
        externalTransactionId: f.receipt.externalTransactionId, receivedAt: f.receipt.receivedAt,
        metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: id, receiptId: f.receipt.id, receiptProofHash: f.receipt.proofHash, currency: 'VND' } } })
      await tx.invoice.update({ where: { id: own.id }, data: { status: 'PAID', paidAt: new Date() } })
      await tx.bankReceiptApplication.create({ data: { id, organizationId: f.org, receiptId: f.receipt.id, invoiceId: own.id, paymentId: payment.id,
        actorId: f.actor, customerProfileId: f.payer, commandKey: body.commandKey, intentHash: closed.intentHash, receiptProofHash: f.receipt.proofHash,
        amount, currency: 'VND', invoiceBalanceBefore: amount, invoiceBalanceAfter: '0', receiptBalanceAfter: '50000', note: body.note,
        result: { applicationId: id, receiptId: f.receipt.id, invoiceId: own.id, paymentId: payment.id, amount: '100000.0000', currency: 'VND',
          invoiceBalanceAfter: '0.0000', receiptBalanceAfter: '50000.0000' } } })
    })).rejects.toThrow('BANK_APPLICATION_COMMAND_CANCELLED')
    expect(await count(f)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: own.id } })).status).toBe('PENDING')
  })
  it('protects cancellation ownership, timestamps, isolation and append-only privileges', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    expect((await cancel(f, body)).status).toBe(201)
    const row = await db.bankApplicationCancellation.findFirstOrThrow({ where: { organizationId: f.org } })
    await db.membership.create({ data: { organizationId: f.org, userId: f.outsider, role: 'ADMIN' } })
    expect((await cancel({ ...f, cookie: f.outsiderCookie, actor: f.outsider }, body)).status).toBe(409)
    expect((await status({ ...f, cookie: f.outsiderCookie, actor: f.outsider }, body.commandKey)).status).toBe(409)
    await expect(withTenantContext(f.org, tx => tx.bankApplicationCancellation.update({ where: { id: row.id }, data: { reason: 'STUVIN attempted rewrite' } }))).rejects.toThrow()
    await expect(withTenantContext(f.org, tx => tx.bankApplicationCancellation.delete({ where: { id: row.id } }))).rejects.toThrow()
    const data = { organizationId: f.org, receiptId: f.receipt.id, actorId: f.actor, commandKey: randomUUID(), intentHash: 'a'.repeat(64), cancellationHash: 'b'.repeat(64), reason: 'STUVIN declared isolation fixture' }
    await expect(withTenantContext(f.org, tx => tx.bankApplicationCancellation.create({ data: { ...data, recordedAt: new Date('2000-01-01T00:00:00Z') } })))
      .rejects.toThrow('BANK_APPLICATION_CANCELLATION_TIME_IS_DATABASE_MANAGED')
    await expect(withTenantContext(f.org, tx => tx.bankApplicationCancellation.create({ data }), undefined,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })).rejects.toThrow('BANK_APPLICATION_READ_COMMITTED_REQUIRED')
    expect(await db.$queryRaw`SELECT has_table_privilege(current_user,'public.bank_application_cancellations','SELECT') readable,
      has_table_privilege(current_user,'public.bank_application_cancellations','INSERT,UPDATE,DELETE,TRUNCATE') mutable`).toEqual([{ readable: true, mutable: false }])
  })
  it('rolls back cancellation if its audit fails and can retry the exact cancellation request', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id)
    const fault = { name: 'bank_cmd_fault_' + randomUUID().replaceAll('-', ''), table: 'audit_logs_business' }; faults.push(fault)
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault.name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' THEN RAISE EXCEPTION 'STUVIN declared cancellation fault'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault.name} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault.name}()`)
    expect((await cancel(f, body)).status).toBe(503)
    expect(await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await (await status(f, body.commandKey)).json()).toEqual({ state: 'NOT_COMMITTED' })
    await dropFault(fault)
    expect((await cancel(f, body)).status).toBe(201); expect((await post(f, body)).status).toBe(409)
  })
  it('rejects missing or changed expected studio/user scope before options, quotes, status, apply or cancel', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id), params = { params: Promise.resolve({ id: f.receipt.id }) }
    for (const mismatch of ['missing', 'studio', 'actor']) {
      const h = headers(f); h.set('idempotency-key', body.commandKey)
      if (mismatch === 'missing') { h.delete(STUDIO_SCOPE_HEADERS.organization); h.delete(STUDIO_SCOPE_HEADERS.viewer) }
      if (mismatch === 'studio') h.set(STUDIO_SCOPE_HEADERS.organization, 'STUVIN-other-studio')
      if (mismatch === 'actor') h.set(STUDIO_SCOPE_HEADERS.viewer, f.outsider)
      const responses = await context.run(h, () => Promise.all([
        options(new NextRequest('http://localhost/api/bank/application-options', { headers: h }), params),
        quote(new NextRequest('http://localhost/api/bank/quote?invoiceId=' + own.id, { headers: h }), params),
        commandStatus(new NextRequest('http://localhost/api/bank/status', { headers: h }), { params: Promise.resolve({ id: f.receipt.id, key: body.commandKey }) }),
        apply(new NextRequest('http://localhost/api/bank/apply', { method: 'POST', headers: h, body: JSON.stringify(body) }), params),
        cancelCommand(new NextRequest('http://localhost/api/bank/cancel', { method: 'POST', headers: h, body: JSON.stringify({ ...body, cancelled: true, cancellationReason: 'STUVIN stale scope fixture' }) }), params),
      ]))
      expect(responses.every(response => response.status === 409)).toBe(true)
      expect(await responses[0]!.json()).toMatchObject({ code: 'STUDIO_CONTEXT_CHANGED' })
    }
    expect(await count(f)).toBe(0); expect(await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not resolve or close an old intent after the actual session or studio changes', async () => {
    const f = await fixture(), own = await invoice(f), body = await input(f, own.id), foreign = await fixture()
    await db.membership.create({ data: { organizationId: f.org, userId: f.outsider, role: 'ADMIN' } })
    await db.membership.create({ data: { organizationId: foreign.org, userId: f.actor, role: 'ADMIN' } })
    for (const changed of ['session', 'studio']) {
      const h = headers(f); h.set('idempotency-key', body.commandKey)
      if (changed === 'session') h.set('cookie', f.outsiderCookie)
      else h.set('x-org-id', foreign.org)
      const responses = await context.run(h, () => Promise.all([
        commandStatus(new NextRequest('http://localhost/api/bank/status', { headers: h }), { params: Promise.resolve({ id: f.receipt.id, key: body.commandKey }) }),
        apply(new NextRequest('http://localhost/api/bank/apply', { method: 'POST', headers: h, body: JSON.stringify(body) }), { params: Promise.resolve({ id: f.receipt.id }) }),
        cancelCommand(new NextRequest('http://localhost/api/bank/cancel', { method: 'POST', headers: h, body: JSON.stringify({ ...body, cancelled: true, cancellationReason: 'STUVIN changed session fixture' }) }), { params: Promise.resolve({ id: f.receipt.id }) }),
      ]))
      expect(responses.every(response => response.status === 409)).toBe(true)
    }
    expect(await count(f)).toBe(0); expect(await db.bankApplicationCancellation.count({ where: { organizationId: f.org } })).toBe(0)
  })
})
