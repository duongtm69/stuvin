import type { Job } from 'bullmq'
import { processReconciliationJob, type ReconciliationJobPayload } from '../src/reconciliation-worker'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect } from 'vitest'
import { PrismaClient, platformPrisma as db, withTenantContext } from '@stuvin/db'
import { retryClassCheckoutReview } from '@stuvin/class'
import { enqueuePaidClassCheckoutRecovery } from '../src/class-payment-fulfillment'
import { pollAndProcessOutboxEvents } from '../src/outbox-poller.worker'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'
import { drainedTest } from './helpers/drained-test'

describe('Paid class checkout recovery through the real outbox poller', () => {
  const { it, drain } = drainedTest()
  const run = randomUUID().replaceAll('-', '')
  const organizations: string[] = [], users: string[] = []
  let sequence = 0

  async function graph() {
    requireIsolatedWorkerDatabase()
    const org = `class_fulfillment_${run}_${sequence++}`, user = `${org}_user`, admin = `${org}_admin`, customer = `${org}_customer`
    const schedule = `${org}_schedule`, session = `${org}_session`, invoice = `${org}_invoice`, payment = `${org}_payment`, checkout = `${org}_checkout`
    organizations.push(org); users.push(user, admin)
    const startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    const rows = await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN paid class recovery fixture' } }),
      db.user.create({ data: { id: user, name: 'STUVIN recovery customer', email: `${user}@example.invalid` } }),
      db.customerProfile.create({ data: { id: customer, organizationId: org, userId: user, fullName: 'STUVIN recovery customer' } }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 3, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: '100000', enrollmentFeeCurrency: 'VND' } }),
      db.classSession.create({ data: { id: session, organizationId: org, classScheduleId: schedule, startsAt, endsAt, status: 'SCHEDULED' } }),
      db.invoice.create({ data: { id: invoice, organizationId: org, customerProfileId: customer, sourceType: 'ENROLLMENT', sourceId: session, sourceKey: invoice, paymentCode: `STV${run.slice(0, 7)}${sequence}`, amount: '100000', currency: 'VND', status: 'PAID', paidAt: new Date(), description: 'Declared settled receipt for recovery test', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule } }),
      db.payment.create({ data: { id: payment, organizationId: org, invoiceId: invoice, amount: '100000', provider: 'SEPAY', externalTransactionId: payment, status: 'COMPLETED', receivedAt: new Date() } }),
      db.paymentTransaction.create({ data: { organizationId: org, invoiceId: invoice, provider: 'SEPAY', externalTransactionId: payment, amount: '100000', currency: 'VND', outcome: 'EXACT', receivedAt: new Date(), rawPayload: { purpose: 'Declared isolated bank receipt fixture' } } }),
      db.onlineCheckoutSession.create({ data: { id: checkout, organizationId: org, userId: user, customerProfileId: customer, sessionType: 'CLASS_ENROLLMENT', status: 'HELD', classScheduleId: schedule, classSessionId: session, invoiceId: invoice, totalAmount: '100000', currency: 'VND', holdExpiresAt: new Date(Date.now() + 3600000), itemSnapshot: { classScheduleId: schedule, classSessionId: session, totalAmount: '100000', currency: 'VND' } } }),
      db.outboxEvent.create({ data: { organizationId: org, eventType: 'PAYMENT_CONFIRMED', aggregateType: 'PAYMENT', aggregateId: payment, idempotencyKey: `outbox:payment:${payment}`, payload: { organizationId: org, invoiceId: invoice, paymentId: payment, sourceType: 'ENROLLMENT', sourceId: session, amount: '100000', currency: 'VND' } } }),
      db.user.create({ data: { id: admin, name: 'STUVIN recovery admin', email: `${admin}@example.invalid` } }),
      db.membership.create({ data: { organizationId: org, userId: admin, role: 'ADMIN' } }),
    ])
    return { org, user, admin, customer, schedule, session, invoice, payment, checkout, event: rows[9] }
  }
  async function capacityReview(f: Awaited<ReturnType<typeof graph>>) {
    const otherCustomer = `${f.org}_occupied_customer`
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.customerProfile.create({ data: { id: otherCustomer, organizationId: f.org, fullName: 'STUVIN occupied seat fixture' } }),
      db.enrollment.create({ data: { organizationId: f.org, customerProfileId: otherCustomer, classScheduleId: f.schedule, classSessionId: f.session, status: 'ACTIVE' } }),
    ])
    expect(await pollAndProcessOutboxEvents('open-review-case', 1, 60, db, f.org)).toMatchObject({ failed: 0, replayed: 1 })
    return db.classCheckoutReviewCase.findUniqueOrThrow({ where: { organizationId_checkoutSessionId: { organizationId: f.org, checkoutSessionId: f.checkout } } })
  }
  afterAll(async () => {
    await drain(); requireIsolatedWorkerDatabase()
    const owner = new PrismaClient(), where = { organizationId: { in: organizations } }
    try {
      await owner.$transaction([
        owner.notification.deleteMany({ where }), owner.auditLogBusiness.deleteMany({ where }), owner.outboxEvent.deleteMany({ where }),
        owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }), owner.enrollment.deleteMany({ where }), owner.refund.deleteMany({ where }), owner.paymentTransaction.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }),
        owner.membership.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }), owner.customerProfile.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
      ])
    } finally { await owner.$disconnect() }
  })

  it('recovers a committed payment after the webhook process dies before booking fulfillment', async () => {
    const f = await graph()
    const result = await pollAndProcessOutboxEvents('class-recovery-fixture', 1, 60, db, f.org)
    expect(result).toMatchObject({ polled: 1, replayed: 1, failed: 0 })
    const enrollments = await db.enrollment.findMany({ where: { organizationId: f.org, classSessionId: f.session } })
    expect(enrollments).toHaveLength(1)
    expect(enrollments[0]?.status).toBe('ACTIVE')
    expect(enrollments[0]?.enrollmentFeeAmountSnapshot?.toString()).toBe('100000')
    expect(enrollments[0]?.enrollmentFeeCurrencySnapshot).toBe('VND')
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).sourceId).toBe(enrollments[0]?.id)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: f.event.id } })).status).toBe('PROCESSED')
  })

  for (const status of ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] as const) {
    it(`does not fulfill a payment with a ${status} refund`, async () => {
      const f = await graph()
      await db.refund.create({ data: { organizationId: f.org, paymentId: f.payment, amount: '100000', currency: 'VND', provider: 'SEPAY', status, idempotencyKey: `${f.org}:refund` } })
      expect(await pollAndProcessOutboxEvents('refund-review', 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
      expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('FAILED')
      expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED', metadata: { path: ['reason'], equals: 'PAYMENT_REFUND_PENDING_OR_COMPLETED' } } })).toBe(1)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PAID')
      expect(await pollAndProcessOutboxEvents('refund-review-alert', 10, 60, db, f.org)).toMatchObject({ failed: 0 })
      expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
    })
  }

  it('fulfills after a failed refund without changing the failed refund or creating another payment', async () => {
    const f = await graph()
    const refund = await db.refund.create({ data: { organizationId: f.org, paymentId: f.payment, amount: '100000', currency: 'VND', provider: 'SEPAY', status: 'FAILED', idempotencyKey: `${f.org}:refund` } })
    expect(await pollAndProcessOutboxEvents('failed-refund', 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).status).toBe('FAILED')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('replays ten concurrent deliveries after a lost ACK without a second payment, booking or activation event', async () => {
    const f = await graph()
    await pollAndProcessOutboxEvents('first-ack-lost', 1, 60, db, f.org)
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    await Promise.all(Array.from({ length: 10 }, (_, i) => pollAndProcessOutboxEvents(`replay-${i}`, 10, 60, db, f.org)))
    expect(await db.enrollment.count({ where: { organizationId: f.org, classSessionId: f.session } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, idempotencyKey: `class-checkout-fulfilled:${f.checkout}` } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLED' } })).toBe(1)
  })

  it('rolls fulfillment back after an audit write fault, retaining payment and a retryable command', async () => {
    const f = await graph(), owner = new PrismaClient(), name = `fixture_class_paid_${run}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW.action='CLASS_CHECKOUT_FULFILLED' THEN RAISE EXCEPTION 'fixture class fulfillment audit failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER "${name}" BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION "${name}"()`)
      try {
        expect(await pollAndProcessOutboxEvents('faulted-fulfillment', 1, 60, db, f.org)).toMatchObject({ failed: 1, replayed: 0 })
        expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
        expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('HELD')
        expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } }))).toMatchObject({ status: 'PAID', sourceId: f.session })
        expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.enrollment_activated' } })).toBe(0)
        expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: f.event.id } })).status).toBe('RETRY')
        expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
        expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(1)
      } finally {
        await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}" ON audit_logs_business`)
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}"()`)
      }
      await db.outboxEvent.update({ where: { id: f.event.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } })
      expect(await pollAndProcessOutboxEvents('fault-recovered', 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
      expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
    } finally { await owner.$disconnect() }
  })

  it('recovers a legacy paid checkout whose old payment event was already acknowledged', async () => {
    const f = await graph()
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { status: 'PROCESSED', processedAt: new Date() } })
    const attempts = await Promise.all(Array.from({ length: 10 }, () => enqueuePaidClassCheckoutRecovery(db, { organizationId: f.org })))
    expect(attempts.reduce((sum, result) => sum + result.enqueued, 0)).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await pollAndProcessOutboxEvents('legacy-recovery', 10, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PAID')
    expect((await enqueuePaidClassCheckoutRecovery(db, { organizationId: f.org })).scanned).toBe(0)
  })

  it('rejects a cross-tenant payment envelope without any booking or money mutation', async () => {
    const f = await graph(), other = await graph()
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { aggregateId: other.payment, payload: { organizationId: f.org, invoiceId: f.invoice, paymentId: other.payment } } })
    expect(await pollAndProcessOutboxEvents('spoofed-payment', 1, 60, db, f.org)).toMatchObject({ replayed: 0, failed: 1 })
    for (const g of [f, other]) {
      expect(await db.enrollment.count({ where: { organizationId: g.org } })).toBe(0)
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: g.checkout } })).status).toBe('HELD')
      expect(await db.payment.count({ where: { organizationId: g.org } })).toBe(1)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: g.invoice } })).status).toBe('PAID')
    }
  })

  for (const issue of ['currency', 'missing-receipt', 'unpaid', 'cancelled-class'] as const) {
    it(`routes ${issue} to durable review without granting a seat or changing payment`, async () => {
      const f = await graph()
      if (issue === 'currency') await db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { currency: 'USD' } })
      if (issue === 'missing-receipt') await db.paymentTransaction.deleteMany({ where: { organizationId: f.org } })
      if (issue === 'unpaid') await db.invoice.update({ where: { id: f.invoice }, data: { status: 'PENDING', paidAt: null } })
      if (issue === 'cancelled-class') await db.classSession.update({ where: { id: f.session }, data: { status: 'CANCELLED' } })
      expect(await pollAndProcessOutboxEvents(`review-${issue}`, 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
      expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('FAILED')
      expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required' } })).toBe(1)
      expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' } })).toBe(1)
      await pollAndProcessOutboxEvents('deliver-review', 10, 60, db, f.org)
      expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
      expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.user } })).toBe(0)
      expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    })
  }

  it('preserves the last seat when payment arrives after a hold expires and another customer books', async () => {
    const f = await graph(), otherCustomer = `${f.org}_other`
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { holdExpiresAt: new Date(Date.now() - 1000), status: 'EXPIRED' } }),
      db.customerProfile.create({ data: { id: otherCustomer, organizationId: f.org, fullName: 'STUVIN occupied-seat customer' } }),
      db.enrollment.create({ data: { organizationId: f.org, customerProfileId: otherCustomer, classScheduleId: f.schedule, classSessionId: f.session, status: 'ACTIVE' } }),
    ])
    expect(await pollAndProcessOutboxEvents('late-bank-transfer', 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
    expect(await db.enrollment.count({ where: { organizationId: f.org, classSessionId: f.session, status: 'ACTIVE' } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org, customerProfileId: f.customer } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.invoice } })).status).toBe('PAID')
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('FAILED')
    await pollAndProcessOutboxEvents('late-payment-review', 10, 60, db, f.org)
    const alert = await db.notification.findFirstOrThrow({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })
    expect(alert.body).toContain('hết chỗ')
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    await pollAndProcessOutboxEvents('review-redelivery', 10, 60, db, f.org)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' } })).toBe(1)
    expect(await db.notification.count({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
  })


  it('does not recreate or announce a booking cancelled before an activation delivery is consumed', async () => {
    const f = await graph()
    await pollAndProcessOutboxEvents('completed-before-cancellation', 1, 60, db, f.org)
    await db.enrollment.updateMany({ where: { organizationId: f.org }, data: { status: 'CANCELLED' } })
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    await pollAndProcessOutboxEvents('redeliver-after-cancellation', 10, 60, db, f.org)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(0)
    expect(await db.notification.count({ where: { organizationId: f.org, type: 'BOOKING_CONFIRMED' } })).toBe(0)
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
  })

  it('does not lose a review alert when the studio has no active administrator', async () => {
    const f = await graph()
    await db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { currency: 'USD' } })
    await db.user.update({ where: { id: f.admin }, data: { disabledAt: new Date() } })
    await pollAndProcessOutboxEvents('review-no-recipient', 1, 60, db, f.org)
    expect(await pollAndProcessOutboxEvents('undeliverable-review', 10, 60, db, f.org)).toMatchObject({ failed: 1 })
    const alertCommand = await db.outboxEvent.findFirstOrThrow({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required' } })
    expect(alertCommand.status).toBe('RETRY')
    expect(await db.notification.count({ where: { organizationId: f.org } })).toBe(0)
    await db.$transaction([
      db.user.update({ where: { id: f.admin }, data: { disabledAt: null } }),
      db.outboxEvent.update({ where: { id: alertCommand.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } }),
    ])
    expect(await pollAndProcessOutboxEvents('review-recipient-restored', 10, 60, db, f.org)).toMatchObject({ failed: 0, replayed: 1 })
    expect(await db.notification.count({ where: { organizationId: f.org, recipientUserId: f.admin } })).toBe(1)
  })

  it('does not choose an arbitrary checkout when a legacy invoice is linked twice', async () => {
    const f = await graph(), duplicate = `${f.checkout}_duplicate`
    const source = await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })
    await db.onlineCheckoutSession.create({ data: {
      id: duplicate, organizationId: f.org, userId: f.user, customerProfileId: f.customer,
      sessionType: source.sessionType, status: source.status, classScheduleId: f.schedule, classSessionId: f.session,
      invoiceId: f.invoice, totalAmount: source.totalAmount, currency: source.currency,
      itemSnapshot: { declaredLegacyDuplicate: true }, holdExpiresAt: source.holdExpiresAt,
    } })
    await pollAndProcessOutboxEvents('ambiguous-checkouts', 1, 60, db, f.org)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.onlineCheckoutSession.count({ where: { organizationId: f.org, status: 'FAILED' } })).toBe(2)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required' } })).toBe(2)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })


  it('the actual reconciliation job processor enqueues recovery for an old acknowledged checkout', async () => {
    const f = await graph()
    await db.outboxEvent.update({ where: { id: f.event.id }, data: { status: 'PROCESSED', processedAt: new Date() } })
    const job = { id: `class-recovery-${f.org}`, data: { organizationId: f.org, batchSize: 10 } } as Job<ReconciliationJobPayload>
    await processReconciliationJob(job, db)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment', status: 'PENDING' } })).toBe(1)
    await pollAndProcessOutboxEvents('scheduled-class-recovery', 10, 60, db, f.org)
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: f.checkout } })).status).toBe('COMPLETED')
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
  })

  it('serializes ten distinct paid checkouts competing for one seat after their holds expire', async () => {
    const f = await graph(), ids = Array.from({ length: 9 }, (_, i) => `${f.org}_race_${i}`)
    const expired = new Date(Date.now() - 1000)
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { status: 'EXPIRED', holdExpiresAt: expired } }),
      db.customerProfile.createMany({ data: ids.map(id => ({ id, organizationId: f.org, fullName: 'STUVIN declared paid race customer' })) }),
      db.invoice.createMany({ data: ids.map(id => ({ id: `${id}_invoice`, organizationId: f.org, customerProfileId: id, sourceType: 'ENROLLMENT' as const, sourceId: f.session, sourceKey: id, paymentCode: id, amount: '100000', currency: 'VND', status: 'PAID' as const, paidAt: new Date(), description: 'Declared settled race obligation', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: f.schedule })) }),
      db.payment.createMany({ data: ids.map(id => ({ id: `${id}_payment`, organizationId: f.org, invoiceId: `${id}_invoice`, amount: '100000', provider: 'SEPAY' as const, externalTransactionId: id, receivedAt: new Date() })) }),
      db.paymentTransaction.createMany({ data: ids.map(id => ({ organizationId: f.org, invoiceId: `${id}_invoice`, amount: '100000', currency: 'VND', provider: 'SEPAY' as const, externalTransactionId: id, outcome: 'EXACT' as const, receivedAt: new Date(), rawPayload: { purpose: 'Declared isolated settled race receipt' } })) }),
      db.onlineCheckoutSession.createMany({ data: ids.map(id => ({ id: `${id}_checkout`, organizationId: f.org, userId: f.user, customerProfileId: id, sessionType: 'CLASS_ENROLLMENT' as const, status: 'EXPIRED' as const, classScheduleId: f.schedule, classSessionId: f.session, invoiceId: `${id}_invoice`, totalAmount: '100000', currency: 'VND', holdExpiresAt: expired, itemSnapshot: { classScheduleId: f.schedule, classSessionId: f.session, currency: 'VND', totalAmount: '100000' } })) }),
      db.outboxEvent.createMany({ data: ids.map(id => ({ organizationId: f.org, eventType: 'PAYMENT_CONFIRMED', aggregateType: 'PAYMENT', aggregateId: `${id}_payment`, idempotencyKey: `outbox:payment:${id}_payment`, payload: { organizationId: f.org, invoiceId: `${id}_invoice`, paymentId: `${id}_payment` } })) }),
    ])
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => pollAndProcessOutboxEvents(`distinct-paid-${i}`, 1, 60, db, f.org)))
    expect(results.reduce((sum, result) => sum + result.failed, 0)).toBe(0)
    expect(results.reduce((sum, result) => sum + result.replayed, 0)).toBe(10)
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(1)
    expect(await db.onlineCheckoutSession.count({ where: { organizationId: f.org, status: 'COMPLETED' } })).toBe(1)
    expect(await db.onlineCheckoutSession.count({ where: { organizationId: f.org, status: 'FAILED' } })).toBe(9)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required' } })).toBe(9)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(10)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(10)
    expect(await db.invoice.count({ where: { organizationId: f.org, status: 'PAID' } })).toBe(10)
  })

  it('executes the booking and audit business mutations under stuvin_app', async () => {
    const f = await graph(), owner = new PrismaClient(), name = `fixture_class_role_${run}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' AND current_user<>'stuvin_app' THEN RAISE EXCEPTION 'fixture requires application role'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER "${name}" BEFORE INSERT ON enrollments FOR EACH ROW EXECUTE FUNCTION "${name}"()`)
      try {
        expect(await pollAndProcessOutboxEvents('role-fenced-class-recovery', 1, 60, db, f.org)).toMatchObject({ replayed: 1, failed: 0 })
        expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(1)
      } finally {
        await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}" ON enrollments`)
        await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}"()`)
      }
    } finally { await owner.$disconnect() }
  })


  it('acknowledges a delayed review alert after staff resolved the case without notifying it again', async () => {
    const f = await graph(), review = await capacityReview(f)
    await db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 3 } })
    expect(await withTenantContext(f.org, tx => retryClassCheckoutReview(tx, { organizationId: f.org, actorUserId: f.admin, caseId: review.id, commandKey: randomUUID(), expectedVersion: 1, note: 'Đã khôi phục chỗ và đối chiếu khoản thanh toán.' }))).toMatchObject({ outcome: 'COMPLETED' })
    expect(await pollAndProcessOutboxEvents('late-review-alert', 20, 60, db, f.org)).toMatchObject({ failed: 0 })
    expect(await db.notification.count({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required', status: 'PROCESSED' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('notifies only the current review version and deduplicates its lost-ACK replay', async () => {
    const f = await graph(), review = await capacityReview(f)
    await db.paymentTransaction.updateMany({ where: { organizationId: f.org, invoiceId: f.invoice }, data: { outcome: 'UNMATCHED' } })
    expect(await withTenantContext(f.org, tx => retryClassCheckoutReview(tx, { organizationId: f.org, actorUserId: f.admin, caseId: review.id, commandKey: randomUUID(), expectedVersion: 1, note: 'Kiểm tra lại chứng từ ngân hàng của khách hàng.' }))).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'BANK_RECEIPT_EVIDENCE_CONFLICT', version: 2 })
    expect(await pollAndProcessOutboxEvents('current-review-version', 20, 60, db, f.org)).toMatchObject({ failed: 0 })
    const notifications = await db.notification.findMany({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })
    expect(notifications).toHaveLength(1)
    expect(notifications[0]?.data).toMatchObject({ reviewCaseId: review.id, reviewVersion: 2, reason: 'BANK_RECEIPT_EVIDENCE_CONFLICT' })
    const event = await db.outboxEvent.findFirstOrThrow({ where: { organizationId: f.org, idempotencyKey: `class-checkout-review:${f.checkout}:v2` } })
    await db.outboxEvent.update({ where: { id: event.id }, data: { status: 'PENDING', processedAt: null, lockedAt: null, lockedBy: null } })
    expect(await pollAndProcessOutboxEvents('review-lost-ack', 20, 60, db, f.org)).toMatchObject({ failed: 0 })
    expect(await db.notification.count({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('imports an acknowledged legacy review without replacing its original reason or losing its case alert', async () => {
    const f = await graph()
    await db.onlineCheckoutSession.update({ where: { id: f.checkout }, data: { status: 'FAILED' } })
    await db.auditLogBusiness.create({ data: { organizationId: f.org, actorId: 'system:legacy-fixture', entity: 'OnlineCheckoutSession', entityId: f.checkout, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED', metadata: { invoiceId: f.invoice, reason: 'CLASS_CAPACITY_EXCEEDED' } } })
    await db.outboxEvent.create({ data: { organizationId: f.org, eventType: 'class.checkout_fulfillment_review_required', aggregateType: 'CHECKOUT_SESSION', aggregateId: f.checkout, idempotencyKey: `class-checkout-review:${f.checkout}`, status: 'PROCESSED', processedAt: new Date(), payload: { organizationId: f.org, invoiceId: f.invoice, checkoutSessionId: f.checkout, reason: 'CLASS_CAPACITY_EXCEEDED' } } })
    expect(await pollAndProcessOutboxEvents('import-legacy-case', 1, 60, db, f.org)).toMatchObject({ failed: 0 })
    const review = await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { organizationId_checkoutSessionId: { organizationId: f.org, checkoutSessionId: f.checkout } } })
    expect(review).toMatchObject({ version: 1, initialReason: 'CLASS_CAPACITY_EXCEEDED', reason: 'CLASS_CAPACITY_EXCEEDED' })
    expect(await pollAndProcessOutboxEvents('legacy-case-alert', 20, 60, db, f.org)).toMatchObject({ failed: 0 })
    expect(await db.notification.count({ where: { organizationId: f.org, type: 'CLASS_PAYMENT_REVIEW_REQUIRED' } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' } })).toBe(2)
  })

})
