import type { ClassCheckoutReviewCase, Prisma } from '@stuvin/db'

export const CLASS_CHECKOUT_REVIEW_EVENT = 'class.checkout_fulfillment_review_required'
export const CLASS_CHECKOUT_REVIEW_REASONS = [
  'AMBIGUOUS_CHECKOUT_INVOICE', 'MISSING_CLASS_OCCURRENCE', 'CHECKOUT_TERMINAL_STATE',
  'INVOICE_NOT_SETTLED', 'COMMERCIAL_SNAPSHOT_CONFLICT', 'CUSTOMER_NOT_ACTIVE',
  'SETTLEMENT_EVIDENCE_CONFLICT', 'PAYMENT_REFUND_PENDING_OR_COMPLETED',
  'UNSUPPORTED_SETTLEMENT_PROVIDER', 'BANK_RECEIPT_EVIDENCE_CONFLICT',
  'CLASS_NOT_BOOKABLE', 'CUSTOMER_ALREADY_BOOKED', 'CLASS_CAPACITY_EXCEEDED',
] as const
export type ClassCheckoutReviewReason = typeof CLASS_CHECKOUT_REVIEW_REASONS[number]
export function isClassCheckoutReviewReason(value: unknown): value is ClassCheckoutReviewReason {
  return typeof value === 'string' && (CLASS_CHECKOUT_REVIEW_REASONS as readonly string[]).includes(value)
}

/** Caller holds the invoice command and checkout locks. Automatic observation never advances an operator version. */
export async function openClassCheckoutReview(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; checkoutSessionId: string; invoiceId: string; reason: ClassCheckoutReviewReason },
) {
  const { organizationId, checkoutSessionId, invoiceId } = input
  const existing = await tx.classCheckoutReviewCase.findUnique({ where: { organizationId_checkoutSessionId: { organizationId, checkoutSessionId } } })
  if (existing) {
    if (existing.invoiceId !== invoiceId || existing.status !== 'OPEN') throw new Error('CLASS_REVIEW_CASE_STATE_CONFLICT')
    return existing
  }
  // Preserve the original reason when importing an already acknowledged legacy alert.
  const legacy = await tx.auditLogBusiness.findFirst({ where: { organizationId, entity: 'OnlineCheckoutSession', entityId: checkoutSessionId, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { metadata: true } })
  const metadata = legacy?.metadata
  const reason = metadata && typeof metadata === 'object' && !Array.isArray(metadata) && metadata.invoiceId === invoiceId && isClassCheckoutReviewReason(metadata.reason) ? metadata.reason : input.reason
  return tx.classCheckoutReviewCase.create({ data: { organizationId, checkoutSessionId, invoiceId, initialReason: reason, reason } })
}

export async function publishClassCheckoutReview(
  tx: Prisma.TransactionClient,
  review: ClassCheckoutReviewCase,
  actorId: string,
  paymentId?: string,
) {
  if (!isClassCheckoutReviewReason(review.reason)) throw new Error('CLASS_REVIEW_UNKNOWN_REASON')
  let idempotencyKey = review.version === 1 ? `class-checkout-review:${review.checkoutSessionId}` : `class-checkout-review:${review.checkoutSessionId}:v${review.version}`
  if (review.version === 1) {
    const legacy = await tx.outboxEvent.findUnique({ where: { idempotencyKey, organizationId: review.organizationId }, select: { payload: true } })
    const payload = legacy?.payload
    if (legacy && (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.reviewCaseId !== review.id || payload.reviewVersion !== 1)) idempotencyKey += `:case:${review.id}`
  }
  const inserted = await tx.outboxEvent.createMany({ data: [{
    organizationId: review.organizationId, eventType: CLASS_CHECKOUT_REVIEW_EVENT, aggregateType: 'CHECKOUT_SESSION', aggregateId: review.checkoutSessionId, idempotencyKey,
    payload: { organizationId: review.organizationId, invoiceId: review.invoiceId, checkoutSessionId: review.checkoutSessionId, reviewCaseId: review.id, reviewVersion: review.version, reason: review.reason, ...(paymentId ? { paymentId } : {}) },
  }], skipDuplicates: true })
  if (inserted.count) await tx.auditLogBusiness.create({ data: {
    organizationId: review.organizationId, actorId, entity: 'OnlineCheckoutSession', entityId: review.checkoutSessionId,
    action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED',
    metadata: { invoiceId: review.invoiceId, reviewCaseId: review.id, reviewVersion: review.version, reason: review.reason, ...(paymentId ? { paymentId } : {}) },
  } })
}
