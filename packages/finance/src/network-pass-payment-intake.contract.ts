import { createHash } from 'node:crypto'
import { Prisma } from '@stuvin/db'
import {
  NetworkProviderAmountError,
  createDeclaredIntegerAmountConverter,
  createKnownNetworkAmountConverter,
} from './network-pass-provider-amount.ts'
import { NETWORK_PURCHASE_CURRENCY_SCALES } from './network-pass-provider-currency-registry-v1.ts'

export class NetworkPassPaymentIntakeError extends Error {
  constructor(
    readonly code = 'NETWORK_C4_INPUT_INVALID',
    readonly status = 400,
    message = 'Chứng từ thanh toán thẻ liên studio chưa hợp lệ tại STUVIN.',
  ) {
    super(message)
    this.name = 'NetworkPassPaymentIntakeError'
  }
}

export type NetworkPassPaymentChannel =
  | 'ISSUER_MANUAL_ATTESTATION_V1'
  | 'SEPAY_VND_RECEIPT_V1'
  | 'STRIPE_CONNECT_ISSUER_V1'
  | 'ZERO_PRICE_NO_PAYMENT_V1'

export type NetworkPassPaymentIntakeOutcome =
  | 'SETTLED_EXACT'
  | 'RECONCILIATION_REQUIRED'
  | 'REJECTED'

export type NetworkPassPaymentDeviationReason =
  | 'NONE'
  | 'UNDERPAID'
  | 'OVERPAID'
  | 'LATE_AFTER_EXPIRY'
  | 'DUPLICATE_PROVIDER_EVENT'
  | 'UNKNOWN_INVOICE_OR_CODE'
  | 'SELLER_ACCOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'SIGNATURE_INVALID'
  | 'PROVIDER_CERTIFICATION_REQUIRED'

export interface NetworkPassC3PurchaseOrderTarget {
  purchaseCommandId: string
  issuerOrganizationId: string
  passId: string
  buyerCustomerProfileId: string
  beneficiaryCustomerProfileId: string
  invoiceId: string
  checkoutSessionId: string
  paymentCode: string
  totalAmount: string
  currency: string
  quoteHash: string
  termsHash: string
  holdExpiresAt: string | null
}

export interface NetworkPassPaymentIntakeEvidence {
  channel: NetworkPassPaymentChannel
  providerEventId: string
  accountOrganizationId: string
  paymentCode: string | null
  invoiceId: string | null
  rawAmount: string | number | bigint
  rawAmountFormat: 'MAJOR_DECIMAL' | 'PROVIDER_MINOR_INTEGER'
  currency: string
  receivedAt: string
  signatureVerified: boolean
  providerCertified: boolean
  attestedByActorId: string | null
  manualMethod: 'CASH' | 'BANK_TRANSFER_MANUAL' | null
}

export interface NetworkPassPaymentEvaluation {
  outcome: NetworkPassPaymentIntakeOutcome
  reason: NetworkPassPaymentDeviationReason
  canActivateHolder: boolean
  purchaseCommandId: string | null
  issuerOrganizationId: string
  invoiceId: string | null
  channel: NetworkPassPaymentChannel
  providerEventId: string
  currency: string
  expectedCanonicalAmount: string | null
  receivedCanonicalAmount: string
  receivedProviderMinorUnits: string
  evidenceHash: string
  evaluatedAt: string
}

export function computeNetworkPassPaymentEvidenceHash(input: {
  issuerOrganizationId: string
  purchaseCommandId: string | null
  invoiceId: string | null
  channel: NetworkPassPaymentChannel
  providerEventId: string
  currency: string
  receivedCanonicalAmount: string
  receivedProviderMinorUnits: string
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        issuerOrganizationId: input.issuerOrganizationId,
        purchaseCommandId: input.purchaseCommandId,
        invoiceId: input.invoiceId,
        channel: input.channel,
        providerEventId: input.providerEventId,
        currency: input.currency,
        receivedCanonicalAmount: input.receivedCanonicalAmount,
        receivedProviderMinorUnits: input.receivedProviderMinorUnits,
      }),
    )
    .digest('hex')
}

