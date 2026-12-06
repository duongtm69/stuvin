/** Actual HMAC ingress, money, app-role RLS, calendar locks and the real outbox poller. Local credential fixtures only. */
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, platformPrisma as db, withTenantContext, lockMemberInvoicePayments, type TenantPrismaClient, type Prisma } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { EventBus } from '@stuvin/events'
import { requirePermission } from '@stuvin/auth'
import { FinanceService, InvoiceRepository, PaymentRepository, PaymentProviderAccountRepository, PaymentTransactionRepository, SepayAdapter,
  InvoiceCollectionService, BankApplicationService, PaymentPlanCommandService, PaymentPlanService } from '@stuvin/finance'
import { pollAndProcessOutboxEvents } from '../src/outbox-poller.worker'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'
import { drainedTest } from './helpers/drained-test'

describe('Paid appointment fulfillment through verified cash and durable outbox', () => {
  const { it, track, drain } = drainedTest(), prefix = 'appt_paid_' + randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = [], faults: string[] = []
  const key = Buffer.alloc(32, 41), secret = 'STUVIN declared appointment payment credential'
  let owner: PrismaClient, ready = false, sequence = 0
  beforeAll(() => track((async () => {
    requireIsolatedWorkerDatabase(); owner = new PrismaClient()
    expect((await owner.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    ready = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (ready) {
      for (const name of faults) { await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON audit_logs_business`); await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()` ) }
      await owner.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL session_replication_role=replica`
        const where = { organizationId: { in: organizations } }
        await tx.notification.deleteMany({ where }); await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
        await tx.paymentPlanCommand.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where }); await tx.tuitionLedgerEntry.deleteMany({ where })
        await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
        await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where }); await tx.bankReceiptApplication.deleteMany({ where })
        await tx.refund.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.onlineCheckoutSession.deleteMany({ where }); await tx.invoice.deleteMany({ where })
        await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where })
        await tx.classSession.deleteMany({ where }); await tx.classSchedule.deleteMany({ where })
        await tx.resource.deleteMany({ where }); await tx.instructorProfile.deleteMany({ where }); await tx.staffProfile.deleteMany({ where })
        await tx.room.deleteMany({ where }); await tx.location.deleteMany({ where }); await tx.offering.deleteMany({ where })
        await tx.paymentProviderAccount.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
      }, { maxWait: 10000, timeout: 20000 })
    } } finally { await owner?.$disconnect() }
  })
  async function graph() {
    expect(ready).toBe(true)
    const org = prefix + '_' + sequence++, admin = org + '_admin', payer = org + '_payer', accountId = org + '_account'
    organizations.push(org); users.push(admin)
    const suffix = randomUUID().replaceAll('-', ''), bankAccount = '97' + BigInt('0x' + suffix).toString().slice(0, 18)
    const startAt = new Date(Date.now() + 7 * 86400000), endAt = new Date(startAt.getTime() + 3600000)
    const entities = await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN appointment payment fixture', planTier: 'SCALE', currency: 'VND' } })
      await tx.user.create({ data: { id: admin, email: admin + '@example.invalid', name: 'STUVIN appointment payment operator' } })
      await tx.membership.create({ data: { organizationId: org, userId: admin, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: payer, organizationId: org, fullName: 'STUVIN appointment payer' } })
      const offering = await tx.offering.create({ data: { organizationId: org, name: 'STUVIN appointment service', type: 'SERVICE', status: 'ACTIVE' } })
      const location = await tx.location.create({ data: { organizationId: org, name: 'STUVIN appointment location' } })
      const room = await tx.room.create({ data: { organizationId: org, locationId: location.id, name: 'STUVIN appointment room' } })
      const staff = await tx.staffProfile.create({ data: { organizationId: org, fullName: 'STUVIN appointment provider' } })
      const instructor = await tx.instructorProfile.create({ data: { organizationId: org, staffProfileId: staff.id, fullName: staff.fullName, status: 'ACTIVE' } })
      const resource = await tx.resource.create({ data: { organizationId: org, locationId: location.id, roomId: room.id, name: 'STUVIN appointment equipment' } })
      const appointment = await tx.appointment.create({ data: { organizationId: org, customerProfileId: payer, customerId: payer,
        offeringId: offering.id, locationId: location.id, roomId: room.id, instructorProfileId: instructor.id, startAt, endAt, durationMinutes: 60,
        priceAmount: '100000', currency: 'VND', resources: { create: { organizationId: org, resourceId: resource.id } } } })
      const invoice = await tx.invoice.create({ data: { organizationId: org, customerProfileId: payer, sourceType: 'PACKAGE', sourceId: appointment.id,
        sourceKey: org, pricingSourceType: 'APPOINTMENT', pricingSourceId: appointment.id, amount: '100000', currency: 'VND', description: 'STUVIN appointment obligation',
        paymentCode: 'STV' + suffix.slice(0, 10).replaceAll('0', 'Z').replaceAll('1', 'Y').toUpperCase() } })
      await tx.paymentProviderAccount.create({ data: { id: accountId, organizationId: org, provider: 'SEPAY', bankAccount, bankCode: 'MB',
        encryptedSecret: encrypt(secret, key, 'fixture-v1', { organizationId: org, provider: 'SEPAY', providerAccountId: accountId }) } })
      return { offering, location, room, staff, instructor, resource, appointment, invoice }
    })
    const routing = db as unknown as TenantPrismaClient
    const service = new FinanceService(new InvoiceRepository(routing), new PaymentRepository(routing), new PaymentProviderAccountRepository(routing), new SepayAdapter(), new EventBus(), key,
      new PaymentTransactionRepository(routing), (organizationId, run) => withTenantContext(organizationId, tx => {
        const tenant = tx as unknown as TenantPrismaClient
        return run({ invoiceRepo: new InvoiceRepository(tenant), paymentRepo: new PaymentRepository(tenant), transactionRepo: new PaymentTransactionRepository(tenant) })
      }))
    const body = Buffer.from(JSON.stringify({ id: Number.parseInt(suffix.slice(0, 10), 16), gateway: 'MB', accountNumber: bankAccount, transferType: 'in',
      transferAmount: 100000, transactionDate: new Date().toISOString(), content: entities.invoice.paymentCode }))
    const timestamp = String(Math.floor(Date.now() / 1000)), headers = { 'x-sepay-timestamp': timestamp,
      'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex') }
    async function receive() {
      expect(await service.handleSepayWebhook(body, headers)).toMatchObject({ outcome: 'paid' })
      expect((await db.appointment.findUniqueOrThrow({ where: { id: entities.appointment.id } })).status).not.toBe('CONFIRMED')
      expect(await db.outboxEvent.count({ where: { organizationId: org, idempotencyKey: 'appointment-payment:' + entities.invoice.id } })).toBe(1)
    }
    async function receiveUnmatched() {
      const raw = Buffer.from(JSON.stringify({ id: Number.parseInt(suffix.slice(0, 10), 16), gateway: 'MB', accountNumber: bankAccount, transferType: 'in',
        transferAmount: 150000, transactionDate: new Date().toISOString(), content: 'STUVIN unmatched appointment receipt' }))
      expect(await service.handleSepayWebhook(raw, { 'x-sepay-timestamp': timestamp,
        'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(raw).digest('hex') })).toMatchObject({ outcome: 'not_found' })
      return db.bankReceipt.findFirstOrThrow({ where: { organizationId: org } })
    }
    return { org, admin, payer, ...entities, receive, receiveUnmatched, replay: () => service.handleSepayWebhook(body, headers) }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  async function process(f: Graph) {
    for (let round = 0; round < 4; round++) {
      const result = await pollAndProcessOutboxEvents('appt-paid-' + randomUUID(), 50, 60, db, f.org)
      expect(result.failed).toBe(0)
      if (!result.polled) return
    }
    throw new Error('STUVIN appointment outbox did not drain')
  }
  async function moneyPreserved(f: Graph, bankReceipts = 1) {
    expect(await db.invoice.findUniqueOrThrow({ where: { id: f.invoice.id } })).toMatchObject({ status: 'PAID' })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.bankReceipt.count({ where: { organizationId: f.org } })).toBe(bankReceipts)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
  }
  async function reviewed(f: Graph, reason: string) {
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).not.toBe('CONFIRMED')
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', metadata: { path: ['reason'], equals: reason } } })).toBe(1)
    expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin, type: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
    await moneyPreserved(f)
  }
  for (const status of ['REQUESTED', 'HELD'] as const) it(`fulfills a paid ${status} booking after the payment process ends`, async () => {
    const f = await graph()
    if (status === 'HELD') await db.appointment.update({ where: { id: f.appointment.id }, data: { status, holdExpiresAt: new Date(Date.now() + 600000) } })
    await f.receive(); await process(f)
    const appointment = await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })
    expect(appointment).toMatchObject({ status: 'CONFIRMED', version: 2, holdExpiresAt: null, serviceSnapshot: { paidInvoiceId: f.invoice.id } })
    expect(appointment.confirmedAt).toBeInstanceOf(Date)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'APPOINTMENT_PAYMENT_FULFILLED' } })).toBe(1)
    await moneyPreserved(f)
  })
  it('preserves the original portal booking intent needed for request replay after settlement', async () => {
    const f = await graph()
    const intentHash = '7'.repeat(64)
    await db.appointment.update({ where: { id: f.appointment.id }, data: { serviceSnapshot: { intentHash, actorUserId: f.admin,
      bookingMode: 'REQUESTED', priceId: 'STUVIN declared original price identity', amount: '100000', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' } } })
    await f.receive(); await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).serviceSnapshot).toMatchObject({ intentHash, actorUserId: f.admin,
      bookingMode: 'REQUESTED', priceId: 'STUVIN declared original price identity', paidInvoiceId: f.invoice.id, buyerId: f.payer, participantId: f.payer })
    await moneyPreserved(f)
  })
  it('keeps the invoice payer distinct from the active appointment participant', async () => {
    const f = await graph()
    const child = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN appointment participant' } })
    await db.appointment.update({ where: { id: f.appointment.id }, data: { customerProfileId: child.id } })
    await f.receive(); await process(f)
    expect(await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).toMatchObject({ status: 'CONFIRMED', customerId: f.payer, customerProfileId: child.id })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice.id } })).customerProfileId).toBe(f.payer)
    await moneyPreserved(f)
  })
  it('supports the declared legacy customerId-only participant without rewriting that historical identity', async () => {
    const f = await graph()
    await db.appointment.update({ where: { id: f.appointment.id }, data: { customerProfileId: null } })
    await f.receive(); await process(f)
    expect(await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).toMatchObject({ status: 'CONFIRMED', customerId: f.payer, customerProfileId: null })
    await moneyPreserved(f)
  })
  it('does not treat the participant as payer when an explicit different buyer is stored', async () => {
    const f = await graph()
    const other = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN different buyer' } })
    await db.appointment.update({ where: { id: f.appointment.id }, data: { customerId: other.id } })
    await f.receive(); await reviewed(f, 'COMMERCIAL_IDENTITY_CONFLICT')
  })
  for (const field of ['customerId', 'customerProfileId'] as const) it(`pins appointment ${field} at payment commit`, async () => {
    const f = await graph(); await f.receive()
    const other = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN changed booking party' } })
    await db.appointment.update({ where: { id: f.appointment.id }, data: { [field]: other.id } })
    await reviewed(f, 'COMMERCIAL_SNAPSHOT_CONFLICT')
  })
  it('checks the participant status independently of a still-active payer', async () => {
    const f = await graph()
    const child = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN inactive participant' } })
    await db.appointment.update({ where: { id: f.appointment.id }, data: { customerProfileId: child.id } })
    await f.receive()
    await db.customerProfile.update({ where: { id: child.id }, data: { status: 'INACTIVE' } })
    await reviewed(f, 'CUSTOMER_UNAVAILABLE')
  })
  it('does not grant a paid booking to a participant from another studio', async () => {
    const f = await graph(), foreign = await graph()
    await db.appointment.update({ where: { id: f.appointment.id }, data: { customerProfileId: foreign.payer } })
    await f.receive(); await reviewed(f, 'CUSTOMER_UNAVAILABLE')
    expect(await db.notification.count({ where: { organizationId: foreign.org } })).toBe(0)
  })
  it('retains cash and reviews older commands that did not capture booking parties', async () => {
    const f = await graph(); await f.receive()
    const command = await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: 'appointment-payment:' + f.invoice.id } })
    const payload = command.payload as Record<string, unknown>
    const legacy = { ...payload, kind: 'STUVIN_APPOINTMENT_PAYMENT_V1' }; delete legacy.bookingBuyerId; delete legacy.bookingParticipantId
    await db.outboxEvent.update({ where: { id: command.id }, data: { payload: legacy as Prisma.InputJsonValue } })
    await reviewed(f, 'COMMERCIAL_SNAPSHOT_INCOMPLETE')
  })
  it('fulfills an actual authorized manual cash collection without bank credentials or a second payment', async () => {
    const f = await graph(), service = new InvoiceCollectionService(), authorize = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    const quote = await service.quote(f.org, f.admin, f.invoice.id, authorize)
    await service.collect(f.org, f.admin, f.invoice.id, { amount: '100000', currency: 'VND', paymentMethod: 'CASH', quoteHash: quote.quoteHash,
      commandKey: randomUUID(), confirmed: true, note: 'STUVIN actual staff cash attestation' }, authorize)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('REQUESTED')
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('CONFIRMED')
    await moneyPreserved(f, 0)
  })
  it('fulfills an authorized partial use of a real received bank receipt and preserves the remaining balance', async () => {
    const f = await graph(), receipt = await f.receiveUnmatched()
    const service = new BankApplicationService((tx, permission) => requirePermission(f.admin, f.org, permission, tx))
    const quote = await service.quote(f.org, f.admin, receipt.id, f.invoice.id)
    await service.apply(f.org, f.admin, receipt.id, { invoiceId: f.invoice.id, customerProfileId: f.payer, amount: '100000', currency: 'VND', quoteHash: quote.quoteHash,
      commandKey: randomUUID(), confirmed: true, confirmedOwner: true, note: 'STUVIN actual payer confirmation' })
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('CONFIRMED')
    expect((await db.bankReceiptApplication.findFirstOrThrow({ where: { organizationId: f.org } })).receiptBalanceAfter.toString()).toBe('50000')
    await moneyPreserved(f)
  })
  it('fulfills an authorized final installment allocation of a declared legacy cash record', async () => {
    const f = await graph()
    const service = new PaymentPlanCommandService((tx, permission) => requirePermission(f.admin, f.org, permission, tx))
    // Persisted pre-command schedule/cash fixtures; allocation, current permission, ledger and fulfillment below are real.
    const plan = await withTenantContext(f.org, async tx => {
      const plans = new PaymentPlanService(tx), ctx = { organizationId: f.org, userId: f.admin, role: 'ADMIN', permissions: [] as string[] }
      const draft = await plans.createPaymentPlan(ctx, { invoiceId: f.invoice.id, numberOfInstallments: 2 })
      return plans.activatePaymentPlan(ctx, draft.id, draft.version)
    })
    const externalTransactionId = randomUUID(), receivedAt = new Date()
    const payment = await db.payment.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, provider: 'CASH', amount: '100000', externalTransactionId,
      receivedAt, metadata: { currency: 'VND', paymentMethod: 'CASH' } } })
    await db.paymentTransaction.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, provider: 'CASH', amount: '100000', currency: 'VND',
      externalTransactionId, receivedAt, outcome: 'EXACT' } })
    await service.allocate(f.org, f.admin, plan.id, { version: plan.version, paymentId: payment.id, amount: '100000', currency: 'VND', confirmed: true, commandKey: randomUUID() })
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('CONFIRMED')
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('COMPLETED')
    await moneyPreserved(f, 0)
  })
  for (const status of ['HELD', 'CANCELLED', 'FAILED', 'EXPIRED'] as const) it(`handles linked ${status} appointment checkout without bypassing its lifecycle`, async () => {
    const f = await graph(); await f.receive()
    const checkout = await db.onlineCheckoutSession.create({ data: { organizationId: f.org, userId: f.admin, customerProfileId: f.payer, invoiceId: f.invoice.id,
      appointmentId: f.appointment.id, sessionType: 'APPOINTMENT', status, totalAmount: '100000', currency: 'VND', holdExpiresAt: new Date(Date.now() + 600000),
      itemSnapshot: { appointmentId: f.appointment.id } } })
    if (status !== 'HELD') await reviewed(f, 'CHECKOUT_TERMINAL_STATE')
    else {
      await reviewed(f, 'CHECKOUT_COMMERCIAL_CONTRACT_CONFLICT')
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: checkout.id } })).status).toBe('HELD')
    }
  })
  it('retains an already confirmed historical booking and reviews its unproven linked checkout', async () => {
    const f = await graph(); await f.receive()
    await db.appointment.update({ where: { id: f.appointment.id }, data: { status: 'CONFIRMED', confirmedAt: new Date(Date.now() - 172800000),
      startAt: new Date(Date.now() - 86400000), endAt: new Date(Date.now() - 82800000) } })
    const checkout = await db.onlineCheckoutSession.create({ data: { organizationId: f.org, userId: f.admin, customerProfileId: f.payer, invoiceId: f.invoice.id,
      appointmentId: f.appointment.id, sessionType: 'APPOINTMENT', status: 'HELD', totalAmount: '100000', currency: 'VND', holdExpiresAt: new Date(Date.now() - 1000), itemSnapshot: {} } })
    await process(f)
    expect(await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).toMatchObject({ status: 'CONFIRMED', version: 1 })
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: checkout.id } })).status).toBe('HELD')
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: { in: ['appointment.confirmed', 'appointment.payment_fulfilled'] } } })).toBe(0)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', metadata: { path: ['reason'], equals: 'CHECKOUT_COMMERCIAL_CONTRACT_CONFLICT' } } })).toBe(1)
    await moneyPreserved(f)
  })
  const invalidCases: Array<[string, string, (f: Graph) => Promise<unknown>]> = [
    ['inactive instructor', 'INSTRUCTOR_UNAVAILABLE', f => db.instructorProfile.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } })],
    ['deleted instructor', 'INSTRUCTOR_UNAVAILABLE', f => db.instructorProfile.update({ where: { id: f.instructor.id }, data: { deletedAt: new Date() } })],
    ['inactive staff', 'INSTRUCTOR_UNAVAILABLE', f => db.staffProfile.update({ where: { id: f.staff.id }, data: { status: 'INACTIVE' } })],
    ['deleted staff', 'INSTRUCTOR_UNAVAILABLE', f => db.staffProfile.update({ where: { id: f.staff.id }, data: { deletedAt: new Date() } })],
    ['unassigned instructor', 'INSTRUCTOR_REQUIRED', f => db.appointment.update({ where: { id: f.appointment.id }, data: { instructorProfileId: null } })],
    ['archived offering', 'SERVICE_OR_LOCATION_UNAVAILABLE', f => db.offering.update({ where: { id: f.offering.id }, data: { status: 'ARCHIVED' } })],
    ['archived location', 'SERVICE_OR_LOCATION_UNAVAILABLE', f => db.location.update({ where: { id: f.location.id }, data: { status: 'ARCHIVED' } })],
    ['archived room', 'RESOURCE_UNAVAILABLE', f => db.room.update({ where: { id: f.room.id }, data: { status: 'ARCHIVED' } })],
    ['maintenance equipment', 'RESOURCE_UNAVAILABLE', f => db.resource.update({ where: { id: f.resource.id }, data: { status: 'MAINTENANCE' } })],
    ['changed price', 'COMMERCIAL_SNAPSHOT_CONFLICT', f => db.appointment.update({ where: { id: f.appointment.id }, data: { priceAmount: '200000' } })],
    ['changed currency', 'COMMERCIAL_SNAPSHOT_CONFLICT', f => db.appointment.update({ where: { id: f.appointment.id }, data: { currency: 'USD' } })],
    ['expired hold', 'HOLD_EXPIRED', f => db.appointment.update({ where: { id: f.appointment.id }, data: { status: 'HELD', holdExpiresAt: new Date(Date.now() - 1000) } })],
    ['cancelled booking', 'APPOINTMENT_TERMINAL_STATE', f => db.appointment.update({ where: { id: f.appointment.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })],
    ['deleted booking', 'COMMERCIAL_IDENTITY_CONFLICT', f => db.appointment.update({ where: { id: f.appointment.id }, data: { deletedAt: new Date() } })],
    ['inactive customer', 'CUSTOMER_UNAVAILABLE', f => db.customerProfile.update({ where: { id: f.payer }, data: { status: 'INACTIVE' } })],
  ]
  for (const [name, reason, mutate] of invalidCases) it(`preserves cash and alerts the administrator for ${name}`, async () => {
    const f = await graph(); await f.receive(); await mutate(f); await reviewed(f, reason)
  })
  for (const status of ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] as const) it(`does not grant a booking against a ${status} refund`, async () => {
    const f = await graph(); await f.receive()
    const payment = await db.payment.findFirstOrThrow({ where: { organizationId: f.org } })
    await db.refund.create({ data: { organizationId: f.org, paymentId: payment.id, amount: '100000', currency: 'VND', provider: 'SEPAY', status, idempotencyKey: randomUUID() } })
    await reviewed(f, 'PAYMENT_RECONCILIATION_REQUIRED')
  })
  it('can fulfill after a failed refund without changing the refund or recording more money', async () => {
    const f = await graph(); await f.receive()
    const payment = await db.payment.findFirstOrThrow({ where: { organizationId: f.org } })
    await db.refund.create({ data: { organizationId: f.org, paymentId: payment.id, amount: '100000', currency: 'VND', provider: 'SEPAY', status: 'FAILED', idempotencyKey: randomUUID() } })
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('CONFIRMED')
    await moneyPreserved(f)
  })
  it('rejects a resource moved to a different location after payment', async () => {
    const f = await graph(); await f.receive()
    const other = await db.location.create({ data: { organizationId: f.org, name: 'STUVIN resource destination' } })
    await db.resource.update({ where: { id: f.resource.id }, data: { locationId: other.id } })
    await reviewed(f, 'RESOURCE_UNAVAILABLE')
  })
  it('does not use another studio resource from malformed legacy relations', async () => {
    const f = await graph(), foreign = await graph(); await f.receive()
    await db.appointmentResource.updateMany({ where: { organizationId: f.org, appointmentId: f.appointment.id }, data: { resourceId: foreign.resource.id } })
    await reviewed(f, 'RESOURCE_UNAVAILABLE')
    expect(await db.notification.count({ where: { organizationId: foreign.org } })).toBe(0)
  })
  for (const action of ['APPOINTMENT_PAYMENT_FULFILLED', 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED'] as const)
    it(`rolls back fulfillment side effects when ${action} audit fails and safely retries`, async () => {
      const f = await graph(); await f.receive()
      if (action.endsWith('REVIEW_REQUIRED')) await db.instructorProfile.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } })
      const name = 'appt_paid_fault_' + randomUUID().replaceAll('-', ''); faults.push(name)
      try {
        await owner.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW.action='${action}' THEN RAISE EXCEPTION 'STUVIN appointment audit fault'; END IF; RETURN NEW; END $$`)
        await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${name}()`)
        const first = await pollAndProcessOutboxEvents('appt-audit-fault', 50, 60, db, f.org)
        expect(first.failed).toBe(1)
        expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('REQUESTED')
        expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action } })).toBe(0)
        expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: { in: ['appointment.confirmed', 'appointment.payment_review_required'] } } })).toBe(0)
        await moneyPreserved(f)
      } finally {
        await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON audit_logs_business`)
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`)
      }
      await db.outboxEvent.updateMany({ where: { organizationId: f.org, eventType: 'appointment.payment_fulfillment' }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
      await process(f)
      expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action } })).toBe(1)
      expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe(action.endsWith('FULFILLED') ? 'CONFIRMED' : 'REQUESTED')
    })
  for (const race of ['instructor-deactivation', 'cancellation', 'hold-expiry', 'class-assignment', 'refund'] as const)
    it(`observes committed ${race} after a real PostgreSQL row-lock wait`, async () => {
      const f = await graph(); await f.receive()
      const expiresAt = new Date(Date.now() + 1000)
      if (race === 'hold-expiry') await db.appointment.update({ where: { id: f.appointment.id }, data: { status: 'HELD', holdExpiresAt: expiresAt } })
      let release!: () => void, readyResolve!: (pid: number) => void, readyReject!: (error: unknown) => void
      const released = new Promise<void>(resolve => { release = resolve })
      const blocked = new Promise<number>((resolve, reject) => { readyResolve = resolve; readyReject = reject })
      const held = track(owner.$transaction(async (tx: Prisma.TransactionClient) => {
        const [{ pid } ] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`
        if (race === 'class-assignment') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${f.org}:teacher:${f.instructor.id}`}))`
          const schedule = await tx.classSchedule.create({ data: { organizationId: f.org, name: 'STUVIN concurrently assigned class', startAt: f.appointment.startAt,
            endAt: f.appointment.endAt, maxCapacity: 3, instructorProfileId: f.instructor.id } })
          await tx.classSession.create({ data: { organizationId: f.org, classScheduleId: schedule.id, startsAt: f.appointment.startAt, endsAt: f.appointment.endAt } })
        } else if (race === 'refund') {
          await lockMemberInvoicePayments(tx, f.org, f.invoice.id)
          const payment = await tx.payment.findFirstOrThrow({ where: { organizationId: f.org } })
          await tx.refund.create({ data: { organizationId: f.org, paymentId: payment.id, amount: '100000', currency: 'VND', provider: 'SEPAY', status: 'REQUESTED', idempotencyKey: randomUUID() } })
        } else if (race === 'cancellation') await tx.appointment.update({ where: { id: f.appointment.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
        else if (race === 'instructor-deactivation') await tx.instructorProfile.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } })
        else await tx.$queryRaw`SELECT id FROM instructor_profiles WHERE id=${f.instructor.id} FOR UPDATE`
        readyResolve(pid); await released
      }, { maxWait: 10000, timeout: 10000 }))
      void held.catch(readyReject)
      let running: Promise<unknown> | undefined
      try {
        const pid = await blocked
        running = track(pollAndProcessOutboxEvents('appt-metadata-race', 50, 60, db, f.org)); void running.catch(() => {})
        const deadline = Date.now() + 3000
        while (true) {
          const rows = await owner.$queryRaw<Array<{ pid: number }>>`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND ${pid}::int=ANY(pg_blocking_pids(pid))`
          if (rows.length) break
          expect(Date.now(), 'Worker must actually wait on the owned metadata transaction').toBeLessThan(deadline)
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        if (race === 'hold-expiry') await new Promise(resolve => setTimeout(resolve, Math.max(0, expiresAt.getTime() - Date.now() + 20)))
      } finally { release(); await held; await running }
      const reasons = { cancellation: 'APPOINTMENT_TERMINAL_STATE', 'hold-expiry': 'HOLD_EXPIRED', 'class-assignment': 'SCHEDULE_CONFLICT_TEACHER', refund: 'PAYMENT_RECONCILIATION_REQUIRED', 'instructor-deactivation': 'INSTRUCTOR_UNAVAILABLE' }
      await reviewed(f, reasons[race])
    })
  it('pins the paid commercial identity and never retargets a committed payment to another booking', async () => {
    const f = await graph(); await f.receive()
    const appointment = await db.appointment.create({ data: { organizationId: f.org, customerProfileId: f.payer, customerId: f.payer, offeringId: f.offering.id,
      locationId: f.location.id, roomId: f.room.id, instructorProfileId: f.instructor.id, startAt: new Date(f.appointment.startAt.getTime() + 86400000),
      endAt: new Date(f.appointment.endAt.getTime() + 86400000), durationMinutes: 60, priceAmount: '100000', currency: 'VND' } })
    await db.invoice.update({ where: { id: f.invoice.id }, data: { sourceId: appointment.id, pricingSourceId: appointment.id } })
    await reviewed(f, 'COMMERCIAL_SNAPSHOT_CONFLICT')
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
  })
  it('replays ten concurrent deliveries without another confirmation, version or monetary write', async () => {
    const f = await graph(); await f.receive(); await process(f)
    await db.outboxEvent.updateMany({ where: { organizationId: f.org, eventType: 'appointment.payment_fulfillment' }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    const results = await Promise.all(Array.from({ length: 10 }, () => pollAndProcessOutboxEvents('appt-replay-' + randomUUID(), 50, 60, db, f.org)))
    expect(results.every(result => result.failed === 0)).toBe(true)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).version).toBe(2)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'APPOINTMENT_PAYMENT_FULFILLED' } })).toBe(1)
    await moneyPreserved(f)
  })
  it('requires persisted review evidence before displaying a claimed review reason', async () => {
    const f = await graph(); await f.receive()
    await db.instructorProfile.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } })
    expect((await pollAndProcessOutboxEvents('appt-review-first', 50, 60, db, f.org)).failed).toBe(0)
    const event = await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: 'appointment-payment-review:' + f.invoice.id } })
    await db.outboxEvent.update({ where: { id: event.id }, data: { payload: { organizationId: f.org, invoiceId: f.invoice.id, reason: 'FORGED_REASON' } } })
    expect((await pollAndProcessOutboxEvents('appt-review-forged', 50, 60, db, f.org)).failed).toBe(1)
    expect(await db.notification.count({ where: { organizationId: f.org } })).toBe(0)
    await db.outboxEvent.update({ where: { id: event.id }, data: { payload: event.payload!, nextAttemptAt: new Date(Date.now() - 1000) } })
    await process(f)
    expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin } })).toBe(1)
  })
  it('uses current active administrators when delivering a review alert', async () => {
    const f = await graph(); await f.receive()
    await db.instructorProfile.update({ where: { id: f.instructor.id }, data: { status: 'INACTIVE' } })
    expect((await pollAndProcessOutboxEvents('appt-review-open', 50, 60, db, f.org)).failed).toBe(0)
    await db.user.update({ where: { id: f.admin }, data: { disabledAt: new Date() } })
    expect((await pollAndProcessOutboxEvents('appt-review-disabled', 50, 60, db, f.org)).failed).toBe(1)
    expect(await db.notification.count({ where: { organizationId: f.org } })).toBe(0)
    await db.user.update({ where: { id: f.admin }, data: { disabledAt: null } })
    await db.outboxEvent.updateMany({ where: { organizationId: f.org, eventType: 'appointment.payment_review_required' }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
    await process(f)
    expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin } })).toBe(1)
  })
  for (const conflict of ['teacher', 'room', 'resource'] as const) it(`rechecks overlapping appointment ${conflict} occupancy`, async () => {
    const f = await graph(); await f.receive()
    await db.appointment.create({ data: { organizationId: f.org, customerProfileId: f.payer, offeringId: f.offering.id, locationId: f.location.id,
      instructorProfileId: conflict === 'teacher' ? f.instructor.id : null, roomId: conflict === 'room' ? f.room.id : null,
      startAt: f.appointment.startAt, endAt: f.appointment.endAt, durationMinutes: 60, status: 'CONFIRMED',
      ...(conflict === 'resource' ? { resources: { create: { organizationId: f.org, resourceId: f.resource.id } } } : {}) } })
    await reviewed(f, 'SCHEDULE_CONFLICT_' + conflict.toUpperCase())
  })
  for (const conflict of ['teacher', 'room'] as const) it(`rechecks overlapping class ${conflict} occupancy`, async () => {
    const f = await graph(); await f.receive()
    const schedule = await db.classSchedule.create({ data: { organizationId: f.org, name: 'STUVIN conflicting Private Class', classType: 'PRIVATE_CLASS', isPrivate: true,
      startAt: f.appointment.startAt, endAt: f.appointment.endAt, maxCapacity: 3, locationId: f.location.id,
      instructorProfileId: conflict === 'teacher' ? f.instructor.id : null, roomId: conflict === 'room' ? f.room.id : null } })
    await db.classSession.create({ data: { organizationId: f.org, classScheduleId: schedule.id, startsAt: f.appointment.startAt, endsAt: f.appointment.endAt } })
    await reviewed(f, 'SCHEDULE_CONFLICT_' + conflict.toUpperCase())
  })
  it('does not recreate a cancelled booking on payment or outbox replay', async () => {
    const f = await graph(); await f.receive(); await process(f)
    await db.appointment.update({ where: { id: f.appointment.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    await f.replay()
    await db.outboxEvent.updateMany({ where: { organizationId: f.org, eventType: 'appointment.payment_fulfillment' }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    await process(f)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.appointment.id } })).status).toBe('CANCELLED')
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'APPOINTMENT_PAYMENT_FULFILLED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, idempotencyKey: 'appointment-payment-confirmed:' + f.invoice.id } })).toBe(1)
    await moneyPreserved(f)
  })
})
