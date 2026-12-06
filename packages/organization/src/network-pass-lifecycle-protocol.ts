import { createHash } from 'node:crypto'

export class NetworkPassLifecycleProtocolError extends Error {
  constructor(
    readonly code = 'NETWORK_PASS_LIFECYCLE_INPUT_INVALID',
    readonly status = 400,
    message = 'Yêu cầu vòng đời thẻ liên studio chưa hợp lệ tại STUVIN.',
  ) {
    super(message)
    this.name = 'NetworkPassLifecycleProtocolError'
  }
}

export type NetworkPassHolderLifecycleStatus = 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'CANCELLED'

export interface NetworkPassC5ActivationOrderSnapshot {
  purchaseCommandId: string
  issuerOrganizationId: string
  passId: string
  buyerCustomerProfileId: string
  beneficiaryCustomerProfileId: string
  invoiceId: string
  currency: string
  totalAmount: string
  durationDays: number
  totalCredits: number | null
  quoteHash: string
  termsHash: string
}

export interface NetworkPassC4VerifiedSettlementProof {
  outcome: 'SETTLED_EXACT' | 'RECONCILIATION_REQUIRED' | 'REJECTED'
  canActivateHolder: boolean
  purchaseCommandId: string | null
  issuerOrganizationId: string
  invoiceId: string | null
  currency: string
  receivedCanonicalAmount: string
  evidenceHash: string
  settledAt: string
}

export interface NetworkPassC5HolderRecord {
  holderId: string
  purchaseCommandId: string
  issuerOrganizationId: string
  passId: string
  beneficiaryCustomerProfileId: string
  status: NetworkPassHolderLifecycleStatus
  validFrom: string
  validUntil: string
  usedCredits: number
  totalCredits: number | null
  settlementEvidenceHash: string
  activatedAt: string
}

export interface NetworkPassC6TargetServiceDescriptor {
  targetType: 'GROUP_CLASS' | 'PRIVATE_CLASS' | 'APPOINTMENT'
  targetId: string
  hostOrganizationId: string
  maxCapacity: number
  label: string
  creditsRequired: number
  startsAt: string
  cancellationCutoffHours: number
}

export interface NetworkPassC6RedemptionDecision {
  allowed: boolean
  code: string
  holderStatusAfter: NetworkPassHolderLifecycleStatus
  usedCreditsAfter: number
  remainingCreditsAfter: number | null
  redemptionDigest: string
}

export type NetworkPassC7RefundPolicyMode = 'FULL_UNUSED_ONLY' | 'PRORATED_REMAINING_CREDITS'

export interface NetworkPassC7RefundDecision {
  allowed: boolean
  code: string
  refundableAmount: string
  currency: string
  holderStatusAfter: NetworkPassHolderLifecycleStatus
}

export interface NetworkPassC8SalesFact {
  purchaseCommandId: string
  issuerOrganizationId: string
  passId: string
  currency: string
  billedAmount: string
  settledAmount: string
  refundedAmount: string
  holderStatus: NetworkPassHolderLifecycleStatus | 'PENDING_PAYMENT'
}

export interface NetworkPassC8RedemptionFact {
  redemptionId: string
  passId: string
  issuerOrganizationId: string
  hostOrganizationId: string
  currency: string
  creditsConsumed: number
  restored: boolean
}

export interface NetworkPassC8CurrencyBucket {
  currency: string
  totalOrders: number
  activeHolders: number
  pendingOrders: number
  refundedHolders: number
  grossBilledAmount: string
  grossSettledAmount: string
  grossRefundedAmount: string
  netRetainedAmount: string
  totalCreditsConsumed: number
  issuerStudioCreditsConsumed: number
  partnerStudioCreditsConsumed: number
}

function parseFixed4(value: string): bigint {
  if (!/^(0|[1-9]\d{0,14})\.\d{4}$/u.test(value)) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_AMOUNT_INVALID', 400)
  }
  const [whole, frac] = value.split('.')
  return BigInt(whole!) * 10000n + BigInt(frac!)
}

