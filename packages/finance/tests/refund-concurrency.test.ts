/** PostgreSQL reservation fixtures; these do not certify a provider transfer or staff authorization. */
import { randomUUID } from 'node:crypto'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { describe, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma, Prisma } from '@stuvin/db'
import { RefundService, Money, RefundExceedsPaymentError } from '../src/index.ts'

assertIsolatedDatabase()

describe('Refund reservation concurrency and captured-money invariants (real PostgreSQL)', () => {
  const { it, drain, track, afterPending } = drainedTest()
  const refundService = trackedAsyncService(new RefundService(prisma), track)
  const testOrgId = `org_refund_cert_${randomUUID().replaceAll('-', '')}`
  let testPlatformSubId: string

  beforeAll(() => afterPending(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    testPlatformSubId = `${testOrgId}_subscription`
    await prisma.$transaction([
      prisma.organization.create({ data: { id: testOrgId, name: 'STUVIN refund reservation fixture', slug: testOrgId } }),
      prisma.platformSubscription.create({ data: {
        id: testPlatformSubId, organizationId: testOrgId, planTier: 'STARTER',
        currentPeriodStart: new Date('2026-09-01'), currentPeriodEnd: new Date('2026-10-01'), status: 'ACTIVE',
      } }),
    ])
  }))

  afterAll(async () => {
    await drain()
    try {
      await prisma.$transaction([
        prisma.platformRefund.deleteMany({ where: { platformPayment: { organizationId: testOrgId } } }),
        prisma.platformPayment.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.platformInvoice.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.platformSubscription.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.organization.deleteMany({ where: { id: testOrgId } }),
      ])
    } finally { await prisma.$disconnect() }
  })

  let periodCounter = 1
  async function createTestPayment(amount: string = '100.00', currency: string = 'AUD') {
    const p = periodCounter++
    const periodStart = new Date(Date.UTC(2026, p, 1))
    const periodEnd = new Date(Date.UTC(2026, p + 1, 1))
    const invoice = await prisma.platformInvoice.create({
      data: {
        subscriptionId: testPlatformSubId,
        organizationId: testOrgId,
        amount,
        currency,
        status: 'PAID',
        periodStart,
        periodEnd,
        dueAt: new Date(Date.UTC(2026, p, 8)),
      },
    })

    const payment = await prisma.platformPayment.create({
      data: {
        invoiceId: invoice.id,
        organizationId: testOrgId,
        amount: new Prisma.Decimal(amount),
        currency,
        provider: 'STRIPE',
        transactionRef: `pi_ref_${randomUUID()}`,
        paymentDate: new Date(),
      },
    })

    return { invoice, payment }
  }

  it('proves concurrent direct collision (Refund A = 70 AUD, Refund B = 70 AUD): total refunded <= 100 AUD, never 140 AUD', async () => {
    const { payment } = await createTestPayment('100.00', 'AUD')

    // Both try to refund 70.00 AUD on a 100.00 AUD payment concurrently
    const results = await Promise.allSettled([
      refundService.requestPlatformRefund({
        platformPaymentId: payment.id,
        amount: new Money('70.00', 'AUD'),
        requestedBy: 'admin_1',
        businessRequestId: `req_collision_A_${Date.now()}`,
      }),
      refundService.requestPlatformRefund({
        platformPaymentId: payment.id,
        amount: new Money('70.00', 'AUD'),
        requestedBy: 'admin_2',
        businessRequestId: `req_collision_B_${Date.now()}`,
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    // Exactly one must succeed, and one must be rejected with RefundExceedsPaymentError
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(RefundExceedsPaymentError)

    // Verify DB records
    const recordedRefunds = await prisma.platformRefund.findMany({
      where: { platformPaymentId: payment.id },
    })
    expect(recordedRefunds).toHaveLength(1)
    expect(Number(recordedRefunds[0]!.amount)).toBe(70)

    // Original Payment remains unchanged
    const originalPayment = await prisma.platformPayment.findUnique({
      where: { id: payment.id },
    })
    expect(Number(originalPayment!.amount)).toBe(100)
    expect(originalPayment!.currency).toBe('AUD')
  })

  it('runs 20 concurrent refund requests where combined requested amount (20 x 10 AUD = 200 AUD) exceeds 100 AUD', async () => {
    const { payment } = await createTestPayment('100.00', 'AUD')

    // 20 concurrent requests of 10.00 AUD each (total 200 AUD) against 100.00 AUD payment
    const attempts = Array.from({ length: 20 }, (_, i) =>
      refundService.requestPlatformRefund({
        platformPaymentId: payment.id,
        amount: new Money('10.00', 'AUD'),
        requestedBy: `admin_${i}`,
        businessRequestId: `req_stress_${i}_${Date.now()}`,
      })
    )

    const results = await Promise.allSettled(attempts)
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    // Exactly 10 can succeed (10 x 10 = 100 AUD) and 10 rejected
    expect(fulfilled).toHaveLength(10)
    expect(rejected).toHaveLength(10)
    for (const result of rejected) expect((result as PromiseRejectedResult).reason).toBeInstanceOf(RefundExceedsPaymentError)

    // Verify cumulative DB refund sum NEVER exceeds 100 AUD
    const allRefunds = await prisma.platformRefund.findMany({
      where: { platformPaymentId: payment.id },
    })
    const totalRefunded = allRefunds.reduce((sum, r) => sum + Number(r.amount), 0)
    expect(totalRefunded).toBe(100)

    // Original payment amount is untouched
    const originalPayment = await prisma.platformPayment.findUnique({
      where: { id: payment.id },
    })
    expect(Number(originalPayment!.amount)).toBe(100)
    expect(originalPayment!.currency).toBe('AUD')
  })

  it('proves duplicate businessRequestId is strictly idempotent and does not debit twice', async () => {
    const { payment } = await createTestPayment('100.00', 'AUD')
    const fixedRequestId = `req_idempotent_${Date.now()}`

    const first = await refundService.requestPlatformRefund({
      platformPaymentId: payment.id,
      amount: new Money('25.00', 'AUD'),
      requestedBy: 'admin_test',
      businessRequestId: fixedRequestId,
    })
    expect(first.isDuplicate).toBe(false)

    const second = await refundService.requestPlatformRefund({
      platformPaymentId: payment.id,
      amount: new Money('25.00', 'AUD'),
      requestedBy: 'admin_test',
      businessRequestId: fixedRequestId,
    })
    expect(second.isDuplicate).toBe(true)
    expect(second.platformRefund.id).toBe(first.platformRefund.id)

    const allRefunds = await prisma.platformRefund.findMany({
      where: { platformPaymentId: payment.id },
    })
    // Only 1 row created with this key
    expect(allRefunds.filter((r) => r.idempotencyKey.includes(fixedRequestId))).toHaveLength(1)
  })
})