function normalizeMajorToFixed4(rawAmount: string | number | bigint): string {
  const str = typeof rawAmount === 'bigint' ? rawAmount.toString() : String(rawAmount).trim()
  if (!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/u.test(str)) {
    throw new NetworkPassPaymentIntakeError('AMOUNT_CANONICAL_INVALID', 400)
  }
  const [whole, frac = ''] = str.split('.')
  return `${whole!}.${frac.padEnd(4, '0')}`
}

export function evaluateNetworkPassPaymentIntake(
  target: NetworkPassC3PurchaseOrderTarget | null,
  evidence: NetworkPassPaymentIntakeEvidence,
  options?: {
    alreadyProcessedEventIds?: ReadonlySet<string>
    evaluatedAt?: string
  },
): NetworkPassPaymentEvaluation {
  const evaluatedAt = options?.evaluatedAt ?? new Date().toISOString()
  const currency = evidence.currency.trim().toUpperCase()
  const recordedScale = NETWORK_PURCHASE_CURRENCY_SCALES[currency]
  if (recordedScale === undefined) {
    throw new NetworkPassPaymentIntakeError('AMOUNT_CURRENCY_UNRECOGNIZED', 400)
  }

  let receivedCanonicalAmount: string
  let receivedProviderMinorUnits: string
  try {
    const converter =
      evidence.channel === 'SEPAY_VND_RECEIPT_V1' && currency === 'VND'
        ? createKnownNetworkAmountConverter('SEPAY_VND_RECEIPT_V1')
        : createDeclaredIntegerAmountConverter({
            kind: 'EXACT_INTEGER_V1',
            policyId: `C4_${evidence.channel}_${currency}`,
            version: 1,
            operation: 'RECEIPT',
            currency,
            requestExponent: recordedScale,
            quantumUnits: '1',
            minimumUnits: evidence.channel === 'ZERO_PRICE_NO_PAYMENT_V1' ? '0' : '1',
            maximumUnits: '9007199254740991',
          })

    if (evidence.rawAmountFormat === 'PROVIDER_MINOR_INTEGER') {
      const unitsStr = typeof evidence.rawAmount === 'bigint' ? evidence.rawAmount.toString() : String(evidence.rawAmount).trim()
      const decoded = converter.decode({
        policyId: converter.policy.policyId,
        policyVersion: 1,
        operation: 'RECEIPT',
        registryVersion: 1,
        currency,
        recordedScale,
        requestExponent: converter.policy.requestExponent,
        units: unitsStr,
      })
      receivedCanonicalAmount = decoded.amount
      receivedProviderMinorUnits = unitsStr
    } else {
      const canonicalMajor = normalizeMajorToFixed4(evidence.rawAmount)
      const encoded = converter.encode({
        registryVersion: 1,
        currency,
        scale: recordedScale,
        amount: canonicalMajor,
      })
      receivedCanonicalAmount = canonicalMajor
      receivedProviderMinorUnits = encoded.units
    }
  } catch (err) {
    if (err instanceof NetworkPassPaymentIntakeError) throw err
    if (err instanceof NetworkProviderAmountError) {
      throw new NetworkPassPaymentIntakeError(err.code, 400, err.message)
    }
    throw err
  }

  const buildResult = (
    outcome: NetworkPassPaymentIntakeOutcome,
    reason: NetworkPassPaymentDeviationReason,
  ): NetworkPassPaymentEvaluation => {
    const issuerOrganizationId = target?.issuerOrganizationId ?? evidence.accountOrganizationId
    const purchaseCommandId = target?.purchaseCommandId ?? null
    const invoiceId = target?.invoiceId ?? evidence.invoiceId
    const evidenceHash = computeNetworkPassPaymentEvidenceHash({
      issuerOrganizationId,
      purchaseCommandId,
      invoiceId,
      channel: evidence.channel,
      providerEventId: evidence.providerEventId,
      currency,
      receivedCanonicalAmount,
      receivedProviderMinorUnits,
    })
    return {
      outcome,
      reason,
      canActivateHolder: outcome === 'SETTLED_EXACT' && reason === 'NONE',
      purchaseCommandId,
      issuerOrganizationId,
      invoiceId,
      channel: evidence.channel,
      providerEventId: evidence.providerEventId,
      currency,
      expectedCanonicalAmount: target ? new Prisma.Decimal(target.totalAmount).toFixed(4) : null,
      receivedCanonicalAmount,
      receivedProviderMinorUnits,
      evidenceHash,
      evaluatedAt,
    }
  }

  if (!evidence.signatureVerified) {
    return buildResult('REJECTED', 'SIGNATURE_INVALID')
  }

  if (evidence.channel === 'STRIPE_CONNECT_ISSUER_V1' && !evidence.providerCertified) {
    return buildResult('REJECTED', 'PROVIDER_CERTIFICATION_REQUIRED')
  }

  if (options?.alreadyProcessedEventIds?.has(evidence.providerEventId)) {
    return buildResult('REJECTED', 'DUPLICATE_PROVIDER_EVENT')
  }

  if (!target) {
    return buildResult('RECONCILIATION_REQUIRED', 'UNKNOWN_INVOICE_OR_CODE')
  }

  if (evidence.accountOrganizationId !== target.issuerOrganizationId) {
    return buildResult('REJECTED', 'SELLER_ACCOUNT_MISMATCH')
  }

  if (evidence.invoiceId && evidence.invoiceId !== target.invoiceId) {
    return buildResult('RECONCILIATION_REQUIRED', 'UNKNOWN_INVOICE_OR_CODE')
  }

  if (evidence.paymentCode && evidence.paymentCode !== target.paymentCode) {
    return buildResult('RECONCILIATION_REQUIRED', 'UNKNOWN_INVOICE_OR_CODE')
  }

  if (currency !== target.currency) {
    return buildResult('REJECTED', 'CURRENCY_MISMATCH')
  }

  if (evidence.channel === 'SEPAY_VND_RECEIPT_V1' && currency !== 'VND') {
    return buildResult('REJECTED', 'CURRENCY_MISMATCH')
  }

  const expectedDec = new Prisma.Decimal(target.totalAmount)
  const receivedDec = new Prisma.Decimal(receivedCanonicalAmount)

  if (evidence.channel === 'ZERO_PRICE_NO_PAYMENT_V1') {
    if (!expectedDec.eq(0) || !receivedDec.eq(0)) {
      return buildResult('REJECTED', 'UNDERPAID')
    }
    return buildResult('SETTLED_EXACT', 'NONE')
  }

  if (evidence.channel === 'ISSUER_MANUAL_ATTESTATION_V1') {
    if (!evidence.attestedByActorId || !evidence.manualMethod) {
      throw new NetworkPassPaymentIntakeError('NETWORK_C4_MANUAL_ATTESTATION_ACTOR_REQUIRED', 400)
    }
  }

  if (receivedDec.lt(expectedDec)) {
    return buildResult('RECONCILIATION_REQUIRED', 'UNDERPAID')
  }
  if (receivedDec.gt(expectedDec)) {
    return buildResult('RECONCILIATION_REQUIRED', 'OVERPAID')
  }

  if (target.holdExpiresAt) {
    const receivedTime = Date.parse(evidence.receivedAt)
    const expiryTime = Date.parse(target.holdExpiresAt)
    if (!Number.isNaN(receivedTime) && !Number.isNaN(expiryTime) && receivedTime > expiryTime) {
      return buildResult('RECONCILIATION_REQUIRED', 'LATE_AFTER_EXPIRY')
    }
  }

  return buildResult('SETTLED_EXACT', 'NONE')
}