function formatFixed4(scaled: bigint): string {
  const negative = scaled < 0n
  const abs = negative ? -scaled : scaled
  const whole = abs / 10000n
  const frac = (abs % 10000n).toString().padStart(4, '0')
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`
}

/**
 * C5: Beneficiary CustomerNetworkPassHolder activation state machine.
 * Never activates a pass holder unless C4 settlement proof is SETTLED_EXACT and matches C3 order bindings.
 */
export function evaluateNetworkPassHolderActivation(input: {
  holderId: string
  order: NetworkPassC5ActivationOrderSnapshot
  settlement: NetworkPassC4VerifiedSettlementProof
  beneficiaryActiveAtIssuer: boolean
  existingHolderForPurchaseCommandId?: NetworkPassC5HolderRecord | null
}): { holder: NetworkPassC5HolderRecord; replayed: boolean } {
  const { order, settlement } = input
  if (input.existingHolderForPurchaseCommandId) {
    const existing = input.existingHolderForPurchaseCommandId
    if (
      existing.purchaseCommandId !== order.purchaseCommandId ||
      existing.beneficiaryCustomerProfileId !== order.beneficiaryCustomerProfileId ||
      existing.passId !== order.passId ||
      existing.settlementEvidenceHash !== settlement.evidenceHash
    ) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_C5_ACTIVATION_CONFLICT',
        409,
        'Lệnh kích hoạt thẻ liên studio xung đột với hồ sơ đã ghi nhận tại STUVIN.',
      )
    }
    return { holder: existing, replayed: true }
  }

  if (
    settlement.outcome !== 'SETTLED_EXACT' ||
    !settlement.canActivateHolder ||
    settlement.purchaseCommandId !== order.purchaseCommandId ||
    settlement.issuerOrganizationId !== order.issuerOrganizationId ||
    settlement.invoiceId !== order.invoiceId ||
    settlement.currency !== order.currency ||
    parseFixed4(settlement.receivedCanonicalAmount) !== parseFixed4(order.totalAmount)
  ) {
    throw new NetworkPassLifecycleProtocolError(
      'NETWORK_C5_SETTLEMENT_PROOF_REQUIRED',
      409,
      'Chưa có chứng từ thanh toán hợp lệ từ studio phát hành STUVIN để kích hoạt thẻ.',
    )
  }

  if (!input.beneficiaryActiveAtIssuer) {
    throw new NetworkPassLifecycleProtocolError(
      'NETWORK_C5_BENEFICIARY_UNAVAILABLE',
      409,
      'Hồ sơ người thụ hưởng không còn hiệu lực tại studio phát hành STUVIN.',
    )
  }

  if (!Number.isInteger(order.durationDays) || order.durationDays <= 0 || order.durationDays > 3650) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_C5_DURATION_INVALID', 400)
  }
  if (order.totalCredits !== null && (!Number.isInteger(order.totalCredits) || order.totalCredits <= 0)) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_C5_CREDITS_INVALID', 400)
  }

  const startMs = Date.parse(settlement.settledAt)
  if (Number.isNaN(startMs)) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_C5_TIMESTAMP_INVALID', 400)
  }
  const validFrom = new Date(startMs).toISOString()
  const validUntil = new Date(startMs + order.durationDays * 86_400_000).toISOString()

  return {
    holder: {
      holderId: input.holderId,
      purchaseCommandId: order.purchaseCommandId,
      issuerOrganizationId: order.issuerOrganizationId,
      passId: order.passId,
      beneficiaryCustomerProfileId: order.beneficiaryCustomerProfileId,
      status: 'ACTIVE',
      validFrom,
      validUntil,
      usedCredits: 0,
      totalCredits: order.totalCredits,
      settlementEvidenceHash: settlement.evidenceHash,
      activatedAt: validFrom,
    },
    replayed: false,
  }
}

/**
 * C6: Cross-Studio Booking Credit Consumption & Private Class / Appointment Scope Guard.
 * Enforces Private Class configurable maxCapacity >= 1 (never hardcoding 1:1) and partner agreement validity.
 */
export function evaluateNetworkPassRedemption(input: {
  holder: NetworkPassC5HolderRecord
  service: NetworkPassC6TargetServiceDescriptor
  partnerAgreementActive: boolean
  c2TargetIncluded: boolean
  currentEnrolledCount: number
  bookingRequestedAt: string
}): NetworkPassC6RedemptionDecision {
  const { holder, service } = input

  // Guard Private Class distinction: Private Class must support configurable capacity >= 1 and never use "Luồng 1:1"
  if (service.targetType === 'PRIVATE_CLASS') {
    if (!Number.isInteger(service.maxCapacity) || service.maxCapacity < 1) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_C6_PRIVATE_CLASS_CAPACITY_INVALID',
        400,
        'Private Class tại STUVIN bắt buộc cấu hình sức chứa hợp lệ (>= 1 học viên).',
      )
    }
    if (service.label.includes('Luồng 1:1')) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_C6_PRIVATE_CLASS_LABEL_FORBIDDEN',
        400,
        'Không sử dụng nhãn Luồng 1:1 cho Private Class tại STUVIN.',
      )
    }
  }

  const buildDecision = (
    allowed: boolean,
    code: string,
    usedAfter = holder.usedCredits,
    statusAfter = holder.status,
  ): NetworkPassC6RedemptionDecision => {
    const remaining = holder.totalCredits === null ? null : holder.totalCredits - usedAfter
    const redemptionDigest = createHash('sha256')
      .update(
        JSON.stringify({
          holderId: holder.holderId,
          targetType: service.targetType,
          targetId: service.targetId,
          hostOrganizationId: service.hostOrganizationId,
          allowed,
          code,
          usedAfter,
        }),
      )
      .digest('hex')
    return {
      allowed,
      code,
      holderStatusAfter: statusAfter,
      usedCreditsAfter: usedAfter,
      remainingCreditsAfter: remaining,
      redemptionDigest,
    }
  }

  if (holder.status !== 'ACTIVE') {
    return buildDecision(false, 'NETWORK_C6_HOLDER_NOT_ACTIVE')
  }

  const nowMs = Date.parse(input.bookingRequestedAt)
  const validUntilMs = Date.parse(holder.validUntil)
  if (Number.isNaN(nowMs) || Number.isNaN(validUntilMs) || nowMs > validUntilMs) {
    return buildDecision(false, 'NETWORK_C6_HOLDER_EXPIRED', holder.usedCredits, 'EXPIRED')
  }

  if (service.hostOrganizationId !== holder.issuerOrganizationId && !input.partnerAgreementActive) {
    return buildDecision(false, 'NETWORK_C6_PARTNER_AGREEMENT_INACTIVE')
  }

  if (!input.c2TargetIncluded) {
    return buildDecision(false, 'NETWORK_C6_SERVICE_OUTSIDE_C2_ELIGIBILITY')
  }

  if (input.currentEnrolledCount >= service.maxCapacity) {
    return buildDecision(false, 'NETWORK_C6_CAPACITY_FULL')
  }

  if (!Number.isInteger(service.creditsRequired) || service.creditsRequired <= 0) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_C6_CREDITS_REQUIRED_INVALID', 400)
  }

  if (holder.totalCredits !== null && holder.usedCredits + service.creditsRequired > holder.totalCredits) {
    return buildDecision(false, 'NETWORK_C6_INSUFFICIENT_CREDITS')
  }

  return buildDecision(true, 'NETWORK_C6_CREDIT_CONSUMED', holder.usedCredits + service.creditsRequired, 'ACTIVE')
}

export function evaluateNetworkPassRedemptionRestore(input: {
  holder: NetworkPassC5HolderRecord
  service: NetworkPassC6TargetServiceDescriptor
  creditsConsumed: number
  cancelledAt: string
  cancelledByStudio: boolean
}): { restored: boolean; code: string; usedCreditsAfter: number } {
  const { holder, service } = input
  if (holder.status === 'REFUNDED' || holder.status === 'CANCELLED') {
    return {
      restored: false,
      code: 'NETWORK_C6_RESTORE_BLOCKED_HOLDER_TERMINAL',
      usedCreditsAfter: holder.usedCredits,
    }
  }
  const cancelMs = Date.parse(input.cancelledAt)
  const startMs = Date.parse(service.startsAt)
  const cutoffMs = service.cancellationCutoffHours * 3_600_000
  if (!input.cancelledByStudio && startMs - cancelMs < cutoffMs) {
    return {
      restored: false,
      code: 'NETWORK_C6_LATE_CANCEL_FORFEITED',
      usedCreditsAfter: holder.usedCredits,
    }
  }
  const usedAfter = Math.max(0, holder.usedCredits - input.creditsConsumed)
  return {
    restored: true,
    code: 'NETWORK_C6_CREDIT_RESTORED',
    usedCreditsAfter: usedAfter,
  }
}

/**
 * C7: Issuer Refund & Holder Revocation.
 * Only the issuer studio can refund a Network Pass purchase; prevents double benefit when credits were already used.
 */
export function evaluateNetworkPassRefund(input: {
  actingOrganizationId: string
  holder: NetworkPassC5HolderRecord
  settledAmount: string
  currency: string
  policyMode: NetworkPassC7RefundPolicyMode
}): NetworkPassC7RefundDecision {
  const { holder } = input
  if (input.actingOrganizationId !== holder.issuerOrganizationId) {
    throw new NetworkPassLifecycleProtocolError(
      'NETWORK_C7_ISSUER_AUTHORITY_REQUIRED',
      403,
      'Chỉ studio phát hành tại STUVIN mới có thẩm quyền hoàn tiền thẻ liên studio.',
    )
  }
  if (holder.status !== 'ACTIVE') {
    return {
      allowed: false,
      code: 'NETWORK_C7_HOLDER_NOT_ACTIVE',
      refundableAmount: '0.0000',
      currency: input.currency,
      holderStatusAfter: holder.status,
    }
  }

  const settledScaled = parseFixed4(input.settledAmount)
  if (input.policyMode === 'FULL_UNUSED_ONLY') {
    if (holder.usedCredits > 0) {
      return {
        allowed: false,
        code: 'NETWORK_C7_CREDITS_ALREADY_USED',
        refundableAmount: '0.0000',
        currency: input.currency,
        holderStatusAfter: holder.status,
      }
    }
    return {
      allowed: true,
      code: 'NETWORK_C7_FULL_REFUND_APPROVED',
      refundableAmount: formatFixed4(settledScaled),
      currency: input.currency,
      holderStatusAfter: 'REFUNDED',
    }
  }

  if (holder.totalCredits === null || holder.totalCredits <= 0) {
    return {
      allowed: false,
      code: 'NETWORK_C7_UNLIMITED_PASS_PRORATION_UNAVAILABLE',
      refundableAmount: '0.0000',
      currency: input.currency,
      holderStatusAfter: holder.status,
    }
  }

  const remainingCredits = Math.max(0, holder.totalCredits - holder.usedCredits)
  if (remainingCredits === 0) {
    return {
      allowed: false,
      code: 'NETWORK_C7_NO_REMAINING_CREDITS',
      refundableAmount: '0.0000',
      currency: input.currency,
      holderStatusAfter: holder.status,
    }
  }

  const proratedScaled = (settledScaled * BigInt(remainingCredits)) / BigInt(holder.totalCredits)
  return {
    allowed: true,
    code: 'NETWORK_C7_PRORATED_REFUND_APPROVED',
    refundableAmount: formatFixed4(proratedScaled),
    currency: input.currency,
    holderStatusAfter: 'REFUNDED',
  }
}

/**
 * C8: Currency-Isolated Sales, Holder & Cross-Studio Redemption Reconciliation.
 * Never sums amounts across distinct ISO currencies.
 */
export function aggregateNetworkPassReconciliation(input: {
  issuerOrganizationId: string
  sales: readonly NetworkPassC8SalesFact[]
  redemptions: readonly NetworkPassC8RedemptionFact[]
}): NetworkPassC8CurrencyBucket[] {
  const buckets = new Map<
    string,
    {
      totalOrders: number
      activeHolders: number
      pendingOrders: number
      refundedHolders: number
      billed: bigint
      settled: bigint
      refunded: bigint
      totalCreditsConsumed: number
      issuerCredits: number
      partnerCredits: number
    }
  >()

  const ensureBucket = (currency: string) => {
    let b = buckets.get(currency)
    if (!b) {
      b = {
        totalOrders: 0,
        activeHolders: 0,
        pendingOrders: 0,
        refundedHolders: 0,
        billed: 0n,
        settled: 0n,
        refunded: 0n,
        totalCreditsConsumed: 0,
        issuerCredits: 0,
        partnerCredits: 0,
      }
      buckets.set(currency, b)
    }
    return b
  }

  for (const sale of input.sales) {
    if (sale.issuerOrganizationId !== input.issuerOrganizationId) continue
    const b = ensureBucket(sale.currency)
    b.totalOrders += 1
    if (sale.holderStatus === 'ACTIVE') b.activeHolders += 1
    else if (sale.holderStatus === 'PENDING_PAYMENT') b.pendingOrders += 1
    else if (sale.holderStatus === 'REFUNDED') b.refundedHolders += 1
    b.billed += parseFixed4(sale.billedAmount)
    b.settled += parseFixed4(sale.settledAmount)
    b.refunded += parseFixed4(sale.refundedAmount)
  }

  for (const red of input.redemptions) {
    if (red.issuerOrganizationId !== input.issuerOrganizationId || red.restored) continue
    const b = ensureBucket(red.currency)
    b.totalCreditsConsumed += red.creditsConsumed
    if (red.hostOrganizationId === input.issuerOrganizationId) {
      b.issuerCredits += red.creditsConsumed
    } else {
      b.partnerCredits += red.creditsConsumed
    }
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, b]) => ({
      currency,
      totalOrders: b.totalOrders,
      activeHolders: b.activeHolders,
      pendingOrders: b.pendingOrders,
      refundedHolders: b.refundedHolders,
      grossBilledAmount: formatFixed4(b.billed),
      grossSettledAmount: formatFixed4(b.settled),
      grossRefundedAmount: formatFixed4(b.refunded),
      netRetainedAmount: formatFixed4(b.settled - b.refunded),
      totalCreditsConsumed: b.totalCreditsConsumed,
      issuerStudioCreditsConsumed: b.issuerCredits,
      partnerStudioCreditsConsumed: b.partnerCredits,
    }))
}
