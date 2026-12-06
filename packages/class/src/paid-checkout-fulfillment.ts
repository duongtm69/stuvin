import { createHash } from 'node:crypto'
import { z } from 'zod'
import { Prisma } from '@stuvin/db'
import { isBankApplicationPayment, readVerifiedBankApplicationPaymentIds } from '@stuvin/finance/bank-application-evidence'
import { openClassCheckoutReview, publishClassCheckoutReview, type ClassCheckoutReviewReason } from './checkout-review-evidence.ts'
import { requireClassCheckoutReviewAccess } from './checkout-review-access.ts'
import { acquireSessionLock, finalizeBookingPayment, getOccurrenceOccupancyAndCapacity } from './canonical-booking.ts'

export const CLASS_CHECKOUT_FULFILLMENT_EVENT = 'class.checkout_fulfillment'
export { CLASS_CHECKOUT_REVIEW_EVENT } from './checkout-review-evidence.ts'

export type PaidCheckoutFulfillmentResult =
  | { outcome: 'NOT_APPLICABLE' }
  | { outcome: 'COMPLETED'; checkoutSessionId: string; enrollmentId?: string }
  | { outcome: 'REVIEW_REQUIRED'; checkoutSessionIds: string[]; reason: string }

/** Payment is already committed. Fulfillment never creates, changes or fabricates money. */
export async function fulfillSettledClassInvoice(
  tx: Prisma.TransactionClient,
  params: { organizationId: string; invoiceId: string; paymentId?: string },
): Promise<PaidCheckoutFulfillmentResult> {
  return fulfillSettledClassInvoiceCore(tx, params)
}

