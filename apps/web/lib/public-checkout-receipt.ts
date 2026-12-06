export type CheckoutFulfillmentStatus = 'AWAITING_PAYMENT' | 'PROCESSING' | 'CONFIRMED' | 'REVIEW_REQUIRED' | 'EXPIRED' | 'CANCELLED'
export interface CheckoutFulfillment { status: CheckoutFulfillmentStatus; canPay: boolean; holdExpiresAt: string | null }
export interface PublicCheckoutReceipt {
  invoiceId: string
  paymentCode: string
  qrUrl: string | null
  amount: number
  currency: string
  status: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'
  fulfillment: CheckoutFulfillment
  statusToken: string
  statusTokenExpiresAt: string
  bankInfo: { bankCode: string; bankAccount: string; accountName: string } | null
}
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function fulfillment(value: unknown, paymentStatus: string): CheckoutFulfillment | null {
  if (!object(value) || typeof value.status !== 'string' || !['AWAITING_PAYMENT', 'PROCESSING', 'CONFIRMED', 'REVIEW_REQUIRED', 'EXPIRED', 'CANCELLED'].includes(value.status)
    || typeof value.canPay !== 'boolean' || (value.holdExpiresAt !== null && (typeof value.holdExpiresAt !== 'string' || !Number.isFinite(Date.parse(value.holdExpiresAt))))) return null
  if (value.canPay && (value.status !== 'AWAITING_PAYMENT' || paymentStatus !== 'PENDING' || value.holdExpiresAt === null)) return null
  if ((value.status === 'CONFIRMED' || value.status === 'PROCESSING') && paymentStatus !== 'PAID') return null
  if (value.status === 'AWAITING_PAYMENT' && paymentStatus !== 'PENDING') return null
  return { status: value.status as CheckoutFulfillmentStatus, canPay: value.canPay, holdExpiresAt: value.holdExpiresAt as string | null }
}
export function parsePublicCheckoutReceipt(value: unknown, now = Date.now()): PublicCheckoutReceipt | null {
  if (!object(value) || typeof value.invoiceId !== 'string' || !value.invoiceId || typeof value.paymentCode !== 'string'
    || typeof value.amount !== 'number' || !Number.isFinite(value.amount) || value.amount < 0
    || typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)
    || typeof value.status !== 'string' || !['PENDING', 'PAID', 'REFUNDED', 'CANCELLED'].includes(value.status)
    || (value.qrUrl !== null && typeof value.qrUrl !== 'string')
    || typeof value.statusToken !== 'string' || value.statusToken.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value.statusToken)
    || typeof value.statusTokenExpiresAt !== 'string' || !Number.isFinite(Date.parse(value.statusTokenExpiresAt)) || Date.parse(value.statusTokenExpiresAt) <= now) return null
  const state = fulfillment(value.fulfillment, String(value.status))
  if (!state) return null
  const bank = value.bankInfo
  if (!validBank(bank)) return null
  return { invoiceId: value.invoiceId, paymentCode: value.paymentCode, qrUrl: value.qrUrl as string | null, amount: value.amount, currency: value.currency, status: value.status as PublicCheckoutReceipt['status'], fulfillment: state, statusToken: value.statusToken, statusTokenExpiresAt: value.statusTokenExpiresAt, bankInfo: bank as PublicCheckoutReceipt['bankInfo'] }
}
export function parsePublicCheckoutStatus(value: unknown, receipt: Pick<PublicCheckoutReceipt, 'invoiceId' | 'amount' | 'currency'>) {
  if (!object(value) || value.success !== true || !object(value.invoice) || value.invoice.id !== receipt.invoiceId
    || value.invoice.currency !== receipt.currency || typeof value.invoice.amountExact !== 'string' || !/^\d+(?:\.\d{1,4})?$/.test(value.invoice.amountExact)
    || Number(value.invoice.amountExact) !== receipt.amount || typeof value.invoice.status !== 'string' || !['PENDING', 'PAID', 'REFUNDED', 'CANCELLED'].includes(value.invoice.status)) return null
  const state = fulfillment(value.fulfillment, String(value.invoice.status))
  const instructions = value.paymentInstructions
  if (!object(instructions) || typeof instructions.paymentCode !== 'string' || (instructions.qrUrl !== null && typeof instructions.qrUrl !== 'string') || !validBank(instructions.bankInfo)) return null
  return state ? { status: value.invoice.status as PublicCheckoutReceipt['status'], fulfillment: state,
    paymentCode: instructions.paymentCode, qrUrl: instructions.qrUrl as string | null, bankInfo: instructions.bankInfo as PublicCheckoutReceipt['bankInfo'] } : null
}
function validBank(bank: unknown) { return bank === null || (object(bank) && [bank.bankCode, bank.bankAccount, bank.accountName].every(item => typeof item === 'string')) }
export function checkoutStatusCopy(state: CheckoutFulfillmentStatus | null, isVi: boolean) {
  const texts: Record<CheckoutFulfillmentStatus, [string, string, string, string]> = {
    AWAITING_PAYMENT: ['Yêu cầu đang chờ thanh toán', 'Chỗ đang được giữ trong thời hạn ghi nhận. Vui lòng thanh toán đúng hóa đơn để studio xác nhận đặt lớp.', 'Reservation awaiting payment', 'Your seat is held for a limited time. Pay the invoice so the studio can confirm your booking.'],
    PROCESSING: ['Đã nhận thanh toán, đang xác nhận chỗ', 'STUVIN đang hoàn tất đặt lớp. Vui lòng chờ cập nhật trạng thái.', 'Payment received, confirming your seat', 'STUVIN is completing your booking. Please wait for the status to update.'],
    CONFIRMED: ['Đặt chỗ đã được xác nhận', 'Đặt chỗ đã được lưu và hóa đơn đã hoàn tất.', 'Booking confirmed', 'Your booking is saved and the invoice is complete.'],
    REVIEW_REQUIRED: ['Đặt lớp cần studio đối soát', 'Studio cần kiểm tra giao dịch hoặc chỗ trong lớp. Vui lòng liên hệ studio và cung cấp mã tham chiếu để được xử lý.', 'Studio review required', 'The studio needs to review the transaction or your place in class. Contact the studio with your reference code.'],
    EXPIRED: ['Đã hết hạn giữ chỗ', 'Nếu đã chuyển khoản, hãy kiểm tra lại trạng thái hoặc liên hệ studio với mã tham chiếu.', 'Seat hold expired', 'If you have transferred money, check the status again or contact the studio with your reference code.'],
    CANCELLED: ['Đặt lớp không còn hiệu lực', 'Vui lòng liên hệ studio để kiểm tra phương án đặt lớp và xử lý thanh toán.', 'Booking is no longer active', 'Contact the studio to review your booking and payment options.'],
  }
  if (!state) return { title: isVi ? 'Chưa xác minh được trạng thái đặt lớp' : 'Booking status is not verified', description: isVi ? 'Vui lòng kiểm tra lại trạng thái hoặc liên hệ studio với mã tham chiếu.' : 'Check the status again or contact the studio with your reference code.' }
  const text = texts[state]
  return { title: text[isVi ? 0 : 2], description: text[isVi ? 1 : 3] }
}
