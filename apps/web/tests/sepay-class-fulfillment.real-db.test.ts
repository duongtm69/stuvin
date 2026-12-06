import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { encrypt } from '@stuvin/crypto'
import { Prisma, PrismaClient, withTenantContext, platformPrisma as db } from '@stuvin/db'
import { fulfillSettledClassInvoice, getClassInvoiceFulfillmentProjection } from '@stuvin/class'
import { markBankReceiptSettlementReview } from '@stuvin/finance'
import { POST } from '../app/webhooks/sepay/route'
import { pollAndProcessOutboxEvents } from '../../../services/worker/src/outbox-poller.worker'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

describe('Authenticated SePay money, durable command and class fulfillment on PostgreSQL', () => {
  const { it, drain } = drainedTest(), run = randomUUID().replaceAll('-', ''), key = randomBytes(32), secret = randomBytes(32).toString('hex')
  const organizations: string[] = [], users: string[] = []
  let next = 0
  beforeAll(() => { assertIsolatedDatabase(); vi.stubEnv('PAYMENT_ENCRYPTION_KEY', key.toString('hex')) })
  async function checkout(transferAmount = 100000) {
    assertIsolatedDatabase()
    const index = next++, org = `class_sepay_${run}_${index}`, user = `${org}_user`, admin = `${org}_admin`
    const customer = `${org}_customer`, account = `${org}_account`, schedule = `${org}_schedule`, session = `${org}_session`, invoice = `${org}_invoice`, checkout = `${org}_checkout`
    const bankAccount = '55' + BigInt('0x' + run).toString().slice(0, 16) + index
    const code = 'STV' + '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'.split('').slice(index, index + 10).join('')
    organizations.push(org); users.push(user, admin)
    const startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN signed class payment fixture' } }),
      db.user.createMany({ data: [{ id: user, name: 'STUVIN class customer', email: `${user}@example.invalid` }, { id: admin, name: 'STUVIN class admin', email: `${admin}@example.invalid` }] }),
      db.membership.create({ data: { organizationId: org, userId: admin, role: 'ADMIN' } }),
      db.customerProfile.create({ data: { id: customer, organizationId: org, userId: user, fullName: 'STUVIN class customer' } }),
      db.paymentProviderAccount.create({ data: { id: account, organizationId: org, provider: 'SEPAY', bankCode: 'MB', bankAccount, encryptedSecret: encrypt(secret, key, 'class-fixture-v1', { organizationId: org, providerAccountId: account, provider: 'SEPAY' }) } }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 3, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: '100000', enrollmentFeeCurrency: 'VND' } }),
      db.classSession.create({ data: { id: session, organizationId: org, classScheduleId: schedule, startsAt, endsAt, status: 'SCHEDULED' } }),
      db.invoice.create({ data: { id: invoice, organizationId: org, customerProfileId: customer, sourceType: 'ENROLLMENT', sourceId: session, sourceKey: invoice, paymentCode: code, amount: '100000', currency: 'VND', status: 'PENDING', description: 'Declared class checkout obligation', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule } }),
      db.onlineCheckoutSession.create({ data: { id: checkout, organizationId: org, userId: user, customerProfileId: customer, sessionType: 'CLASS_ENROLLMENT', status: 'HELD', classScheduleId: schedule, classSessionId: session, invoiceId: invoice, totalAmount: '100000', currency: 'VND', holdExpiresAt: new Date(Date.now() + 3600000), itemSnapshot: { classScheduleId: schedule, classSessionId: session, totalAmount: '100000', currency: 'VND' } } }),
    ])
    const transactionId = Number.parseInt(run.slice(0, 10), 16) + index
    const body = JSON.stringify({ id: transactionId, accountNumber: bankAccount, transferType: 'in', transferAmount, content: `STUVIN ${code}`, transactionDate: new Date().toISOString(), referenceCode: `${run}_${index}` })
    const request = () => {
      const timestamp = String(Math.floor(Date.now() / 1000))
      return new NextRequest('http://localhost:4000/webhooks/sepay', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex') } })
    }
    return { org, user, admin, customer, schedule, session, invoice, checkout, transactionId, request }
  }
  afterAll(async () => {
    await drain(); assertIsolatedDatabase()
    const owner = new PrismaClient(), where = { organizationId: { in: organizations } }
    try {
      await owner.$transaction([
        owner.$executeRaw`SET LOCAL session_replication_role = replica`, owner.bankApplicationCancellation.deleteMany({ where }), owner.bankReceiptApplication.deleteMany({ where }), owner.bankReceiptReview.deleteMany({ where }), owner.bankReceipt.deleteMany({ where }),
        owner.notification.deleteMany({ where }), owner.auditLogBusiness.deleteMany({ where }), owner.outboxEvent.deleteMany({ where }),
        owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }), owner.enrollment.deleteMany({ where }), owner.paymentTransaction.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }), owner.paymentProviderAccount.deleteMany({ where }),
        owner.membership.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }), owner.customerProfile.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
      ])
    } finally { vi.unstubAllEnvs(); await owner.$disconnect() }
  })
  type Fixture = Awaited<ReturnType<typeof checkout>>
  // Declared schema oracle for the consumer boundary. This does not claim that
  // the tuition HTTP command accepts session-based online checkout invoices.
  async function append(f: Fixture, amount: string) {
    const receipt = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: f.org } })
    return withTenantContext(f.org, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${receipt.externalTransactionId}`},0))`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${f.invoice} AND "organizationId"=${f.org} FOR UPDATE`
      const previous = await tx.bankReceiptApplication.aggregate({ where: { organizationId: f.org, receiptId: receipt.id }, _count: true, _sum: { amount: true } })
      const value = new Prisma.Decimal(amount), before = new Prisma.Decimal(100000).sub(previous._sum.amount ?? 0), after = before.sub(value)
      const remaining = receipt.amount.sub(previous._sum.amount ?? 0).sub(value), id = randomUUID()
      const payment = await tx.payment.create({ data: { organizationId: f.org, invoiceId: f.invoice, amount: value, provider: 'SEPAY',
        externalTransactionId: previous._count === 0 ? receipt.externalTransactionId : 'bank-application:' + id, receivedAt: receipt.receivedAt,
        metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: id, receiptId: receipt.id, receiptProofHash: receipt.proofHash, currency: receipt.currency } } })
      if (after.isZero()) await tx.invoice.update({ where: { id: f.invoice }, data: { status: 'PAID', paidAt: new Date() } })
      await tx.bankReceiptApplication.create({ data: { id, organizationId: f.org, receiptId: receipt.id, invoiceId: f.invoice, paymentId: payment.id,
        customerProfileId: f.customer, actorId: f.admin, commandKey: randomUUID(), intentHash: 'b'.repeat(64), receiptProofHash: receipt.proofHash,
        amount: value, currency: receipt.currency, invoiceBalanceBefore: before, invoiceBalanceAfter: after, receiptBalanceAfter: remaining,
        note: 'STUVIN declared class consumer application fixture', result: { applicationId: id, receiptId: receipt.id, invoiceId: f.invoice,
          paymentId: payment.id, currency: receipt.currency, amount: value.toFixed(4), invoiceBalanceAfter: after.toFixed(4), receiptBalanceAfter: remaining.toFixed(4) } } })
      return payment
    })
  }
  async function appliedFixture() {
    const f = await checkout(150000), response = await POST(f.request())
    expect(response.status).toBe(200)
    expect(await db.paymentTransaction.findFirstOrThrow({ where: { organizationId: f.org } })).toMatchObject({ outcome: 'OVERPAID' })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    await append(f, '50000'); const payment = await append(f, '50000')
    return { ...f, payment }
  }
  const fulfill = (f: Fixture) => withTenantContext(f.org, tx => fulfillSettledClassInvoice(tx, { organizationId: f.org, invoiceId: f.invoice }))
  const projection = (f: Fixture) => withTenantContext(f.org, tx => getClassInvoiceFulfillmentProjection(tx, { organizationId: f.org, customerProfileId: f.customer, invoiceId: f.invoice }))

  it('fulfills split bank applications once without consuming the unused receipt balance', async () => {
    const f = await appliedFixture()
    expect(await projection(f)).toMatchObject({ fulfillment: { status: 'PROCESSING' } })
    expect(await fulfill(f)).toMatchObject({ outcome: 'COMPLETED' })
    expect(await fulfill(f)).toMatchObject({ outcome: 'COMPLETED' })
    expect(await projection(f)).toMatchObject({ fulfillment: { status: 'CONFIRMED' } })
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(2)
    expect(await db.bankReceiptApplication.count({ where: { organizationId: f.org } })).toBe(2)
    expect((await db.bankReceiptApplication.findMany({ where: { organizationId: f.org }, orderBy: { recordedAt: 'desc' } }))[0]!.receiptBalanceAfter.toString()).toBe('50000')
    await pollAndProcessOutboxEvents('split-application-replay', 10, 60, db, f.org)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('keeps applied money but denies a seat when captured receipt evidence enters review', async () => {
    const f = await appliedFixture(), receipt = await db.bankReceipt.findFirstOrThrow({ where: { organizationId: f.org } })
    await withTenantContext(f.org, tx => markBankReceiptSettlementReview(tx, receipt, 'DECLARED_CLASS_CONSUMER_CONFLICT'))
    expect(await fulfill(f)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'BANK_RECEIPT_EVIDENCE_CONFLICT' })
    expect(await projection(f)).toMatchObject({ fulfillment: { status: 'REVIEW_REQUIRED' } })
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(2)
  })
  it('preserves capacity checks after legitimate split bank settlement', async () => {
    const f = await appliedFixture(), other = `${f.org}_other`
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.customerProfile.create({ data: { id: other, organizationId: f.org, fullName: 'STUVIN other class customer' } }),
      db.enrollment.create({ data: { organizationId: f.org, customerProfileId: other, classScheduleId: f.schedule, classSessionId: f.session, status: 'ACTIVE' } }),
    ])
    expect(await fulfill(f)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CLASS_CAPACITY_EXCEEDED' })
    expect(await db.enrollment.count({ where: { organizationId: f.org, customerProfileId: f.customer } })).toBe(0)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(2)
  })
  async function fault<T>(org: string, table: 'audit_logs_business' | 'outbox_events', predicate: string, runCase: () => Promise<T>) {
    const owner = new PrismaClient(), name = `fixture_sepay_class_${run}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${org}' AND ${predicate} THEN RAISE EXCEPTION 'fixture class payment command failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER "${name}" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION "${name}"()`)
      try { return await runCase() }
      finally {
        await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}" ON "${table}"`)
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}"()`)
      }
    } finally { await owner.$disconnect() }
  }

  it('commits authenticated money and one booking, keeping the durable event for crash-safe replay', async () => {
    const f = await checkout(), response = await POST(f.request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, outcome: 'paid', invoiceId: f.invoice })
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'PAYMENT_CONFIRMED', status: 'PENDING' } })).toBe(1)
    await pollAndProcessOutboxEvents('inline-replay', 10, 60, db, f.org)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLED' } })).toBe(1)
  })

  it('ACKs committed money after inline fulfillment rolls back and recovers without another provider delivery', async () => {
    const f = await checkout()
    await fault(f.org, 'audit_logs_business', "NEW.action='CLASS_CHECKOUT_FULFILLED'", async () => {
      const response = await POST(f.request())
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ success: true, outcome: 'paid' })
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } }))).toMatchObject({ status: 'PAID', sourceId: f.session })
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('HELD')
      expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
      const duplicate = await POST(f.request())
      expect(await duplicate.json()).toMatchObject({ success: true, outcome: 'duplicate' })
    })
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_recorded' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'PAYMENT_CONFIRMED' } })).toBe(1)
    expect(await pollAndProcessOutboxEvents('recover-no-redelivery', 10, 60, db, f.org)).toMatchObject({ replayed: 2, failed: 0 })
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('ACKs durable bank money when settlement fails, and recovers without provider redelivery', async () => {
    const f = await checkout()
    await fault(f.org, 'outbox_events', `NEW."eventType"='PAYMENT_CONFIRMED'`, async () => {
      const response = await POST(f.request())
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ success: true, outcome: 'recorded', invoiceId: f.invoice })
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PENDING')
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
      expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(1)
      expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'billing.bank_receipt_recorded', status: 'PENDING' } })).toBe(1)
      expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
    })
    expect(await pollAndProcessOutboxEvents('recover-received-bank-money', 10, 60, db, f.org)).toMatchObject({ failed: 0, replayed: 1 })
    expect(await pollAndProcessOutboxEvents('fulfill-recovered-bank-money', 10, 60, db, f.org)).toMatchObject({ failed: 0, replayed: 1 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('does not ACK if the authenticated receipt command itself cannot be persisted', async () => {
    const f = await checkout()
    await fault(f.org, 'outbox_events', `NEW."eventType"='billing.bank_receipt_recorded'`, async () => {
      const response = await POST(f.request())
      expect(response.status).toBe(500)
      expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PENDING')
    })
  })

  it('keeps money and a staff review alert when the expired hold has lost its seat', async () => {
    const f = await checkout(), otherCustomer = `${f.org}_other`
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { status: 'EXPIRED', holdExpiresAt: new Date(Date.now() - 1000) } }),
      db.customerProfile.create({ data: { id: otherCustomer, organizationId: f.org, fullName: 'STUVIN other customer' } }),
      db.enrollment.create({ data: { organizationId: f.org, customerProfileId: otherCustomer, classScheduleId: f.schedule, classSessionId: f.session, status: 'ACTIVE' } }),
    ])
    const response = await POST(f.request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, outcome: 'paid' })
    await pollAndProcessOutboxEvents('signed-late-review', 10, 60, db, f.org)
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org, customerProfileId: f.customer } })).toBe(0)
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('FAILED')
    expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PAID')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
})
