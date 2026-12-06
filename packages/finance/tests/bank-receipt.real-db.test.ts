/** Real PostgreSQL tenant roles; signed deliveries use only an isolated fixture credential. */
import { createHmac, randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { Prisma, PrismaClient, prisma, withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { EventBus } from '@stuvin/events'
import { BankReceiptReadService, FinanceService, InvoiceRepository, PaymentRepository, PaymentTransactionRepository,
  PaymentProviderAccountRepository, SepayAdapter, readRecordedCashReport, readFinanceOverview } from '../src/index.ts'
import { recordAuthenticatedBankReceipt } from '../src/bank-receipt.ts'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Authenticated bank receipt cash, evidence and tenant visibility', () => {
  const { it, track, drain } = drainedTest(), prefix = `bank_receipt_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], key = Buffer.alloc(32, 7), secret = 'STUVIN isolated bank journal credential'
  let db: PrismaClient, owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! }); owner = new PrismaClient()
    expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`
      const where = { organizationId: { in: organizations } }
      await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where }); await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where });
      await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where }); await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
      await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where })
      await tx.instructorProfile.deleteMany({ where }); await tx.staffProfile.deleteMany({ where })
      await tx.offering.deleteMany({ where }); await tx.location.deleteMany({ where })
      await tx.customerProfile.deleteMany({ where }); await tx.paymentProviderAccount.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } })
    }) } finally { await db?.$disconnect(); await owner?.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, accountId = `${org}_account`, bankAccount = '9' + randomUUID().replaceAll('-', '').slice(0, 20)
    organizations.push(org)
    await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN bank receipt fixture', currency: 'USD' } })
    await db.paymentProviderAccount.create({ data: { id: accountId, organizationId: org, provider: 'SEPAY', bankAccount, bankCode: 'MB',
      encryptedSecret: encrypt(secret, key, 'fixture-v1', { organizationId: org, providerAccountId: accountId, provider: 'SEPAY' }) } })
    const routing = db as unknown as TenantPrismaClient
    const service = new FinanceService(new InvoiceRepository(routing), new PaymentRepository(routing), new PaymentProviderAccountRepository(routing),
      new SepayAdapter(), new EventBus(), key, new PaymentTransactionRepository(routing),
      (organizationId, run) => withTenantContext(organizationId, tx => { const tenant = tx as unknown as TenantPrismaClient
        return run({ invoiceRepo: new InvoiceRepository(tenant), paymentRepo: new PaymentRepository(tenant), transactionRepo: new PaymentTransactionRepository(tenant) }) }))
    const id = Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 10), 16)
    async function deliver(amount = 500000, extra: Record<string, unknown> = {}, transactionId = id, targetService = service) {
      const raw = Buffer.from(JSON.stringify({ id: transactionId, gateway: 'MB', transactionDate: '2026-10-21T11:08:33+07:00', accountNumber: bankAccount,
        transferType: 'in', transferAmount: amount, content: 'STUVIN declared unmatched receipt', ...extra }))
      const timestamp = String(Math.floor(Date.now()/1000)), headers = { 'x-sepay-timestamp': timestamp,
        'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp+'.').update(raw).digest('hex') }
      return targetService.handleSepayWebhook(raw, headers)
    }
    const cash = (currency = 'VND', extra = {}) => withTenantContext(org, tx => readRecordedCashReport(tx, { organizationId: org, currency,
      from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-11-01T00:00:00Z'), ...extra }))
    const list = (input = {}) => new BankReceiptReadService().list(org, `${org}_actor`, input, async tx => {
      expect(await tx.$queryRaw`SELECT current_user AS role`).toEqual([{ role: 'stuvin_app' }])
    })
    return { org, accountId, bankAccount, id, deliver, cash, list }
  }
  async function invoice(org: string, foreignCustomer?: string) {
    const id = randomUUID(), code = 'STV' + randomUUID().replaceAll('-', '').slice(0, 10).replaceAll('0', 'Z').replaceAll('1', 'Y').toUpperCase()
    return db.invoice.create({ data: { id, organizationId: org, sourceType: 'MANUAL', sourceId: id, sourceKey: id, pricingSourceType: 'MANUAL', pricingSourceId: id,
      description: 'STUVIN bank obligation fixture', paymentCode: code, amount: '100000', currency: 'VND', ...(foreignCustomer ? { customerProfileId: foreignCustomer } : {}) } })
  }
  async function requestedAppointment(org: string, customerId: string, notes: string) {
    const location = await db.location.create({ data: { organizationId: org, name: 'STUVIN payment identity location' } })
    const offering = await db.offering.create({ data: { organizationId: org, name: 'STUVIN payment identity service ' + randomUUID(), type: 'SERVICE' } })
    return db.appointment.create({ data: { organizationId: org, customerProfileId: customerId, customerId,
      offeringId: offering.id, locationId: location.id, startAt: new Date('2027-01-01T03:00:00Z'),
      endAt: new Date('2027-01-01T04:00:00Z'), durationMinutes: 60, priceAmount: '100000', currency: 'VND', notes } })
  }
  async function packageInvoice(org: string) {
    const payer = await db.customerProfile.create({ data: { organizationId: org, fullName: 'STUVIN invoice owner' } })
    const inv = await invoice(org, payer.id)
    await db.invoice.update({ where: { id: inv.id }, data: { sourceType: 'PACKAGE', pricingSourceType: 'OFFERING' } })
    return { inv, payer }
  }
  it('never treats an invoice ID in editable appointment notes as payment authority', async () => {
    const f = await fixture(), { inv, payer } = await packageInvoice(f.org)
    const appointment = await requestedAppointment(f.org, payer.id, `STUVIN customer note mentions ${inv.id}`)
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid', invoiceId: inv.id })
    expect(await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).toMatchObject({ status: 'REQUESTED', confirmedAt: null, version: 1 })
    expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: inv.id } })).toBe(1)
    expect((await f.cash()).gross.toString()).toBe('100000')
  })
  it('does not infer appointment ownership from an offering invoice source ID collision', async () => {
    const f = await fixture(), { inv, payer } = await packageInvoice(f.org)
    const appointment = await requestedAppointment(f.org, payer.id, 'STUVIN declared independent booking')
    await db.invoice.update({ where: { id: inv.id }, data: { sourceId: appointment.id, pricingSourceId: appointment.id } })
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid' })
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
  })
  it('keeps unrelated notes out of an explicitly linked appointment settlement', async () => {
    const f = await fixture(), { inv, payer } = await packageInvoice(f.org)
    const linked = await requestedAppointment(f.org, payer.id, 'STUVIN declared linked booking')
    const unrelated = await requestedAppointment(f.org, payer.id, `STUVIN editable reference ${inv.id}`)
    await db.invoice.update({ where: { id: inv.id }, data: { sourceId: linked.id, pricingSourceType: 'APPOINTMENT', pricingSourceId: linked.id } })
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid' })
    expect((await db.appointment.findUniqueOrThrow({ where: { id: linked.id } })).status).toBe('REQUESTED')
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, idempotencyKey: 'appointment-payment:' + inv.id } })).toBe(1)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: unrelated.id } })).status).toBe('REQUESTED')
    expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: inv.id } })).toBe(1)
  })
  for (const invalid of ['customer', 'pricing-source', 'deleted'] as const) it(`does not confirm a linked appointment with invalid ${invalid} identity`, async () => {
    const f = await fixture(), { inv, payer } = await packageInvoice(f.org)
    const appointment = await requestedAppointment(f.org, payer.id, 'STUVIN explicit payment identity fixture')
    await db.invoice.update({ where: { id: inv.id }, data: { sourceId: appointment.id, pricingSourceType: 'APPOINTMENT',
      pricingSourceId: invalid === 'pricing-source' ? randomUUID() : appointment.id } })
    if (invalid === 'customer') {
      const other = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN other booking owner' } })
      await db.appointment.update({ where: { id: appointment.id }, data: { customerProfileId: other.id, customerId: other.id } })
    }
    if (invalid === 'deleted') await db.appointment.update({ where: { id: appointment.id }, data: { deletedAt: new Date() } })
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid' })
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
    expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: inv.id } })).toBe(1)
    expect((await f.cash()).gross.toString()).toBe('100000')
  })
  for (const reason of ['inactive-instructor', 'changed-price'] as const) it(`keeps received money without directly confirming a booking with ${reason}`, async () => {
    const f = await fixture(), { inv, payer } = await packageInvoice(f.org)
    const appointment = await requestedAppointment(f.org, payer.id, 'STUVIN payment eligibility fixture')
    const staff = await db.staffProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN payment eligibility staff' } })
    const instructor = await db.instructorProfile.create({ data: { organizationId: f.org, staffProfileId: staff.id, fullName: staff.fullName,
      status: reason === 'inactive-instructor' ? 'INACTIVE' : 'ACTIVE' } })
    await db.appointment.update({ where: { id: appointment.id }, data: { instructorProfileId: instructor.id, priceAmount: reason === 'changed-price' ? '200000' : '100000' } })
    await db.invoice.update({ where: { id: inv.id }, data: { sourceId: appointment.id, pricingSourceType: 'APPOINTMENT', pricingSourceId: appointment.id } })
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid' })
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
    expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: inv.id } })).toBe(1)
    expect((await f.cash()).gross.toString()).toBe('100000')
  })
  it('counts authenticated unmatched cash, audit and outbox once while preserving decimal strings', async () => {
    const f = await fixture(); await f.deliver()
    const cash = await f.cash(), list = await f.list()
    expect(cash.gross.toString()).toBe('500000'); expect(cash.net?.toString()).toBe('500000')
    expect(cash.unappliedBankBalance?.toString()).toBe('500000'); expect(cash.unappliedBankCount).toBe(1)
    expect(cash.categories).toMatchObject([{ key: 'UNAPPLIED_BANK_FUNDS', transactionCount: 1 }])
    expect(list.data).toMatchObject([{ amount: '500000.0000', unappliedAmount: '500000.0000', status: 'UNAPPLIED', accountSuffix: f.bankAccount.slice(-4), customerId: null }])
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_AUTHENTICATED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_recorded' } })).toBe(1)
    expect(JSON.stringify(list)).not.toContain(f.bankAccount); expect(JSON.stringify(list)).not.toContain('encryptedSecret')
    expect(list.data[0]!.recordedAt).not.toBeNull()
  })
  it('does not double count the exact receipt and its applied Payment', async () => {
    const f = await fixture(), inv = await invoice(f.org)
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid', invoiceId: inv.id })
    const cash = await f.cash(), list = await f.list({ status: 'APPLIED' })
    expect(cash.gross.toString()).toBe('100000'); expect(cash.unappliedBankBalance?.toString()).toBe('0'); expect(cash.unappliedBankCount).toBe(0)
    expect(cash.categories).toMatchObject([{ key: 'MANUAL', transactionCount: 1 }])
    expect(list.data).toMatchObject([{ status: 'APPLIED', invoiceId: inv.id, unappliedAmount: '0.0000' }])
    expect(list.data[0]!.paymentId).toBeTruthy()
  })
  it('keeps foreign tenant receipts invisible through Prisma, raw SQL and the paginated reader', async () => {
    const f = await fixture(), foreign = await fixture(); await f.deliver()
    expect(await withTenantContext(foreign.org, tx => tx.bankReceipt.findMany({ where: { organizationId: f.org } }))).toEqual([])
    expect(await withTenantContext(foreign.org, tx => tx.$queryRaw`SELECT id FROM bank_receipts WHERE "organizationId"=${f.org}`)).toEqual([])
    expect(await prisma.$queryRaw`SELECT id FROM bank_receipts WHERE "organizationId"=${f.org}`).toEqual([])
    expect((await foreign.list()).pagination.total).toBe(0)
  })
  it('retains verified historical cash after receiving account rotation or deactivation', async () => {
    const f = await fixture(); await f.deliver()
    await db.paymentProviderAccount.update({ where: { id: f.accountId }, data: { bankAccount: f.bankAccount+'7', isActive: false } })
    expect((await f.cash()).net?.toString()).toBe('500000')
    expect((await f.list()).data[0]).toMatchObject({ accountSuffix: f.bankAccount.slice(-4), status: 'UNAPPLIED' })
  })
  it('uses received date for recorded cash and lifetime unapplied balance, including an exclusive cutoff', async () => {
    const f = await fixture(); await f.deliver()
    const end = new Date('2026-10-21T04:08:33Z')
    expect((await f.cash('VND', { to: end })).gross.toString()).toBe('500000')
    const excluded = await f.cash('VND', { to: end, toExclusive: true })
    expect(excluded.gross.toString()).toBe('0'); expect(excluded.unappliedBankBalance?.toString()).toBe('0')
    const later = await f.cash('VND', { from: new Date('2026-10-22T00:00:00Z') })
    expect(later.gross.toString()).toBe('0'); expect(later.unappliedBankBalance?.toString()).toBe('500000')
  })
  it('assigns received cash to the requested local reporting day without inventing a payer', async () => {
    const f = await fixture(); await f.deliver(500000, { transactionDate: '2026-10-22T00:30:00+07:00' })
    const cash = await f.cash('VND', { dailyTimeZone: 'Asia/Ho_Chi_Minh' })
    expect(cash.daily.find(d => d.date === '2026-10-22')!.gross.toString()).toBe('500000')
    expect(cash.daily.find(d => d.date === '2026-10-21')!.gross.toString()).toBe('0'); expect(cash.customers).toEqual([])
  })
  it('keeps VND receipts out of USD totals and discovers VND in a USD studio overview', async () => {
    const f = await fixture(), now = new Date()
    await f.deliver(500000, { transactionDate: now.toISOString() })
    const usd = await f.cash('USD', { from: new Date(now.getTime() - 86400_000), to: new Date(now.getTime() + 86400_000) })
    expect(usd.gross.toString()).toBe('0'); expect(usd.unappliedBankBalance?.toString()).toBe('0'); expect(usd.excludedCurrencyPaymentCount).toBe(1)
    const overview = await withTenantContext(f.org, tx => readFinanceOverview(tx, f.org))
    expect(overview.currencies).toMatchObject([{ currency: 'USD', recordedCash: '0.0000' }, { currency: 'VND', recordedCash: '500000.0000', unappliedBankBalance: '500000.0000' }])
  })
  it('shows legacy unmatched evidence as unverified and leaves the cash balance unknown', async () => {
    const f = await fixture()
    await db.paymentTransaction.create({ data: { organizationId: f.org, provider: 'SEPAY', externalTransactionId: `${f.id}_legacy`, amount: '600000', currency: 'VND', outcome: 'UNMATCHED', receivedAt: new Date('2026-10-21T04:08:33Z') } })
    const cash = await f.cash(), list = await f.list({ status: 'REVIEW' })
    expect(cash.gross.toString()).toBe('0'); expect(cash.net).toBeNull(); expect(cash.unappliedBankBalance).toBeNull(); expect(cash.bankReviewCount).toBe(1)
    expect(list.legacyUnverifiedCount).toBe(1); expect(list.data).toMatchObject([{ status: 'UNVERIFIED', bankReceiptId: null, recordedAt: null, unappliedAmount: null }])
    expect((await f.list({ status: 'UNAPPLIED' })).pagination.total).toBe(0)
  })
  it('masks a malformed legacy foreign invoice reference in both authenticated and unverified projections', async () => {
    const f = await fixture(), other = await fixture(), inv = await invoice(other.org)
    const raw = await db.paymentTransaction.create({ data: { organizationId: f.org, invoiceId: inv.id, provider: 'SEPAY', externalTransactionId: `${f.id}_foreign`, amount: '600000', currency: 'VND', outcome: 'UNMATCHED', receivedAt: new Date(), rawPayload: { accountNumber: f.bankAccount, transferType: 'in' } } })
    expect((await f.list()).data[0]!.invoiceId).toBeNull()
    const account = await db.paymentProviderAccount.findUniqueOrThrow({ where: { id: f.accountId } })
    await withTenantContext(f.org, tx => recordAuthenticatedBankReceipt(tx, raw, { providerAccountId: f.accountId, accountVersion: account.updatedAt, bodyHash: 'a'.repeat(64) }))
    const authenticated = await f.list()
    expect(authenticated.data[0]!.invoiceId).toBeNull(); expect(JSON.stringify(authenticated)).not.toContain(inv.id)
  })
  it('paginates and filters actual receipts with literal search characters and no foreign rows', async () => {
    const f = await fixture()
    for (let i = 0; i < 3; i++) await f.deliver(100+i, {}, f.id+i)
    const first = await f.list({ pageSize: 2 }), second = await f.list({ pageSize: 2, page: 2 })
    expect(first.pagination).toMatchObject({ total: 3, totalPages: 2 }); expect(first.data).toHaveLength(2); expect(second.data).toHaveLength(1)
    expect(new Set([...first.data,...second.data].map(r => r.id)).size).toBe(3)
    expect((await f.list({ search: String(f.id+1) })).data).toMatchObject([{ externalTransactionId: String(f.id+1) }])
    expect((await f.list({ search: "%' OR 1=1 --" })).pagination.total).toBe(0)
  })
  it('executes authorization within the tenant transaction and propagates denial without leaking rows', async () => {
    const f = await fixture(); await f.deliver()
    await expect(new BankReceiptReadService().list(f.org, 'denied_actor', {}, async tx => {
      expect(await tx.$queryRaw`SELECT current_setting('app.current_organization_id') AS org`).toEqual([{ org: f.org }]); throw new Error('Denied fixture authority')
    })).rejects.toThrow('Denied fixture authority')
  })
  it('rejects updates and deletes by both runtime roles, and guards privileged accidental evidence edits', async () => {
    const f = await fixture(); await f.deliver()
    const b = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: f.org } })
    await expect(withTenantContext(f.org, tx => tx.bankReceipt.update({ where: { id: b.id }, data: { amount: '1' } }))).rejects.toThrow()
    await expect(db.bankReceipt.delete({ where: { id: b.id } })).rejects.toThrow()
    await expect(owner.bankReceipt.update({ where: { id: b.id }, data: { proofHash: 'b'.repeat(64) } })).rejects.toThrow('IMMUTABLE_BANK_RECEIPT')
    await expect(withTenantContext(f.org, tx => tx.paymentTransaction.update({ where: { id: b.transactionId }, data: { amount: '1' } }))).rejects.toThrow('IMMUTABLE_AUTHENTICATED_BANK_FACT')
    expect((await f.cash()).gross.toString()).toBe('500000')
  })
  it('rejects stale account versions and client-controlled recognition timestamps atomically', async () => {
    const f = await fixture(), account = await db.paymentProviderAccount.findUniqueOrThrow({ where: { id: f.accountId } })
    const raw = await db.paymentTransaction.create({ data: { organizationId: f.org, provider: 'SEPAY', externalTransactionId: String(f.id), amount: '500000', currency: 'VND', outcome: 'UNMATCHED', receivedAt: new Date(), rawPayload: { accountNumber: f.bankAccount, transferType: 'in' } } })
    await expect(withTenantContext(f.org, tx => recordAuthenticatedBankReceipt(tx, raw, { providerAccountId: f.accountId, accountVersion: new Date(0), bodyHash: 'a'.repeat(64) }))).rejects.toThrow('BANK_RECEIPT_BINDING_MISMATCH')
    await expect(withTenantContext(f.org, tx => tx.bankReceipt.create({ data: { organizationId: f.org, transactionId: raw.id, providerAccountId: f.accountId, provider: 'SEPAY', externalTransactionId: String(f.id), amount: new Prisma.Decimal('500000'), currency: 'VND', receivedAt: raw.receivedAt, accountVersion: account.updatedAt, bodyHash: 'a'.repeat(64), proofHash: 'b'.repeat(64), recordedAt: new Date(0) } }))).rejects.toThrow('BANK_RECEIPT_RECOGNITION_IS_DATABASE_MANAGED')
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rolls back raw fact, bank receipt and event when the audit cannot be persisted', async () => {
    const f = await fixture(), fault = `bank_audit_${randomUUID().replaceAll('-', '')}`
    try {
      await owner.$transaction([
        owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW.action='BANK_RECEIPT_AUTHENTICATED' THEN RAISE check_violation USING MESSAGE='STUVIN isolated bank audit fault'; END IF; RETURN NEW; END $fn$`),
        owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${fault}()`),
      ])
      await expect(f.deliver()).rejects.toThrow('STUVIN isolated bank audit fault')
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(0)
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${fault}()`),
      ])
    }
  })
  it('does not acknowledge an unrelated unique event conflict as an already persisted bank receipt', async () => {
    const f = await fixture()
    await db.outboxEvent.create({ data: { organizationId: f.org, eventType: 'STUVIN_DECLARED_BANK_CONFLICT_FIXTURE', aggregateType: 'TEST_FIXTURE', aggregateId: f.org,
      idempotencyKey: `bank-receipt:SEPAY:${f.id}`, payload: { declaredFixture: true } } })
    await expect(f.deliver()).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('retains authenticated money and a recoverable command when invoice settlement cannot commit', async () => {
    const f = await fixture(), inv = await invoice(f.org), fault = `bank_settle_${randomUUID().replaceAll('-', '')}`
    try {
      await owner.$transaction([
        owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW."eventType"='PAYMENT_CONFIRMED' THEN RAISE check_violation USING MESSAGE='STUVIN isolated settlement fault'; END IF; RETURN NEW; END $fn$`),
        owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION public.${fault}()`),
      ])
      const response = await f.deliver(100000, { content: inv.paymentCode }).catch(() => null)
      expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('PENDING')
      expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_recorded', status: 'PENDING' } })).toBe(1)
      expect(response).toMatchObject({ outcome: 'recorded', invoiceId: inv.id })
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON outbox_events`),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${fault}()`),
      ])
    }
    expect(await f.deliver(100000, { content: inv.paymentCode })).toMatchObject({ outcome: 'paid', invoiceId: inv.id })
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('records conflicting authenticated amounts once and does not certify an uncertain cash balance', async () => {
    const f = await fixture(); await f.deliver(500000)
    expect(await f.deliver(600000)).toMatchObject({ outcome: 'review_required' })
    expect(await f.deliver(600000)).toMatchObject({ outcome: 'review_required' })
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.paymentTransaction.findFirstOrThrow({ where: { organizationId: f.org } })).amount.toString()).toBe('500000')
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(1)
    const report = await f.cash()
    expect(report.net).toBeNull(); expect(report.unappliedBankBalance).toBeNull(); expect(report.bankReviewCount).toBe(1)
    expect((await f.list({ status: 'REVIEW' })).data).toMatchObject([{ status: 'REVIEW', cashConfirmed: false, reviewReasons: ['DELIVERY_CONFLICT'], unappliedAmount: null }])
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_review_required' } })).toBe(1)
  })
  it('does not reinterpret a changed payment code as authority to pay another invoice', async () => {
    const f = await fixture(), a = await invoice(f.org), b = await invoice(f.org)
    await f.deliver(40000, { content: a.paymentCode })
    expect(await f.deliver(40000, { content: b.paymentCode })).toMatchObject({ outcome: 'review_required' })
    expect((await db.paymentTransaction.findFirstOrThrow({ where: { organizationId: f.org } })).invoiceId).toBe(a.id)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findMany({ where: { organizationId: f.org } })).every(row => row.status === 'PENDING')).toBe(true)
  })
  it('preserves the first authenticated observation time when the provider omits a transaction date', async () => {
    const f = await fixture(); await f.deliver(500000, { transactionDate: undefined })
    const first = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: f.org } })
    expect(await f.deliver(500000, { transactionDate: undefined })).toMatchObject({ outcome: 'duplicate' })
    expect((await db.bankReceipt.findUniqueOrThrow({ where: { id: first.id } })).receivedAt).toEqual(first.receivedAt)
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not treat harmless payload enrichment as a second bank capture', async () => {
    const f = await fixture(); await f.deliver()
    expect(await f.deliver(500000, { accumulated: 9000000 })).toMatchObject({ outcome: 'duplicate' })
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await f.cash()).gross.toString()).toBe('500000')
  })
  it('authenticates matching legacy raw evidence on a fresh signed delivery without rewriting the raw fact', async () => {
    const f = await fixture()
    const raw = await db.paymentTransaction.create({ data: { organizationId: f.org, provider: 'SEPAY', externalTransactionId: String(f.id), amount: '500000', currency: 'VND',
      outcome: 'UNMATCHED', receivedAt: new Date('2026-10-21T04:08:33Z'), rawPayload: { transferType: 'in', accountNumber: f.bankAccount } } })
    expect((await f.cash()).net).toBeNull()
    expect(await f.deliver()).toMatchObject({ outcome: 'duplicate' })
    expect(await db.paymentTransaction.findUniqueOrThrow({ where: { id: raw.id } })).toEqual(raw)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await f.cash()).net?.toString()).toBe('500000')
  })
  it('keeps insufficient legacy evidence unverified instead of attaching a guessed bank proof', async () => {
    const f = await fixture()
    await db.paymentTransaction.create({ data: { organizationId: f.org, provider: 'SEPAY', externalTransactionId: String(f.id), amount: '500000', currency: 'VND', outcome: 'UNMATCHED', receivedAt: new Date('2026-10-21T04:08:33Z') } })
    expect(await f.deliver()).toMatchObject({ outcome: 'review_required' })
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await f.list({ status: 'REVIEW' })).data).toMatchObject([{ status: 'REVIEW', evidenceType: 'LEGACY', cashConfirmed: false, reviewReasons: ['LEGACY_PROOF_CONFLICT'] }])
    expect((await f.cash()).bankReviewCount).toBe(1)
  })
  it('keeps a provider identity collision scoped to the authenticated receiving studio', async () => {
    const first = await fixture(), second = await fixture(); await first.deliver()
    expect(await second.deliver(500000, {}, first.id)).toMatchObject({ outcome: 'review_required' })
    expect(await db.bankReceipt.count({ where: { organizationId: second.org } })).toBe(0)
    expect(await db.paymentTransaction.count({ where: { organizationId: second.org } })).toBe(0)
    const list = await second.list({ status: 'REVIEW' })
    expect(list.data).toMatchObject([{ status: 'REVIEW', evidenceType: 'REVIEW', transactionId: null, bankReceiptId: null }])
    expect(JSON.stringify(list)).not.toContain(first.org)
    expect((await second.cash()).net).toBeNull(); expect((await first.cash()).net?.toString()).toBe('500000')
    const overview = await withTenantContext(second.org,tx => readFinanceOverview(tx,second.org))
    expect(overview.currencies.find(row => row.currency === 'VND')).toMatchObject({ recordedCash: null,unappliedBankBalance: null,bankReviewCount: 1 })
    await second.deliver(500000,{ transactionDate: undefined },first.id)
    await second.deliver(500000,{ transactionDate: undefined },first.id)
    expect(await db.bankReceiptReview.count({ where: { organizationId: second.org } })).toBe(2)
  })
  it('serializes 24 simultaneous real deliveries into one receipt, audit and recovery command', async () => {
    const f = await fixture(), responses = await Promise.all(Array.from({ length: 24 }, () => f.deliver()))
    expect(responses.filter(row => row.outcome === 'not_found')).toHaveLength(1)
    expect(responses.filter(row => row.outcome === 'duplicate')).toHaveLength(23)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_AUTHENTICATED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_recorded' } })).toBe(1)
    expect((await f.cash()).gross.toString()).toBe('500000')
  })
  it('keeps conflict evidence immutable and isolated from other studios', async () => {
    const f = await fixture(), foreign = await fixture(); await f.deliver(); await f.deliver(600000)
    const review = await db.bankReceiptReview.findFirstOrThrow({ where: { organizationId: f.org } })
    expect(await withTenantContext(foreign.org, tx => tx.bankReceiptReview.findMany({ where: { id: review.id } }))).toEqual([])
    await expect(withTenantContext(f.org, tx => tx.bankReceiptReview.update({ where: { id: review.id }, data: { amount: '1' } }))).rejects.toThrow()
    await expect(db.bankReceiptReview.delete({ where: { id: review.id } })).rejects.toThrow()
    await expect(owner.bankReceiptReview.update({ where: { id: review.id }, data: { proofHash: 'b'.repeat(64) } })).rejects.toThrow('IMMUTABLE_BANK_RECEIPT_REVIEW')
  })
  it('applies one exact capture across24 simultaneous authenticated deliveries and two transaction phases', async () => {
    const f = await fixture(), inv = await invoice(f.org)
    const results = await Promise.all(Array.from({ length: 24 },() => f.deliver(100000,{ content: inv.paymentCode })))
    expect(results.filter(row => row.outcome === 'paid')).toHaveLength(1)
    expect(results.every(row => ['paid','duplicate','recorded'].includes(row.outcome))).toBe(true)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org,invoiceId: inv.id } })).toBe(1)
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org,action: 'BANK_RECEIPT_APPLIED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org,eventType: 'PAYMENT_CONFIRMED' } })).toBe(1)
    const cash = await f.cash(); expect(cash.gross.toString()).toBe('100000'); expect(cash.unappliedBankBalance?.toString()).toBe('0')
  })
  it('deduplicates conflicting deliveries whose provider transaction date is omitted', async () => {
    const f = await fixture(); await f.deliver(500000,{ transactionDate: undefined })
    expect(await f.deliver(600000,{ transactionDate: undefined })).toMatchObject({ outcome: 'review_required' })
    expect(await f.deliver(600000,{ transactionDate: undefined })).toMatchObject({ outcome: 'review_required' })
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org,eventType: 'billing.bank_receipt_review_required' } })).toBe(1)
  })
  it('refuses a privileged routing client used as a bank business writer without tenant handoff', async () => {
    const f = await fixture(), routing = db as unknown as TenantPrismaClient
    const unsafe = new FinanceService(new InvoiceRepository(routing),new PaymentRepository(routing),new PaymentProviderAccountRepository(routing),
      new SepayAdapter(),new EventBus(),key,new PaymentTransactionRepository(routing))
    await expect(f.deliver(500000,{},f.id,unsafe)).rejects.toThrow('BANK_INGRESS_TENANT_ROLE_REQUIRED')
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('applies 24 concurrent signed exact deliveries to one payment and one complete installment allocation', async () => {
    const f = await fixture(), inv = await invoice(f.org)
    const plan = await db.paymentPlan.create({ data: { organizationId: f.org,invoiceId: inv.id,totalAmount: '100000',status: 'ACTIVE',
      installments: { create: [1,2,3].map((number,index) => ({ organizationId: f.org,installmentNumber: number,amount: index === 2 ? '33334' : '33333',remainingAmount: index === 2 ? '33334' : '33333',dueAt: new Date('2026-10-01T00:00:00Z') })) } } })
    const results = await Promise.all(Array.from({ length: 24 },() => f.deliver(100000,{ content: inv.paymentCode })))
    expect(results.filter(row => row.outcome === 'paid')).toHaveLength(1)
    expect(results.filter(row => row.outcome === 'duplicate')).toHaveLength(23)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(3)
    expect((await db.tuitionLedgerEntry.aggregate({ where: { organizationId: f.org },_sum: { amount: true } }))._sum.amount?.toString()).toBe('-100000')
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('COMPLETED')
    expect((await f.cash()).gross.toString()).toBe('100000'); expect((await f.cash()).unappliedBankBalance?.toString()).toBe('0')
  })

  it('settles zero-value schedule periods without inventing zero-value payment allocations', async () => {
    const f = await fixture(), inv = await invoice(f.org)
    await db.invoice.update({ where: { id: inv.id },data: { amount: '1' } })
    const plan = await db.paymentPlan.create({ data: { organizationId: f.org,invoiceId: inv.id,totalAmount: '1',status: 'ACTIVE',
      installments: { create: ['0','0','1'].map((amount,index) => ({ organizationId: f.org,installmentNumber: index+1,amount,remainingAmount: amount,dueAt: new Date('2026-10-01T00:00:00Z') })) } } })
    expect(await f.deliver(1,{ content: inv.paymentCode })).toMatchObject({ outcome: 'paid' })
    expect((await db.paymentPlanInstallment.findMany({ where: { planId: plan.id } })).every(row => row.status === 'PAID' && row.remainingAmount.isZero())).toBe(true)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await f.cash()).gross.toString()).toBe('1')
  })

})
