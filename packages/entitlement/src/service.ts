import type { TenantPrismaClient } from '@stuvin/db'
import { EntitlementRepository } from './repository'
import { CreditLedgerRepository } from '@stuvin/credit'
import * as crypto from 'node:crypto'

export class EntitlementService {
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
   * Provision a new entitlement for a customer based on an offering.
   */
  async provisionEntitlement(data: {
    organizationId: string
    customerId: string
    offeringId: string
    invoiceId?: string
    initialCredits?: number
    validFrom?: Date
    validUntil?: Date
    sourceId: string // e.g., invoiceId or direct_grant_id
    idempotencyKey: string
    payload?: unknown
  }) {
    const payloadHash = this.hashPayload(data.payload)

    return this.runInTx(data.organizationId, async (tx) => {
      const txLedgerRepo = new CreditLedgerRepository(tx)
      
      // Check idempotency for provision using credit ledger (if it has credits)
      // If it doesn't have credits, we can check if entitlement with invoiceId already exists
      if (data.initialCredits && data.initialCredits > 0) {
        const existingEntry = await txLedgerRepo.checkIdempotency(`${data.idempotencyKey}:provision`, payloadHash)
        if (existingEntry) {
          const entitlement = await tx.entitlement.findUnique({ where: { id: existingEntry.entitlementId } })
          return { success: true, entitlement, message: 'Already provisioned (idempotent)' }
        }
      } else {
        // If no credits, check by invoiceId if provided to prevent double provisioning
        if (data.invoiceId) {
          const existing = await tx.entitlement.findFirst({
            where: { invoiceId: data.invoiceId, offeringId: data.offeringId }
          })
          if (existing) {
            return { success: true, entitlement: existing, message: 'Already provisioned for this invoice (idempotent)' }
          }
        }
      }

      const txEntitlementRepo = new EntitlementRepository(tx)
      
      const entitlement = await txEntitlementRepo.createEntitlement({
        organizationId: data.organizationId,
        customerId: data.customerId,
        offeringId: data.offeringId,
        ...(data.invoiceId && { invoiceId: data.invoiceId }),
        ...(data.initialCredits !== undefined && { initialCredits: data.initialCredits }),
        ...(data.validFrom && { validFrom: data.validFrom }),
        ...(data.validUntil && { validUntil: data.validUntil }),
      })

      if (data.initialCredits && data.initialCredits > 0) {
        await txLedgerRepo.appendEntry({
          organizationId: data.organizationId,
          customerId: data.customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_GRANTED',
          amount: data.initialCredits,
          balanceAfter: data.initialCredits,
          sourceType: 'ENTITLEMENT_PROVISION',
          sourceId: data.sourceId,
          idempotencyKey: `${data.idempotencyKey}:provision:${entitlement.id}`,
          payloadHash,
        })
      }

      return { success: true, entitlement }
    })
  }

  /**
   * Revoke an entitlement.
   */
  async revokeEntitlement(
    organizationId: string,
    entitlementId: string,
    expectedVersion: number,
    deletedBy: string,
    idempotencyKey: string,
    reason: string,
    payload?: unknown
  ) {
    const payloadHash = this.hashPayload(payload)

    return this.runInTx(organizationId, async (tx) => {
      const txLedgerRepo = new CreditLedgerRepository(tx)
      
      const existingEntry = await txLedgerRepo.checkIdempotency(`${idempotencyKey}:revoke`, payloadHash)
      if (existingEntry) {
        return { success: true, message: 'Already revoked (idempotent)' }
      }

      const entitlement = await tx.entitlement.findUniqueOrThrow({
        where: { id: entitlementId, organizationId }
      })

      if (entitlement.status === 'REVOKED') {
         return { success: true, message: 'Already revoked' }
      }

      const txEntitlementRepo = new EntitlementRepository(tx)
      await txEntitlementRepo.revokeEntitlement(organizationId, entitlementId, expectedVersion, deletedBy)

      if (entitlement.remainingCredits && entitlement.remainingCredits > 0) {
        await txLedgerRepo.appendEntry({
          organizationId,
          customerId: entitlement.customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_FORFEITED', // Forfeiting the remaining balance
          amount: -entitlement.remainingCredits, // Negative amount to zero it out
          balanceAfter: 0,
          sourceType: 'ENTITLEMENT_REVOKE',
          sourceId: reason,
          idempotencyKey: `${idempotencyKey}:revoke:${entitlement.id}`,
          payloadHash,
        })
      }

      return { success: true }
    })
  }

