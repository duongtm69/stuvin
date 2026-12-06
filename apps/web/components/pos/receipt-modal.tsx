'use client'

import React, { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import {
  CheckCircle,
  Clock,
  Printer,
  X,
  Sparkle,
  User,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'
import type { PosCheckoutResult } from '@stuvin/pos'

interface ReceiptModalProps {
  isOpen: boolean
  receiptData: PosCheckoutResult | null
  customerName?: string | undefined
  paymentMethodLabel?: string | undefined
  onClose: () => void
  onNewOrder: () => void
}

interface PosVietQrResponse {
  invoiceId: string
  amount: number
  currency: string
  paymentCode: string
  paymentMethod: string | null
  dueAt: string | null
  invoiceStatus: string
  orderStatus: string
  qrUrl: string | null
  bankCode: string | null
  bankAccount: string | null
  accountName: string | null
  issuedGiftCards: Array<{ giftCardId: string; code: string; initialBalance: number }>
}

export function ReceiptModal({
  isOpen,
  receiptData,
  customerName,
  paymentMethodLabel,
  onClose,
  onNewOrder,
}: ReceiptModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [paymentState, setPaymentState] = useState<PosVietQrResponse | null>(null)
  const [paymentStateError, setPaymentStateError] = useState(false)
  const invoice = receiptData?.invoice as { id?: unknown } | null | undefined
  const invoiceId = typeof invoice?.id === 'string' ? invoice.id : null
  const checkoutCompleted = receiptData?.status === 'COMPLETED'
  const order = receiptData?.order as { receiptSnapshot?: unknown } | null | undefined
  const receiptSnapshot = order?.receiptSnapshot && typeof order.receiptSnapshot === 'object' && !Array.isArray(order.receiptSnapshot)
    ? order.receiptSnapshot as Record<string, unknown>
    : {}

  useEffect(() => {
    if (!isOpen || checkoutCompleted || !invoiceId) return
    let active = true
    const refresh = async () => {
      try {
        const response = await fetch(`/api/pos/vietqr?invoiceId=${encodeURIComponent(invoiceId)}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('Could not load POS payment details')
        const details = await response.json() as PosVietQrResponse
        if (active) {
          setPaymentState(details)
          setPaymentStateError(false)
        }
      } catch {
        if (active) setPaymentStateError(true)
      }
    }
    setPaymentState(null)
    setPaymentStateError(false)
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, 10000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [checkoutCompleted, invoiceId, isOpen])

  if (!isOpen || !receiptData) return null

  const isCompleted = checkoutCompleted || paymentState?.orderStatus === 'COMPLETED'
  const isCancelled = paymentState?.invoiceStatus === 'CANCELLED' || paymentState?.orderStatus === 'VOIDED'
  const isPayLater = paymentState?.paymentMethod === 'PAY_LATER' || receiptSnapshot.paymentMethod === 'PAY_LATER' || paymentMethodLabel === 'PAY_LATER'
  const paymentReceived = paymentState?.invoiceStatus === 'PAID'
  const dueAt = paymentState?.dueAt || (invoice as { dueAt?: string | null } | null)?.dueAt
  const isPastDue = dueAt ? new Date(dueAt).getTime() <= Date.now() : false
  const recordedAmountPaid = paymentReceived ? paymentState.amount : receiptData.amountPaid
  const issuedGiftCards = paymentState?.issuedGiftCards?.length
    ? paymentState.issuedGiftCards
    : receiptData.issuedGiftCards ?? []

  const handlePrint = () => {
    window.print()
  }

  const formatPaymentMethodLabel = (raw?: string | null) => {
    switch (raw) {
      case 'CASH':
        return isEn ? 'Cash' : 'Tiền mặt'
      case 'PAY_LATER':
        return isEn ? 'Pay later' : 'Trả sau'
      case 'OTHER':
      case 'VIETQR':
        return 'VietQR'
      case 'FREE':
        return isEn ? 'Complimentary' : 'Miễn phí'
      case 'MEMBERSHIP':
        return isEn ? 'Membership' : 'Thẻ hội viên'
      case 'GIFT_CARD':
        return isEn ? 'Gift card' : 'Thẻ quà tặng'
      default:
        return raw || (isEn ? 'Cash' : 'Tiền mặt')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="w-full max-w-lg bg-card border border-border rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 text-card-foreground flex flex-col max-h-[90vh]"
        role="dialog"
      >
        {/* Header */}
        <div className={`p-6 text-center border-b border-border relative ${isCompleted ? 'bg-[var(--state-success-bg)]' : 'bg-[var(--state-warning-bg)]'}`}>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>

          <div className={`w-14 h-14 rounded-2xl text-white flex items-center justify-center mx-auto mb-3 shadow-lg ${isCompleted ? 'bg-emerald-500 shadow-emerald-500/20' : 'bg-amber-500 shadow-amber-500/20'}`}>
            {isCompleted ? <CheckCircle size={32} weight="fill" /> : <Clock size={32} weight="fill" />}
          </div>

          <h3 className="text-xl font-bold text-foreground">
            {isCancelled
              ? (isEn ? 'Order cancelled' : 'Đơn hàng đã hủy')
              : isCompleted
              ? (isEn ? 'Payment successful' : 'Thanh toán thành công')
              : paymentReceived
                ? (isEn ? 'Payment received, completing order' : 'Đã nhận tiền, đang hoàn tất đơn')
                : (isEn ? 'Awaiting payment' : 'Đang chờ thanh toán')}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isEn ? 'Order Number:' : 'Mã đơn hàng:'} <span className="font-semibold text-foreground">{receiptData.orderNumber}</span>
          </p>
        </div>

        {/* Receipt Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Customer & Payment Meta */}
          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-muted/40 text-xs">
            <div>
              <span className="text-muted-foreground block mb-0.5">{isEn ? 'Customer' : 'Khách hàng'}</span>
              <span className="font-semibold text-foreground flex items-center gap-1">
                <User size={14} className="text-[var(--brand-text)]" />
                {customerName || (isEn ? 'Walk-in Guest' : 'Khách vãng lai')}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block mb-0.5">{isEn ? 'Payment Method' : 'Phương thức'}</span>
              <span className="font-semibold text-foreground">
                {formatPaymentMethodLabel(paymentMethodLabel)}
              </span>
            </div>
          </div>

          {!isCompleted && !isCancelled && isPayLater && (
            <div className="p-4 rounded-2xl border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] space-y-2 text-sm text-[var(--state-warning-text)]">
              <p>{isPastDue
                ? (isEn ? 'The payment deadline has passed. Check the order status before delivering goods.' : 'Đã qua hạn thanh toán. Hãy kiểm tra trạng thái đơn trước khi giao hàng.')
                : (isEn ? 'Payment is pending. Goods are held until the invoice due date.' : 'Đơn chưa thanh toán. Hàng được giữ đến hạn của hóa đơn.')}</p>
              {dueAt && <p className="font-semibold">{isEn ? 'Due:' : 'Hạn thanh toán:'} {new Date(dueAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</p>}
            </div>
          )}

          {!isCompleted && !isCancelled && !isPayLater && (
            <div className="p-4 rounded-2xl border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <span>{isEn ? 'Transfer content' : 'Nội dung chuyển khoản'}</span>
                <strong className="font-mono select-all">{paymentState?.paymentCode || (invoice as { paymentCode?: string } | null)?.paymentCode || '—'}</strong>
              </div>
              {paymentState?.invoiceStatus === 'PENDING' && paymentState.qrUrl && (
                <img src={paymentState.qrUrl} alt={isEn ? 'Bank transfer QR code for this invoice' : 'Mã QR chuyển khoản của hóa đơn này'} className="w-52 h-auto mx-auto rounded-lg bg-white p-1" />
              )}
              {paymentState?.invoiceStatus === 'PENDING' && !isPastDue && paymentState.bankAccount && (
                <div className="text-xs text-[var(--state-warning-text)]">
                  <p>{paymentState.bankCode} · <strong className="select-all">{paymentState.bankAccount}</strong></p>
                  {paymentState.accountName && <p>{paymentState.accountName}</p>}
                </div>
              )}
              {paymentState?.invoiceStatus === 'PENDING' && !paymentState.qrUrl && !isPastDue && (
                <p className="text-[var(--state-warning-text)]">
                  {isEn ? 'No bank account is configured for VietQR. Configure one before asking the customer to transfer.' : 'Chưa cấu hình tài khoản ngân hàng cho VietQR. Hãy cấu hình trước khi yêu cầu khách chuyển khoản.'}
                </p>
              )}
              {paymentStateError && (
                <p className="text-[var(--state-warning-text)]">
                  {isEn ? 'Could not refresh payment status. Check the invoice before delivering the order.' : 'Không cập nhật được trạng thái thanh toán. Hãy kiểm tra hóa đơn trước khi giao hàng.'}
                </p>
              )}
              {isPastDue && <p className="text-[var(--state-warning-text)]">{isEn ? 'The transfer deadline has passed. Check the order status before accepting payment.' : 'Đã qua hạn chuyển khoản. Hãy kiểm tra trạng thái đơn trước khi nhận tiền.'}</p>}
              {dueAt && <p className="text-xs text-[var(--state-warning-text)]">{isEn ? 'Bank transfer and stock hold expire:' : 'Hạn chuyển khoản và giữ hàng:'} {new Date(dueAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</p>}
            </div>
          )}

          {isCancelled && (
            <p className="p-4 rounded-2xl border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] text-sm text-[var(--state-danger-text)]">
              {isEn ? 'This invoice can no longer be paid. Create a new order if needed.' : 'Hóa đơn này không còn hiệu lực thanh toán. Hãy tạo đơn mới nếu cần.'}
            </p>
          )}

          {/* Provisioned Entitlements Badge */}
          {isCompleted && issuedGiftCards.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-purple-500/15 border border-purple-500/30 text-xs space-y-1.5">
              <p className="font-bold text-purple-700 dark:text-purple-300">{isEn ? 'Issued gift cards' : 'Thẻ quà tặng đã phát hành'}</p>
              {issuedGiftCards.map((card) => (
                <p key={card.giftCardId} className="font-mono select-all text-purple-700 dark:text-purple-300">
                  {card.code} · {formatMoney(card.initialBalance, 'VND')}
                </p>
              ))}
            </div>
          )}
          {receiptData.provisionedEntitlements && receiptData.provisionedEntitlements.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-purple-500/15 border border-purple-500/30 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300">
                <Sparkle size={15} weight="fill" />
                <span>{isEn ? `Activated ${receiptData.provisionedEntitlements.length} membership packages:` : `Đã kích hoạt ${receiptData.provisionedEntitlements.length} gói tập:`}</span>
              </div>
              <ul className="text-xs text-purple-700 dark:text-purple-300 pl-5 list-disc space-y-0.5">
                {receiptData.provisionedEntitlements.map((ent, i) => (
                  <li key={i}>
                    {isEn ? `Service Package (${ent.initialCredits ?? 'Unlimited'} sessions)` : `Gói dịch vụ (${ent.initialCredits ?? 'Không giới hạn'} buổi)`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Payment Summary Box */}
          <div className="p-4 rounded-2xl border border-border bg-background space-y-2 text-sm">
            <div className="pt-1 flex justify-between font-bold text-foreground text-base">
              <span>{isCompleted ? (isEn ? 'Total paid' : 'Tổng đã thanh toán') : paymentReceived ? (isEn ? 'Order total' : 'Tổng giá trị đơn') : (isEn ? 'Amount due' : 'Số tiền cần thanh toán')}</span>
              <span className="text-purple-700 dark:text-purple-300">
                {formatMoney(receiptData.finalTotal, 'VND')}
              </span>
            </div>

            <div className="flex justify-between text-xs text-muted-foreground pt-1">
              <span>{isEn ? 'Amount Tendered' : 'Khách đã trả'}</span>
              <span className="font-medium text-foreground">{formatMoney(recordedAmountPaid, 'VND')}</span>
            </div>

            {receiptData.changeDue > 0 && (
              <div className="flex justify-between text-xs font-semibold text-[var(--state-warning-text)]">
                <span>{isEn ? 'Change Returned' : 'Tiền thừa trả khách'}</span>
                <span>{formatMoney(receiptData.changeDue, 'VND')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 px-6 border-t border-border bg-muted/20 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border border-input hover:bg-muted text-foreground transition-colors cursor-pointer"
          >
            <Printer size={16} />
            <span>{isCompleted ? (isEn ? 'Print receipt' : 'In biên lai') : (isEn ? 'Print order' : 'In phiếu đơn hàng')}</span>
          </button>

          <button
            type="button"
            onClick={onNewOrder}
            className="flex-1 px-5 py-2.5 text-sm font-semibold rounded-xl bg-violet-600 hover:bg-violet-700 text-white shadow-md shadow-violet-600/20 transition-all text-center cursor-pointer"
          >
            {isEn ? 'Create New Order' : 'Tạo đơn hàng mới'}
          </button>
        </div>
      </div>
    </div>
  )
}
