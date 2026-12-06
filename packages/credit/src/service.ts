import type { TenantPrismaClient } from '@stuvin/db'
import { CreditLedgerRepository } from './repository'

import * as crypto from 'node:crypto'

export interface ConsumeForBookingInput {
  organizationId: string
  customerId: string
  bookingId: string
  entitlementId?: string | null
  idempotencyKey?: string
  sessionStartTime: Date | string
  sessionEndTime?: Date | string | null
  scope?: {
    offeringId?: string | null
    locationId?: string | null
    serviceType?: string | null
  }
}

export interface ConsumeForBookingResult {
  success: boolean
  entitlementId: string | null
  amountConsumed: number
  isUnlimited: boolean
  remainingCredits?: number | null
  ledgerEntryId?: string
  message?: string
}

export interface RestoreForBookingInput {
  organizationId: string
  customerId: string
  bookingId: string
  reason?: string
  cancellationType?: string
}

export interface RestoreForBookingResult {
  success: boolean
  restored: boolean
  amountRestored?: number
  balanceAfter?: number
  ledgerEntryId?: string
  entitlementId?: string
  reason?: string
  idempotent?: boolean
  message?: string
}

export interface AdjustCreditsInput {
  entitlementId: string
  amount: number
  reason: string
  idempotencyKey?: string
}

export class CreditService {
  constructor(
    private db: TenantPrismaClient
  ) {}

  private hashPayload(payload: unknown): string {
    if (!payload) return ''
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  }

  private async runInTx<T>(organizationId: string, fn: (tx: any) => Promise<T>): Promise<T> {
    if (typeof (this.db as any).$transaction === 'function') {
      return (this.db as any).$transaction(async (tx: any) => {
        if (typeof tx.$executeRawUnsafe === 'function') {
          await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
        }
        return fn(tx)
      })
    } else {
      if (typeof (this.db as any).$executeRawUnsafe === 'function') {
        await (this.db as any).$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      }
      return fn(this.db)
    }
  }

  /**
   * Consume credits across entitlements using FEFO (First Expiring, First Out).
   * Supports partial consumption across multiple entitlements.
   */
  async consumeCredits(
    organizationId: string,
    customerId: string,
    amountToConsume: number,
    sourceContext: {
      sourceType: string
      sourceId: string
      idempotencyKey: string
      payload?: unknown
    }
  ) {
    if (amountToConsume <= 0) {
      throw new Error('VALIDATION_ERROR: Amount to consume must be greater than zero.')
    }

    const payloadHash = this.hashPayload(sourceContext.payload)

    // Wrap the entire consumption process in a transaction
    return this.runInTx(organizationId, async (tx) => {
      const txLedgerRepo = new CreditLedgerRepository(tx)

      // 1. Idempotency Check
      const existingEntry = await txLedgerRepo.checkIdempotency(sourceContext.idempotencyKey, payloadHash)
      if (existingEntry) {
        return { success: true, message: 'Already consumed (idempotent)', totalConsumed: 0 }
      }

      // 2. Find ACTIVE entitlements with remaining credits > 0, ordered by validUntil (FEFO)
      const entitlements = await tx.entitlement.findMany({
        where: {
          organizationId,
          customerId,
          status: 'ACTIVE',
          remainingCredits: { gt: 0 },
          OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
        },
        orderBy: [
          { validUntil: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'asc' },
          { id: 'asc' }
        ],
      })

      let remainingToConsume = amountToConsume
      const consumptionDetails = []

      for (const entitlement of entitlements) {
        if (remainingToConsume <= 0) break

        const available = entitlement.remainingCredits ?? 0
        const consumeFromThis = Math.min(available, remainingToConsume)

        // 3. Update Entitlement with OCC
        const updateResult = await tx.entitlement.updateMany({
          where: {
            id: entitlement.id,
            version: entitlement.version, // OCC check
            remainingCredits: { gte: consumeFromThis }, // DB check
          },
          data: {
            remainingCredits: { decrement: consumeFromThis },
            version: { increment: 1 },
          },
        })

        if (updateResult.count === 0) {
          throw new Error('CONCURRENCY_CONFLICT: Entitlement was modified concurrently. Please retry.')
        }

        // 4. Append Ledger Entry
        const balanceAfter = available - consumeFromThis
        await txLedgerRepo.appendEntry({
          organizationId,
          customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_CONSUMED',
          amount: -consumeFromThis,
          balanceAfter,
          sourceType: sourceContext.sourceType,
          sourceId: sourceContext.sourceId,
          idempotencyKey: `${sourceContext.idempotencyKey}:${entitlement.id}`,
          payloadHash,
        })

        remainingToConsume -= consumeFromThis
        consumptionDetails.push({ entitlementId: entitlement.id, amountConsumed: consumeFromThis })
      }

      // 5. If we still need to consume but ran out of active credits
      if (remainingToConsume > 0) {
        throw new Error('INSUFFICIENT_CREDITS: Customer does not have enough active credits.')
      }

      return {
        success: true,
        totalConsumed: amountToConsume,
        details: consumptionDetails,
      }
    })
  }