  async pauseEntitlement(organizationId: string, entitlementId: string, expectedVersion: number) {
    return this.runInTx(organizationId, async (tx) => {
      const repo = new EntitlementRepository(tx)
      await repo.updateStatus(organizationId, entitlementId, expectedVersion, 'PAUSED')
      return { success: true }
    })
  }

  async resumeEntitlement(organizationId: string, entitlementId: string, expectedVersion: number) {
    return this.runInTx(organizationId, async (tx) => {
      const repo = new EntitlementRepository(tx)
      await repo.updateStatus(organizationId, entitlementId, expectedVersion, 'ACTIVE')
      return { success: true }
    })
  }

  async cancelEntitlement(
    organizationId: string, 
    entitlementId: string, 
    expectedVersion: number,
    idempotencyKey: string,
    reason: string,
    payload?: unknown
  ) {
    const payloadHash = this.hashPayload(payload)

    return this.runInTx(organizationId, async (tx) => {
      const txLedgerRepo = new CreditLedgerRepository(tx)
      
      const existingEntry = await txLedgerRepo.checkIdempotency(`${idempotencyKey}:cancel`, payloadHash)
      if (existingEntry) {
        return { success: true, message: 'Already cancelled (idempotent)' }
      }

      const entitlement = await tx.entitlement.findUniqueOrThrow({
        where: { id: entitlementId, organizationId }
      })

      if (entitlement.status === 'CANCELLED') {
         return { success: true, message: 'Already cancelled' }
      }

      const txEntitlementRepo = new EntitlementRepository(tx)
      await txEntitlementRepo.updateStatus(organizationId, entitlementId, expectedVersion, 'CANCELLED')

      if (entitlement.remainingCredits && entitlement.remainingCredits > 0) {
        // Forfeit the unused balance
        await txLedgerRepo.appendEntry({
          organizationId,
          customerId: entitlement.customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_FORFEITED',
          amount: -entitlement.remainingCredits,
          balanceAfter: 0,
          sourceType: 'ENTITLEMENT_CANCEL',
          sourceId: reason,
          idempotencyKey: `${idempotencyKey}:cancel:${entitlement.id}`,
          payloadHash,
        })
      }

      return { success: true }
    })
  }

