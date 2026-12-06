/** Real signed bank ingress, PostgreSQL roles and outbox recovery; no external provider requests. */
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, createTenantDb, platformPrisma as db, withTenantContext, type TenantPrismaClient, type ClaimedOutboxEvent } from '@stuvin/db'
import { encrypt } from '../../../packages/crypto/src/index.ts'
import { EventBus } from '../../../packages/events/src/index.ts'
import { FinanceService, InvoiceRepository, PaymentRepository, PaymentTransactionRepository, PaymentProviderAccountRepository, SepayAdapter, PaymentPlanService, readRecordedCashReport, BankReceiptReadService } from '@stuvin/finance'
import { pollAndProcessOutboxEvents } from '../src/outbox-poller.worker'
import { enqueueBankReceiptSettlementRecovery, processBankReceiptRecorded } from '../src/bank-receipt.worker'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'
import { drainedTest } from './helpers/drained-test'
import { loadTuitionProof } from '../../../packages/finance/src/tuition-roster.service.ts'

describe('Authenticated bank receipt recovery through the actual outbox poller', () => {
  const { it, track, drain } = drainedTest(), prefix = `bank_worker_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = [], key = Buffer.alloc(32, 17), secret = 'STUVIN isolated worker bank credential'
  let owner: PrismaClient, sequence = 0, allowed = false
  beforeAll(() => track((async () => {
    requireIsolatedWorkerDatabase(); owner = new PrismaClient()
    expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`
      const where = { organizationId: { in: organizations } }
      await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where }); await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
      await tx.notification.deleteMany({ where }); await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where })
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where })
      await tx.invoice.deleteMany({ where }); await tx.enrollment.deleteMany({ where }); await tx.classSchedule.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where }); await tx.paymentProviderAccount.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }) } finally { await owner?.$disconnect() }
  })
  async function fault<T>(org: string, run: () => Promise<T>) {
    const name = 'bank_worker_fault_'+randomUUID().replaceAll('-', '')
    await owner.$transaction([
      owner.$executeRawUnsafe(`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${org}' AND NEW."eventType"='PAYMENT_CONFIRMED' THEN RAISE check_violation USING MESSAGE='STUVIN isolated worker settlement fault'; END IF; RETURN NEW; END $fn$`),
      owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION public.${name}()`),
    ])
    try { return await run() } finally {
      await owner.$transaction([owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON outbox_events`),owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`)])
    }
  }
  async function fixture(enrollmentStatus?: 'BOOKED' | 'ATTENDED') {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_admin`, accountId = `${org}_account`, invoiceId = `${org}_invoice`
    const token = randomUUID().replaceAll('-', ''), bankAccount = '88'+BigInt('0x'+token).toString().slice(0,20), externalId = Number.parseInt(token.slice(0,10),16)
    const code = 'STV'+token.slice(0,10).replaceAll('0','Z').replaceAll('1','Y').toUpperCase()
    organizations.push(org); users.push(actor)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN bank recovery fixture' } })
      await tx.user.create({ data: { id: actor, email: actor+'@example.invalid', name: 'STUVIN bank recovery admin' } })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN bank recovery payer' } })
      await tx.paymentProviderAccount.create({ data: { id: accountId, organizationId: org, provider: 'SEPAY', bankAccount, bankCode: 'MB',
        encryptedSecret: encrypt(secret,key,'worker-fixture',{ organizationId: org, providerAccountId: accountId, provider: 'SEPAY' }) } })
      if (enrollmentStatus) {
        await tx.classSchedule.create({ data: { id: org,organizationId: org,name: 'STUVIN declared Private Class',startAt: new Date('2026-10-20T00:00:00Z'),endAt: new Date('2026-10-20T01:00:00Z'),isPrivate: true,maxCapacity: 5 } })
        await tx.enrollment.create({ data: { id: org,organizationId: org,customerProfileId: org,classScheduleId: org,status: enrollmentStatus,
          enrollmentFeeAmountSnapshot: '100000',enrollmentFeeCurrencySnapshot: 'VND',pricingSourceType: 'CLASS_SCHEDULE',pricingSourceId: org } })
      }
      await tx.invoice.create({ data: { id: invoiceId, organizationId: org, customerProfileId: org, sourceType: enrollmentStatus ? 'ENROLLMENT' : 'MANUAL', sourceId: enrollmentStatus ? org : invoiceId, sourceKey: enrollmentStatus ? `enrollment:${org}:activation` : invoiceId,
        pricingSourceType: 'MANUAL', pricingSourceId: invoiceId, description: 'STUVIN bank recovery obligation', amount: '100000', currency: 'VND', paymentCode: code } })
    })
    const routing = db as unknown as TenantPrismaClient
    const service = new FinanceService(new InvoiceRepository(routing),new PaymentRepository(routing),new PaymentProviderAccountRepository(routing),new SepayAdapter(),new EventBus(),key,
      new PaymentTransactionRepository(routing),(orgId,run) => withTenantContext(orgId,tx => { const client = tx as unknown as TenantPrismaClient
        return run({ invoiceRepo: new InvoiceRepository(client),paymentRepo: new PaymentRepository(client),transactionRepo: new PaymentTransactionRepository(client) }) }))
    const deliver = async (amount = 100000) => {
      const raw = Buffer.from(JSON.stringify({ id: externalId, accountNumber: bankAccount, transferType: 'in', transferAmount: amount,
        content: code, transactionDate: '2026-10-21T11:08:33+07:00' }))
      const timestamp = String(Math.floor(Date.now()/1000))
      return service.handleSepayWebhook(raw,{ 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256='+createHmac('sha256',secret).update(timestamp+'.').update(raw).digest('hex') })
    }
    await fault(org,async () => { expect(await deliver()).toMatchObject({ outcome: 'recorded', invoiceId }) })
    const receipt = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: org } }), event = await db.outboxEvent.findFirstOrThrow({ where: { organizationId: org, eventType: 'billing.bank_receipt_recorded' } })
    const cash = () => withTenantContext(org,tx => readRecordedCashReport(tx,{ organizationId: org,currency: 'VND',from: new Date('2026-10-01T00:00:00Z'),to: new Date('2026-11-01T00:00:00Z') }))
    return { org, actor, invoiceId, receipt, event, deliver, cash, enrollmentStatus }
  }
  it('recovers received money without another provider delivery and never counts the applied payment twice', async () => {
    const f = await fixture()
    expect((await f.cash()).unappliedBankBalance?.toString()).toBe('100000')
    expect(await pollAndProcessOutboxEvents('bank-recover',10,60,db,f.org)).toMatchObject({ replayed: 1, failed: 0 })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })).status).toBe('PAID')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    const cash = await f.cash(); expect(cash.gross.toString()).toBe('100000'); expect(cash.unappliedBankBalance?.toString()).toBe('0')
    expect(await pollAndProcessOutboxEvents('bank-confirmed-replay',10,60,db,f.org)).toMatchObject({ failed: 0 })
    expect(await f.deliver()).toMatchObject({ outcome: 'duplicate' })
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_APPLIED' } })).toBe(1)
  })
  it('keeps two recovery workers from applying one receipt twice', async () => {
    const f = await fixture(), results = await Promise.all([pollAndProcessOutboxEvents('bank-worker-a',1,60,db,f.org),pollAndProcessOutboxEvents('bank-worker-b',1,60,db,f.org)])
    expect(results.every(row => row.failed === 0)).toBe(true)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'BANK_RECEIPT_APPLIED' } })).toBe(1)
  })
  it('repairs a receipt command ACKed by an older consumer with one durable recovery identity', async () => {
    const f = await fixture()
    await db.outboxEvent.update({ where: { id: f.event.id },data: { status: 'PROCESSED',processedAt: new Date() } })
    const results = await Promise.all(Array.from({ length: 8 },() => enqueueBankReceiptSettlementRecovery(db,{ organizationId: f.org })))
    expect(results.reduce((sum,row) => sum+row.enqueued,0)).toBe(1)
    expect(await enqueueBankReceiptSettlementRecovery(db,{ organizationId: f.org })).toMatchObject({ enqueued: 0 })
    expect(await pollAndProcessOutboxEvents('bank-old-ack-repair',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('keeps cancelled invoice funds held, records a settlement review and notifies the actual studio admin', async () => {
    const f = await fixture(); await db.invoice.update({ where: { id: f.invoiceId },data: { status: 'CANCELLED' } })
    expect(await pollAndProcessOutboxEvents('bank-cancel-review',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    const report = await f.cash(); expect(report.net?.toString()).toBe('100000'); expect(report.unappliedBankBalance?.toString()).toBe('100000')
    expect((await new BankReceiptReadService().list(f.org,f.actor,{ status: 'REVIEW' },async () => {})).data).toMatchObject([{ status: 'REVIEW',cashConfirmed: true,unappliedAmount: '100000.0000',reviewReasons: ['SETTLEMENT_CONFLICT'] }])
    await pollAndProcessOutboxEvents('bank-review-notification',10,60,db,f.org)
    expect(await db.notification.findMany({ where: { organizationId: f.org,type: 'BANK_TRANSFER_REVIEW_REQUIRED' },select: { recipientUserId: true } })).toEqual([{ recipientUserId: f.actor }])
  })
  it('does not apply a receipt after authenticated delivery facts conflict', async () => {
    const f = await fixture(); expect(await f.deliver(110000)).toMatchObject({ outcome: 'review_required' })
    expect(await pollAndProcessOutboxEvents('bank-conflict-review',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 2 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0); expect((await f.cash()).net).toBeNull()
    expect(await db.notification.count({ where: { organizationId: f.org,type: 'BANK_TRANSFER_REVIEW_REQUIRED' } })).toBe(1)
  })
  it('rejects forged amount and cross-tenant receipt envelopes without business mutations', async () => {
    const f = await fixture(), foreign = await fixture()
    const event = f.event as ClaimedOutboxEvent, payload = event.payload as Record<string,unknown>
    await expect(processBankReceiptRecorded({ ...event,payload: { ...payload,amount: '900000.0000' } })).rejects.toThrow('BANK_RECEIPT_ENVELOPE_CONFLICT')
    await expect(processBankReceiptRecorded({ ...event,organizationId: foreign.org })).rejects.toThrow('BANK_RECEIPT_ENVELOPE_CONFLICT')
    expect(await db.payment.count({ where: { organizationId: { in: [f.org,foreign.org] } } })).toBe(0)
    expect(await db.bankReceiptReview.count({ where: { organizationId: { in: [f.org,foreign.org] } } })).toBe(0)
  })
  it('records durable review after five actual settlement failures while keeping received cash intact', async () => {
    const f = await fixture()
    await fault(f.org,async () => {
      for (let attempt = 0;attempt < 5;attempt++) {
        expect(await pollAndProcessOutboxEvents(`bank-retry-${attempt}`,10,60,db,f.org)).toMatchObject({ failed: 1,replayed: 0 })
        const event = await db.outboxEvent.findUniqueOrThrow({ where: { id: f.event.id } })
        expect(event.attemptCount).toBe(attempt+1)
        if (attempt < 4) await db.outboxEvent.update({ where: { id: event.id },data: { nextAttemptAt: new Date(0) } })
      }
    })
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: f.event.id } })).status).toBe('DEAD_LETTER')
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org,reason: 'SETTLEMENT_CONFLICT' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0); expect((await f.cash()).net?.toString()).toBe('100000')
  })
  it('does not broaden an explicitly empty studio scope into a global recovery scan', async () => {
    expect(await enqueueBankReceiptSettlementRecovery(db,{ organizationId: [] })).toEqual({ scanned: 0,enqueued: 0 })
    expect(await pollAndProcessOutboxEvents('bank-empty-scope',10,60,db,[])).toEqual({ polled: 0,replayed: 0,failed: 0,skipped: 0 })
  })
  it('settles an exact bank receipt and its canonical installments in one transaction', async () => {
    const f = await fixture()
    const plan = await db.paymentPlan.create({ data: { organizationId: f.org,invoiceId: f.invoiceId,customerProfileId: f.org,totalAmount: '100000',status: 'ACTIVE',
      installments: { create: [1,2].map(number => ({ organizationId: f.org,installmentNumber: number,amount: '50000',remainingAmount: '50000',dueAt: new Date(),status: 'PENDING' })) } } })
    expect(await pollAndProcessOutboxEvents('bank-plan-apply',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
    const paid = await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })
    expect(paid.status).toBe('PAID'); expect(paid.paidAt).toEqual(f.receipt.receivedAt)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(2)
    const installments = await db.paymentPlanInstallment.findMany({ where: { planId: plan.id },orderBy: { installmentNumber: 'asc' } })
    expect(installments.map(row => row.remainingAmount.toString())).toEqual(['0','0'])
    expect(installments.every(row => row.status === 'PAID' && row.paidAt?.getTime() === f.receipt.receivedAt.getTime())).toBe(true)
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('COMPLETED')
    expect((await db.tuitionLedgerEntry.aggregate({ where: { organizationId: f.org },_sum: { amount: true } }))._sum.amount?.toString()).toBe('-100000')
    expect(await db.bankReceiptReview.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await f.deliver()).toMatchObject({ outcome: 'duplicate' })
    await pollAndProcessOutboxEvents('bank-plan-replay',10,60,db,f.org)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(2)
    expect((await f.cash()).gross.toString()).toBe('100000'); expect((await f.cash()).unappliedBankBalance?.toString()).toBe('0')
  })
  async function planFor(f: Awaited<ReturnType<typeof fixture>>) {
    return db.paymentPlan.create({ data: { organizationId: f.org, invoiceId: f.invoiceId, customerProfileId: f.org,totalAmount: '100000',status: 'ACTIVE',
      installments: { create: [1,2].map(number => ({ organizationId: f.org,installmentNumber: number,amount: '50000',remainingAmount: '50000',dueAt: new Date('2026-10-01T00:00:00Z') })) } } })
  }
  it('rolls back installment allocations with failed settlement and recovers them once after the fault is removed', async () => {
    const f = await fixture(), plan = await planFor(f)
    await fault(f.org,async () => {
      expect(await pollAndProcessOutboxEvents('bank-plan-fault',10,60,db,f.org)).toMatchObject({ failed: 1,replayed: 0 })
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.tuitionLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })).status).toBe('PENDING')
      expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('ACTIVE')
    })
    await db.outboxEvent.update({ where: { id: f.event.id },data: { nextAttemptAt: new Date(0) } })
    expect(await pollAndProcessOutboxEvents('bank-plan-fault-recover',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org,action: 'BANK_RECEIPT_APPLIED' } })).toBe(1)
  })
  it('serializes two workers when both try to settle the same installment plan', async () => {
    const f = await fixture(); await planFor(f)
    const results = await Promise.all([pollAndProcessOutboxEvents('bank-plan-a',1,60,db,f.org),pollAndProcessOutboxEvents('bank-plan-b',1,60,db,f.org)])
    expect(results.every(row => row.failed === 0)).toBe(true)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.tuitionLedgerEntry.count({ where: { organizationId: f.org } })).toBe(2)
  })
  it('holds received money without partial mutations when the plan amount, schedule, payer or lifecycle is inconsistent', async () => {
    for (const change of ['total','schedule','balance','payer','deleted','draft','late-fee']) {
      const f = await fixture(), plan = await planFor(f)
      const first = await db.paymentPlanInstallment.findFirstOrThrow({ where: { planId: plan.id } })
      if (change === 'total') await db.paymentPlan.update({ where: { id: plan.id },data: { totalAmount: '110000' } })
      if (change === 'schedule') await db.paymentPlanInstallment.update({ where: { id: first.id },data: { amount: '60000' } })
      if (change === 'balance') await db.paymentPlanInstallment.update({ where: { id: first.id },data: { remainingAmount: '40000' } })
      if (change === 'payer') await db.paymentPlan.update({ where: { id: plan.id },data: { customerProfileId: null } })
      if (change === 'deleted') await db.paymentPlan.update({ where: { id: plan.id },data: { deletedAt: new Date() } })
      if (change === 'draft') await db.paymentPlan.update({ where: { id: plan.id },data: { status: 'DRAFT' } })
      if (change === 'late-fee') await db.paymentPlanInstallment.update({ where: { id: first.id },data: { lateFee: '1000' } })
      expect(await pollAndProcessOutboxEvents('bank-plan-invalid-'+change,10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })).status).toBe('PENDING')
      expect(await db.bankReceiptReview.findFirst({ where: { organizationId: f.org } })).toMatchObject({ reason: 'SETTLEMENT_CONFLICT',details: { code: 'PAYMENT_PLAN_RECONCILIATION_REQUIRED' } })
      expect((await f.cash()).net?.toString()).toBe('100000'); expect((await f.cash()).unappliedBankBalance?.toString()).toBe('100000')
    }
  })

  it('uses the installment ledger in the actual tuition projection and preserves recorded attendance', async () => {
    for (const status of ['BOOKED','ATTENDED'] as const) {
      const f = await fixture(status); await planFor(f)
      expect(await pollAndProcessOutboxEvents('bank-tuition-'+status,10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
      const proof = await withTenantContext(f.org,tx => loadTuitionProof(tx,f.org,f.org))
      expect(proof?.item).toMatchObject({ status: 'PAID',billedAmount: '100000.0000',collectedAmount: '100000.0000',outstandingAmount: '0.0000',reviewReasons: [] })
      expect(proof?.enrollment.status).toBe(status === 'BOOKED' ? 'ACTIVE' : 'ATTENDED')
    }
  })
  it('keeps cancellation and exact bank settlement consistent across 24 races on the app role', async () => {
    for (let round = 0;round < 24;round++) {
      const f = await fixture(), plan = await planFor(f), service = new PaymentPlanService(createTenantDb(f.org))
      const results = await Promise.allSettled([processBankReceiptRecorded(f.event as ClaimedOutboxEvent),service.cancelPaymentPlan({ organizationId: f.org,userId: f.actor,role: 'ADMIN',permissions: ['finance.write'] },plan.id,'STUVIN declared cancellation race',plan.version)])
      expect(results[0]!.status).toBe('fulfilled')
      const current = await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } }), invoice = await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })
      const count = await db.paymentAllocation.count({ where: { organizationId: f.org } })
      if (current.status === 'COMPLETED') {
        expect(invoice.status).toBe('PAID'); expect(count).toBe(2); expect(results[1]!.status).toBe('rejected')
      } else {
        expect(current.status).toBe('CANCELLED'); expect(invoice.status).toBe('PENDING'); expect(count).toBe(0)
        expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      }
      expect((await f.cash()).gross.toString()).toBe('100000')
    }
  }, 30000)

  it('never applies an installment receipt to a payer bound to another tenant', async () => {
    const foreign = await fixture(), f = await fixture(), plan = await planFor(f)
    await db.invoice.update({ where: { id: f.invoiceId },data: { customerProfileId: foreign.org } })
    await db.paymentPlan.update({ where: { id: plan.id },data: { customerProfileId: foreign.org } })
    expect(await pollAndProcessOutboxEvents('bank-plan-foreign-payer',10,60,db,f.org)).toMatchObject({ failed: 0,replayed: 1 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } })).status).toBe('PENDING')
    expect(await db.bankReceiptReview.findFirst({ where: { organizationId: f.org } })).toMatchObject({ reason: 'SETTLEMENT_CONFLICT' })
  })

})
