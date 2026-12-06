import { Prisma } from '@prisma/client'
import type { Payment, Refund, RefundReturn } from '@stuvin/db'
import { Money } from './money.ts'
import { readTuitionRefundReturnProof } from './tuition-refund-return-compensation.ts'
import { isBankApplicationPayment, readVerifiedBankApplicationPaymentIds } from './bank-receipt-cash.ts'

export type MemberCashPayment = Pick<Payment,
  'id' | 'organizationId' | 'invoiceId' | 'amount' | 'status' | 'provider' | 'externalTransactionId' | 'metadata'>
export type MemberCashRefund = Pick<Refund,
  'id' | 'organizationId' | 'paymentId' | 'amount' | 'currency' | 'status' | 'provider' | 'providerRefundId' | 'metadata'>
export type MemberCashRefundReturn = Pick<RefundReturn,
  'id' | 'organizationId' | 'refundId' | 'amount' | 'currency' | 'provider' | 'providerRefundId' | 'providerAccountId' | 'proofHash'>
export type MemberCashReviewCode =
  | 'INVALID_INVOICE_CURRENCY' | 'PAYMENT_BINDING_MISMATCH' | 'DUPLICATE_PAYMENT'
  | 'INVALID_PAYMENT_AMOUNT' | 'INVALID_CAPTURE_STATUS' | 'REFUND_BINDING_MISMATCH'
  | 'DUPLICATE_REFUND' | 'DUPLICATE_PROVIDER_REFUND' | 'INVALID_REFUND_AMOUNT' | 'REFUND_CURRENCY_MISMATCH'
  | 'REFUND_PROVIDER_MISMATCH' | 'INVALID_REFUND_STATUS' | 'REFUNDS_EXCEED_CAPTURE'
  | 'REFUND_COMMITMENTS_EXCEED_CAPTURE' | 'UNMATCHED_LEGACY_NEGATIVE_PAYMENT'
  | 'DUPLICATE_LEGACY_REFUND_ADJUSTMENT' | 'LEGACY_CAPTURE_REFUNDED_MISMATCH'
  | 'TUITION_REFUND_RETURN_UNRESOLVED'
  | 'INVALID_REFUND_RETURN' | 'DUPLICATE_REFUND_RETURN' | 'INVALID_BANK_APPLICATION'
export interface MemberCashReview {
  code: MemberCashReviewCode
  recordId: string
}
export interface MemberInvoiceCashBalance {
  currency: string
  captured: Prisma.Decimal
  refunded: Prisma.Decimal
  grossRefunded: Prisma.Decimal
  returned: Prisma.Decimal
  reserved: Prisma.Decimal
  net: Prisma.Decimal
  availableToReserve: Prisma.Decimal
  recognizedLegacyAdjustments: string[]
  requiresReview: boolean
  issues: MemberCashReview[]
}
export class MemberInvoiceCashError extends Error {
  constructor(readonly code: 'INVOICE_SCOPE_REQUIRED' | 'INVOICE_NOT_FOUND') {
    super(code === 'INVOICE_SCOPE_REQUIRED' ? 'An invoice and studio are required' : 'Invoice not found in this studio')
    this.name = 'MemberInvoiceCashError'
  }
}
const object = (value: Prisma.JsonValue | null): Prisma.JsonObject | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null
const money = (amount: Prisma.Decimal, currency: string): Prisma.Decimal | null => {
  try { return new Money(amount, currency).amount } catch { return null }
}