  /**
   * Reverse (refund) previously consumed credits.
   */
  async reverseCredits(
    organizationId: string,
    customerId: string,
    originalIdempotencyKeyPrefix: string,
    reversalIdempotencyKey: string,
    reason: string,
    payload?: unknown
  ) {
    const payloadHash = this.hashPayload(payload)

    return this.runInTx(organizationId, async (tx) => {
      const txLedgerRepo = new CreditLedgerRepository(tx)

      // 1. Check Reversal Idempotency
      const existingReversal = await txLedgerRepo.checkIdempotency(`${reversalIdempotencyKey}:reversal`, payloadHash)
      if (existingReversal) {
        return { success: true, message: 'Already reversed (idempotent)' }
      }

      // 2. Find the original consumption entries
      const originalEntries = await tx.creditLedgerEntry.findMany({
        where: {
          organizationId,
          customerId,
          idempotencyKey: { startsWith: originalIdempotencyKeyPrefix },
          type: 'CREDIT_CONSUMED',
        },
      })

      if (originalEntries.length === 0) {
        throw new Error('VALIDATION_ERROR: Original consumption not found.')
      }

      let totalReversed = 0

      // 3. For each consumption entry, refund the amount back to the entitlement
      for (const entry of originalEntries) {
        const amountToRefund = Math.abs(entry.amount)

        const entitlement = await tx.entitlement.findUniqueOrThrow({
          where: { id: entry.entitlementId },
        })

        const updateResult = await tx.entitlement.updateMany({
          where: { id: entitlement.id, version: entitlement.version },
          data: {
            remainingCredits: { increment: amountToRefund },
            version: { increment: 1 },
          },
        })

        if (updateResult.count === 0) {
          throw new Error('CONCURRENCY_CONFLICT: Entitlement was modified concurrently during reversal. Please retry.')
        }

        const balanceAfter = (entitlement.remainingCredits ?? 0) + amountToRefund

        // 4. Append Ledger Entry for Reversal
        await txLedgerRepo.appendEntry({
          organizationId,
          customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_RESTORED',
          amount: amountToRefund,
          balanceAfter,
          sourceType: 'REVERSAL',
          sourceId: reason,
          idempotencyKey: `${reversalIdempotencyKey}:reversal:${entry.id}`,
          payloadHash,
        })

        totalReversed += amountToRefund
      }

      return { success: true, totalReversed }
    })
  }

