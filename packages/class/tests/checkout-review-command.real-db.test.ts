/** Real app-role PostgreSQL; seeded settlements are declared fixtures, not HTTP bank or login proof. */
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, describe, expect } from 'vitest'
import { PrismaClient, platformPrisma as db, prisma, withTenantContext } from '@stuvin/db'
import { fulfillSettledClassInvoice, retryClassCheckoutReview } from '../src/paid-checkout-fulfillment.ts'
import { finalizeBookingPayment } from '../src/canonical-booking.ts'
import { getClassInvoiceFulfillmentProjection } from '../src/invoice-fulfillment-projection.ts'
import { requireIsolatedClassDatabase } from './helpers/isolated-class-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Staff class checkout review commands on real tenant transactions', () => {
  const { it, drain, track } = drainedTest(), run = randomUUID().replaceAll('-', ''), organizations: string[] = [], users: string[] = []
  let sequence = 0
  async function graph() {
    requireIsolatedClassDatabase()
    const org = `class_review_runtime_${run}_${sequence++}`, actor = `${org}_actor`, otherActor = `${org}_other_actor`, learner = `${org}_learner`
    const customer = `${org}_customer`, schedule = `${org}_schedule`, occurrence = `${org}_occurrence`, occupied = `${org}_occupied`, occupant = `${org}_occupant`
    organizations.push(org); users.push(actor, otherActor, learner)
    const startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN class review runtime fixture' } }),
      db.user.createMany({ data: [actor, otherActor, learner].map(id => ({ id, name: 'STUVIN review fixture', email: `${id}@example.invalid` })) }),
      db.membership.createMany({ data: [actor, otherActor].map(userId => ({ organizationId: org, userId, role: 'ADMIN' as const })) }),
      db.customerProfile.createMany({ data: [{ id: customer, organizationId: org, userId: learner, fullName: 'STUVIN review learner' }, { id: occupant, organizationId: org, fullName: 'STUVIN other learner' }] }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 1, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: '100000', enrollmentFeeCurrency: 'VND' } }),
      db.classSession.create({ data: { id: occurrence, organizationId: org, classScheduleId: schedule, startsAt, endsAt } }),
      db.enrollment.create({ data: { id: occupied, organizationId: org, customerProfileId: occupant, classScheduleId: schedule, classSessionId: occurrence, status: 'ACTIVE' } }),
    ])
    const base = { org, actor, otherActor, learner, customer, schedule, occurrence, occupied }
    return { ...base, ...await obligation(base) }
  }
  async function obligation(g: { org: string; learner: string; customer: string; schedule: string; occurrence: string }, customer = g.customer) {
    const id = randomUUID().replaceAll('-', ''), invoice = `${g.org}_invoice_${id}`, checkout = `${g.org}_checkout_${id}`, payment = `${g.org}_payment_${id}`
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', paymentCode = 'STV' + Array.from(randomBytes(10), x => alphabet[x % alphabet.length]).join('')
    await db.$transaction([
      db.invoice.create({ data: { id: invoice, organizationId: g.org, customerProfileId: customer, sourceType: 'ENROLLMENT', sourceId: g.occurrence, sourceKey: invoice, paymentCode, status: 'PAID', paidAt: new Date(), amount: '100000', currency: 'VND', description: 'Declared settled review fixture', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: g.schedule } }),
      db.payment.create({ data: { id: payment, organizationId: g.org, invoiceId: invoice, amount: '100000', provider: 'SEPAY', externalTransactionId: payment, receivedAt: new Date(), metadata: { declaredFixture: true } } }),
      db.paymentTransaction.create({ data: { organizationId: g.org, invoiceId: invoice, amount: '100000', currency: 'VND', provider: 'SEPAY', externalTransactionId: payment, outcome: 'EXACT', receivedAt: new Date(), rawPayload: { declaredFixture: true } } }),
      db.onlineCheckoutSession.create({ data: { id: checkout, organizationId: g.org, userId: g.learner, customerProfileId: customer, invoiceId: invoice, classScheduleId: g.schedule, classSessionId: g.occurrence, sessionType: 'CLASS_ENROLLMENT', status: 'EXPIRED', holdExpiresAt: new Date(Date.now() - 60000), totalAmount: '100000', currency: 'VND', itemSnapshot: { declaredFixture: true } } }),
    ])
    const result = await withTenantContext(g.org, tx => fulfillSettledClassInvoice(tx, { organizationId: g.org, invoiceId: invoice, paymentId: payment }))
    expect(result).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CLASS_CAPACITY_EXCEEDED' })
    const review = await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { organizationId_checkoutSessionId: { organizationId: g.org, checkoutSessionId: checkout } } })
    return { invoice, checkout, payment, review: review.id }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  const input = (g: Graph, overrides = {}) => ({ organizationId: g.org, actorUserId: g.actor, caseId: g.review, expectedVersion: 1, commandKey: randomUUID(), note: 'Đã kiểm tra chứng từ và số chỗ còn trống.', ...overrides })
  const retry = (g: Graph, overrides = {}) => withTenantContext(g.org, tx => retryClassCheckoutReview(tx, input(g, overrides)))
  const free = (g: Graph) => db.enrollment.update({ where: { id: g.occupied }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
  async function noNewMoney(g: Graph) {
    expect(await db.payment.findMany({ where: { invoiceId: g.invoice }, select: { id: true, amount: true, status: true } })).toMatchObject([{ id: g.payment, status: 'COMPLETED' }])
    expect((await db.payment.findUniqueOrThrow({ where: { id: g.payment } })).amount.toString()).toBe('100000')
    expect(await db.paymentTransaction.count({ where: { invoiceId: g.invoice } })).toBe(1)
  }
  afterAll(async () => {
    await drain(); requireIsolatedClassDatabase()
    const owner = new PrismaClient(), where = { organizationId: { in: organizations } }
    try { await owner.$transaction([
      owner.notification.deleteMany({ where }), owner.auditLogBusiness.deleteMany({ where }), owner.outboxEvent.deleteMany({ where }), owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }), owner.refund.deleteMany({ where }), owner.paymentTransaction.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }), owner.enrollment.deleteMany({ where }), owner.membership.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }), owner.customerProfile.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
    ]) } finally { await owner.$disconnect() }
  })

  it('creates one durable OPEN case and preserves its original reason across automatic redeliveries', async () => {
    const g = await graph()
    for (let n = 0; n < 3; n++) expect(await withTenantContext(g.org, tx => fulfillSettledClassInvoice(tx, { organizationId: g.org, invoiceId: g.invoice }))).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CLASS_CAPACITY_EXCEEDED' })
    expect(await db.classCheckoutReviewCase.findMany({ where: { organizationId: g.org } })).toMatchObject([{ id: g.review, status: 'OPEN', version: 1, initialReason: 'CLASS_CAPACITY_EXCEEDED', reason: 'CLASS_CAPACITY_EXCEEDED' }])
    expect(await db.auditLogBusiness.count({ where: { organizationId: g.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: g.org, eventType: 'class.checkout_fulfillment_review_required' } })).toBe(1)
  })
  it('does not reopen FAILED checkout through the public canonical finalizer', async () => {
    const g = await graph(); await free(g)
    await expect(withTenantContext(g.org, tx => finalizeBookingPayment(tx, { organizationId: g.org, checkoutSessionId: g.checkout }))).rejects.toThrow(/CHECKOUT_SESSION_CANCELLED/)
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0)
  })
  it('retries the paid obligation after capacity returns and atomically resolves without another payment', async () => {
    const g = await graph(); await free(g)
    const result = await retry(g)
    expect(result).toMatchObject({ replayed: false, outcome: 'COMPLETED', version: 2, caseId: g.review })
    expect(result.enrollmentId).toBeTruthy()
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'RESOLVED', version: 2, resolvedByUserId: g.actor, enrollmentId: result.enrollmentId })
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer, status: 'ACTIVE' } })).toBe(1)
    expect(await withTenantContext(g.org, tx => getClassInvoiceFulfillmentProjection(tx, { organizationId: g.org, customerProfileId: g.customer, invoiceId: g.invoice }))).toMatchObject({ fulfillment: { status: 'CONFIRMED' } })
    expect(await db.auditLogBusiness.count({ where: { organizationId: g.org, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' } })).toBe(1)
    await noNewMoney(g)
  })
  it('replays the same intent after a lost response and rejects changed intent or another actor', async () => {
    const g = await graph(); await free(g); const request = input(g)
    const first = await withTenantContext(g.org, tx => retryClassCheckoutReview(tx, request))
    expect(await withTenantContext(g.org, tx => retryClassCheckoutReview(tx, request))).toMatchObject({ replayed: true, commandId: first.commandId, enrollmentId: first.enrollmentId })
    for (const changed of [{ note: 'Different operator decision note' }, { actorUserId: g.otherActor }, { caseId: 'another_review_case' }]) await expect(withTenantContext(g.org, tx => retryClassCheckoutReview(tx, { ...request, ...changed }))).rejects.toMatchObject({ code: 'CLASS_REVIEW_IDEMPOTENCY_CONFLICT', status: 409 })
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1); await noNewMoney(g)
  })
  it('records an unsuccessful retry at the next version while capacity is still full', async () => {
    const g = await graph(), result = await retry(g)
    expect(result).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CLASS_CAPACITY_EXCEEDED', version: 2, enrollmentId: null })
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'OPEN', version: 2 })
    expect(await db.outboxEvent.count({ where: { organizationId: g.org, eventType: 'class.checkout_fulfillment_review_required' } })).toBe(2)
    await expect(retry(g)).rejects.toMatchObject({ code: 'CLASS_REVIEW_VERSION_CONFLICT' }); await noNewMoney(g)
  })
  it('serializes two different staff actors to one enrollment and one decision', async () => {
    const g = await graph(); await free(g)
    const results = await Promise.allSettled([retry(g), retry(g, { actorUserId: g.otherActor })])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect((results.find(r => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'CLASS_REVIEW_VERSION_CONFLICT' })
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer, status: 'ACTIVE' } })).toBe(1)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1); await noNewMoney(g)
  })
  it('protects the last seat across two separate paid invoices and review cases', async () => {
    const g = await graph(), otherCustomer = `${g.org}_second_payer`
    await db.customerProfile.create({ data: { id: otherCustomer, organizationId: g.org, fullName: 'STUVIN second payer fixture' } })
    const second = { ...g, ...await obligation(g, otherCustomer), customer: otherCustomer }
    await free(g)
    const results = await Promise.all([retry(g), retry(second, { actorUserId: g.otherActor })])
    expect(results.map(r => r.outcome).sort()).toEqual(['COMPLETED', 'REVIEW_REQUIRED'])
    expect(await db.enrollment.count({ where: { organizationId: g.org, classSessionId: g.occurrence, status: 'ACTIVE' } })).toBe(1)
    expect(await db.classCheckoutReviewCommand.count({ where: { organizationId: g.org } })).toBe(2)
    await noNewMoney(g); await noNewMoney(second)
  })
  for (const change of ['disabled-user', 'deleted-membership', 'read-only-custom-role', 'deleted-custom-role', 'customer-user'] as const) {
    it(`denies ${change} without any booking or decision`, async () => {
      const g = await graph(); await free(g)
      let actorUserId = g.actor
      if (change === 'disabled-user') await db.user.update({ where: { id: g.actor }, data: { disabledAt: new Date() } })
      if (change === 'deleted-membership') await db.membership.updateMany({ where: { organizationId: g.org, userId: g.actor }, data: { deletedAt: new Date() } })
      if (change === 'read-only-custom-role' || change === 'deleted-custom-role') {
        await db.membership.updateMany({ where: { organizationId: g.org, userId: g.actor }, data: { customRoleId: 'review_reader' } })
        await db.organization.update({ where: { id: g.org }, data: { settings: { customRoles: change === 'read-only-custom-role' ? [{ id: 'review_reader', permissions: ['finance.read'] }] : [] } } })
      }
      if (change === 'customer-user') actorUserId = g.learner
      await expect(retry(g, { actorUserId })).rejects.toMatchObject({ name: 'ForbiddenError' })
      expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
      expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0); await noNewMoney(g)
    })
  }
  it('rejects cross-tenant case access and malformed decisions', async () => {
    const g = await graph(), foreign = await graph()
    await expect(retry(foreign, { caseId: g.review })).rejects.toMatchObject({ code: 'CLASS_REVIEW_NOT_FOUND', status: 404 })
    await expect(retry(g, { note: '   ' })).rejects.toMatchObject({ name: 'ZodError' })
    await expect(retry(g, { expectedVersion: 0 })).rejects.toMatchObject({ name: 'ZodError' })
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('rechecks settlement rather than letting staff confirm an unpaid invoice as paid', async () => {
    const g = await graph(); await free(g); await db.invoice.update({ where: { id: g.invoice }, data: { status: 'PENDING', paidAt: null } })
    expect(await retry(g)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'INVOICE_NOT_SETTLED' })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: g.invoice } })).status).toBe('PENDING'); await noNewMoney(g)
  })
  it('records changed bank evidence without granting enrollment or replacing its original reason', async () => {
    const g = await graph(); await free(g); await db.paymentTransaction.updateMany({ where: { invoiceId: g.invoice }, data: { outcome: 'UNMATCHED' } })
    expect(await retry(g)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'BANK_RECEIPT_EVIDENCE_CONFLICT' })
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ initialReason: 'CLASS_CAPACITY_EXCEEDED', reason: 'BANK_RECEIPT_EVIDENCE_CONFLICT', version: 2 })
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0); await noNewMoney(g)
  })
  it('resolves a valid legacy completed enrollment without creating a second booking', async () => {
    const g = await graph(); await free(g)
    await db.onlineCheckoutSession.update({ where: { id: g.checkout }, data: { status: 'HELD' } })
    const legacy = await withTenantContext(g.org, tx => finalizeBookingPayment(tx, { organizationId: g.org, checkoutSessionId: g.checkout }))
    expect(await retry(g)).toMatchObject({ outcome: 'COMPLETED', enrollmentId: legacy.enrollment?.id })
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(1); await noNewMoney(g)
  })
  it('does not reactivate a cancelled checkout', async () => {
    const g = await graph(); await free(g); await db.onlineCheckoutSession.update({ where: { id: g.checkout }, data: { status: 'CANCELLED' } })
    expect(await retry(g)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CHECKOUT_TERMINAL_STATE' })
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: g.checkout } })).status).toBe('CANCELLED')
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0)
  })
  it('never revives a historical enrollment cancelled after another writer completed it', async () => {
    const g = await graph(); await free(g)
    await db.onlineCheckoutSession.update({ where: { id: g.checkout }, data: { status: 'HELD' } })
    const previous = await withTenantContext(g.org, tx => finalizeBookingPayment(tx, { organizationId: g.org, checkoutSessionId: g.checkout }))
    expect(previous.enrollment).toBeTruthy()
    await db.enrollment.update({ where: { id: previous.enrollment!.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    expect(await retry(g)).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'CHECKOUT_TERMINAL_STATE' })
    expect(await db.enrollment.findMany({ where: { organizationId: g.org, customerProfileId: g.customer }, select: { id: true, status: true } })).toEqual([{ id: previous.enrollment!.id, status: 'CANCELLED' }])
    await noNewMoney(g)
  })
  it('rolls the entire booking decision back when immutable command evidence cannot be persisted', async () => {
    const g = await graph(); await free(g)
    const owner = new PrismaClient(), name = `fixture_review_command_${run}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${g.org}' THEN RAISE EXCEPTION 'fixture review command failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER "${name}" BEFORE INSERT ON class_checkout_review_commands FOR EACH ROW EXECUTE FUNCTION "${name}"()`)
      try { await expect(retry(g)).rejects.toThrow(/fixture review command failure/) }
      finally { await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}" ON class_checkout_review_commands`); await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}"()`) }
    } finally { await owner.$disconnect() }
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'OPEN', version: 1 })
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: g.checkout } })).status).toBe('FAILED')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: g.invoice } })).sourceId).toBe(g.occurrence)
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: g.org, eventType: 'class.enrollment_activated' } })).toBe(0); await noNewMoney(g)
  })
  it('waits for a concurrent refund reservation and refuses to use its payment to grant a seat', async () => {
    const g = await graph(); await free(g)
    let unlocked!: () => void, ready!: (pid: number) => void
    const release = new Promise<void>(resolve => { unlocked = resolve }), locked = new Promise<number>(resolve => { ready = resolve })
    const refund = track(withTenantContext(g.org, async tx => {
      const ids = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid()::int AS pid`
      await tx.$queryRaw`SELECT id FROM payments WHERE id=${g.payment} AND "organizationId"=${g.org} FOR UPDATE`
      await tx.refund.create({ data: { organizationId: g.org, paymentId: g.payment, amount: '100000', currency: 'VND', provider: 'SEPAY', status: 'REQUESTED', idempotencyKey: `${g.org}:refund-race` } })
      ready(ids[0]!.pid); await release
    }))
    let attempt: ReturnType<typeof retry> | undefined
    try {
      const refundPid = await Promise.race([locked, refund.then(() => { throw new Error('Refund transaction ended before its lock barrier') })]), marker = `review-race-${randomUUID()}`
      attempt = track(withTenantContext(g.org, async tx => {
        await tx.$queryRaw`SELECT set_config('application_name',${marker},true)`
        return retryClassCheckoutReview(tx, input(g))
      }))
      let observed = false
      for (let n = 0; n < 50 && !observed; n++) {
        const waiting = await prisma.$queryRaw<Array<{ blockers: number[] }>>`SELECT pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE application_name=${marker} AND wait_event_type='Lock'`
        observed = waiting.some(row => row.blockers.includes(refundPid))
        if (!observed) await new Promise(resolve => setTimeout(resolve, 10))
      }
      expect(observed).toBe(true)
    } finally { unlocked(); await refund }
    expect(await attempt!).toMatchObject({ outcome: 'REVIEW_REQUIRED', reason: 'PAYMENT_REFUND_PENDING_OR_COMPLETED' })
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer } })).toBe(0); await noNewMoney(g)
  })
})