async function fulfillSettledClassInvoiceCore(
  tx: Prisma.TransactionClient,
  params: { organizationId: string; invoiceId: string; paymentId?: string },
  retry?: { caseId: string; checkoutSessionId: string; actorUserId: string },
): Promise<PaidCheckoutFulfillmentResult> {
  const { organizationId, invoiceId, paymentId } = params
  // Serialize all commands for an invoice, including ambiguous legacy checkout links.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${organizationId}:invoice-fulfillment:${invoiceId}`}))`
  const candidates = await tx.onlineCheckoutSession.findMany({
    where: { organizationId, invoiceId, sessionType: 'CLASS_ENROLLMENT' }, orderBy: { id: 'asc' },
  })
  if (candidates.length === 0) return { outcome: 'NOT_APPLICABLE' }
  for (const candidate of candidates) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${organizationId}:checkout:${candidate.id}`}))`
  }
  // Portal confirmation uses checkout -> occurrence -> invoice as well.
  for (const sessionId of [...new Set(candidates.flatMap(s => s.classSessionId ? [s.classSessionId] : []))].sort()) {
    await acquireSessionLock(tx, organizationId, sessionId)
  }
  await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
  const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId } })
  if (!invoice) throw new Error('CLASS_FULFILLMENT_INVOICE_NOT_FOUND')
  if (paymentId && !await tx.payment.findFirst({ where: { id: paymentId, invoiceId, organizationId } })) {
    throw new Error('CLASS_FULFILLMENT_PAYMENT_ENVELOPE_CONFLICT')
  }

  const review = async (reason: ClassCheckoutReviewReason): Promise<PaidCheckoutFulfillmentResult> => {
    let resultReason: string = reason
    for (const candidate of candidates) {
      await tx.onlineCheckoutSession.updateMany({ where: { id: candidate.id, organizationId, invoiceId, status: { notIn: ['COMPLETED', 'CANCELLED'] } }, data: { status: 'FAILED' } })
      // The operator command owns its version/result. Automatic observations
      // only create the initial case and never alter a committed operator version.
      if (retry?.checkoutSessionId === candidate.id) continue
      const reviewCase = await openClassCheckoutReview(tx, { organizationId, invoiceId, checkoutSessionId: candidate.id, reason })
      await publishClassCheckoutReview(tx, reviewCase, 'system:class-fulfillment', paymentId)
      if (candidates.length === 1) resultReason = reviewCase.reason
    }
    return { outcome: 'REVIEW_REQUIRED', checkoutSessionIds: candidates.map(s => s.id), reason: resultReason }
  }
  if (candidates.length !== 1) return review('AMBIGUOUS_CHECKOUT_INVOICE')
  const candidate = candidates[0]!
  const checkout = await tx.onlineCheckoutSession.findFirstOrThrow({ where: { id: candidate.id, organizationId, invoiceId } })
  if (checkout.classSessionId !== candidate.classSessionId || checkout.classScheduleId !== candidate.classScheduleId) throw new Error('CLASS_FULFILLMENT_CHECKOUT_CHANGED')
  if (!checkout.classSessionId || !checkout.classScheduleId) return review('MISSING_CLASS_OCCURRENCE')
  // Completed fulfillment is historical: never recreate a booking cancelled afterwards.
  if (checkout.status === 'COMPLETED' && !retry) return { outcome: 'COMPLETED', checkoutSessionId: checkout.id }
  if (retry && checkout.id !== retry.checkoutSessionId) throw new Error('CLASS_REVIEW_CHECKOUT_CONFLICT')
  if (!['HELD', 'EXPIRED', ...(retry ? ['FAILED', 'COMPLETED'] : [])].includes(checkout.status)) return review('CHECKOUT_TERMINAL_STATE')
  if (invoice.status !== 'PAID' || !invoice.paidAt || !invoice.amount.gt(0)) return review('INVOICE_NOT_SETTLED')
  const completedEnrollment = retry && checkout.status === 'COMPLETED' ? await tx.enrollment.findFirst({ where: { id: invoice.sourceId, organizationId, customerProfileId: checkout.customerProfileId, classSessionId: checkout.classSessionId, classScheduleId: checkout.classScheduleId, deletedAt: null, status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED'] } } }) : null
  if (retry && checkout.status === 'COMPLETED' && !completedEnrollment) return review('CHECKOUT_TERMINAL_STATE')
  if (invoice.sourceType !== 'ENROLLMENT' || invoice.customerProfileId !== checkout.customerProfileId
    || invoice.pricingSourceType !== 'CLASS_SCHEDULE' || invoice.pricingSourceId !== checkout.classScheduleId
    || (![checkout.classSessionId, checkout.classScheduleId].includes(invoice.sourceId) && completedEnrollment?.id !== invoice.sourceId)
    || !/^[A-Z]{3}$/.test(invoice.currency) || invoice.currency !== checkout.currency || !invoice.amount.equals(checkout.totalAmount)) return review('COMMERCIAL_SNAPSHOT_CONFLICT')
  const customer = await tx.customerProfile.findFirst({ where: { id: checkout.customerProfileId, organizationId, deletedAt: null, status: 'ACTIVE' }, select: { id: true } })
  if (!customer) return review('CUSTOMER_NOT_ACTIVE')
  // Refund requests lock their parent payment. Recheck refunds after taking the
  // same locks so a committed refund reservation cannot be used to grant a seat.
  await tx.$queryRaw`SELECT id FROM payments WHERE "invoiceId"=${invoiceId} AND "organizationId"=${organizationId} ORDER BY id FOR UPDATE`
  const payments = await tx.payment.findMany({ where: { invoiceId, organizationId }, include: {
    refunds: { where: { organizationId, status: { in: ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] } }, select: { id: true } },
  } })
  if (payments.some(payment => payment.refunds.length > 0)) return review('PAYMENT_REFUND_PENDING_OR_COMPLETED')
  const total = payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0))
  if (payments.length === 0 || payments.some(p => p.status !== 'COMPLETED' || !p.amount.gt(0)) || !total.equals(invoice.amount)) return review('SETTLEMENT_EVIDENCE_CONFLICT')
  if (payments.some(p => !['SEPAY', 'MANUAL'].includes(p.provider))) return review('UNSUPPORTED_SETTLEMENT_PROVIDER')
  const bankPayments = payments.filter(p => p.provider === 'SEPAY')
  if (bankPayments.length) {
    const applied = bankPayments.filter(isBankApplicationPayment)
    const verified = new Set(await readVerifiedBankApplicationPaymentIds(tx, organizationId, applied))
    if (applied.some(p => !verified.has(p.id))) return review('BANK_RECEIPT_EVIDENCE_CONFLICT')
    const legacy = bankPayments.filter(p => !isBankApplicationPayment(p))
    const receipts = legacy.length ? await tx.paymentTransaction.findMany({ where: { organizationId, invoiceId, provider: 'SEPAY', externalTransactionId: { in: legacy.map(p => p.externalTransactionId) }, outcome: 'EXACT' } }) : []
    if (legacy.some(p => !receipts.some(r => r.externalTransactionId === p.externalTransactionId && r.currency === invoice.currency && r.amount.equals(p.amount)))) return review('BANK_RECEIPT_EVIDENCE_CONFLICT')
  }
  const session = await tx.classSession.findFirst({ where: { id: checkout.classSessionId, organizationId, classScheduleId: checkout.classScheduleId, deletedAt: null } })
  const schedule = await tx.classSchedule.findFirst({ where: { id: checkout.classScheduleId, organizationId, deletedAt: null } })
  if (completedEnrollment) {
    if (!session || !schedule || session.status === 'CANCELLED' || schedule.status === 'CANCELLED' || !completedEnrollment.enrollmentFeeAmountSnapshot?.equals(invoice.amount) || completedEnrollment.enrollmentFeeCurrencySnapshot !== invoice.currency) return review('COMMERCIAL_SNAPSHOT_CONFLICT')
    return { outcome: 'COMPLETED', checkoutSessionId: checkout.id, enrollmentId: completedEnrollment.id }
  }
  if (!session || !schedule || !['SCHEDULED', 'ONGOING'].includes(session.status) || !['SCHEDULED', 'ONGOING'].includes(schedule.status) || session.endsAt <= new Date()) return review('CLASS_NOT_BOOKABLE')
  const existing = await tx.enrollment.findFirst({ where: {
    organizationId, customerProfileId: checkout.customerProfileId, classSessionId: checkout.classSessionId,
    status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'WAITLISTED'] }, deletedAt: null,
  } })
  if (existing) return review('CUSTOMER_ALREADY_BOOKED')
  const capacity = await getOccurrenceOccupancyAndCapacity(tx, organizationId, checkout.classSessionId, checkout.classScheduleId)
  const otherHolds = await tx.onlineCheckoutSession.count({ where: {
    organizationId, classSessionId: checkout.classSessionId, id: { not: checkout.id },
    status: 'HELD', holdExpiresAt: { gt: new Date() },
  } })
  if (capacity.maxCapacity !== null && capacity.confirmedCount + otherHolds >= capacity.maxCapacity) return review('CLASS_CAPACITY_EXCEEDED')
  // Explicit authorized retry reopens the booking only after every paid/refund/seat guard passed.
  // This intermediate state commits only together with enrollment, case resolution and immutable command.
  if (retry && checkout.status === 'FAILED') await tx.onlineCheckoutSession.update({ where: { id: checkout.id, organizationId }, data: { status: 'HELD' } })
  const result = await finalizeBookingPayment(tx, { organizationId, checkoutSessionId: checkout.id })
  if (!result.success || !result.enrollment) throw new Error('CLASS_FULFILLMENT_COMMIT_FAILED')
  await tx.outboxEvent.create({ data: {
    organizationId, eventType: 'class.enrollment_activated', aggregateType: 'ENROLLMENT', aggregateId: result.enrollment.id,
    idempotencyKey: `class-checkout-fulfilled:${checkout.id}`,
    payload: { organizationId, customerProfileId: checkout.customerProfileId, enrollmentId: result.enrollment.id, checkoutSessionId: checkout.id, invoiceId },
  } })
  await tx.auditLogBusiness.create({ data: {
    organizationId, actorId: retry?.actorUserId ?? 'system:class-fulfillment', entity: 'OnlineCheckoutSession', entityId: checkout.id,
    action: 'CLASS_CHECKOUT_FULFILLED', metadata: { invoiceId, enrollmentId: result.enrollment.id, ...(paymentId ? { paymentId } : {}), ...(retry ? { reviewCaseId: retry.caseId } : {}) },
  } })
  return { outcome: 'COMPLETED', checkoutSessionId: checkout.id, enrollmentId: result.enrollment.id }
}