  /**
   * Bảo lưu thẻ tập (Freeze Membership) — Phù hợp nghiệp vụ Studio / Fitness tại VN (STUVIN-inspired)
   *
   * Quy tắc nghiệp vụ:
   * 1. Thẻ tập (Entitlement) phải tồn tại và đang ở trạng thái ACTIVE.
   * 2. Thẻ tập chưa hết hạn (validUntil > now).
   * 3. Chặn trùng lặp: Thẻ không được có đợt bảo lưu ACTIVE hoặc PENDING nào đang tồn tại.
   * 4. startDate: Mặc định là thời điểm hiện tại nếu không truyền.
   * 5. endDate: Có thể để null (bảo lưu vô thời hạn đến khi unfreeze thủ công) hoặc có ngày kết thúc dự kiến.
   * 6. Nếu startDate <= now: kích hoạt bảo lưu ngay (status = ACTIVE) và chuyển Entitlement.status -> PAUSED.
   * 7. Nếu startDate > now: lên lịch bảo lưu trước (status = PENDING), Entitlement giữ nguyên ACTIVE đến ngày bắt đầu.
   * 8. Lưu thông tin phí bảo lưu (freezeFee) và lý do (reason).
   */
  async freezeMembership(
    organizationId: string,
    membershipId: string,
    data: {
      startDate?: Date | string
      endDate?: Date | string | null
      freezeFee?: number | string | null
      reason?: string | null
    } = {}
  ) {
    const now = new Date()
    const startDate = data.startDate ? new Date(data.startDate) : now
    const endDate = data.endDate ? new Date(data.endDate) : null

    if (isNaN(startDate.getTime())) {
      throw new Error('INVALID_DATE: startDate is not a valid date')
    }
    if (endDate && isNaN(endDate.getTime())) {
      throw new Error('INVALID_DATE: endDate is not a valid date')
    }
    if (endDate && endDate.getTime() < startDate.getTime()) {
      throw new Error('INVALID_DATE_RANGE: endDate must be greater than or equal to startDate')
    }

    return this.runInTx(organizationId, async (tx) => {
      const entitlementRepo = new EntitlementRepository(tx)

      const entitlement = await entitlementRepo.getEntitlementById(organizationId, membershipId)
      if (!entitlement) {
        throw new Error('ENTITLEMENT_NOT_FOUND: Membership entitlement not found')
      }

      if (entitlement.status !== 'ACTIVE') {
        throw new Error(
          `INVALID_MEMBERSHIP_STATUS: Cannot freeze membership in '${entitlement.status}' status. Only ACTIVE memberships can be frozen.`
        )
      }

      // Check if membership is already expired
      if (entitlement.validUntil && new Date(entitlement.validUntil).getTime() <= now.getTime()) {
        throw new Error('MEMBERSHIP_EXPIRED: Cannot freeze an expired membership')
      }

      // Check if there is already an active or scheduled freeze
      const existingFreeze = await entitlementRepo.getActiveOrPendingFreeze(organizationId, membershipId)
      if (existingFreeze) {
        throw new Error(
          `MEMBERSHIP_ALREADY_FROZEN: An active or scheduled freeze already exists for this membership (Freeze ID: ${existingFreeze.id})`
        )
      }

      // Determine freeze status based on start date
      const isImmediate = startDate.getTime() <= now.getTime()
      const freezeStatus = isImmediate ? 'ACTIVE' : 'PENDING'

      // If immediate, pause the entitlement
      let updatedEntitlement = entitlement
      if (isImmediate) {
        updatedEntitlement = await entitlementRepo.updateEntitlementStatusAndValidity(
          organizationId,
          membershipId,
          { status: 'PAUSED' }
        )
      }

      const freeze = await entitlementRepo.createMembershipFreeze({
        organizationId,
        membershipId,
        startDate,
        endDate,
        status: freezeStatus,
        freezeFee: data.freezeFee !== undefined && data.freezeFee !== null ? Number(data.freezeFee) : null,
        reason: data.reason || null,
      })

      return {
        success: true,
        freeze,
        entitlement: updatedEntitlement,
      }
    })
  }

