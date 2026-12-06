/** Native PostgreSQL evidence constraints; all commercial rows are declared isolated fixtures, not payment ingress or staff RBAC proof. */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { platformPrisma as db, prisma, PrismaClient, withTenantContext, type Prisma } from '../src/index.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Class checkout review case and immutable command evidence', () => {
  const { it, drain } = drainedTest(), run = randomUUID().replaceAll('-', ''), organizations: string[] = [], users: string[] = []
  const owner = new PrismaClient(), initialReason = 'CLASS_CAPACITY_EXCEEDED'
  let sequence = 0
  beforeAll(() => assertIsolatedDatabase())
  async function graph() {
    assertIsolatedDatabase()
    const org = `class_review_${run}_${sequence++}`, user = `${org}_user`, customer = `${org}_customer`, schedule = `${org}_schedule`, occurrence = `${org}_occurrence`, invoice = `${org}_invoice`, checkout = `${org}_checkout`
    organizations.push(org); users.push(user)
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
    const paymentCode = 'STV' + Array.from(randomBytes(10), byte => alphabet[byte % alphabet.length]).join('')
    const startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN review evidence fixture' } }),
      db.user.create({ data: { id: user, email: `${user}@example.invalid`, name: 'STUVIN review operator fixture' } }),
      db.customerProfile.create({ data: { id: customer, organizationId: org, fullName: 'STUVIN review learner fixture' } }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 3, startAt: startsAt, endAt: endsAt } }),
      db.classSession.create({ data: { id: occurrence, organizationId: org, classScheduleId: schedule, startsAt, endsAt } }),
      db.invoice.create({ data: { id: invoice, organizationId: org, customerProfileId: customer, sourceType: 'ENROLLMENT', sourceId: occurrence, sourceKey: invoice, paymentCode, amount: '100000', currency: 'VND', description: 'Declared review evidence obligation', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: schedule } }),
      db.onlineCheckoutSession.create({ data: { id: checkout, organizationId: org, userId: user, customerProfileId: customer, invoiceId: invoice, classScheduleId: schedule, classSessionId: occurrence, sessionType: 'CLASS_ENROLLMENT', status: 'FAILED', totalAmount: '100000', currency: 'VND', itemSnapshot: { declaredFixture: true } } }),
    ])
    const review = await withTenantContext(org, tx => tx.classCheckoutReviewCase.create({ data: { organizationId: org, checkoutSessionId: checkout, invoiceId: invoice, initialReason, reason: initialReason } }), prisma)
    return { org, user, customer, schedule, occurrence, invoice, checkout, review: review.id }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  function command(g: Graph, expectedVersion = 1, commandKey = randomUUID()) {
    const note = 'Declared operator intent to retry the existing paid class obligation'
    return { organizationId: g.org, caseId: g.review, actorUserId: g.user, commandKey, requestHash: createHash('sha256').update(JSON.stringify([g.review, g.user, expectedVersion, note])).digest('hex'), expectedVersion, resultVersion: expectedVersion + 1, note, outcome: 'REVIEW_REQUIRED' as const, reason: initialReason }
  }
  async function recordRetry(tx: Prisma.TransactionClient, g: Graph, expectedVersion = 1, key = randomUUID()) {
    const updated = await tx.classCheckoutReviewCase.updateMany({ where: { id: g.review, organizationId: g.org, version: expectedVersion }, data: { version: expectedVersion + 1 } })
    if (updated.count !== 1) throw new Error('TEST_CASE_VERSION_CONFLICT')
    return tx.classCheckoutReviewCommand.create({ data: command(g, expectedVersion, key) })
  }
  async function declaredSettlement(g: Graph, correctOccurrence = true) {
    const enrollment = `${g.org}_${correctOccurrence ? 'enrollment' : 'wrong_enrollment'}`
    await db.$transaction([
      db.enrollment.create({ data: { id: enrollment, organizationId: g.org, customerProfileId: g.customer, classScheduleId: g.schedule, ...(correctOccurrence ? { classSessionId: g.occurrence } : {}), status: 'ACTIVE', enrollmentFeeAmountSnapshot: '100000', enrollmentFeeCurrencySnapshot: 'VND' } }),
      db.onlineCheckoutSession.update({ where: { id: g.checkout }, data: { status: 'COMPLETED' } }),
      db.invoice.update({ where: { id: g.invoice }, data: { status: 'PAID', paidAt: new Date(), sourceId: enrollment } }),
    ])
    if (correctOccurrence) await db.payment.create({ data: { organizationId: g.org, invoiceId: g.invoice, amount: '100000', provider: 'MANUAL', receivedAt: new Date(), externalTransactionId: `${g.org}_declared_settlement`, metadata: { declaredFixture: true } } })
    return enrollment
  }
  async function resolve(g: Graph, enrollmentId: string) {
    return withTenantContext(g.org, async tx => {
      await tx.classCheckoutReviewCase.update({ where: { id: g.review }, data: { version: 2, status: 'RESOLVED', resolvedAt: new Date(), resolvedByUserId: g.user, enrollmentId } })
      return tx.classCheckoutReviewCommand.create({ data: { ...command(g), outcome: 'COMPLETED', reason: null, enrollmentId } })
    }, prisma)
  }
  afterAll(async () => {
    await drain(); assertIsolatedDatabase()
    try {
      const where = { organizationId: { in: organizations } }
      await owner.$transaction([
        owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }), owner.enrollment.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }), owner.customerProfile.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
      ])
    } finally { await owner.$disconnect() }
  })

  it('opens an actual tenant-bound review with the non-bypass app role and denies unscoped reads', async () => {
    const g = await graph()
    expect(await withTenantContext(g.org, tx => tx.$queryRaw`SELECT current_user AS role`, prisma)).toEqual([{ role: 'stuvin_app' }])
    expect(await withTenantContext(g.org, tx => tx.classCheckoutReviewCase.findUnique({ where: { id: g.review } }), prisma)).toMatchObject({ version: 1, status: 'OPEN', initialReason, reason: initialReason, enrollmentId: null })
    expect(await prisma.classCheckoutReviewCase.findMany({ where: { id: g.review } })).toEqual([])
  })
  it('hides cases and command history from another tenant', async () => {
    const g = await graph(), foreign = await graph()
    await withTenantContext(g.org, tx => recordRetry(tx, g), prisma)
    expect(await withTenantContext(foreign.org, tx => tx.classCheckoutReviewCase.findMany({ where: { id: g.review } }), prisma)).toEqual([])
    expect(await withTenantContext(foreign.org, tx => tx.classCheckoutReviewCommand.findMany({ where: { caseId: g.review } }), prisma)).toEqual([])
    await expect(withTenantContext(foreign.org, tx => tx.classCheckoutReviewCommand.create({ data: { ...command(g), organizationId: foreign.org } }), prisma)).rejects.toThrow()
  })
  it('rejects a cross-tenant or unrelated invoice even for a privileged writer', async () => {
    const g = await graph(), foreign = await graph()
    await expect(db.classCheckoutReviewCase.create({ data: { organizationId: g.org, checkoutSessionId: g.checkout, invoiceId: foreign.invoice, initialReason, reason: initialReason } })).rejects.toThrow(/binding does not match/)
    await expect(db.classCheckoutReviewCommand.create({ data: { ...command(g), organizationId: foreign.org } })).rejects.toMatchObject({ code: 'P2003' })
  })
  it('refuses a duplicate case or forged initial version and original reason', async () => {
    const g = await graph()
    for (const data of [{ version: 2 }, { reason: 'CUSTOMER_NOT_ACTIVE' }]) await expect(db.classCheckoutReviewCase.create({ data: { organizationId: g.org, checkoutSessionId: g.checkout, invoiceId: g.invoice, initialReason, reason: initialReason, ...data } })).rejects.toThrow(/original version and reason/)
    await expect(db.classCheckoutReviewCase.create({ data: { organizationId: g.org, checkoutSessionId: g.checkout, invoiceId: g.invoice, initialReason, reason: initialReason } })).rejects.toMatchObject({ code: 'P2002' })
  })
  it('freezes the obligation and rejects skipped or unchanged versions', async () => {
    const g = await graph(), foreign = await graph()
    await expect(db.classCheckoutReviewCase.update({ where: { id: g.review }, data: { version: 2, invoiceId: foreign.invoice } })).rejects.toThrow(/binding is immutable/)
    for (const version of [1, 3]) await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCase.update({ where: { id: g.review }, data: { version } }), prisma)).rejects.toThrow(/advance by one/)
    expect((await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { id: g.review } })).version).toBe(1)
  })
  it('rolls an unaudited case transition back at transaction commit', async () => {
    const g = await graph()
    await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCase.update({ where: { id: g.review }, data: { version: 2 } }), prisma)).rejects.toThrow(/operator evidence/)
    expect((await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { id: g.review } })).version).toBe(1)
  })
  it('rolls an orphan result back when its case never advanced', async () => {
    const g = await graph()
    await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCommand.create({ data: command(g) }), prisma)).rejects.toThrow(/committed case version/)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('atomically records a failed retry without changing money or losing the original reason', async () => {
    const g = await graph()
    const result = await withTenantContext(g.org, tx => recordRetry(tx, g), prisma)
    expect(result).toMatchObject({ actorUserId: g.user, expectedVersion: 1, resultVersion: 2, outcome: 'REVIEW_REQUIRED', reason: initialReason })
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'OPEN', version: 2, initialReason })
    expect(await db.payment.count({ where: { organizationId: g.org } })).toBe(0)
  })
  it('denies application deletion and preserves command evidence even against privileged updates', async () => {
    const g = await graph(), row = await withTenantContext(g.org, tx => recordRetry(tx, g), prisma)
    expect(await withTenantContext(g.org, tx => tx.$queryRaw`SELECT has_table_privilege(current_user,'public.class_checkout_review_commands','UPDATE') AS update_commands, has_table_privilege(current_user,'public.class_checkout_review_commands','DELETE') AS delete_commands, has_table_privilege(current_user,'public.class_checkout_review_cases','DELETE') AS delete_cases`, prisma)).toEqual([{ update_commands: false, delete_commands: false, delete_cases: false }])
    await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCommand.update({ where: { id: row.id }, data: { note: 'Changed historical intent' } }), prisma)).rejects.toThrow()
    await expect(owner.classCheckoutReviewCommand.update({ where: { id: row.id }, data: { note: 'Changed historical intent' } })).rejects.toThrow(/evidence is immutable/)
    await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCommand.delete({ where: { id: row.id } }), prisma)).rejects.toThrow()
    await expect(withTenantContext(g.org, tx => tx.classCheckoutReviewCase.delete({ where: { id: g.review } }), prisma)).rejects.toThrow()
  })
  it('rejects reusing an idempotency key for another case version and rolls the state back', async () => {
    const g = await graph(), key = randomUUID()
    await withTenantContext(g.org, tx => recordRetry(tx, g, 1, key), prisma)
    await expect(withTenantContext(g.org, tx => recordRetry(tx, g, 2, key), prisma)).rejects.toMatchObject({ code: 'P2002' })
    expect((await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { id: g.review } })).version).toBe(2)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1)
  })
  it('serializes two simultaneous operators to one committed case version', async () => {
    const g = await graph()
    const otherUser = `${g.org}_other_operator`
    users.push(otherUser)
    await db.user.create({ data: { id: otherUser, email: `${otherUser}@example.invalid`, name: 'STUVIN second review operator fixture' } })
    const results = await Promise.allSettled([withTenantContext(g.org, tx => recordRetry(tx, g), prisma), withTenantContext(g.org, tx => recordRetry(tx, { ...g, user: otherUser }), prisma)])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toMatchObject({ message: 'TEST_CASE_VERSION_CONFLICT' })
    expect((await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { id: g.review } })).version).toBe(2)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1)
    expect([g.user, otherUser]).toContain((await db.classCheckoutReviewCommand.findFirstOrThrow({ where: { caseId: g.review } })).actorUserId)
  })
  it('refuses a completion pointed at an enrollment for a different occurrence', async () => {
    const g = await graph(), wrong = await declaredSettlement(g, false)
    await expect(resolve(g, wrong)).rejects.toThrow(/actual settled enrollment binding/)
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'OPEN', version: 1 })
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('records a resolved case only with its actual paid enrollment and operator result', async () => {
    const g = await graph(), enrollment = await declaredSettlement(g)
    await resolve(g, enrollment)
    expect(await db.classCheckoutReviewCase.findUnique({ where: { id: g.review } })).toMatchObject({ status: 'RESOLVED', version: 2, resolvedByUserId: g.user, enrollmentId: enrollment })
    expect(await db.payment.count({ where: { organizationId: g.org } })).toBe(1)
    expect(await db.classCheckoutReviewCommand.findMany({ where: { caseId: g.review } })).toHaveLength(1)
  })
})
