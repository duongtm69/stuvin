import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { Prisma, type PrismaClient } from '@stuvin/db'
import {
  TuitionRefundObligationService,
  TuitionRosterService,
  processTuitionRefundReturnCompensation,
  type TuitionObligationScope,
} from '../src/index.ts'
import {
  isolatedMemberDatabase,
  memberTestClients,
  memberTestSchemaClient,
} from './helpers/isolated-member-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Tuition refund obligation disposition (B3/B4/D6) on owned PostgreSQL', () => {
  const { it, drain } = drainedTest()
  const { admin, app } = memberTestClients()
  const prefix = `tuition_b3_${randomUUID().replaceAll('-', '').slice(0, 16)}`
  const organizations: string[] = []
  const userIds: string[] = []
  const sessionIds: string[] = []
  let owner: PrismaClient
  let allowed = false
  let sequence = 0

  beforeAll(async () => {
    expect(isolatedMemberDatabase).toBe(true)
    const url = new URL(process.env.APP_DATABASE_URL!)
    expect(url.port).toBe('5434')
    expect(/^\/stuvin_web_gate_[a-z0-9_]+$/u.test(url.pathname)).toBe(true)
    owner = memberTestSchemaClient()
    await owner.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`
      const [row] = await tx.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      `
      expect(row?.count).toBeGreaterThanOrEqual(144)
    })
    expect(
      await app.$queryRaw`SELECT current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    ).toEqual([{ role: 'stuvin_app', rolsuper: false, rolbypassrls: false }])
    allowed = true
  }, 60000)

  afterAll(async () => {
    await drain()
    try {
      if (allowed && organizations.length > 0) {
        const whereOrg = { organizationId: { in: organizations } }
        await owner.$transaction(
          async tx => {
            await tx.$executeRaw`SET LOCAL session_replication_role = replica`
            await tx.outboxEvent.deleteMany({ where: whereOrg })
            await tx.auditLogBusiness.deleteMany({ where: whereOrg })
            await tx.tuitionRefundReturnCompensation.deleteMany({ where: whereOrg })
            await tx.tuitionRefundReturnResolution.deleteMany({ where: whereOrg })
            await tx.tuitionLedgerEntry.deleteMany({ where: whereOrg })
            await tx.paymentAllocation.deleteMany({ where: whereOrg })
            await tx.refundReturn.deleteMany({ where: whereOrg })
            await tx.refund.deleteMany({ where: whereOrg })
            await tx.payment.deleteMany({ where: whereOrg })
            await tx.paymentPlanInstallment.deleteMany({ where: whereOrg })
            await tx.paymentPlan.deleteMany({ where: whereOrg })
            await tx.invoice.deleteMany({ where: whereOrg })
            await tx.enrollment.deleteMany({ where: whereOrg })
            await tx.classSchedule.deleteMany({ where: whereOrg })
            await tx.customerProfile.deleteMany({ where: whereOrg })
            await tx.membership.deleteMany({ where: whereOrg })
            await tx.session.deleteMany({ where: { id: { in: sessionIds } } })
            await tx.user.deleteMany({ where: { id: { in: userIds } } })
            await tx.organization.deleteMany({ where: { id: { in: organizations } } })
          },
          { maxWait: 10000, timeout: 30000 },
        )
      }
    } finally {
      await Promise.all([owner?.$disconnect(), admin.$disconnect(), app.$disconnect()])
    }
  }, 60000)

  async function createTuitionFixture(options?: {
    refundAmount?: string
    stripe?: boolean
  }) {
    if (!allowed) throw new Error('Owned clone preflight required')
    const key = `${prefix}_${++sequence}`
    const orgId = `${key}_org`
    const userId = `${key}_usr`
    const sessionId = `${key}_ses`
    organizations.push(orgId)
    userIds.push(userId)
    sessionIds.push(sessionId)

    const refundAmount = options?.refundAmount ?? '40.0000'
    const isStripe = options?.stripe ?? false
    const provider = isStripe ? ('STRIPE' as const) : ('MANUAL' as const)
    const stripeAccountId = `acct_${key.replaceAll('_', '')}`
    const providerPaymentIntentId = `pi_${key}`
    const now = new Date()
    const due1 = new Date(now.getTime() + 7 * 86_400_000)
    const due2 = new Date(now.getTime() + 30 * 86_400_000)

    return owner.$transaction(
      async tx => {
        await tx.organization.create({
        data: {
          id: orgId,
          slug: orgId,
          name: 'STUVIN Tuition B3 Studio',
          currency: 'USD',
          timezone: 'Asia/Ho_Chi_Minh',
        },
      })
      await tx.user.create({
        data: {
          id: userId,
          email: `${key}@stuvin.test`,
          name: 'STUVIN Finance Operator',
          emailVerified: true,
        },
      })
      await tx.session.create({
        data: {
          id: sessionId,
          userId,
          token: `tok_${key}_${randomUUID()}`,
          expiresAt: new Date(now.getTime() + 3_600_000),
        },
      })
      await tx.membership.create({
        data: {
          id: `${key}_mem`,
          organizationId: orgId,
          userId,
          role: 'ADMIN',
        },
      })
      const customerProfile = await tx.customerProfile.create({
        data: {
          id: `${key}_cp`,
          organizationId: orgId,
          fullName: 'STUVIN Student One',
          phone: '+84901234567',
          email: `student_${key}@stuvin.test`,
          status: 'ACTIVE',
        },
      })
      const classSchedule = await tx.classSchedule.create({
        data: {
          id: `${key}_cls`,
          organizationId: orgId,
          name: 'STUVIN Reformer Intensive',
          startAt: due1,
          endAt: new Date(due1.getTime() + 3_600_000),
          maxCapacity: 10,
          status: 'SCHEDULED',
        },
      })
      const enrollment = await tx.enrollment.create({
        data: {
          id: `${key}_enr`,
          organizationId: orgId,
          classScheduleId: classSchedule.id,
          customerProfileId: customerProfile.id,
          status: 'ACTIVE',
          pricingSourceType: 'CLASS_SCHEDULE',
          pricingSourceId: classSchedule.id,
          enrollmentFeeAmountSnapshot: '100.0000',
          enrollmentFeeCurrencySnapshot: 'USD',
        },
      })
      const invoice = await tx.invoice.create({
        data: {
          id: `${key}_inv`,
          organizationId: orgId,
          customerProfileId: customerProfile.id,
          sourceType: 'ENROLLMENT',
          sourceId: enrollment.id,
          sourceKey: `enrollment:${enrollment.id}`,
          pricingSourceType: 'CLASS_SCHEDULE',
          pricingSourceId: classSchedule.id,
          paymentCode: `STV${sequence}B3`,
          description: 'STUVIN Reformer Intensive Tuition',
          amount: '100.0000',
          currency: 'USD',
          status: 'PAID',
          paidAt: now,
          dueAt: due2,
        },
      })
      const plan = await tx.paymentPlan.create({
        data: {
          id: `${key}_plan`,
          organizationId: orgId,
          invoiceId: invoice.id,
          customerProfileId: customerProfile.id,
          totalAmount: '100.0000',
          depositAmount: '0.0000',
          discountAmount: '0.0000',
          planFeeAmount: '0.0000',
          frequency: 'MONTHLY',
          status: 'COMPLETED',
        },
      })
      const inst1 = await tx.paymentPlanInstallment.create({
        data: {
          id: `${key}_inst1`,
          organizationId: orgId,
          planId: plan.id,
          installmentNumber: 1,
          title: 'Đợt 1 STUVIN',
          amount: '50.0000',
          remainingAmount: '0.0000',
          dueAt: due1,
          paidAt: now,
          status: 'PAID',
        },
      })
      const inst2 = await tx.paymentPlanInstallment.create({
        data: {
          id: `${key}_inst2`,
          organizationId: orgId,
          planId: plan.id,
          installmentNumber: 2,
          title: 'Đợt 2 STUVIN',
          amount: '50.0000',
          remainingAmount: '0.0000',
          dueAt: due2,
          paidAt: now,
          status: 'PAID',
        },
      })
      const payment = await tx.payment.create({
        data: {
          id: `${key}_pay`,
          organizationId: orgId,
          invoiceId: invoice.id,
          provider,
          amount: '100.0000',
          status: 'COMPLETED',
          externalTransactionId: `ext_${key}`,
          receivedAt: new Date(now.getTime() - 5000),
          metadata: isStripe
            ? { declaredFixture: true, stripeAccountId, providerPaymentIntentId, currency: 'USD' }
            : { declaredFixture: true, currency: 'USD' },
        },
      })
      const alloc1 = await tx.paymentAllocation.create({
        data: {
          id: `${key}_alloc1`,
          organizationId: orgId,
          invoiceId: invoice.id,
          paymentId: payment.id,
          installmentId: inst1.id,
          amount: '50.0000',
          idempotencyKey: `${key}_alloc1`,
        },
      })
      const alloc2 = await tx.paymentAllocation.create({
        data: {
          id: `${key}_alloc2`,
          organizationId: orgId,
          invoiceId: invoice.id,
          paymentId: payment.id,
          installmentId: inst2.id,
          amount: '50.0000',
          idempotencyKey: `${key}_alloc2`,
        },
      })
      const credit1 = await tx.tuitionLedgerEntry.create({
        data: {
          id: `${key}_cred1`,
          organizationId: orgId,
          customerProfileId: customerProfile.id,
          invoiceId: invoice.id,
          installmentId: inst1.id,
          paymentId: payment.id,
          type: 'CREDIT_PAYMENT',
          amount: '-50.0000',
          balanceAfter: '0.0000',
          sourceType: 'PAYMENT_ALLOCATION',
          sourceId: payment.id,
          idempotencyKey: `ledger_${alloc1.idempotencyKey}`,
          metadata: { declaredFixture: true, allocationId: alloc1.id },
        },
      })
      const credit2 = await tx.tuitionLedgerEntry.create({
        data: {
          id: `${key}_cred2`,
          organizationId: orgId,
          customerProfileId: customerProfile.id,
          invoiceId: invoice.id,
          installmentId: inst2.id,
          paymentId: payment.id,
          type: 'CREDIT_PAYMENT',
          amount: '-50.0000',
          balanceAfter: '0.0000',
          sourceType: 'PAYMENT_ALLOCATION',
          sourceId: payment.id,
          idempotencyKey: `ledger_${alloc2.idempotencyKey}`,
          metadata: { declaredFixture: true, allocationId: alloc2.id },
        },
      })
      const refund = await tx.refund.create({
        data: {
          id: `${key}_ref`,
          organizationId: orgId,
          paymentId: payment.id,
          provider,
          amount: refundAmount,
          currency: 'USD',
          status: 'SUCCEEDED',
          idempotencyKey: `${key}_ref`,
          reason: 'STUVIN tuition refund fixture',
          providerRefundId: isStripe ? `re_${key}` : null,
          metadata: isStripe ? { declaredFixture: true, stripeAccountId } : { declaredFixture: true },
        },
      })

      const authority: TuitionObligationScope = {
        organizationId: orgId,
        actorId: userId,
        sessionId,
      }
      return {
        key,
        orgId,
        authority,
        enrollment,
        invoice,
        plan,
        inst1,
        inst2,
        payment,
        credit1,
        credit2,
        refund,
      }
    }, { maxWait: 10000, timeout: 20000 })
  }

  const service = new TuitionRefundObligationService(app)
  const roster = new TuitionRosterService(app)

  it('KEEP disposition reopens installment balance and transitions roster from REVIEW_REQUIRED to PARTIALLY_PAID collectible state', async () => {
    const f = await createTuitionFixture({ refundAmount: '40.0000' })

    // Before B3 disposition: optionsForInvoice lists the undisposed 40.0000 refund
    const beforeOptions = await service.optionsForInvoice(f.authority, f.invoice.id)
    expect(beforeOptions).toEqual({
      scope: f.authority,
      invoiceId: f.invoice.id,
      currency: 'USD',
      refunds: [
        {
          id: f.refund.id,
          paymentId: f.payment.id,
          amount: '40.0000',
          remainingToReverse: '40.0000',
          currency: 'USD',
          reason: 'STUVIN tuition refund fixture',
        },
      ],
    })

    // Before B3 disposition: cash refunded is 40, but installment remaining is 0 -> REVIEW_REQUIRED
    const beforeRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(beforeRoster.data).toHaveLength(1)
    expect(beforeRoster.data[0]?.status).toBe('REVIEW_REQUIRED')
    expect(beforeRoster.data[0]?.reviewReasons).toContain('PAYMENT_PLAN_CASH_ALLOCATION_CONFLICT')

    const commandKey = randomUUID()
    const res = await service.applyDisposition(f.authority, {
      schemaVersion: 1,
      commandKey,
      confirmed: true,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'KEEP',
      allocations: null,
      reason: 'Giữ nguyên nghĩa vụ học phí và mở lại số dư cần thu tại STUVIN',
    })

    expect(res.state).toBe('RECORDED')
    expect(res.replayed).toBe(false)
    expect(res.receipt).toMatchObject({
      organizationId: f.orgId,
      invoiceId: f.invoice.id,
      paymentPlanId: f.plan.id,
      refundId: f.refund.id,
      disposition: 'KEEP',
      reversedAmount: '40.0000',
      creditNoteReductionAmount: '0.0000',
      expectedBilledAmountAfter: '100.0000',
      netCollectedAmountAfter: '60.0000',
      outstandingAmountAfter: '40.0000',
      invoiceStatusAfter: 'PENDING',
      planStatusAfter: 'ACTIVE',
      enrollmentStatusAfter: null,
    })
    // Reverse-waterfall reverses highest installment (#2) first
    expect(res.receipt.reversals).toEqual([
      expect.objectContaining({
        creditEntryId: f.credit2.id,
        installmentId: f.inst2.id,
        amount: '40.0000',
        installmentAmountAfter: '50.0000',
        installmentRemainingAfter: '40.0000',
      }),
    ])

    // After B3 disposition: optionsForInvoice returns empty refunds list (0 remainingToReverse)
    const afterOptions = await service.optionsForInvoice(f.authority, f.invoice.id)
    expect(afterOptions.refunds).toEqual([])

    // Verify TuitionRosterService now projects PARTIALLY_PAID with zero reviewReasons and canCollect = true
    const afterRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(afterRoster.kpis.reviewCount).toBe(0)
    expect(afterRoster.data[0]).toMatchObject({
      enrollmentId: f.enrollment.id,
      status: 'PARTIALLY_PAID',
      reviewReasons: [],
      billedAmount: '100.0000',
      collectedAmount: '100.0000',
      refundedAmount: '40.0000',
      outstandingAmount: '40.0000',
      canCollect: true,
    })
  }, 60000)

  it('REDUCE disposition applies credit-note reduction to installment amount & plan discountAmount and reconciles roster as PAID', async () => {
    const f = await createTuitionFixture({ refundAmount: '30.0000' })

    const commandKey = randomUUID()
    const res = await service.applyDisposition(f.authority, {
      schemaVersion: 1,
      commandKey,
      confirmed: true,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'REDUCE',
      allocations: [{ creditEntryId: f.credit1.id, amount: '30.0000' }],
      reason: 'Giảm trừ nghĩa vụ học phí tương ứng khoản hoàn tại STUVIN',
    })

    expect(res.replayed).toBe(false)
    expect(res.receipt).toMatchObject({
      disposition: 'REDUCE',
      reversedAmount: '30.0000',
      creditNoteReductionAmount: '30.0000',
      expectedBilledAmountAfter: '70.0000',
      netCollectedAmountAfter: '70.0000',
      outstandingAmountAfter: '0.0000',
      invoiceStatusAfter: 'PAID',
      planStatusAfter: 'COMPLETED',
    })
    expect(res.receipt.reversals).toEqual([
      expect.objectContaining({
        creditEntryId: f.credit1.id,
        installmentId: f.inst1.id,
        amount: '30.0000',
        installmentAmountAfter: '20.0000',
        installmentRemainingAfter: '0.0000',
      }),
    ])

    const afterRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(afterRoster.kpis.reviewCount).toBe(0)
    expect(afterRoster.data[0]).toMatchObject({
      enrollmentId: f.enrollment.id,
      status: 'PAID',
      reviewReasons: [],
      billedAmount: '70.0000',
      collectedAmount: '100.0000',
      refundedAmount: '30.0000',
      outstandingAmount: '0.0000',
      canCollect: false,
    })
  }, 60000)

  it('REDUCE disposition on 100% full refund transitions invoice to REFUNDED with 0.0000 billedAmount and zero reviewReasons', async () => {
    const f = await createTuitionFixture({ refundAmount: '100.0000' })

    const res = await service.applyDisposition(f.authority, {
      schemaVersion: 1,
      commandKey: randomUUID(),
      confirmed: true,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'REDUCE',
      allocations: null,
      reason: 'Hoàn toàn bộ và giảm trừ 100% nghĩa vụ học phí tại STUVIN',
    })

    expect(res.receipt).toMatchObject({
      disposition: 'REDUCE',
      reversedAmount: '100.0000',
      creditNoteReductionAmount: '100.0000',
      expectedBilledAmountAfter: '0.0000',
      netCollectedAmountAfter: '0.0000',
      outstandingAmountAfter: '0.0000',
      invoiceStatusAfter: 'REFUNDED',
      planStatusAfter: 'COMPLETED',
    })

    const afterRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(afterRoster.kpis.reviewCount).toBe(0)
    expect(afterRoster.data[0]).toMatchObject({
      enrollmentId: f.enrollment.id,
      status: 'REFUNDED',
      reviewReasons: [],
      billedAmount: '0.0000',
      collectedAmount: '100.0000',
      refundedAmount: '100.0000',
      outstandingAmount: null,
      canCollect: false,
    })
  }, 60000)

  it('CANCEL disposition transitions invoice to REFUNDED, cancels enrollment by studio, and reconciles roster as REFUNDED', async () => {
    const f = await createTuitionFixture({ refundAmount: '50.0000' })

    const res = await service.applyDisposition(f.authority, {
      schemaVersion: 1,
      commandKey: randomUUID(),
      confirmed: true,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'CANCEL',
      allocations: null,
      reason: 'Hủy ghi danh và kết thúc nghĩa vụ học phí sau hoàn tiền tại STUVIN',
    })

    expect(res.receipt).toMatchObject({
      disposition: 'CANCEL',
      reversedAmount: '50.0000',
      creditNoteReductionAmount: '0.0000',
      expectedBilledAmountAfter: '100.0000',
      netCollectedAmountAfter: '50.0000',
      outstandingAmountAfter: null,
      invoiceStatusAfter: 'REFUNDED',
      planStatusAfter: 'COMPLETED',
      enrollmentStatusAfter: 'CANCELLED_BY_STUDIO',
    })

    const afterRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(afterRoster.kpis.reviewCount).toBe(0)
    expect(afterRoster.data[0]).toMatchObject({
      enrollmentId: f.enrollment.id,
      enrollmentStatus: 'CANCELLED_BY_STUDIO',
      status: 'REFUNDED',
      reviewReasons: [],
      billedAmount: '100.0000',
      collectedAmount: '100.0000',
      refundedAmount: '50.0000',
      outstandingAmount: null,
      canCollect: false,
    })
  }, 60000)

  it('enforces idempotent replay, durable recovery, command conflicts, credit caps, and scope boundaries', async () => {
    const f = await createTuitionFixture({ refundAmount: '40.0000' })
    const commandKey = randomUUID()

    // Over-cap slice (> 50.0000 or sum != 40.0000) is rejected without writing
    await expect(
      service.applyDisposition(f.authority, {
        schemaVersion: 1,
        commandKey: randomUUID(),
        confirmed: true,
        expectedScope: f.authority,
        refundId: f.refund.id,
        disposition: 'KEEP',
        allocations: [{ creditEntryId: f.credit1.id, amount: '55.0000' }],
        reason: 'Vượt hạn mức phân bổ tại STUVIN',
      }),
    ).rejects.toMatchObject({
      code: 'TUITION_OBLIGATION_CREDIT_CAP_EXCEEDED',
      status: 409,
    })

    // Scope mismatch rejected with 409
    await expect(
      service.applyDisposition(f.authority, {
        schemaVersion: 1,
        commandKey: randomUUID(),
        confirmed: true,
        expectedScope: { ...f.authority, sessionId: 'ses_stale' },
        refundId: f.refund.id,
        disposition: 'KEEP',
        allocations: null,
        reason: 'Phiên làm việc cũ tại STUVIN',
      }),
    ).rejects.toMatchObject({
      code: 'TUITION_OBLIGATION_CONTEXT_CHANGED',
      status: 409,
    })

    // Commit valid KEEP disposition
    const payload = {
      schemaVersion: 1 as const,
      commandKey,
      confirmed: true as const,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'KEEP' as const,
      allocations: null,
      reason: 'Mở lại nghĩa vụ học phí tại STUVIN',
    }
    const first = await service.applyDisposition(f.authority, payload)
    expect(first.replayed).toBe(false)

    // Exact replay returns identical receipt with replayed: true
    const replay = await service.applyDisposition(f.authority, payload)
    expect(replay.replayed).toBe(true)
    expect(replay.receipt).toEqual(first.receipt)

    // Durable command recovery returns RECORDED
    const recovered = await service.recover(f.authority, commandKey)
    expect(recovered).toEqual({
      state: 'RECORDED',
      receipt: first.receipt,
      replayed: true,
    })
    expect(await service.recover(f.authority, randomUUID())).toEqual({
      state: 'NOT_FOUND',
    })

    // Conflicting payload on same commandKey rejected with 409
    await expect(
      service.applyDisposition(f.authority, {
        ...payload,
        disposition: 'REDUCE',
      }),
    ).rejects.toMatchObject({
      code: 'TUITION_OBLIGATION_COMMAND_CONFLICT',
      status: 409,
    })

    // New commandKey on already-disposed refund rejected with 409
    await expect(
      service.applyDisposition(f.authority, {
        ...payload,
        commandKey: randomUUID(),
      }),
    ).rejects.toMatchObject({
      code: 'TUITION_OBLIGATION_REFUND_ALREADY_DISPOSED',
      status: 409,
    })
  }, 60000)

  it('cooperates cleanly with Migration 144 processTuitionRefundReturnCompensation when a Stripe refund is later returned', async () => {
    const f = await createTuitionFixture({ refundAmount: '40.0000', stripe: true })
    const metadata = f.payment.metadata as { stripeAccountId: string; providerPaymentIntentId: string }

    // 1. Apply KEEP disposition for the 40.0000 refund (reopens installment #2 remainingAmount to 40.0000, invoice PENDING)
    const disposed = await service.applyDisposition(f.authority, {
      schemaVersion: 1,
      commandKey: randomUUID(),
      confirmed: true,
      expectedScope: f.authority,
      refundId: f.refund.id,
      disposition: 'KEEP',
      allocations: null,
      reason: 'Mở lại nghĩa vụ học phí trước khi ngân hàng hoàn trả giao dịch hoàn tiền tại STUVIN',
    })
    expect(disposed.receipt.invoiceStatusAfter).toBe('PENDING')

    // 2. Stripe later reports a RefundReturn for that 40.0000 refund (triggers Migration 144 PENDING resolution)
    const token = randomUUID().replaceAll('-', '')
    const originalBalance = `txn_orig_${token}`
    const returnedBalance = `txn_ret_${token}`
    const refundReturn = await owner.refundReturn.create({
      data: {
        organizationId: f.orgId,
        refundId: f.refund.id,
        amount: new Prisma.Decimal('40.0000'),
        currency: 'USD',
        provider: 'STRIPE',
        providerAccountId: metadata.stripeAccountId,
        livemode: false,
        providerRefundId: f.refund.providerRefundId!,
        providerEventId: `evt_${token}`,
        providerOriginalBalanceTransactionId: originalBalance,
        providerBalanceTransactionId: returnedBalance,
        balanceAmount: '4000',
        balanceCurrency: 'USD',
        providerCreatedAt: new Date(),
        proofHash: 'b'.repeat(64),
        evidence: {
          kind: 'STRIPE_REFUND_RETURN_V1',
          paymentIntentId: metadata.providerPaymentIntentId,
          refundStatus: 'failed',
          returnBalanceTransactionId: returnedBalance,
          originalBalanceTransactionId: originalBalance,
        },
      },
    })

    // While resolution is PENDING, TuitionRosterService flags TUITION_REFUND_RETURN_UNRESOLVED
    const pendingRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(pendingRoster.data[0]?.status).toBe('REVIEW_REQUIRED')
    expect(pendingRoster.data[0]?.reviewReasons).toContain('TUITION_REFUND_RETURN_UNRESOLVED')

    // 3. Run Migration 144 compensation worker under stuvin_app
    const compResult = await processTuitionRefundReturnCompensation(
      {
        organizationId: f.orgId,
        refundReturnId: refundReturn.id,
      },
      app,
    )
    expect(compResult.status).toBe('COMPENSATED')
    expect(compResult.replayed).toBe(false)

    // Restore invoice & plan status to PAID / COMPLETED after the returned refund cash is restored
    await owner.invoice.update({
      where: { id: f.invoice.id },
      data: { status: 'PAID', paidAt: new Date() },
    })
    await owner.paymentPlan.update({
      where: { id: f.plan.id },
      data: { status: 'COMPLETED', version: { increment: 1 } },
    })

    const compensatedRoster = await roster.list(f.orgId, { search: '', page: 1, pageSize: 10 })
    expect(compensatedRoster.kpis.reviewCount).toBe(0)
    expect(compensatedRoster.data[0]).toMatchObject({
      enrollmentId: f.enrollment.id,
      status: 'PAID',
      reviewReasons: [],
      billedAmount: '100.0000',
      collectedAmount: '100.0000',
      refundedAmount: '0.0000',
      outstandingAmount: '0.0000',
      canCollect: false,
    })
  }, 60000)
})