  /**
   * CANONICAL BOOKING CREDIT CONSUMPTION (Domain 06 Authority)
   *
   * Atomically debits 1 credit from an eligible entitlement inside an existing transaction `tx`.
   * Enforces:
   * - Idempotency (cle_bk_${bookingId})
   * - Canonical eligibility (ACTIVE, validFrom, validUntil, balance)
   * - Atomic OCC decrement (remainingCredits >= 1, version increment)
   * - Deterministic append-only CreditLedgerEntry
   */
  static async consumeCreditForBooking(
    tx: any,
    input: ConsumeForBookingInput,
  ): Promise<ConsumeForBookingResult> {
    const {
      organizationId,
      customerId,
      bookingId,
      entitlementId,
      idempotencyKey,
      sessionStartTime,
      sessionEndTime,
      scope,
    } = input

    const sessionStart = sessionStartTime instanceof Date ? sessionStartTime : new Date(sessionStartTime)
    const sessionEnd = sessionEndTime
      ? sessionEndTime instanceof Date
        ? sessionEndTime
        : new Date(sessionEndTime)
      : sessionStart

    const ledgerKey = idempotencyKey || `cle_bk_${bookingId}`

    // 1. Idempotency check: has this booking already debited credit?
    const existingDebit = await tx.creditLedgerEntry.findFirst({
      where: {
        organizationId,
        sourceType: 'CLASS_BOOKING',
        sourceId: bookingId,
        type: 'CREDIT_CONSUMED',
      },
    })
    if (existingDebit) {
      return {
        success: true,
        entitlementId: existingDebit.entitlementId,
        amountConsumed: Math.abs(existingDebit.amount),
        isUnlimited: false,
        ledgerEntryId: existingDebit.id,
        message: 'Already consumed (idempotent)',
      }
    }

    let targetEntitlement: any = null

    // 2. If explicit entitlementId is provided (e.g. staff booking)
    if (entitlementId) {
      targetEntitlement = await tx.entitlement.findFirst({
        where: { id: entitlementId, organizationId },
      })
      if (!targetEntitlement) {
        throw new Error(`ENTITLEMENT_NOT_FOUND: Gói tập ${entitlementId} không tồn tại trong studio.`)
      }

      // Check status
      if (targetEntitlement.status !== 'ACTIVE') {
        throw new Error(
          `ENTITLEMENT_INELIGIBLE: Gói tập đang ở trạng thái ${targetEntitlement.status}, không thể sử dụng để đặt chỗ.`,
        )
      }

      // Check validFrom
      if (targetEntitlement.validFrom && new Date(targetEntitlement.validFrom).getTime() > sessionStart.getTime()) {
        throw new Error('ENTITLEMENT_NOT_YET_VALID: Gói tập chưa đến ngày bắt đầu có hiệu lực.')
      }

      // Check validUntil (dynamic clock validity)
      if (targetEntitlement.validUntil && new Date(targetEntitlement.validUntil).getTime() < sessionEnd.getTime()) {
        throw new Error('ENTITLEMENT_EXPIRED: Gói tập đã hết hạn tại thời điểm diễn ra buổi học.')
      }

      // Scope check if specified
      if (scope?.offeringId && targetEntitlement.offeringId && targetEntitlement.offeringId !== scope.offeringId) {
        throw new Error('ENTITLEMENT_SCOPE_MISMATCH: Gói tập không áp dụng cho loại lớp học này.')
      }
    } else {
      // 3. Find candidate ACTIVE entitlements for customer, sorted FEFO
      const candidates = await tx.entitlement.findMany({
        where: {
          organizationId,
          customerId,
          status: 'ACTIVE',
          OR: [{ validUntil: null }, { validUntil: { gte: sessionEnd } }],
          AND: [
            { OR: [{ validFrom: null }, { validFrom: { lte: sessionStart } }] },
            { OR: [{ remainingCredits: null }, { remainingCredits: { gt: 0 } }] },
          ],
        },
        orderBy: [
          { validUntil: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
      })

      if (candidates.length === 0) {
        throw new Error('INSUFFICIENT_CREDITS: Khách hàng không có gói tập hoặc lượt tập hợp lệ để đặt lịch.')
      }

      targetEntitlement = candidates[0]
    }

    // 4. Handle Unlimited Pass
    if (targetEntitlement.remainingCredits === null) {
      return {
        success: true,
        entitlementId: targetEntitlement.id,
        amountConsumed: 0,
        isUnlimited: true,
        remainingCredits: null,
      }
    }

    // 5. Finite Credit Entitlement: Validate balance & Atomically Debit
    const currentCredits = targetEntitlement.remainingCredits ?? 0
    if (currentCredits <= 0) {
      throw new Error('INSUFFICIENT_CREDITS: Gói tập đã hết số lượt tập khả dụng.')
    }

    // Concurrency protection: OCC update requiring remainingCredits >= 1
    const updateResult = await tx.entitlement.updateMany({
      where: {
        id: targetEntitlement.id,
        version: targetEntitlement.version,
        remainingCredits: { gte: 1 },
      },
      data: {
        remainingCredits: { decrement: 1 },
        version: { increment: 1 },
      },
    })

    if (updateResult.count === 0) {
      throw new Error('CONCURRENCY_CONFLICT: Thẻ tập bị cập nhật đồng thời. Vui lòng thử lại.')
    }

    const balanceAfter = currentCredits - 1

    // 6. Append Immutable CreditLedgerEntry
    const ledgerEntry = await tx.creditLedgerEntry.create({
      data: {
        organizationId,
        customerId: targetEntitlement.customerId,
        entitlementId: targetEntitlement.id,
        type: 'CREDIT_CONSUMED',
        amount: -1,
        balanceAfter,
        sourceType: 'CLASS_BOOKING',
        sourceId: bookingId,
        idempotencyKey: ledgerKey,
      },
    })

    return {
      success: true,
      entitlementId: targetEntitlement.id,
      amountConsumed: 1,
      isUnlimited: false,
      remainingCredits: balanceAfter,
      ledgerEntryId: ledgerEntry.id,
    }
  }

  /**
   * CANONICAL BOOKING CREDIT RESTORATION (Domain 06 Authority)
   *
   * Restores previously consumed credit upon cancellation inside an existing transaction `tx`.
   * Enforces:
   * 1. Exact Debit Lineage: Prior CREDIT_CONSUMED entry for bookingId must exist.
   * 2. Zero Unearned Gain: If no credit was debited (e.g. walk-in, unbacked booking), 0 credits restored.
   * 3. Deterministic Idempotency: cle_cxl_${bookingId} prevents duplicate restoration.
   * 4. Atomic OCC balance increment + ledger record.
   */
  static async restoreCreditForBooking(
    tx: any,
    input: RestoreForBookingInput,
  ): Promise<RestoreForBookingResult> {
    const { organizationId, customerId, bookingId, reason: _reason, cancellationType: _cancellationType } = input
    const restoreKey = `cle_cxl_${bookingId}`

    // 1. Idempotency Check: Has credit already been restored for this booking?
    const existingRestore = await tx.creditLedgerEntry.findUnique({
      where: { idempotencyKey: restoreKey },
    })
    if (existingRestore) {
      return {
        success: true,
        restored: false,
        idempotent: true,
        amountRestored: 0,
        message: 'Credit already restored for this booking (idempotent)',
      }
    }

    // 2. Exact Debit Lineage Check: Did this booking actually consume a credit?
    const priorDebit = await tx.creditLedgerEntry.findFirst({
      where: {
        organizationId,
        sourceType: 'CLASS_BOOKING',
        sourceId: bookingId,
        type: 'CREDIT_CONSUMED',
      },
    })

    if (!priorDebit) {
      // NO PRIOR DEBIT: Booking was not credit-backed (e.g. staff walk-in, unpaid seat, unlimited pass).
      // Zero unearned credit gain.
      return {
        success: true,
        restored: false,
        reason: 'NO_PRIOR_DEBIT',
        amountRestored: 0,
        message: 'No prior credit consumption found for this booking; no credit to restore.',
      }
    }

    // Verify tenant & customer boundary
    if (priorDebit.organizationId !== organizationId) {
      throw new Error('CROSS_TENANT_FORBIDDEN: Credit restore across different organization is prohibited.')
    }
    if (customerId && priorDebit.customerId !== customerId) {
      throw new Error('CROSS_CUSTOMER_FORBIDDEN: Credit restore across different customer is prohibited.')
    }

    const amountToRestore = Math.abs(priorDebit.amount)
    const entitlement = await tx.entitlement.findUnique({
      where: { id: priorDebit.entitlementId },
    })

    if (!entitlement) {
      throw new Error(`ENTITLEMENT_NOT_FOUND: Gói tập ${priorDebit.entitlementId} không tồn tại để hoàn credit.`)
    }

    // 3. Atomically increment balance with OCC
    const updateResult = await tx.entitlement.updateMany({
      where: { id: entitlement.id, version: entitlement.version },
      data: {
        remainingCredits: { increment: amountToRestore },
        version: { increment: 1 },
      },
    })

    if (updateResult.count === 0) {
      throw new Error('CONCURRENCY_CONFLICT: Thẻ tập bị sửa đổi đồng thời trong khi hoàn trả credit.')
    }

    const balanceAfter = (entitlement.remainingCredits ?? 0) + amountToRestore

    // 4. Append Immutable CreditLedgerEntry
    const ledgerEntry = await tx.creditLedgerEntry.create({
      data: {
        organizationId,
        customerId: entitlement.customerId,
        entitlementId: entitlement.id,
        type: 'CREDIT_RESTORED',
        amount: amountToRestore,
        balanceAfter,
        sourceType: 'BOOKING_CANCELLATION',
        sourceId: bookingId,
        idempotencyKey: restoreKey,
      },
    })

    return {
      success: true,
      restored: true,
      amountRestored: amountToRestore,
      balanceAfter,
      ledgerEntryId: ledgerEntry.id,
      entitlementId: entitlement.id,
    }
  }

  /**
   * CANONICAL MANUAL CREDIT ADJUSTMENT
   */
  async adjustCredits(
    organizationId: string,
    input: AdjustCreditsInput,
  ) {
    const { entitlementId, amount, reason, idempotencyKey } = input
    if (amount === 0) {
      throw new Error('VALIDATION_ERROR: Số buổi điều chỉnh phải khác 0')
    }

    const deterministicKey =
      idempotencyKey || `adjust_${entitlementId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

    return this.runInTx(organizationId, async (tx) => {
      const entitlement = await tx.entitlement.findFirst({
        where: { id: entitlementId, organizationId },
        include: { offering: true },
      })

      if (!entitlement) {
        throw new Error('ENTITLEMENT_NOT_FOUND: Thẻ tập không tồn tại trong studio.')
      }

      const currentCredits = entitlement.remainingCredits ?? 0
      const newCredits = currentCredits + amount

      if (newCredits < 0) {
        throw new Error(
          `INSUFFICIENT_CREDITS: Số buổi trừ (${Math.abs(amount)}) vượt quá số buổi hiện có (${currentCredits})`,
        )
      }

      // OCC update
      const updateRes = await tx.entitlement.updateMany({
        where: {
          id: entitlement.id,
          version: entitlement.version,
          organizationId,
        },
        data: {
          remainingCredits: newCredits,
          version: { increment: 1 },
        },
      })

      if (updateRes.count === 0) {
        throw new Error('CONCURRENCY_CONFLICT: Thẻ tập bị sửa đổi đồng thời. Vui lòng thử lại.')
      }

      const ledgerEntry = await tx.creditLedgerEntry.create({
        data: {
          organizationId,
          customerId: entitlement.customerId,
          entitlementId: entitlement.id,
          type: amount > 0 ? 'CREDIT_GRANTED' : 'CREDIT_FORFEITED',
          amount,
          balanceAfter: newCredits,
          sourceType: 'MANUAL_ADJUSTMENT',
          sourceId: reason,
          idempotencyKey: deterministicKey,
        },
      })

      const updatedEntitlement = await tx.entitlement.findUnique({
        where: { id: entitlement.id },
        include: { offering: true },
      })

      return {
        entitlement: updatedEntitlement,
        ledgerEntry,
        previousCredits: currentCredits,
        newCredits,
      }
    })
  }
}
