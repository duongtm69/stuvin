/** Real PostgreSQL constraints and HMAC-authenticated local fixtures; no provider delivery is claimed. */
import { createHmac, randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { Prisma, PrismaClient, withTenantContext, type BankReceipt, type TenantPrismaClient } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { EventBus } from '@stuvin/events'
import { FinanceService, InvoiceRepository, PaymentRepository, PaymentTransactionRepository, PaymentProviderAccountRepository,
  SepayAdapter, readRecordedCashReport, BankReceiptReadService } from '../src/index.ts'
import { readMemberInvoiceCashBalance } from '../src/member-invoice-cash.ts'
import { readInvoiceBankReconciliation } from '../src/invoice-bank-reconciliation.ts'
import { InvoiceCollectionService } from '../src/invoice-collection.service.ts'
import { readInvoiceReminderProof } from '../src/invoice-reminder-policy.ts'
import { readFinanceOverview } from '../src/finance-overview.ts'
import { settleExactBankReceipt, markBankReceiptSettlementReview } from '../src/bank-receipt-settlement.ts'
import { verifyPaidInvoiceBalance } from '../src/subscription/manual-plan-snapshot.ts'
import { loadTuitionProof, TuitionRosterService } from '../src/tuition-roster.service.ts'
import { TuitionCollectionService } from '../src/tuition-collection.service.ts'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Bank receipt application journal, atomic caps and canonical cash projection', () => {
  const { it, track, drain } = drainedTest(), prefix = 'bank_app_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = [], key = Buffer.alloc(32, 17), secret = 'STUVIN declared bank application credential'
  let db: PrismaClient, owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! }); owner = new PrismaClient()
    expect((await db.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') AS ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: organizations } }
      await tx.bankReceiptApplication.deleteMany({ where }); await tx.paymentPlanCommand.deleteMany({ where })
      await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where })
      await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
      await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where })
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
      await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.enrollment.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
      await tx.paymentProviderAccount.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }, { maxWait: 10000, timeout: 20000 }) } finally { await db?.$disconnect(); await owner?.$disconnect() }
  })
  async function fixture(amount = 150000) {
    const org = prefix + '_' + sequence++, actor = org + '_actor', payer = org + '_payer', accountId = org + '_account'
    const suffix = randomUUID().replaceAll('-', ''), bankAccount = '99' + BigInt('0x' + suffix).toString().slice(0, 18)
    organizations.push(org); users.push(actor)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN bank application fixture', currency: 'VND', planTier: 'SCALE' } })
      await tx.user.create({ data: { id: actor, name: 'STUVIN application operator', email: actor + '@example.invalid' } })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: payer, organizationId: org, fullName: 'STUVIN application payer' } })
      await tx.paymentProviderAccount.create({ data: { id: accountId, organizationId: org, provider: 'SEPAY', bankAccount, bankCode: 'MB',
        encryptedSecret: encrypt(secret, key, 'fixture-v1', { organizationId: org, providerAccountId: accountId, provider: 'SEPAY' }) } })
    })
    const routing = db as unknown as TenantPrismaClient
    const service = new FinanceService(new InvoiceRepository(routing), new PaymentRepository(routing), new PaymentProviderAccountRepository(routing), new SepayAdapter(),
      new EventBus(), key, new PaymentTransactionRepository(routing), (organizationId, run) => withTenantContext(organizationId, tx => {
        const tenant = tx as unknown as TenantPrismaClient
        return run({ invoiceRepo: new InvoiceRepository(tenant), paymentRepo: new PaymentRepository(tenant), transactionRepo: new PaymentTransactionRepository(tenant) })
      }))
    const body = Buffer.from(JSON.stringify({ id: Number.parseInt(suffix.slice(0, 10), 16), gateway: 'MB', accountNumber: bankAccount,
      transferType: 'in', transferAmount: amount, transactionDate: new Date(Date.now() - 1000).toISOString(), content: 'STUVIN unmatched application fixture' }))
    const timestamp = String(Math.floor(Date.now() / 1000))
    expect(await service.handleSepayWebhook(body, { 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex') })).toMatchObject({ outcome: 'not_found' })
    const receipt = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: org } })
    return { org, actor, payer, receipt }
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>
  async function invoice(f: Fixture, amount = '100000', payer = f.payer) {
    const id = randomUUID()
    return db.invoice.create({ data: { id, organizationId: f.org, customerProfileId: payer, sourceType: 'MANUAL', sourceId: id, sourceKey: id,
      pricingSourceType: 'MANUAL', pricingSourceId: id, paymentCode: id, description: 'STUVIN application obligation', amount, currency: 'VND' } })
  }
  // Schema oracle only: staging every dependent write makes a failed journal constraint roll the entire transaction back.
  async function append(f: Fixture, invoiceId: string, amount: string, options: { owner?: string; remaining?: string; backdate?: boolean; receipt?: BankReceipt;
    isolationLevel?: Prisma.TransactionIsolationLevel; snapshotReady?: () => Promise<void> } = {}) {
    const receipt = options.receipt ?? f.receipt
    return withTenantContext(f.org, async tx => {
      if (options.snapshotReady) {
        await tx.bankReceiptApplication.count({ where: { organizationId: f.org, receiptId: receipt.id } })
        await options.snapshotReady()
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${receipt.externalTransactionId}`},0))`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoiceId} AND "organizationId"=${f.org} FOR UPDATE`
      const bill = await tx.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId: f.org } })
      const before = bill.amount.sub((await tx.payment.aggregate({ where: { organizationId: f.org, invoiceId }, _sum: { amount: true } }))._sum.amount ?? 0)
      const previous = await tx.bankReceiptApplication.aggregate({ where: { organizationId: f.org, receiptId: receipt.id }, _count: true, _sum: { amount: true } })
      const id = randomUUID(), value = new Prisma.Decimal(amount), after = before.sub(value)
      const remaining = options.remaining ?? receipt.amount.sub(previous._sum.amount ?? 0).sub(value).toFixed(4)
      const payment = await tx.payment.create({ data: { organizationId: f.org, invoiceId, amount: value, provider: 'SEPAY',
        externalTransactionId: previous._count === 0 ? receipt.externalTransactionId : 'bank-application:' + id, receivedAt: receipt.receivedAt,
        metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: id, receiptId: receipt.id, receiptProofHash: receipt.proofHash, currency: receipt.currency } } })
      if (after.isZero()) await tx.invoice.update({ where: { id: invoiceId }, data: { status: 'PAID', paidAt: new Date() } })
      return tx.bankReceiptApplication.create({ data: { id, organizationId: f.org, receiptId: receipt.id, invoiceId, paymentId: payment.id,
        customerProfileId: options.owner ?? bill.customerProfileId!, actorId: f.actor, commandKey: randomUUID(), intentHash: 'a'.repeat(64), receiptProofHash: receipt.proofHash,
        amount: value, currency: receipt.currency, invoiceBalanceBefore: before, invoiceBalanceAfter: after, receiptBalanceAfter: remaining,
        note: 'STUVIN declared schema application fixture', ...(options.backdate ? { recordedAt: new Date('2000-01-01T00:00:00Z') } : {}),
        result: { applicationId: id, receiptId: receipt.id, invoiceId, paymentId: payment.id, currency: receipt.currency, amount: value.toFixed(4),
          invoiceBalanceAfter: after.toFixed(4), receiptBalanceAfter: remaining } } })
    }, undefined, options.isolationLevel ? { isolationLevel: options.isolationLevel } : undefined)
  }
  const count = (org: string) => db.bankReceiptApplication.count({ where: { organizationId: org } })
  it('records one partial use and the remaining use against another invoice for the same owner', async () => {
    const f = await fixture(), first = await invoice(f), second = await invoice(f, '50000')
    const a = await append(f, first.id, '100000'), b = await append(f, second.id, '50000')
    expect(a.receiptBalanceAfter.toString()).toBe('50000'); expect(b.receiptBalanceAfter.toString()).toBe('0')
    expect(await count(f.org)).toBe(2)
    expect(await db.invoice.count({ where: { organizationId: f.org, status: 'PAID' } })).toBe(2)
    expect(a.recordedAt.getTime()).toBeGreaterThanOrEqual(f.receipt.recordedAt.getTime())
  })
  it('rejects overspending even if the caller lies about the remaining balance and rolls back dependent Payment', async () => {
    const f = await fixture(), first = await invoice(f), second = await invoice(f)
    await append(f, first.id, '100000')
    await expect(append(f, second.id, '60000', { remaining: '0.0000' })).rejects.toThrow()
    expect(await count(f.org)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('PENDING')
  })
  it('does not change receipt ownership when applying the remaining amount to another payer', async () => {
    const f = await fixture(), first = await invoice(f), other = f.org + '_other'
    await db.customerProfile.create({ data: { id: other, organizationId: f.org, fullName: 'STUVIN other payer' } })
    const second = await invoice(f, '50000', other)
    await append(f, first.id, '100000')
    await expect(append(f, second.id, '50000')).rejects.toThrow()
    expect(await count(f.org)).toBe(1); expect((await db.invoice.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('PENDING')
  })
  it('rejects a foreign receipt without committing Payment or invoice settlement', async () => {
    const own = await fixture(), foreign = await fixture(), target = await invoice(foreign)
    await expect(append(foreign, target.id, '100000', { receipt: own.receipt })).rejects.toThrow()
    expect(await count(own.org)).toBe(0); expect(await count(foreign.org)).toBe(0)
    expect(await db.payment.count({ where: { organizationId: foreign.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('PENDING')
  })
  it('requires an application journal before a marked Payment transaction can commit', async () => {
    const f = await fixture(), target = await invoice(f)
    await expect(withTenantContext(f.org, tx => tx.payment.create({ data: { organizationId: f.org, invoiceId: target.id, amount: '100000', provider: 'SEPAY',
      externalTransactionId: f.receipt.externalTransactionId, receivedAt: f.receipt.receivedAt,
      metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: randomUUID(), receiptId: f.receipt.id } } }))).rejects.toThrow()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('prevents backdating an application and leaves its invoice untouched', async () => {
    const f = await fixture(), target = await invoice(f)
    await expect(append(f, target.id, '100000', { backdate: true })).rejects.toThrow()
    expect(await count(f.org)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('PENDING')
  })
  it('keeps the journal append only and prevents changing its Payment monetary binding', async () => {
    const f = await fixture(), target = await invoice(f), row = await append(f, target.id, '100000')
    await expect(withTenantContext(f.org, tx => tx.bankReceiptApplication.update({ where: { id: row.id }, data: { note: 'STUVIN attempted rewrite' } }))).rejects.toThrow()
    await expect(withTenantContext(f.org, tx => tx.bankReceiptApplication.delete({ where: { id: row.id } }))).rejects.toThrow()
    await expect(withTenantContext(f.org, tx => tx.payment.update({ where: { id: row.paymentId }, data: { amount: '1' } }))).rejects.toThrow()
    expect((await db.payment.findUniqueOrThrow({ where: { id: row.paymentId } })).amount.toString()).toBe('100000')
    expect(await db.$queryRaw`SELECT has_table_privilege(current_user,'public.bank_receipt_applications','SELECT') AS readable,
      has_table_privilege(current_user,'public.bank_receipt_applications','INSERT,UPDATE,DELETE,TRUNCATE') AS mutable`).toEqual([{ readable: true, mutable: false }])
  })
  it('serializes 24 distinct applications and commits exactly the ten that fit the received cash', async () => {
    const f = await fixture(10000), target = await invoice(f, '20000')
    const results = await Promise.allSettled(Array.from({ length: 24 }, () => append(f, target.id, '1000')))
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(10)
    expect(results.filter(row => row.status === 'rejected')).toHaveLength(14)
    expect(await count(f.org)).toBe(10)
    expect((await db.bankReceiptApplication.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } }))._sum.amount?.toString()).toBe('10000')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(10)
  }, 30000)
  it('rejects application writers that retain an old snapshot after waiting for the receipt fence', async () => {
    const f = await fixture(), first = await invoice(f), second = await invoice(f, '50000'), third = await invoice(f, '50000')
    await append(f, first.id, '100000')
    let ready = 0, release!: () => void
    let timer!: ReturnType<typeof setTimeout>
    const gate = new Promise<void>((resolve, reject) => {
      release = resolve
      timer = setTimeout(() => reject(new Error('STUVIN snapshot barrier did not receive both transactions')), 5000)
    })
    void gate.catch(() => {})
    const snapshotReady = async () => { if (++ready === 2) release(); await gate }
    try {
      const results = await Promise.allSettled([second, third].map(target => append(f, target.id, '50000', {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, snapshotReady,
      })))
      const total = await db.bankReceiptApplication.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } })
      expect({ fulfilled: results.filter(result => result.status === 'fulfilled').length, totalApplied: total._sum.amount?.toString() })
        .toEqual({ fulfilled: 0, totalApplied: '100000' })
      expect(results.every(result => result.status === 'rejected' && String(result.reason).includes('BANK_APPLICATION_READ_COMMITTED_REQUIRED'))).toBe(true)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    } finally { clearTimeout(timer) }
  }, 30000)
  it('rejects snapshot-retaining Serializable writers while keeping the journal unchanged', async () => {
    const f = await fixture(), target = await invoice(f)
    await expect(append(f, target.id, '100000', { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }))
      .rejects.toThrow('BANK_APPLICATION_READ_COMMITTED_REQUIRED')
    expect(await count(f.org)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('PENDING')
  })
  it('keeps partial funds visible and respects the application timestamp at inclusive and exclusive cutoffs', async () => {
    const f = await fixture(), target = await invoice(f, '200000'), row = await append(f, target.id, '100000')
    const reportAt = (to: Date, toExclusive = false) => withTenantContext(f.org, tx => readRecordedCashReport(tx, {
      organizationId: f.org, currency: 'VND', from: new Date(f.receipt.receivedAt.getTime() - 60000), to, toExclusive,
    }))
    const before = await reportAt(row.recordedAt, true), at = await reportAt(row.recordedAt)
    expect(before.gross.toString()).toBe('150000'); expect(before.unappliedBankBalance?.toString()).toBe('150000')
    expect(at.gross.toString()).toBe('150000'); expect(at.unappliedBankBalance?.toString()).toBe('50000')
    expect(at.categories.find(item => item.key === 'MANUAL')?.gross.toString()).toBe('100000')
    expect(at.categories.find(item => item.key === 'UNAPPLIED_BANK_FUNDS')?.gross.toString()).toBe('50000')
    const list = await new BankReceiptReadService().list(f.org, f.actor, { status: 'PARTIALLY_APPLIED' }, async () => {})
    expect(list.data).toMatchObject([{ status: 'PARTIALLY_APPLIED', invoiceId: target.id, suggestedInvoiceId: null,
      appliedAmount: '100000.0000', unappliedAmount: '50000.0000', applicationCount: 1 }])
  })
  it('uses verified partial cash while blocking another collection or reminder until held funds are allocated', async () => {
    const f = await fixture(), target = await invoice(f, '200000')
    await db.customerProfile.update({ where: { id: f.payer }, data: { email: f.payer + '@example.invalid' } })
    await append(f, target.id, '100000')
    const first = await withTenantContext(f.org, async tx => ({
      cash: await readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: target.id }),
      bank: await readInvoiceBankReconciliation(tx, f.org, target.id, target.paymentCode),
    }))
    expect(first.cash.requiresReview).toBe(false); expect(first.cash.net.toString()).toBe('100000')
    expect(first.bank).toMatchObject({ requiresReview: true, pendingTransactionCount: 1 })
    await expect(new InvoiceCollectionService().quote(f.org, f.actor, target.id, async () => {})).rejects.toMatchObject({ code: 'INVOICE_COLLECTION_REVIEW_REQUIRED' })
    await expect(withTenantContext(f.org, tx => readInvoiceReminderProof(tx, f.org, target.id))).rejects.toMatchObject({ code: 'INVOICE_REMINDER_REVIEW_REQUIRED' })
    await append(f, target.id, '50000')
    const quote = await new InvoiceCollectionService().quote(f.org, f.actor, target.id, async () => {})
    expect(quote.maximumAmount).toBe('50000.0000')
    const remaining = await withTenantContext(f.org, async tx => ({
      bank: await readInvoiceBankReconciliation(tx, f.org, target.id, target.paymentCode),
      reminder: await readInvoiceReminderProof(tx, f.org, target.id),
      overview: await readFinanceOverview(tx, f.org),
    }))
    expect(remaining.bank.requiresReview).toBe(false); expect(remaining.reminder.amount).toBe('50000.0000')
    expect(remaining.overview.currencies).toMatchObject([{ currency: 'VND', recordedCash: '150000.0000', outstanding: '50000.0000', outstandingReviewCount: 0 }])
  })
  it('replays the receipt after partial staff application without paying its full amount again or adding a review', async () => {
    const f = await fixture(), target = await invoice(f, '200000')
    await append(f, target.id, '100000')
    const counts = { payments: await db.payment.count({ where: { organizationId: f.org } }),
      events: await db.outboxEvent.count({ where: { organizationId: f.org } }) }
    const result = await withTenantContext(f.org, tx => settleExactBankReceipt(tx, f.org, f.receipt.id, f.receipt.proofHash))
    expect(result.outcome).toBe('duplicate')
    expect(await count(f.org)).toBe(1); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(counts.payments)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(counts.events)
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('PENDING')
  })
  it('uses the same bank proof in tuition quotes and the paginated roster without changing attendance', async () => {
    const f = await fixture(), target = await invoice(f, '200000'), startAt = new Date(Date.now() + 86400000)
    const schedule = await db.classSchedule.create({ data: { organizationId: f.org, name: 'STUVIN bank-funded tuition fixture',
      startAt, endAt: new Date(startAt.getTime() + 3600000), maxCapacity: 5, enrollmentFeeAmount: '200000', enrollmentFeeCurrency: 'VND' } })
    const enrollment = await db.enrollment.create({ data: { organizationId: f.org, customerProfileId: f.payer, classScheduleId: schedule.id,
      status: 'BOOKED', enrollmentFeeAmountSnapshot: '200000', enrollmentFeeCurrencySnapshot: 'VND', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    await db.invoice.update({ where: { id: target.id }, data: { sourceType: 'ENROLLMENT', sourceId: enrollment.id,
      sourceKey: `enrollment:${enrollment.id}:activation`, pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule.id } })
    await append(f, target.id, '100000')
    await expect(new TuitionCollectionService().quote(f.org, enrollment.id)).rejects.toMatchObject({ code: 'TUITION_COLLECTION_REVIEW_REQUIRED' })
    const pending = await new TuitionRosterService().list(f.org, { search: '', page: 1, pageSize: 25 })
    expect(pending.data).toMatchObject([{ status: 'REVIEW_REQUIRED', canCollect: false, reviewReasons: ['BANK_RECONCILIATION_REQUIRED'] }])
    await append(f, target.id, '50000')
    expect((await new TuitionCollectionService().quote(f.org, enrollment.id)).maximumAmount).toBe('50000.0000')
    const loaded = await withTenantContext(f.org, tx => loadTuitionProof(tx, f.org, enrollment.id))
    const roster = await new TuitionRosterService().list(f.org, { search: '', page: 1, pageSize: 25 })
    expect(roster.data).toMatchObject([{ status: 'PARTIALLY_PAID', canCollect: true, collectedAmount: '150000.0000', outstandingAmount: '50000.0000' }])
    expect(loaded?.item).toEqual(roster.data[0])
    expect((await db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } })).status).toBe('BOOKED')
  })
  it('rechecks journal proof and refuses paid access when the receipt enters reconciliation', async () => {
    const f = await fixture(100000), target = await invoice(f)
    await append(f, target.id, '100000')
    expect((await withTenantContext(f.org, tx => verifyPaidInvoiceBalance(tx, f.org, target.id))).id).toBe(target.id)
    await withTenantContext(f.org, tx => markBankReceiptSettlementReview(tx, f.receipt, 'STUVIN_DECLARED_REVIEW_FIXTURE'))
    const cash = await withTenantContext(f.org, tx => readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: target.id }))
    expect(cash.requiresReview).toBe(true); expect(cash.net.toString()).toBe('0')
    expect(cash.issues.some(issue => issue.code === 'INVALID_BANK_APPLICATION')).toBe(true)
    await expect(withTenantContext(f.org, tx => verifyPaidInvoiceBalance(tx, f.org, target.id))).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED' })
    expect((await withTenantContext(f.org, tx => settleExactBankReceipt(tx, f.org, f.receipt.id, f.receipt.proofHash))).outcome).toBe('review_required')
  })
  it('does not count an application after its invoice currency conflicts with the captured bank proof', async () => {
    const f = await fixture(), target = await invoice(f, '200000')
    await append(f, target.id, '100000')
    await db.invoice.update({ where: { id: target.id }, data: { currency: 'USD' } })
    const cash = await withTenantContext(f.org, tx => readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: target.id }))
    expect(cash.requiresReview).toBe(true); expect(cash.captured.toString()).toBe('0')
    const state = await withTenantContext(f.org, tx => readInvoiceBankReconciliation(tx, f.org, target.id, target.paymentCode))
    expect(state.requiresReview).toBe(true)
  })
  it('does not repurpose an older Payment as a new bank application', async () => {
    const f = await fixture(), target = await invoice(f)
    const payment = await db.payment.create({ data: { organizationId: f.org, invoiceId: target.id, amount: '100000', provider: 'CASH',
      externalTransactionId: randomUUID(), receivedAt: new Date(), metadata: { currency: 'VND' } } })
    await expect(withTenantContext(f.org, tx => tx.payment.update({ where: { id: payment.id }, data: {
      provider: 'SEPAY', externalTransactionId: f.receipt.externalTransactionId,
      metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: randomUUID(), receiptId: f.receipt.id },
    } }))).rejects.toThrow()
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).provider).toBe('CASH')
    expect(await count(f.org)).toBe(0)
  })
  it('reserves the original provider identity before applying a receipt when a foreign legacy collision exists', async () => {
    const f = await fixture(), foreign = await fixture(), target = await invoice(f), other = await invoice(foreign)
    const legacy = await db.payment.create({ data: { organizationId: foreign.org, invoiceId: other.id, amount: '50000', provider: 'SEPAY',
      externalTransactionId: f.receipt.externalTransactionId, receivedAt: f.receipt.receivedAt } })
    await expect(append(f, target.id, '100000')).rejects.toThrow()
    expect(await count(f.org)).toBe(0); expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.payment.findUniqueOrThrow({ where: { id: legacy.id } })).amount.toString()).toBe('50000')
  })
  it('counts bank cash once after one receipt pays two invoices and retains zero unapplied balance', async () => {
    const f = await fixture(), first = await invoice(f), second = await invoice(f, '50000')
    await append(f, first.id, '100000'); await append(f, second.id, '50000')
    const report = await withTenantContext(f.org, tx => readRecordedCashReport(tx, { organizationId: f.org, currency: 'VND', from: new Date(Date.now() - 60000), to: new Date(Date.now() + 60000) }))
    expect(report.gross.toString()).toBe('150000'); expect(report.net?.toString()).toBe('150000'); expect(report.unappliedBankBalance?.toString()).toBe('0')
    expect(report.categories.find(item => item.key === 'MANUAL')?.transactionCount).toBe(1)
    const list = await new BankReceiptReadService().list(f.org, f.actor, {}, async () => {})
    expect(list.data).toMatchObject([{ status: 'APPLIED', unappliedAmount: '0.0000' }])
  })
})
