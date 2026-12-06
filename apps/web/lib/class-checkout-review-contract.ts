import { z } from 'zod'
const id = z.string().min(1), date = z.string().datetime(), amount = z.string().regex(/^-?\d+(?:\.\d{1,4})?$/), currency = z.string().regex(/^[A-Z]{3}$/), version = z.number().int().positive()
const review = z.object({ id, invoiceId: id, checkoutSessionId: id, status: z.enum(['OPEN', 'RESOLVED']), initialReason: z.string(), reason: z.string(), version, openedAt: date, updatedAt: date })
const item = review.extend({ paymentCode: z.string(), amountExact: amount, currency, invoiceStatus: z.string(), customerName: z.string().nullable(), className: z.string().nullable() })
const historyItem = z.object({ id, actorUserId: id, actorName: z.string(), note: z.string(), expectedVersion: version, resultVersion: version, outcome: z.enum(['COMPLETED', 'REVIEW_REQUIRED']), reason: z.string().nullable(), enrollmentId: z.string().nullable(), createdAt: date })
const envelope = z.object({ success: z.literal(true), organizationId: id, viewerUserId: id })
export const classReviewListResponse = envelope.extend({ data: z.object({ items: z.array(item), nextCursor: z.string().nullable() }) })
export const classReviewDetailResponse = envelope.extend({ data: z.object({
  review: review.extend({ resolvedAt: date.nullable(), resolvedByUserId: z.string().nullable(), enrollmentId: z.string().nullable() }),
  invoice: z.object({ id, paymentCode: z.string(), amountExact: amount, currency, status: z.string(), paidAt: date.nullable() }),
  checkout: z.object({ id, status: z.string(), classSessionId: z.string().nullable(), classScheduleId: z.string().nullable() }),
  customer: z.object({ id, fullName: z.string(), active: z.boolean() }).nullable(), className: z.string().nullable(),
  occurrence: z.object({ id, startsAt: date, endsAt: date, status: z.string() }).nullable(),
  fulfillment: z.object({ status: z.string(), canPay: z.boolean(), holdExpiresAt: date.nullable() }).nullable(),
  payments: z.array(z.object({ id, amountExact: amount, provider: z.string(), status: z.string(), externalTransactionId: z.string(), receivedAt: date })),
  receipts: z.array(z.object({ id, amountExact: amount, currency, provider: z.string(), externalTransactionId: z.string(), outcome: z.string(), receivedAt: date })),
  refunds: z.array(z.object({ id, amountExact: amount, currency, status: z.string(), createdAt: date })),
  history: z.object({ items: z.array(historyItem), nextBeforeVersion: version.nullable() }), actions: z.object({ canRetry: z.boolean() }),
}) })
const decision = z.object({ commandId: id, caseId: id, version, outcome: z.enum(['COMPLETED', 'REVIEW_REQUIRED']), reason: z.string().nullable(), enrollmentId: z.string().nullable() })
export const classReviewDecisionResponse = envelope.extend({ data: decision.extend({ replayed: z.boolean() }) })
export const classReviewCommandResponse = envelope.extend({ data: decision.extend({ commandKey: z.string(), actorUserId: id, note: z.string(), expectedVersion: version, createdAt: date }) })
export type ClassReviewDetail = z.infer<typeof classReviewDetailResponse>['data']

/** Display every stored decimal digit, including fractional VND, without converting money to Number. */
export function formatClassReviewAmount(value: string, unit: string, locale: string) {
  const match = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(value)
  if (!match || !/^[A-Z]{3}$/.test(unit)) throw new Error('Invalid exact review amount')
  const language = locale.startsWith('en') ? 'en-US' : 'vi-VN'
  const grouped = new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(BigInt(match[2]!))
  const separator = new Intl.NumberFormat(language).formatToParts(1.1).find(part => part.type === 'decimal')?.value ?? '.'
  return `${match[1]}${grouped}${match[3] ? separator + match[3] : ''} ${unit}`
}
export function classReviewReason(reason: string, isEn: boolean) {
  const labels: Record<string, [string, string]> = {
    AMBIGUOUS_CHECKOUT_INVOICE: ['Hóa đơn liên kết nhiều phiên đặt lớp', 'Invoice linked to multiple checkouts'], MISSING_CLASS_OCCURRENCE: ['Thiếu thông tin buổi học', 'Class occurrence missing'], CHECKOUT_TERMINAL_STATE: ['Phiên đặt lớp không còn cho phép hoàn tất', 'Checkout no longer allows completion'], INVOICE_NOT_SETTLED: ['Hóa đơn chưa được thanh toán hợp lệ', 'Invoice is not settled'], COMMERCIAL_SNAPSHOT_CONFLICT: ['Thông tin nghĩa vụ không khớp', 'Commercial snapshot does not match'], CUSTOMER_NOT_ACTIVE: ['Hồ sơ người học không hoạt động', 'Learner profile is inactive'], SETTLEMENT_EVIDENCE_CONFLICT: ['Khoản thu chưa khớp hóa đơn', 'Payment evidence does not match'], PAYMENT_REFUND_PENDING_OR_COMPLETED: ['Khoản thu đang hoặc đã được hoàn tiền', 'Payment has an active or completed refund'], UNSUPPORTED_SETTLEMENT_PROVIDER: ['Nguồn thanh toán cần xác minh', 'Settlement provider needs review'], BANK_RECEIPT_EVIDENCE_CONFLICT: ['Chứng từ ngân hàng chưa khớp', 'Bank receipt does not match'], CLASS_NOT_BOOKABLE: ['Buổi học không còn cho phép đặt chỗ', 'Class is no longer bookable'], CUSTOMER_ALREADY_BOOKED: ['Người học đã có đăng ký', 'Learner already has a booking'], CLASS_CAPACITY_EXCEEDED: ['Buổi học không còn chỗ trống', 'Class capacity is full'],
  }
  return labels[reason]?.[isEn ? 1 : 0] ?? (isEn ? 'Studio review required' : 'Cần studio đối soát')
}