  /**
   * Mở lại thẻ tập trước hoặc đúng hạn (Unfreeze Membership)
   *
   * Quy tắc nghiệp vụ & Date/Timezone Math:
   * 1. Tìm bản ghi Freeze theo freezeId và organizationId.
   * 2. Nếu status là PENDING (chưa tới ngày bắt đầu bảo lưu):
   *    -> Hủy đợt bảo lưu (status = CANCELLED), số ngày cộng thêm = 0, hạn thẻ giữ nguyên.
   * 3. Nếu status là ACTIVE:
   *    - Xác định thời điểm mở lại thẻ unfreezeDate (mặc định là now).
   *    - Tính toán số ngày thực tế đã bảo lưu:
   *      diffMs = max(0, unfreezeDate.getTime() - freeze.startDate.getTime())
   *      daysFrozen = ceil(diffMs / (24 * 60 * 60 * 1000))
   *      (Bảo lưu bất kỳ phần nào của một ngày được tính tròn 1 ngày có lợi cho khách hàng).
   *    - Tự động CỘNG số ngày daysFrozen vào validUntil của thẻ tập gốc:
   *      newValidUntil = entitlement.validUntil + daysFrozen * 24h
   *      (Nếu thẻ vô thời hạn validUntil = null thì newValidUntil = null).
   *    - Cập nhật MembershipFreeze: status = COMPLETED, resumedAt = unfreezeDate.
   *    - Cập nhật Entitlement: status = ACTIVE, validUntil = newValidUntil, version += 1.
   */
  async unfreezeMembership(
    organizationId: string,
    freezeId: string,
    options: {
      unfreezeDate?: Date | string
      reason?: string
    } = {}
  ) {
    const unfreezeDate = options.unfreezeDate ? new Date(options.unfreezeDate) : new Date()

    if (isNaN(unfreezeDate.getTime())) {
      throw new Error('INVALID_DATE: unfreezeDate is not a valid date')
    }

    return this.runInTx(organizationId, async (tx) => {
      const entitlementRepo = new EntitlementRepository(tx)

      const freeze = await entitlementRepo.getMembershipFreezeById(organizationId, freezeId)
      if (!freeze) {
        throw new Error('FREEZE_RECORD_NOT_FOUND: Membership freeze record not found')
      }

      if (freeze.status === 'COMPLETED') {
        throw new Error('FREEZE_ALREADY_COMPLETED: Membership freeze has already been completed')
      }
      if (freeze.status === 'CANCELLED') {
        throw new Error('FREEZE_ALREADY_CANCELLED: Membership freeze is cancelled')
      }

      const entitlement = await entitlementRepo.getEntitlementById(organizationId, freeze.membershipId)
      if (!entitlement) {
        throw new Error('ENTITLEMENT_NOT_FOUND: Membership entitlement not found')
      }

      const MS_PER_DAY = 24 * 60 * 60 * 1000

      // Case 1: PENDING freeze (scheduled in the future, never took effect)
      if (freeze.status === 'PENDING') {
        const updatedFreeze = await entitlementRepo.updateMembershipFreeze(
          organizationId,
          freezeId,
          {
            status: 'CANCELLED',
            resumedAt: unfreezeDate,
          }
        )

        return {
          success: true,
          freeze: updatedFreeze,
          entitlement,
          daysExtended: 0,
          newValidUntil: entitlement.validUntil,
        }
      }

      // Case 2: ACTIVE freeze
      const startDate = new Date(freeze.startDate)
      let daysFrozen = 0

      if (unfreezeDate.getTime() > startDate.getTime()) {
        const diffMs = unfreezeDate.getTime() - startDate.getTime()
        daysFrozen = Math.max(1, Math.ceil(diffMs / MS_PER_DAY))
      }

      // Calculate extended expiration date
      let newValidUntil: Date | null = null
      if (entitlement.validUntil) {
        const currentValidUntil = new Date(entitlement.validUntil)
        newValidUntil = new Date(currentValidUntil.getTime() + daysFrozen * MS_PER_DAY)
      }

      // Update freeze record to COMPLETED
      const updatedFreeze = await entitlementRepo.updateMembershipFreeze(
        organizationId,
        freezeId,
        {
          status: 'COMPLETED',
          resumedAt: unfreezeDate,
        }
      )

      // Restore entitlement to ACTIVE and set new expiration date
      const updatedEntitlement = await entitlementRepo.updateEntitlementStatusAndValidity(
        organizationId,
        entitlement.id,
        {
          status: 'ACTIVE',
          validUntil: newValidUntil,
        }
      )

      return {
        success: true,
        freeze: updatedFreeze,
        entitlement: updatedEntitlement,
        daysExtended: daysFrozen,
        newValidUntil,
      }
    })
  }

  async getMembershipFreezes(organizationId: string, membershipId: string) {
    const repo = new EntitlementRepository(this.db)
    return repo.getFreezesByMembershipId(organizationId, membershipId)
  }

  async getActiveFreeze(organizationId: string, membershipId: string) {
    const repo = new EntitlementRepository(this.db)
    return repo.getActiveOrPendingFreeze(organizationId, membershipId)
  }
}

