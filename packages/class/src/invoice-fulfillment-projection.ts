import type { Prisma } from '@stuvin/db'
import { isBankApplicationPayment, readVerifiedBankApplicationEvidence } from '@stuvin/finance/bank-application-evidence'

export type ClassInvoiceFulfillmentStatus = 'NOT_APPLICABLE' | 'AWAITING_PAYMENT' | 'PROCESSING' | 'CONFIRMED' | 'REVIEW_REQUIRED' | 'EXPIRED' | 'CANCELLED'

/** Read model only: an invoice being PAID is not proof that a seat was granted. */
export async function getClassInvoiceFulfillmentProjection(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; customerProfileId: string; invoiceId: string; classSessionId?: string },
) {
  const { organizationId, customerProfileId, invoiceId, classSessionId } = input
  const [invoice, customer] = await Promise.all([
    tx.invoice.findFirst({ where: { id: invoiceId, organizationId, customerProfileId }, select: { id: true, status: true, amount: true, currency: true, paidAt: true, sourceType: true, sourceId: true, paymentCode: true, pricingSourceType: true, pricingSourceId: true } }),
    tx.customerProfile.findFirst({ where: { id: customerProfileId, organizationId, status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
  ])
  if (!invoice || !customer) return null
  const result = (status: ClassInvoiceFulfillmentStatus, canPay = false, holdExpiresAt: Date | null = null) => ({
    invoice: { id: invoice.id, status: invoice.status, amountExact: invoice.amount.toString(), currency: invoice.currency, paidAt: invoice.paidAt?.toISOString() ?? null, paymentCode: invoice.paymentCode },
    fulfillment: { status, canPay, holdExpiresAt: holdExpiresAt?.toISOString() ?? null },
  })
  if (invoice.sourceType !== 'ENROLLMENT') return classSessionId ? null : result('NOT_APPLICABLE')
  const [checkouts, enrollment] = await Promise.all([
    tx.onlineCheckoutSession.findMany({ where: { organizationId, customerProfileId, invoiceId, sessionType: 'CLASS_ENROLLMENT' }, select: { id: true, classSessionId: true, classScheduleId: true, status: true, holdExpiresAt: true, totalAmount: true, currency: true } }),
    tx.enrollment.findFirst({ where: { id: invoice.sourceId, organizationId, customerProfileId }, select: { id: true, classSessionId: true, classScheduleId: true, status: true, deletedAt: true, enrollmentFeeAmountSnapshot: true, enrollmentFeeCurrencySnapshot: true } }),
  ])
  if (classSessionId && !checkouts.some(c => c.classSessionId === classSessionId) && enrollment?.classSessionId !== classSessionId) return null
  if (['REFUNDED', 'CANCELLED'].includes(invoice.status)) return result('CANCELLED')
  const checkoutSnapshot = checkouts.length === 1 ? checkouts[0] : null
  if (checkoutSnapshot && (!checkoutSnapshot.totalAmount.equals(invoice.amount) || checkoutSnapshot.currency !== invoice.currency
    || invoice.pricingSourceType !== 'CLASS_SCHEDULE' || invoice.pricingSourceId !== checkoutSnapshot.classScheduleId)) return result('REVIEW_REQUIRED')
  const payments = invoice.status === 'PAID' ? await tx.payment.findMany({ where: { organizationId, invoiceId }, select: { id: true, metadata: true } }) : []
  const applied = payments.filter(isBankApplicationPayment)
  const evidence = await readVerifiedBankApplicationEvidence(tx, organizationId, applied)
  const verified = new Set(evidence.map(row => row.paymentId))
  if (applied.some(payment => !verified.has(payment.id))) return result('REVIEW_REQUIRED')
  const [refund, receiptReview, reviews, reviewCases] = await Promise.all([
    tx.refund.findFirst({ where: { organizationId, payment: { organizationId, invoiceId }, status: { in: ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] } }, select: { id: true } }),
    tx.paymentTransaction.findFirst({ where: { organizationId, invoiceId, id: { notIn: evidence.map(row => row.transactionId) }, outcome: { in: ['UNDERPAID', 'OVERPAID', 'UNMATCHED'] } }, select: { id: true } }),
    tx.auditLogBusiness.findMany({ where: { organizationId, entity: 'OnlineCheckoutSession', entityId: { in: checkouts.map(c => c.id) }, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED' }, select: { entityId: true } }),
    tx.classCheckoutReviewCase.findMany({ where: { organizationId, invoiceId, checkoutSessionId: { in: checkouts.map(c => c.id) } }, select: { checkoutSessionId: true, status: true } }),
  ])
  const unresolvedReview = reviewCases.some(c => c.status === 'OPEN') || reviews.some(a => !reviewCases.some(c => c.checkoutSessionId === a.entityId && c.status === 'RESOLVED'))
  if (refund || receiptReview || unresolvedReview || checkouts.length > 1) return result('REVIEW_REQUIRED')
  if (invoice.status === 'PAID') {
    if (!invoice.paidAt) return result('REVIEW_REQUIRED')
    if (enrollment && !enrollment.deletedAt && ['BOOKED', 'ACTIVE', 'ATTENDED'].includes(enrollment.status)
      && (checkouts.length === 0 || checkouts[0]?.status === 'COMPLETED')) {
      if (!enrollment.classSessionId) return result('NOT_APPLICABLE')
      if ((classSessionId && enrollment.classSessionId !== classSessionId)
        || (checkouts[0] && (checkouts[0].classSessionId !== enrollment.classSessionId || checkouts[0].classScheduleId !== enrollment.classScheduleId))
        || !enrollment.enrollmentFeeAmountSnapshot?.equals(invoice.amount) || enrollment.enrollmentFeeCurrencySnapshot !== invoice.currency) return result('REVIEW_REQUIRED')
      const [occurrence, schedule] = await Promise.all([
        tx.classSession.findFirst({ where: { id: enrollment.classSessionId, organizationId, classScheduleId: enrollment.classScheduleId, deletedAt: null, status: { not: 'CANCELLED' } }, select: { id: true } }),
        tx.classSchedule.findFirst({ where: { id: enrollment.classScheduleId, organizationId, deletedAt: null, status: { not: 'CANCELLED' } }, select: { id: true } }),
      ])
      return result(occurrence && schedule ? 'CONFIRMED' : 'CANCELLED')
    }
    if (enrollment && (enrollment.deletedAt || enrollment.status === 'CANCELLED')) return result('CANCELLED')
    if (checkouts.length === 1 && ['HELD', 'EXPIRED'].includes(checkouts[0]!.status)) return result('PROCESSING')
    return result('REVIEW_REQUIRED')
  }
  const checkout = checkouts[0], now = new Date()
  if (!checkout) return result('REVIEW_REQUIRED')
  if (checkout.status === 'COMPLETED') return result('REVIEW_REQUIRED')
  if (checkout.status === 'CANCELLED' || checkout.status === 'FAILED') return result('CANCELLED')
  if (checkout.status !== 'HELD' || !checkout.holdExpiresAt || checkout.holdExpiresAt <= now) return result('EXPIRED', false, checkout.holdExpiresAt)
  if (!checkout.classSessionId || !checkout.classScheduleId) return result('REVIEW_REQUIRED')
  const [occurrence, schedule] = await Promise.all([
    tx.classSession.findFirst({ where: { id: checkout.classSessionId, organizationId, classScheduleId: checkout.classScheduleId, deletedAt: null, status: { in: ['SCHEDULED', 'ONGOING'] }, endsAt: { gt: now } }, select: { id: true } }),
    tx.classSchedule.findFirst({ where: { id: checkout.classScheduleId, organizationId, deletedAt: null, status: { in: ['SCHEDULED', 'ONGOING'] } }, select: { maxCapacity: true } }),
  ])
  if (!occurrence || !schedule) return result('CANCELLED')
  const [confirmed, otherHolds, payment] = await Promise.all([
    tx.enrollment.count({ where: { organizationId, classSessionId: checkout.classSessionId, deletedAt: null, status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED'] } } }),
    tx.onlineCheckoutSession.count({ where: { organizationId, classSessionId: checkout.classSessionId, id: { not: checkout.id }, status: 'HELD', holdExpiresAt: { gt: now } } }),
    tx.payment.findFirst({ where: { organizationId, invoiceId }, select: { id: true } }),
  ])
  if (payment || (schedule.maxCapacity !== null && confirmed + otherHolds >= schedule.maxCapacity)) return result('REVIEW_REQUIRED')
  return result('AWAITING_PAYMENT', true, checkout.holdExpiresAt)
}