/** Arithmetic over persisted ledger rows. SUCCEEDED is a stored fact, not independent provider verification. */
export function projectMemberInvoiceCash(input: {
  organizationId: string
  invoiceId: string
  currency: string
  payments: readonly MemberCashPayment[]
  refunds: readonly MemberCashRefund[]
  refundReturns?: readonly MemberCashRefundReturn[]
  verifiedBankApplicationPaymentIds?: readonly string[]
  unresolvedTuitionRefundReturnIds?: readonly string[]
}): MemberInvoiceCashBalance {
  if (!input.organizationId?.trim() || !input.invoiceId?.trim()) throw new MemberInvoiceCashError('INVOICE_SCOPE_REQUIRED')
  const zero = () => new Prisma.Decimal(0)
  const result: MemberInvoiceCashBalance = {
    currency: input.currency, captured: zero(), refunded: zero(), grossRefunded: zero(), returned: zero(), reserved: zero(), net: zero(),
    availableToReserve: zero(), recognizedLegacyAdjustments: [], requiresReview: false, issues: [],
  }
  const issue = (code: MemberCashReviewCode, recordId: string) => { result.issues.push({ code, recordId }); result.requiresReview = true }
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    issue('INVALID_INVOICE_CURRENCY', input.invoiceId)
    return result
  }
  for (const id of input.unresolvedTuitionRefundReturnIds ?? []) issue('TUITION_REFUND_RETURN_UNRESOLVED', id)
  const captures = new Map<string, { row: MemberCashPayment; amount: Prisma.Decimal; refunded: Prisma.Decimal; returned: Prisma.Decimal; reserved: Prisma.Decimal }>()
  const verifiedBankApplications = new Set(input.verifiedBankApplicationPaymentIds ?? [])
  const negatives: MemberCashPayment[] = [], paymentIds = new Set<string>()
  for (const row of input.payments) {
    if (paymentIds.has(row.id)) { issue('DUPLICATE_PAYMENT', row.id); continue }
    paymentIds.add(row.id)
    if (row.organizationId !== input.organizationId || row.invoiceId !== input.invoiceId) { issue('PAYMENT_BINDING_MISMATCH', row.id); continue }
    if (isBankApplicationPayment(row) && !verifiedBankApplications.has(row.id)) { issue('INVALID_BANK_APPLICATION', row.id); continue }
    const amount = money(row.amount, input.currency)
    if (!amount?.isFinite() || amount.isZero()) { issue('INVALID_PAYMENT_AMOUNT', row.id); continue }
    if (amount.isNegative()) { negatives.push(row); continue }
    if (!['COMPLETED', 'REFUNDED'].includes(row.status)) { issue('INVALID_CAPTURE_STATUS', row.id); continue }
    captures.set(row.id, { row, amount, refunded: zero(), returned: zero(), reserved: zero() })
    result.captured = result.captured.add(amount)
  }
  const completed = new Map<string, MemberCashRefund>(), refundIds = new Set<string>()
  const providerRefunds = new Set<string>()
  for (const row of input.refunds) {
    if (refundIds.has(row.id)) { issue('DUPLICATE_REFUND', row.id); continue }
    refundIds.add(row.id)
    const capture = captures.get(row.paymentId)
    if (row.organizationId !== input.organizationId || !capture) { issue('REFUND_BINDING_MISMATCH', row.id); continue }
    if (row.currency !== input.currency) { issue('REFUND_CURRENCY_MISMATCH', row.id); continue }
    if (row.provider !== capture.row.provider) { issue('REFUND_PROVIDER_MISMATCH', row.id); continue }
    const amount = money(row.amount, input.currency)
    if (!amount?.isFinite() || amount.lte(0)) { issue('INVALID_REFUND_AMOUNT', row.id); continue }
    if (row.status === 'SUCCEEDED') {
      if (row.providerRefundId) {
        const account = row.provider === 'STRIPE' ? object(row.metadata)?.stripeAccountId : null
        const identity = JSON.stringify([row.provider, account ?? null, row.providerRefundId])
        if (providerRefunds.has(identity)) issue('DUPLICATE_PROVIDER_REFUND', row.id)
        providerRefunds.add(identity)
      }
      completed.set(row.id, row)
      capture.refunded = capture.refunded.add(amount)
      result.grossRefunded = result.grossRefunded.add(amount)
    } else if (row.status === 'REQUESTED' || row.status === 'PROCESSING') {
      capture.reserved = capture.reserved.add(amount)
      result.reserved = result.reserved.add(amount)
    } else if (row.status !== 'FAILED') issue('INVALID_REFUND_STATUS', row.id)
  }
  const returnedRefunds = new Set<string>()
  for (const row of input.refundReturns ?? []) {
    if (returnedRefunds.has(row.refundId)) { issue('DUPLICATE_REFUND_RETURN', row.id); continue }
    returnedRefunds.add(row.refundId)
    const refund = completed.get(row.refundId), capture = refund ? captures.get(refund.paymentId) : undefined
    const amount = money(row.amount, input.currency)
    if (!refund || !capture || row.organizationId !== input.organizationId || row.currency !== input.currency
      || row.provider !== 'STRIPE' || refund.provider !== 'STRIPE' || row.providerRefundId !== refund.providerRefundId
      || !amount?.isFinite() || !amount.gt(0) || !amount.eq(refund.amount) || !/^[a-f0-9]{64}$/.test(row.proofHash)
      || !row.providerAccountId || row.providerAccountId !== object(refund.metadata)?.stripeAccountId
      || row.providerAccountId !== object(capture.row.metadata)?.stripeAccountId) {
      issue('INVALID_REFUND_RETURN', row.id); continue
    }
    capture.returned = capture.returned.add(amount); result.returned = result.returned.add(amount)
  }
  // Only the exact old Stripe correction envelope can be recognized. Opaque
  // negative payments remain visible as reconciliation issues; no rows are rewritten.
  const matched = new Set<string>()
  for (const row of negatives) {
    const metadata = object(row.metadata), refundId = metadata?.refundId
    const refund = typeof refundId === 'string' ? completed.get(refundId) : undefined
    const capture = refund ? captures.get(refund.paymentId) : undefined
    const account = metadata?.stripeAccountId, refundMetadata = refund ? object(refund.metadata) : null
    const captureMetadata = capture ? object(capture.row.metadata) : null
    const valid = row.provider === 'STRIPE' && row.status === 'COMPLETED' && refund?.provider === 'STRIPE'
      && typeof account === 'string' && account.length > 0 && refund.providerRefundId
      && refundMetadata?.stripeAccountId === account && captureMetadata?.stripeAccountId === account
      && metadata?.originalPaymentId === refund.paymentId && metadata.currency === input.currency
      && row.externalTransactionId === `${account}:refund:${refund.providerRefundId}`
      && row.amount.eq(refund.amount.neg())
    if (!valid || !refund) { issue('UNMATCHED_LEGACY_NEGATIVE_PAYMENT', row.id); continue }
    if (matched.has(refund.id)) { issue('DUPLICATE_LEGACY_REFUND_ADJUSTMENT', row.id); continue }
    matched.add(refund.id); result.recognizedLegacyAdjustments.push(row.id)
  }
  for (const { row, amount, refunded, returned, reserved } of captures.values()) {
    const effectiveRefunded = refunded.sub(returned)
    if (effectiveRefunded.gt(amount) || effectiveRefunded.lt(0)) issue('REFUNDS_EXCEED_CAPTURE', row.id)
    if (effectiveRefunded.add(reserved).gt(amount)) issue('REFUND_COMMITMENTS_EXCEED_CAPTURE', row.id)
    if (row.status === 'REFUNDED' && !refunded.eq(amount) && returned.isZero()) issue('LEGACY_CAPTURE_REFUNDED_MISMATCH', row.id)
  }
  result.refunded = result.grossRefunded.sub(result.returned)
  result.net = result.captured.sub(result.refunded)
  result.availableToReserve = result.net.sub(result.reserved)
  return result
}

