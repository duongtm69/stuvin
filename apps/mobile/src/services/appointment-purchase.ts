import { z } from 'zod'
import type { CustomerAppointmentPurchaseView } from '@stuvin/api-client'
import { authService } from './auth'

const text = z.string().min(1).max(1000)
const amount = z.string().regex(/^-?\d+\.\d{4}$/)
const currency = z.string().regex(/^[A-Z]{3}$/)
const purchaseView: z.ZodType<CustomerAppointmentPurchaseView> = z.object({
  organizationId: text, viewerUserId: text, viewerSessionId: text, appointmentId: text, appointmentStatus: text,
  totalAmount: amount.nullable(), currency: currency.nullable(),
  state: z.enum(['UNPAID', 'AWAITING_APPROVAL', 'NO_PAYMENT_REQUIRED', 'NOT_PAYABLE', 'PENDING', 'PAID', 'CANCELLED', 'REVIEW']),
  canStart: z.boolean(), message: text,
  receipt: z.object({
    checkoutSessionId: text, invoiceId: text, status: text, invoiceStatus: text,
    totalAmount: amount, currency, outstandingAmount: amount, capturedAmount: amount, refundedAmount: amount,
    paymentCode: text, canPay: z.boolean(), requiresReview: z.boolean(), fulfilled: z.boolean(),
  }).strict().nullable(),
  qrUrl: z.string().max(2000).nullable(), bankInfo: z.object({ bankCode: text, bankAccount: text }).strict().nullable(),
}).strict()

export interface AppointmentPurchaseScope {
  organizationId: string
  viewerUserId: string
  viewerSessionId: string
  generation: number
  appointmentId: string
}

export function isCurrentAppointmentPurchaseScope(scope: AppointmentPurchaseScope): boolean {
  return authService.getCurrentUser()?.id === scope.viewerUserId
    && authService.getCurrentSessionId() === scope.viewerSessionId
    && authService.getActiveTenantId() === scope.organizationId
    && authService.getActiveGeneration() === scope.generation
}

/** A receipt or bank instruction is displayed only after its current server scope is verified. */
export function parseAppointmentPurchase(raw: unknown, scope: AppointmentPurchaseScope): CustomerAppointmentPurchaseView {
  const parsed = purchaseView.safeParse(raw)
  if (!parsed.success) throw new Error('Phản hồi thanh toán chưa được xác nhận. Vui lòng kiểm tra lại đơn hiện có.')
  const value = parsed.data
  if (value.organizationId !== scope.organizationId || value.viewerUserId !== scope.viewerUserId
    || value.viewerSessionId !== scope.viewerSessionId || value.appointmentId !== scope.appointmentId)
    throw new Error('Kết quả không thuộc lịch hẹn hoặc phiên đăng nhập đang xem.')
  if (value.canStart && (value.state !== 'UNPAID' || value.receipt)
    || value.receipt?.canPay && (value.state !== 'PENDING' || value.receipt.requiresReview || value.receipt.fulfilled))
    throw new Error('Trạng thái đơn cần được studio kiểm tra.')
  if (value.qrUrl) {
    const url = new URL(value.qrUrl), receipt = value.receipt, bank = value.bankInfo
    const integer = receipt ? /^(\d{1,15})\.0000$/.exec(receipt.outstandingAmount)?.[1] : null
    if (!receipt?.canPay || receipt.currency !== 'VND' || !bank || !integer || integer === '0'
      || url.protocol !== 'https:' || url.hostname !== 'img.vietqr.io' || url.port || url.username || url.password || url.hash
      || url.pathname !== `/image/${encodeURIComponent(bank.bankCode)}-${encodeURIComponent(bank.bankAccount)}-compact2.png`
      || url.searchParams.getAll('amount').length !== 1 || url.searchParams.getAll('addInfo').length !== 1
      || url.searchParams.get('amount') !== integer || url.searchParams.get('addInfo') !== receipt.paymentCode)
      throw new Error('Thông tin mã thanh toán cần được studio kiểm tra.')
  } else if (value.bankInfo) throw new Error('Thông tin ngân hàng cần được studio kiểm tra.')
  return value
}
