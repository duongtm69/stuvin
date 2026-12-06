/** Declared money fixtures on PostgreSQL; this suite does not prove a provider transfer or staff login. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, withTenantContext, createTenantDb } from '@stuvin/db'
import { EventBus } from '@stuvin/events'
import { FinanceService } from '../src/finance.service.ts'
import { InvoiceRepository, PaymentRepository, PaymentProviderAccountRepository, PaymentTransactionRepository } from '../src/finance.repository.ts'
import { SepayAdapter } from '../src/sepay.adapter.ts'
import { RefundService } from '../src/refund.service.ts'
import { Money } from '../src/money.ts'
import {
  isolatedMemberDatabase,
  memberTestClients,
} from './helpers/isolated-member-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Refund reservation intent, RLS and concurrency on PostgreSQL', () => {
  const { it, drain, track } = drainedTest(),
    { admin, app } = memberTestClients()
  const run = randomUUID().replaceAll('-', ''),
    organizations: string[] = []
  const service = new RefundService(app),
    privileged = new RefundService(admin)
  let sequence = 0
  const requireClone = () => {
    if (!isolatedMemberDatabase)
      throw new Error(
        'Refund fixtures require an isolated local clone and all three database roles',
      )
  }
  beforeAll(async () => {
    requireClone()
    expect(await app.$queryRaw`SELECT current_user`).toEqual([
      { current_user: 'stuvin_app' },
    ])
    expect(
      await app.$queryRaw`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user`,
    ).toEqual([{ rolsuper: false, rolbypassrls: false }])
  })
  async function graph(amount = '100.00') {
    requireClone()
    const org = `refund_lock_${run}_${sequence++}`,
      invoice = `${org}_invoice`,
      payment = `${org}_payment`
    organizations.push(org)
    await admin.$transaction([
      admin.organization.create({
        data: {
          id: org,
          slug: org,
          name: 'STUVIN refund reservation fixture',
          currency: 'USD',
        },
      }),
      admin.invoice.create({
        data: {
          id: invoice,
          organizationId: org,
          sourceType: 'ENROLLMENT',
          sourceId: `${org}_source`,
          sourceKey: `${org}_source`,
          amount,
          currency: 'USD',
          description: 'STUVIN declared paid invoice',
          pricingSourceType: 'FIXTURE',
          pricingSourceId: org,
          paymentCode: org,
          status: 'PAID',
          paidAt: new Date(),
        },
      }),
      admin.payment.create({
        data: {
          id: payment,
          organizationId: org,
          invoiceId: invoice,
          amount,
          provider: 'MANUAL',
          externalTransactionId: org,
          receivedAt: new Date(),
          status: 'COMPLETED',
        },
      }),
    ])
    return { org, invoice, payment }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  const input = (
    g: Graph,
    businessRequestId = randomUUID(),
    amount = '25.00',
  ) => ({
    organizationId: g.org,
    paymentId: g.payment,
    businessRequestId,
    amount: new Money(amount, 'USD'),
    requestedBy: `${g.org}_actor`,
    reason: 'Customer requested a partial refund',
  })
  afterAll(async () => {
    await drain()
    requireClone()
    await admin.$transaction([
      admin.refund.deleteMany({
        where: { organizationId: { in: organizations } },
      }),
      admin.payment.deleteMany({
        where: { organizationId: { in: organizations } },
      }),
      admin.invoice.deleteMany({
        where: { organizationId: { in: organizations } },
      }),
      admin.organization.deleteMany({ where: { id: { in: organizations } } }),
    ])
  })

  it('uses transaction-local tenant context on the actual non-bypass app role', async () => {
    const g = await graph()
    const result = await service.requestMemberRefund(input(g))
    expect(result).toMatchObject({
      isDuplicate: false,
      refund: {
        organizationId: g.org,
        paymentId: g.payment,
        status: 'REQUESTED',
      },
    })
    expect(result.refund.amount.toString()).toBe('25')
    expect(await app.refund.count({ where: { organizationId: g.org } })).toBe(0)
    expect(
      (
        await admin.payment.findUniqueOrThrow({ where: { id: g.payment } })
      ).amount.toString(),
    ).toBe('100')
  })
  it('FinanceService requests through the canonical tenant ledger and never creates a negative capture or a success event', async () => {
    const g = await graph(), request = input(g), tenant = createTenantDb(g.org, app)
    const bus = new EventBus(), emitted: string[] = []
    bus.subscribe('*', event => { emitted.push(event.type) })
    const finance = new FinanceService(
      new InvoiceRepository(tenant), new PaymentRepository(tenant), new PaymentProviderAccountRepository(tenant),
      new SepayAdapter(), bus, Buffer.alloc(32), new PaymentTransactionRepository(tenant), undefined, service,
    )
    const ctx = { organizationId: g.org, userId: request.requestedBy, role: 'ADMIN', permissions: ['finance.refund'] }
    const command = { paymentId: g.payment, businessRequestId: request.businessRequestId, amount: request.amount, reason: request.reason }
    await expect(finance.processRefund(ctx, g.payment, request.reason)).rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED' })
    const first = await finance.requestRefund(ctx, command), replay = await finance.requestRefund(ctx, command)
    expect(first.refund.status).toBe('REQUESTED'); expect(replay.isDuplicate).toBe(true)
    expect(replay.refund.id).toBe(first.refund.id)
    expect(first.refund.requestedBy).toBe(ctx.userId); expect(first.refund.amount.toString()).toBe('25')
    await expect(finance.requestRefund(ctx, { ...command, amount: new Money('30', 'USD') }))
      .rejects.toMatchObject({ code: 'REFUND_IDEMPOTENCY_CONFLICT' })
    expect(await admin.refund.count({ where: { organizationId: g.org } })).toBe(1)
    expect(await admin.payment.count({ where: { organizationId: g.org } })).toBe(1)
    const capture = await admin.payment.findUniqueOrThrow({ where: { id: g.payment } })
    expect(capture.amount.toString()).toBe('100'); expect(capture.status).toBe('COMPLETED')
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: g.invoice } })).status).toBe('PAID')
    expect(emitted).toEqual([])
    expect(await app.refund.count({ where: { organizationId: g.org } })).toBe(0)
  })
  for (const amount of ['0', '-1'])
    it(`rejects nonpositive ${amount} even when the injected client bypasses RLS`, async () => {
      const g = await graph()
      await expect(
        privileged.requestMemberRefund(input(g, randomUUID(), amount)),
      ).rejects.toMatchObject({ code: 'INVALID_REFUND_AMOUNT' })
      expect(
        await admin.refund.count({ where: { organizationId: g.org } }),
      ).toBe(0)
    })
  for (const changed of ['amount', 'actor', 'reason', 'approver'] as const)
    it(`rejects reuse of a persisted key with changed ${changed}`, async () => {
      const g = await graph(),
        request = input(g)
      const first = await privileged.requestMemberRefund(request)
      const altered = {
        ...request,
        ...(changed === 'amount'
          ? { amount: new Money('30', 'USD') }
          : changed === 'actor'
            ? { requestedBy: `${g.org}_other_actor` }
            : changed === 'approver'
              ? { approvedBy: `${g.org}_approver` }
              : { reason: 'A different business decision' }),
      }
      await expect(
        privileged.requestMemberRefund(altered),
      ).rejects.toMatchObject({ code: 'REFUND_IDEMPOTENCY_CONFLICT' })
      expect(
        await admin.refund.count({ where: { organizationId: g.org } }),
      ).toBe(1)
      expect(
        (
          await admin.refund.findUniqueOrThrow({
            where: { id: first.refund.id },
          })
        ).amount.toString(),
      ).toBe('25')
    })
  it('checks tenant ownership before returning an existing global refund key', async () => {
    const g = await graph(),
      foreign = await graph(),
      request = input(g)
    await privileged.requestMemberRefund(request)
    await expect(
      privileged.requestMemberRefund({
        ...request,
        organizationId: foreign.org,
      }),
    ).rejects.toMatchObject({ name: 'PaymentNotFoundError' })
    expect(
      await admin.refund.count({ where: { organizationId: foreign.org } }),
    ).toBe(0)
  })
  it('deduplicates twenty simultaneous identical app-role requests without unique errors', async () => {
    const g = await graph(),
      request = input(g)
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        track(service.requestMemberRefund(request)),
      ),
    )
    expect(results.filter((r) => !r.isDuplicate)).toHaveLength(1)
    expect(new Set(results.map((r) => r.refund.id)).size).toBe(1)
    expect(await admin.refund.count({ where: { organizationId: g.org } })).toBe(
      1,
    )
  })
  it('caps twenty competing distinct reservations at the captured payment amount', async () => {
    const g = await graph()
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        service.requestMemberRefund(input(g, randomUUID(), '10')),
      ),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(10)
    for (const result of results)
      if (result.status === 'rejected')
        expect(result.reason).toMatchObject({
          name: 'RefundExceedsPaymentError',
        })
    expect(
      (
        await admin.refund.aggregate({
          where: { organizationId: g.org },
          _sum: { amount: true },
        })
      )._sum.amount?.toString(),
    ).toBe('100')
    expect(
      (
        await admin.payment.findUniqueOrThrow({ where: { id: g.payment } })
      ).amount.toString(),
    ).toBe('100')
  })
  it('does not reserve against already refunded money', async () => {
    const g = await graph()
    await admin.payment.update({
      where: { id: g.payment },
      data: { status: 'REFUNDED' },
    })
    await expect(
      privileged.requestMemberRefund(input(g)),
    ).rejects.toMatchObject({ code: 'REFUND_PAYMENT_NOT_SETTLED' })
    expect(await admin.refund.count({ where: { organizationId: g.org } })).toBe(
      0,
    )
  })
  it('waits for the invoice before taking payment locks used by fulfillment and collection', async () => {
    const g = await graph(),
      url = new URL(process.env.APP_DATABASE_URL!)
    url.searchParams.set('connection_limit', '1')
    const worker = new PrismaClient({ datasourceUrl: url.toString() }),
      observer = new PrismaClient({
        datasourceUrl: process.env.APP_DATABASE_URL!,
      })
    let release!: () => void, ready!: () => void
    const gate = new Promise<void>((resolve) => {
        release = resolve
      }),
      acquired = new Promise<void>((resolve) => {
        ready = resolve
      })
    let attempt: Promise<unknown> | undefined,
      settled = false
    const keeper = withTenantContext(
      g.org,
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE id=${g.invoice} FOR UPDATE`
        ready()
        await gate
      },
      observer,
    )
    try {
      await Promise.race([acquired, keeper])
      const backend = await worker.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() pid`
      expect(backend).toHaveLength(1)
      const pid = backend[0]!.pid
      attempt = new RefundService(worker).requestMemberRefund(input(g))
      void attempt.then(
        () => {
          settled = true
        },
        () => {
          settled = true
        },
      )
      const deadline = Date.now() + 3000
      let blocked = false
      while (!settled && Date.now() < deadline) {
        const rows = await app.$queryRaw<
          Array<{ waiting: boolean }>
        >`SELECT wait_event_type='Lock' AS waiting FROM pg_stat_activity WHERE pid=${pid!}`
        if (rows[0]?.waiting) {
          blocked = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      expect(blocked).toBe(true)
      await withTenantContext(
        g.org,
        (tx) =>
          tx.$queryRaw`SELECT id FROM payments WHERE id=${g.payment} FOR UPDATE NOWAIT`,
      )
      release()
      await keeper
      await attempt
      expect(
        await admin.refund.count({ where: { organizationId: g.org } }),
      ).toBe(1)
    } finally {
      release()
      await Promise.allSettled([keeper, ...(attempt ? [attempt] : [])])
      await worker.$disconnect()
      await observer.$disconnect()
    }
  })
})