/** Read actual PostgreSQL rows in the caller's tenant transaction. Writers must acquire the invoice/payment fence first. */
export async function readMemberInvoiceCashBalance(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; invoiceId: string },
): Promise<MemberInvoiceCashBalance> {
  if (!input.organizationId?.trim() || !input.invoiceId?.trim()) throw new MemberInvoiceCashError('INVOICE_SCOPE_REQUIRED')
  const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, organizationId: input.organizationId }, select: { currency: true } })
  if (!invoice) throw new MemberInvoiceCashError('INVOICE_NOT_FOUND')
  const [payments, refunds, refundReturns, tuitionReturns] = await Promise.all([
    tx.payment.findMany({ where: { organizationId: input.organizationId, invoiceId: input.invoiceId }, select: {
      id: true, organizationId: true, invoiceId: true, amount: true, status: true, provider: true, externalTransactionId: true, metadata: true,
    } }),
    tx.refund.findMany({ where: { organizationId: input.organizationId, payment: { organizationId: input.organizationId, invoiceId: input.invoiceId } }, select: {
      id: true, organizationId: true, paymentId: true, amount: true, currency: true, status: true, provider: true, providerRefundId: true, metadata: true,
    } }),
    tx.refundReturn.findMany({ where: { organizationId: input.organizationId, refund: { payment: { organizationId: input.organizationId, invoiceId: input.invoiceId } } } }),
    readTuitionRefundReturnProof(tx, input.organizationId, [input.invoiceId]),
  ])
  const verifiedBankApplicationPaymentIds = await readVerifiedBankApplicationPaymentIds(tx, input.organizationId, payments)
  return projectMemberInvoiceCash({ ...input, currency: invoice.currency, payments, refunds, refundReturns, verifiedBankApplicationPaymentIds,
    unresolvedTuitionRefundReturnIds: tuitionReturns.resolutions.filter(row => row.status !== 'COMPENSATED').map(row => row.refundReturnId) })
}