export class ClassCheckoutReviewError extends Error {
  constructor(readonly code: string, readonly status: 400 | 404 | 409, message: string) { super(message); this.name = 'ClassCheckoutReviewError' }
}

const retryReviewSchema = z.object({
  organizationId: z.string().min(1).max(200), actorUserId: z.string().min(1).max(200),
  caseId: z.string().min(1).max(200), commandKey: z.string().regex(/^[A-Za-z0-9:_-]{8,100}$/),
  expectedVersion: z.number().int().min(1).max(2147483646),
  note: z.string().transform(value => value.normalize('NFC').trim()).pipe(z.string().min(5).max(2000)),
}).strict()

/** Trusted session actor; all permissions are checked again inside the app-role transaction. */
export async function retryClassCheckoutReview(
  tx: Prisma.TransactionClient,
  input: z.input<typeof retryReviewSchema>,
) {
  const parsed = retryReviewSchema.parse(input)
  const { organizationId, actorUserId, caseId, commandKey, expectedVersion, note } = parsed
  await requireClassCheckoutReviewAccess(tx, organizationId, actorUserId, 'finance.write', true)
  // A key is tenant-wide: serialize before invoice locks so concurrent reuse
  // against different cases cannot perform conflicting work before detection.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${organizationId}:class-review-command:${commandKey}`}))`
  const requestHash = createHash('sha256').update(JSON.stringify({ protocolVersion: 1, organizationId, actorUserId, caseId, expectedVersion, note })).digest('hex')
  const previous = await tx.classCheckoutReviewCommand.findUnique({ where: { organizationId_commandKey: { organizationId, commandKey } } })
  if (previous) {
    if (previous.requestHash !== requestHash || previous.caseId !== caseId || previous.actorUserId !== actorUserId) throw new ClassCheckoutReviewError('CLASS_REVIEW_IDEMPOTENCY_CONFLICT', 409, 'The command key was already used for another decision.')
    return { replayed: true, commandId: previous.id, caseId, version: previous.resultVersion, outcome: previous.outcome, reason: previous.reason, enrollmentId: previous.enrollmentId }
  }
  const discovered = await tx.classCheckoutReviewCase.findFirst({ where: { id: caseId, organizationId } })
  if (!discovered) throw new ClassCheckoutReviewError('CLASS_REVIEW_NOT_FOUND', 404, 'Review case not found.')
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${organizationId}:invoice-fulfillment:${discovered.invoiceId}`}))`
  await tx.$queryRaw`SELECT id FROM class_checkout_review_cases WHERE id=${caseId} AND "organizationId"=${organizationId} FOR UPDATE`
  const reviewCase = await tx.classCheckoutReviewCase.findFirstOrThrow({ where: { id: caseId, organizationId } })
  if (reviewCase.status !== 'OPEN' || reviewCase.version !== expectedVersion) throw new ClassCheckoutReviewError('CLASS_REVIEW_VERSION_CONFLICT', 409, 'The review changed. Refresh it before submitting another decision.')
  const checkout = await tx.onlineCheckoutSession.findFirst({ where: { id: reviewCase.checkoutSessionId, invoiceId: reviewCase.invoiceId, organizationId, sessionType: 'CLASS_ENROLLMENT' } })
  if (!checkout) throw new ClassCheckoutReviewError('CLASS_REVIEW_CHECKOUT_CONFLICT', 409, 'The review obligation no longer matches its checkout.')
  const result = await fulfillSettledClassInvoiceCore(tx, { organizationId, invoiceId: reviewCase.invoiceId }, { caseId, checkoutSessionId: checkout.id, actorUserId })
  if (result.outcome === 'NOT_APPLICABLE' || (result.outcome === 'COMPLETED' && !result.enrollmentId)) throw new ClassCheckoutReviewError('CLASS_REVIEW_CHECKOUT_CONFLICT', 409, 'The actual enrollment could not be verified.')
  const version = expectedVersion + 1
  const resolved = result.outcome === 'COMPLETED'
  const updated = await tx.classCheckoutReviewCase.update({ where: { id: caseId, organizationId }, data: {
    version, ...(resolved ? { status: 'RESOLVED', enrollmentId: result.enrollmentId!, resolvedAt: new Date(), resolvedByUserId: actorUserId } : { reason: result.reason }),
  } })
  const command = await tx.classCheckoutReviewCommand.create({ data: {
    organizationId, caseId, actorUserId, commandKey, requestHash, expectedVersion, resultVersion: version, note,
    outcome: resolved ? 'COMPLETED' : 'REVIEW_REQUIRED', reason: resolved ? null : result.reason,
    enrollmentId: resolved ? result.enrollmentId! : null,
  } })
  await tx.auditLogBusiness.create({ data: {
    organizationId, actorId: actorUserId, entity: 'ClassCheckoutReviewCase', entityId: caseId,
    action: resolved ? 'CLASS_CHECKOUT_REVIEW_RESOLVED' : 'CLASS_CHECKOUT_REVIEW_RETRY_REQUIRES_REVIEW',
    metadata: { invoiceId: reviewCase.invoiceId, checkoutSessionId: checkout.id, commandId: command.id, expectedVersion, resultVersion: version, previousCheckoutStatus: checkout.status, outcome: command.outcome, reason: command.reason, enrollmentId: command.enrollmentId, note },
  } })
  if (!resolved) await publishClassCheckoutReview(tx, updated, actorUserId)
  return { replayed: false, commandId: command.id, caseId, version, outcome: command.outcome, reason: command.reason, enrollmentId: command.enrollmentId }
}
