import { randomUUID } from 'node:crypto'
import { Prisma, prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import { getCurrencyDecimals } from './money.ts'
import { TuitionLedgerRepository } from './tuition-ledger.repository.ts'
import { readTuitionRefundReturnProof } from './tuition-refund-return-compensation.ts'
import {
  TuitionRefundObligationError,
  assertTuitionObligationScope,
  parseTuitionObligationCommandKey,
  parseTuitionObligationId,
  parseTuitionRefundObligationCommand,
  tuitionRefundObligationIntentHash,
  type TuitionObligationScope,
  type TuitionRefundObligationReceipt,
  type TuitionRefundObligationReversalItem,
} from './tuition-refund-obligation.contract.ts'

type Tx = Prisma.TransactionClient
export type TuitionObligationAuthorize = (tx: Tx) => Promise<void>

const conflict = (code: string, message = 'Cần đối soát nghĩa vụ học phí và hoàn tiền tại STUVIN.'): never => {
  throw new TuitionRefundObligationError(code, 409, message)
}

/**
 * B3/B4/D6 Canonical Tuition Obligation Disposition Service.
 * Executes atomic DEBIT_REFUND allocation reversal (validated by Migration 143/144 SQL guards)
 * and applies explicit KEEP, REDUCE (credit-note reduction), or CANCEL obligation disposition
 * while preserving exact installment, payment plan, and roster projection invariants.
 */
export class TuitionRefundObligationService {
  constructor(
    private readonly db: PrismaClient = prisma,
    private readonly authorize?: TuitionObligationAuthorize,
  ) {}

  private async verifyActorContext(tx: Tx, authority: TuitionObligationScope): Promise<void> {
    const [role] = await tx.$queryRaw<Array<{ role: string; safe: boolean; orgId: string | null }>>`
      SELECT current_user AS role, NOT rolsuper AND NOT rolbypassrls AS safe,
        NULLIF(current_setting('app.current_organization_id', true), '') AS "orgId"
      FROM pg_roles WHERE rolname = current_user
    `
    if (role?.role !== 'stuvin_app' || !role.safe || role.orgId !== authority.organizationId) {
      throw new TuitionRefundObligationError('TUITION_OBLIGATION_TENANT_ROLE_REQUIRED', 403)
    }
    const [org] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM public.organizations WHERE id = ${authority.organizationId} AND "deletedAt" IS NULL FOR SHARE
    `
    if (!org) throw new TuitionRefundObligationError('TUITION_OBLIGATION_ORGANIZATION_UNAVAILABLE', 403)
    const [user] = await tx.$queryRaw<Array<{ id: string; disabledAt: Date | null }>>`
      SELECT id, "disabledAt" FROM public.users WHERE id = ${authority.actorId} FOR SHARE
    `
    if (!user || user.disabledAt !== null) {
      throw new TuitionRefundObligationError('TUITION_OBLIGATION_ACTOR_UNAVAILABLE', 403)
    }
    const [session] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM public.sessions
      WHERE id = ${authority.sessionId} AND "userId" = ${authority.actorId} AND "expiresAt" > clock_timestamp()
      FOR SHARE
    `
    if (!session) {
      throw new TuitionRefundObligationError('TUITION_OBLIGATION_SESSION_EXPIRED', 401)
    }
    const [membership] = await tx.$queryRaw<Array<{ id: string; role: string }>>`
      SELECT id, role::text AS role FROM public.memberships
      WHERE "organizationId" = ${authority.organizationId}
        AND "userId" = ${authority.actorId}
        AND "deletedAt" IS NULL
      FOR SHARE
    `
    if (!membership || !['ADMIN', 'OPERATOR'].includes(membership.role)) {
      throw new TuitionRefundObligationError('TUITION_OBLIGATION_PERMISSION_REQUIRED', 403)
    }
    if (this.authorize) await this.authorize(tx)
  }

  async applyDisposition(
    authority: TuitionObligationScope,
    rawCommand: unknown,
  ): Promise<{ state: 'RECORDED'; receipt: TuitionRefundObligationReceipt; replayed: boolean }> {
    parseTuitionObligationId(authority.organizationId)
    parseTuitionObligationId(authority.actorId)
    parseTuitionObligationId(authority.sessionId)
    const command = parseTuitionRefundObligationCommand(rawCommand)
    assertTuitionObligationScope(authority, command.expectedScope)

    const orgId = authority.organizationId
    const intentHash = tuitionRefundObligationIntentHash(orgId, authority.actorId, command)
    const outboxKey = `tuition-refund-obligation:${orgId}:${command.commandKey}`

    return withTenantContext(
      orgId,
      async tx => {
        await this.verifyActorContext(tx, authority)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${outboxKey}, 0))`

        const existingOutbox = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: outboxKey },
        })
        if (existingOutbox) {
          const payload = existingOutbox.payload as {
            intentHash?: string
            actorId?: string
            receipt?: TuitionRefundObligationReceipt
          } | null
          if (
            existingOutbox.organizationId !== orgId ||
            !payload ||
            payload.actorId !== authority.actorId ||
            payload.intentHash !== intentHash ||
            !payload.receipt
          ) {
            return conflict('TUITION_OBLIGATION_COMMAND_CONFLICT', 'Mã lệnh đã được dùng cho yêu cầu khác.')
          }
          await this.verifyActorContext(tx, authority)
          return { state: 'RECORDED' as const, receipt: payload.receipt, replayed: true }
        }

        // Resolve refund -> payment -> invoice pointer first, then lock in canonical order:
        // invoice -> payments -> refunds -> plan -> installments -> allocations -> ledger entries
        const pointer = await tx.refund.findFirst({
          where: { id: command.refundId, organizationId: orgId },
          select: { id: true, paymentId: true, payment: { select: { invoiceId: true } } },
        })
        if (!pointer || !pointer.payment.invoiceId) {
          throw new TuitionRefundObligationError('TUITION_OBLIGATION_REFUND_NOT_FOUND', 404)
        }
        const invoiceId = pointer.payment.invoiceId
        const paymentId = pointer.paymentId

        await tx.$queryRaw`SELECT id FROM public.invoices WHERE id = ${invoiceId} AND "organizationId" = ${orgId} FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM public.payments WHERE "invoiceId" = ${invoiceId} AND "organizationId" = ${orgId} ORDER BY id FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM public.refunds WHERE "paymentId" = ${paymentId} AND "organizationId" = ${orgId} ORDER BY id FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM public.payment_plans WHERE "invoiceId" = ${invoiceId} AND "organizationId" = ${orgId} ORDER BY id FOR UPDATE`

        const plan = await tx.paymentPlan.findFirst({
          where: { organizationId: orgId, invoiceId, deletedAt: null },
        })
        if (!plan) {
          return conflict('TUITION_OBLIGATION_PLAN_REQUIRED')
        }
        await tx.$queryRaw`SELECT id FROM public.payment_plan_installments WHERE "planId" = ${plan.id} AND "organizationId" = ${orgId} ORDER BY id FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM public.payment_allocations WHERE "paymentId" = ${paymentId} AND "organizationId" = ${orgId} ORDER BY id FOR SHARE`
        await tx.$queryRaw`SELECT id FROM public.tuition_ledger_entries WHERE "organizationId" = ${orgId} AND "invoiceId" = ${invoiceId} ORDER BY id FOR UPDATE`

        const [invoice, payment, refund, installments, allocations, ledgerEntries, returnProof] = await Promise.all([
          tx.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId: orgId } }),
          tx.payment.findFirstOrThrow({ where: { id: paymentId, organizationId: orgId } }),
          tx.refund.findFirstOrThrow({
            where: { id: command.refundId, organizationId: orgId },
            include: { returns: { where: { organizationId: orgId } } },
          }),
          tx.paymentPlanInstallment.findMany({
            where: { organizationId: orgId, planId: plan.id },
            orderBy: [{ installmentNumber: 'asc' }, { id: 'asc' }],
          }),
          tx.paymentAllocation.findMany({
            where: { organizationId: orgId, invoiceId },
            orderBy: { id: 'asc' },
          }),
          tx.tuitionLedgerEntry.findMany({
            where: { organizationId: orgId, invoiceId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          }),
          readTuitionRefundReturnProof(tx, orgId, [invoiceId]),
        ])

        if (
          refund.paymentId !== payment.id ||
          payment.invoiceId !== invoice.id ||
          refund.status !== 'SUCCEEDED' ||
          !refund.recognizedAt ||
          !refund.recognitionSource ||
          !['RECORDED_TRANSACTION', 'VERIFIED_LEGACY_AUDIT'].includes(refund.recognitionSource) ||
          refund.currency !== invoice.currency ||
          refund.amount.lte(0) ||
          refund.amount.decimalPlaces() > getCurrencyDecimals(invoice.currency)
        ) {
          return conflict('TUITION_OBLIGATION_REFUND_PROOF_INVALID')
        }

        if (returnProof.resolutions.some(r => r.status !== 'COMPENSATED')) {
          return conflict('TUITION_OBLIGATION_RETURN_RESOLUTION_REQUIRED')
        }

        const compensatedByDebitId = new Map<string, Prisma.Decimal>()
        for (const comp of returnProof.compensations) {
          if (!comp.valid) return conflict('TUITION_OBLIGATION_RETURN_COMPENSATION_INVALID')
          compensatedByDebitId.set(
            comp.reversalEntryId,
            (compensatedByDebitId.get(comp.reversalEntryId) ?? new Prisma.Decimal(0)).add(comp.amount),
          )
        }

        const returnedOnRefund = refund.returns.reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0))
        const netRefundTarget = refund.amount.minus(returnedOnRefund)
        if (netRefundTarget.lte(0)) {
          return conflict('TUITION_OBLIGATION_REFUND_FULLY_RETURNED')
        }

        const existingRefundDebits = ledgerEntries.filter(
          e => e.type === 'DEBIT_REFUND' && e.sourceType === 'REFUND' && e.sourceId === refund.id,
        )
        const alreadyReversedForRefund = existingRefundDebits.reduce(
          (sum, e) => sum.add(e.amount.minus(compensatedByDebitId.get(e.id) ?? new Prisma.Decimal(0))),
          new Prisma.Decimal(0),
        )
        const remainingToReverse = netRefundTarget.minus(alreadyReversedForRefund)
        if (remainingToReverse.lte(0)) {
          return conflict('TUITION_OBLIGATION_REFUND_ALREADY_DISPOSED')
        }

        // Candidate CREDIT_PAYMENT entries for this payment on this invoice
        const creditEntries = ledgerEntries.filter(
          e =>
            e.type === 'CREDIT_PAYMENT' &&
            e.sourceType === 'PAYMENT_ALLOCATION' &&
            e.paymentId === payment.id &&
            e.invoiceId === invoice.id &&
            e.installmentId !== null &&
            e.amount.lt(0),
        )
        if (!creditEntries.length) {
          return conflict('TUITION_OBLIGATION_CREDIT_ENTRIES_MISSING')
        }

        const reversibleByCreditId = new Map<string, Prisma.Decimal>()
        for (const credit of creditEntries) {
          const priorDebits = ledgerEntries.filter(d => d.reversalOfId === credit.id)
          const netReversed = priorDebits.reduce(
            (sum, d) => sum.add(d.amount.minus(compensatedByDebitId.get(d.id) ?? new Prisma.Decimal(0))),
            new Prisma.Decimal(0),
          )
          const budget = credit.amount.abs().minus(netReversed)
          if (budget.lt(0)) return conflict('TUITION_OBLIGATION_CREDIT_CAP_CORRUPTED')
          reversibleByCreditId.set(credit.id, budget)
        }

        const installmentById = new Map(installments.map(i => [i.id, i]))
        const plannedSlices: Array<{ credit: (typeof creditEntries)[number]; amount: Prisma.Decimal }> = []

        if (command.allocations) {
          let sumSlices = new Prisma.Decimal(0)
          for (const slice of command.allocations) {
            const credit = creditEntries.find(c => c.id === slice.creditEntryId)
            if (!credit) return conflict('TUITION_OBLIGATION_CREDIT_ENTRY_NOT_FOUND')
            const amt = new Prisma.Decimal(slice.amount)
            if (amt.decimalPlaces() > getCurrencyDecimals(invoice.currency)) {
              throw new TuitionRefundObligationError('TUITION_OBLIGATION_CURRENCY_PRECISION_INVALID', 400)
            }
            const budget = reversibleByCreditId.get(credit.id) ?? new Prisma.Decimal(0)
            if (amt.gt(budget)) return conflict('TUITION_OBLIGATION_CREDIT_CAP_EXCEEDED')
            sumSlices = sumSlices.add(amt)
            plannedSlices.push({ credit, amount: amt })
          }
          if (!sumSlices.eq(remainingToReverse)) {
            return conflict('TUITION_OBLIGATION_SLICE_SUM_MISMATCH')
          }
        } else {
          // Automatic reverse-waterfall: reverse highest installmentNumber first
          const sortedCredits = [...creditEntries].sort((a, b) => {
            const instA = installmentById.get(a.installmentId!)
            const instB = installmentById.get(b.installmentId!)
            const numDiff = (instB?.installmentNumber ?? 0) - (instA?.installmentNumber ?? 0)
            if (numDiff !== 0) return numDiff
            return b.id.localeCompare(a.id)
          })
          let needed = remainingToReverse
          for (const credit of sortedCredits) {
            if (needed.lte(0)) break
            const budget = reversibleByCreditId.get(credit.id) ?? new Prisma.Decimal(0)
            if (budget.lte(0)) continue
            const take = Prisma.Decimal.min(needed, budget)
            plannedSlices.push({ credit, amount: take })
            needed = needed.minus(take)
          }
          if (!needed.eq(0)) {
            return conflict('TUITION_OBLIGATION_INSUFFICIENT_ALLOCATED_CREDIT')
          }
        }

        const ledgerRepo = new TuitionLedgerRepository(
          tx as unknown as ConstructorParameters<typeof TuitionLedgerRepository>[0],
        )
        const reversals: TuitionRefundObligationReversalItem[] = []
        const reversedDeltaByInstallmentId = new Map<string, Prisma.Decimal>()
        for (const slice of plannedSlices) {
          const instId = slice.credit.installmentId!
          reversedDeltaByInstallmentId.set(
            instId,
            (reversedDeltaByInstallmentId.get(instId) ?? new Prisma.Decimal(0)).add(slice.amount),
          )
        }

        // Verify current installment balances before mutation
        for (const inst of installments) {
          const applied = allocations
            .filter(a => a.installmentId === inst.id)
            .reduce((sum, a) => sum.add(a.amount), new Prisma.Decimal(0))
          const priorNetReversed = ledgerEntries
            .filter(e => e.installmentId === inst.id && e.type === 'DEBIT_REFUND')
            .reduce(
              (sum, e) => sum.add(e.amount.minus(compensatedByDebitId.get(e.id) ?? new Prisma.Decimal(0))),
              new Prisma.Decimal(0),
            )
          const canonicalRemaining = inst.amount.add(inst.lateFee).minus(applied).add(priorNetReversed)
          if (!inst.remainingAmount.eq(canonicalRemaining)) {
            return conflict('TUITION_OBLIGATION_INSTALLMENT_PROJECTION_DRIFT')
          }
        }

        // Append DEBIT_REFUND entries (validated by Migration 143/144 trigger stuvin_guard_tuition_reversal_insert)
        const runningDeltaByInst = new Map<string, Prisma.Decimal>()
        for (const slice of plannedSlices) {
          const inst = installmentById.get(slice.credit.installmentId!)!
          const prevDelta = runningDeltaByInst.get(inst.id) ?? new Prisma.Decimal(0)
          const nextDelta = prevDelta.add(slice.amount)
          runningDeltaByInst.set(inst.id, nextDelta)

          const balanceAfter =
            command.disposition === 'REDUCE'
              ? inst.remainingAmount
              : inst.remainingAmount.add(nextDelta)

          const createdDebit = await ledgerRepo.appendEntry({
            organizationId: orgId,
            customerId: slice.credit.customerId,
            customerProfileId: slice.credit.customerProfileId,
            invoiceId: invoice.id,
            installmentId: inst.id,
            paymentId: payment.id,
            type: 'DEBIT_REFUND',
            amount: slice.amount,
            balanceAfter,
            sourceType: 'REFUND',
            sourceId: refund.id,
            idempotencyKey: `tuition-b3-rev:${refund.id}:${slice.credit.id}`,
            reversalOfId: slice.credit.id,
            metadata: {
              protocol: 'TUITION_REFUND_OBLIGATION_B3_V1',
              disposition: command.disposition,
              commandKey: command.commandKey,
              reason: command.reason,
            },
          })

          const newInstAmount =
            command.disposition === 'REDUCE'
              ? inst.amount.minus(reversedDeltaByInstallmentId.get(inst.id) ?? new Prisma.Decimal(0))
              : inst.amount
          const newInstRemaining =
            command.disposition === 'REDUCE'
              ? inst.remainingAmount
              : inst.remainingAmount.add(reversedDeltaByInstallmentId.get(inst.id) ?? new Prisma.Decimal(0))

          reversals.push({
            reversalEntryId: createdDebit.id,
            creditEntryId: slice.credit.id,
            installmentId: inst.id,
            amount: slice.amount.toFixed(4),
            installmentAmountAfter: newInstAmount.toFixed(4),
            installmentRemainingAfter: newInstRemaining.toFixed(4),
          })
        }

        const now = (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`)[0]!.now

        // Update affected installments according to disposition
        for (const inst of installments) {
          const delta = reversedDeltaByInstallmentId.get(inst.id)
          if (!delta || delta.eq(0)) continue
          const applied = allocations
            .filter(a => a.installmentId === inst.id)
            .reduce((sum, a) => sum.add(a.amount), new Prisma.Decimal(0))
          const priorNetReversed = ledgerEntries
            .filter(e => e.installmentId === inst.id && e.type === 'DEBIT_REFUND')
            .reduce(
              (sum, e) => sum.add(e.amount.minus(compensatedByDebitId.get(e.id) ?? new Prisma.Decimal(0))),
              new Prisma.Decimal(0),
            )
          const totalNetReversed = priorNetReversed.add(delta)
          const newAmount = command.disposition === 'REDUCE' ? inst.amount.minus(delta) : inst.amount
          if (newAmount.lt(0)) return conflict('TUITION_OBLIGATION_INSTALLMENT_NEGATIVE')
          const newRemaining = newAmount.add(inst.lateFee).minus(applied).add(totalNetReversed)
          if (newRemaining.lt(0) || newRemaining.gt(newAmount.add(inst.lateFee))) {
            return conflict('TUITION_OBLIGATION_INSTALLMENT_BALANCE_INVALID')
          }
          const netPaidOnInst = applied.minus(totalNetReversed)
          const newStatus = newRemaining.eq(0)
            ? 'PAID'
            : netPaidOnInst.gt(0)
              ? 'PARTIALLY_PAID'
              : inst.status === 'OVERDUE'
                ? 'OVERDUE'
                : inst.dueAt <= now
                  ? 'DUE'
                  : 'PENDING'

          await tx.paymentPlanInstallment.update({
            where: { id: inst.id },
            data: {
              amount: newAmount,
              remainingAmount: newRemaining,
              status: newStatus,
              paidAt: newRemaining.eq(0) ? (inst.paidAt ?? now) : null,
              version: { increment: 1 },
            },
          })
        }

        // Compute invoice cash facts after this refund
        const allPayments = await tx.payment.findMany({
          where: { organizationId: orgId, invoiceId, status: { in: ['COMPLETED', 'REFUNDED'] }, amount: { gt: 0 } },
          include: {
            refunds: {
              where: { organizationId: orgId, status: 'SUCCEEDED' },
              include: { returns: { where: { organizationId: orgId } } },
            },
          },
        })
        const collected = allPayments.reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0))
        const refunded = allPayments.reduce(
          (sum, p) =>
            sum.add(
              p.refunds.reduce(
                (rSum, r) =>
                  rSum.add(r.amount.minus(r.returns.reduce((retSum, ret) => retSum.add(ret.amount), new Prisma.Decimal(0)))),
                new Prisma.Decimal(0),
              ),
            ),
          new Prisma.Decimal(0),
        )
        const netCollected = collected.minus(refunded)

        const newDiscountAmount =
          command.disposition === 'REDUCE' ? plan.discountAmount.add(remainingToReverse) : plan.discountAmount
        const expectedBilled = plan.totalAmount.minus(newDiscountAmount).add(plan.planFeeAmount)
        if (expectedBilled.lt(0)) return conflict('TUITION_OBLIGATION_EXPECTED_NEGATIVE')

        let invoiceStatusAfter: TuitionRefundObligationReceipt['invoiceStatusAfter']
        let planStatusAfter: TuitionRefundObligationReceipt['planStatusAfter']
        let outstandingAfter: string | null
        let enrollmentStatusAfter: string | null = null

        if (command.disposition === 'KEEP') {
          invoiceStatusAfter = 'PENDING'
          planStatusAfter = 'ACTIVE'
          outstandingAfter = expectedBilled.minus(netCollected).toFixed(4)
          await tx.paymentPlan.update({
            where: { id: plan.id },
            data: { status: 'ACTIVE', version: { increment: 1 } },
          })
          await tx.invoice.update({
            where: { id: invoice.id },
            data: { status: 'PENDING', paidAt: null },
          })
        } else if (command.disposition === 'REDUCE') {
          const rem = expectedBilled.minus(netCollected)
          if (rem.lt(0)) return conflict('TUITION_OBLIGATION_REDUCE_OVERPAID')
          if (expectedBilled.eq(0)) {
            invoiceStatusAfter = 'REFUNDED'
            planStatusAfter = 'COMPLETED'
            outstandingAfter = '0.0000'
          } else if (rem.eq(0)) {
            invoiceStatusAfter = 'PAID'
            planStatusAfter = 'COMPLETED'
            outstandingAfter = '0.0000'
          } else {
            invoiceStatusAfter = 'PENDING'
            planStatusAfter = 'ACTIVE'
            outstandingAfter = rem.toFixed(4)
          }
          await tx.paymentPlan.update({
            where: { id: plan.id },
            data: {
              discountAmount: newDiscountAmount,
              status: planStatusAfter,
              version: { increment: 1 },
            },
          })
          await tx.invoice.update({
            where: { id: invoice.id },
            data: {
              status: invoiceStatusAfter,
              paidAt: invoiceStatusAfter === 'PAID' ? (invoice.paidAt ?? now) : null,
            },
          })
        } else {
          // CANCEL: invoice becomes REFUNDED, enrollment cancelled by studio, plan stays ACTIVE/COMPLETED so roster line 386 does not flag PAYMENT_PLAN_NOT_ACTIVE
          invoiceStatusAfter = 'REFUNDED'
          planStatusAfter = plan.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE'
          outstandingAfter = null
          await tx.paymentPlan.update({
            where: { id: plan.id },
            data: { version: { increment: 1 } },
          })
          await tx.invoice.update({
            where: { id: invoice.id },
            data: { status: 'REFUNDED' },
          })
          if (invoice.sourceType === 'ENROLLMENT' && invoice.sourceId) {
            const enrollment = await tx.enrollment.findFirst({
              where: { id: invoice.sourceId, organizationId: orgId, deletedAt: null },
            })
            if (enrollment) {
              if (!enrollment.status.startsWith('CANCELLED')) {
                const updatedEnr = await tx.enrollment.update({
                  where: { id: enrollment.id },
                  data: {
                    status: 'CANCELLED_BY_STUDIO',
                    cancelledAt: now,
                    cancelledBy: authority.actorId,
                    cancelReason: command.reason,
                  },
                })
                enrollmentStatusAfter = updatedEnr.status
              } else {
                enrollmentStatusAfter = enrollment.status
              }
            }
          }
        }

        const commandId = randomUUID()
        const receipt: TuitionRefundObligationReceipt = {
          schemaVersion: 1,
          commandId,
          commandKey: command.commandKey,
          organizationId: orgId,
          actorId: authority.actorId,
          invoiceId: invoice.id,
          paymentPlanId: plan.id,
          paymentId: payment.id,
          refundId: refund.id,
          disposition: command.disposition,
          currency: invoice.currency,
          reversedAmount: remainingToReverse.toFixed(4),
          creditNoteReductionAmount: command.disposition === 'REDUCE' ? remainingToReverse.toFixed(4) : '0.0000',
          expectedBilledAmountAfter: expectedBilled.toFixed(4),
          netCollectedAmountAfter: netCollected.toFixed(4),
          outstandingAmountAfter: outstandingAfter,
          invoiceStatusAfter,
          planStatusAfter,
          enrollmentStatusAfter,
          reversals,
          recordedAt: now.toISOString(),
        }

        await tx.auditLogBusiness.create({
          data: {
            organizationId: orgId,
            actorId: authority.actorId,
            entity: 'TuitionObligationDisposition',
            entityId: commandId,
            action: `TUITION_REFUND_OBLIGATION_${command.disposition}_COMMITTED`,
            metadata: JSON.parse(JSON.stringify({ intentHash, receipt })) as Prisma.InputJsonValue,
          },
        })

        await tx.outboxEvent.create({
          data: {
            organizationId: orgId,
            eventType: 'tuition.refund_obligation_disposition_recorded',
            aggregateType: 'REFUND',
            aggregateId: refund.id,
            idempotencyKey: outboxKey,
            status: 'PENDING',
            payload: JSON.parse(
              JSON.stringify({
                actorId: authority.actorId,
                intentHash,
                receipt,
              }),
            ) as Prisma.InputJsonValue,
          },
        })

        await this.verifyActorContext(tx, authority)
        return { state: 'RECORDED' as const, receipt, replayed: false }
      },
      this.db,
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
  }

  async recover(
    authority: TuitionObligationScope,
    rawCommandKey: unknown,
  ): Promise<{ state: 'RECORDED'; receipt: TuitionRefundObligationReceipt; replayed: true } | { state: 'NOT_FOUND' }> {
    parseTuitionObligationId(authority.organizationId)
    parseTuitionObligationId(authority.actorId)
    parseTuitionObligationId(authority.sessionId)
    const commandKey = parseTuitionObligationCommandKey(rawCommandKey)
    const orgId = authority.organizationId
    const outboxKey = `tuition-refund-obligation:${orgId}:${commandKey}`

    return withTenantContext(
      orgId,
      async tx => {
        await this.verifyActorContext(tx, authority)
        const existingOutbox = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: outboxKey },
        })
        if (!existingOutbox) return { state: 'NOT_FOUND' as const }
        const payload = existingOutbox.payload as {
          actorId?: string
          receipt?: TuitionRefundObligationReceipt
        } | null
        if (
          existingOutbox.organizationId !== orgId ||
          !payload ||
          payload.actorId !== authority.actorId ||
          !payload.receipt
        ) {
          return conflict('TUITION_OBLIGATION_COMMAND_CONFLICT', 'Mã lệnh không khớp người thực hiện.')
        }
        await this.verifyActorContext(tx, authority)
        return { state: 'RECORDED' as const, receipt: payload.receipt, replayed: true as const }
      },
      this.db,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }

  async optionsForInvoice(
    authority: TuitionObligationScope,
    rawInvoiceId: unknown,
  ): Promise<{
    scope: TuitionObligationScope
    invoiceId: string
    currency: string
    refunds: Array<{
      id: string
      paymentId: string
      amount: string
      remainingToReverse: string
      currency: string
      reason: string | null
    }>
  }> {
    parseTuitionObligationId(authority.organizationId)
    parseTuitionObligationId(authority.actorId)
    parseTuitionObligationId(authority.sessionId)
    const invoiceId = parseTuitionObligationId(rawInvoiceId)
    const orgId = authority.organizationId

    return withTenantContext(
      orgId,
      async tx => {
        await this.verifyActorContext(tx, authority)
        const invoice = await tx.invoice.findFirst({
          where: { id: invoiceId, organizationId: orgId },
        })
        if (!invoice) {
          throw new TuitionRefundObligationError('TUITION_OBLIGATION_INVOICE_NOT_FOUND', 404)
        }
        const [payments, ledgerEntries, returnProof] = await Promise.all([
          tx.payment.findMany({
            where: { organizationId: orgId, invoiceId },
            include: {
              refunds: {
                where: { organizationId: orgId, status: 'SUCCEEDED' },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                include: { returns: { where: { organizationId: orgId } } },
              },
            },
          }),
          tx.tuitionLedgerEntry.findMany({
            where: { organizationId: orgId, invoiceId, type: 'DEBIT_REFUND', sourceType: 'REFUND' },
          }),
          readTuitionRefundReturnProof(tx, orgId, [invoiceId]),
        ])

        const compensatedByDebitId = new Map<string, Prisma.Decimal>()
        for (const comp of returnProof.compensations) {
          if (comp.valid) {
            compensatedByDebitId.set(
              comp.reversalEntryId,
              (compensatedByDebitId.get(comp.reversalEntryId) ?? new Prisma.Decimal(0)).add(comp.amount),
            )
          }
        }

        const refunds: Array<{
          id: string
          paymentId: string
          amount: string
          remainingToReverse: string
          currency: string
          reason: string | null
        }> = []

        for (const p of payments) {
          for (const r of p.refunds) {
            const returned = r.returns.reduce((sum, ret) => sum.add(ret.amount), new Prisma.Decimal(0))
            const netTarget = r.amount.minus(returned)
            const reversed = ledgerEntries
              .filter(e => e.sourceId === r.id)
              .reduce(
                (sum, e) => sum.add(e.amount.minus(compensatedByDebitId.get(e.id) ?? new Prisma.Decimal(0))),
                new Prisma.Decimal(0),
              )
            const rem = netTarget.minus(reversed)
            if (rem.gt(0)) {
              refunds.push({
                id: r.id,
                paymentId: p.id,
                amount: r.amount.toFixed(4),
                remainingToReverse: rem.toFixed(4),
                currency: r.currency,
                reason: r.reason ?? null,
              })
            }
          }
        }

        await this.verifyActorContext(tx, authority)
        return {
          scope: { ...authority },
          invoiceId: invoice.id,
          currency: invoice.currency,
          refunds,
        }
      },
      this.db,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }
}
