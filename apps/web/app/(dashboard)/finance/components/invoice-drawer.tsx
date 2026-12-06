'use client'

import React from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { Copy, X } from '@phosphor-icons/react'
import { apiClient } from '@stuvin/api-client'
import { StatusBadge } from '@/components/ui/status-badge'
import { ManualInvoiceCollection } from './manual-invoice-collection'
import { formatMoney } from '@/lib/money'


export interface InvoiceDrawerProps {
  invoiceId: string | null
  onClose: () => void
}

const subscribeToMount = () => () => {}
const clientMounted = () => true
const serverMounted = () => false

export function InvoiceDrawer({ invoiceId, onClose }: InvoiceDrawerProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const mounted = React.useSyncExternalStore(subscribeToMount, clientMounted, serverMounted)


  const { data: invoice, isLoading: isLoadingInvoice } = useQuery({
    queryKey: ['finance', 'invoice', invoiceId],
    queryFn: () => invoiceId ? apiClient.finance.invoices.get(invoiceId) : Promise.reject('No ID'),
    enabled: !!invoiceId
  })

  const { data: providerAccounts } = useQuery({
    queryKey: ['finance', 'provider-accounts'],
    queryFn: () => apiClient.finance.providerAccounts.list(),
  })

  const activeAccount = Array.isArray(providerAccounts)
    ? providerAccounts.find((a) => a.provider === 'SEPAY' && a.isActive && a.bankAccount && a.bankCode) ||
      providerAccounts.find((a) => a.isActive && a.bankAccount && a.bankCode)
    : null

  const { data: payments, isLoading: isLoadingPayments } = useQuery({
    queryKey: ['finance', 'invoice-payments', invoiceId],
    queryFn: () => invoiceId ? apiClient.finance.invoices.payments(invoiceId) : Promise.reject('No ID'),
    enabled: !!invoiceId
  })

  if (!invoiceId || !mounted) return null

  return createPortal(
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0,
          backgroundColor: 'rgba(0,0,0,0.3)',
          zIndex: 49,
        }}
        className="mobile-backdrop"
      />
      <style>{`
        @media (min-width: 768px) { .mobile-backdrop { display: none; } }
      `}</style>

      <aside
        id="invoice-detail-drawer"
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: '480px', maxWidth: '100vw',
          backgroundColor: 'var(--color-surface)',
          borderLeft: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-drawer)',
          zIndex: 50,
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideInRight 200ms ease-out',
        }}
      >
        <style>{`
          @keyframes slideInRight {
            from { transform: translateX(100%); opacity: 0; }
            to   { transform: translateX(0);    opacity: 1; }
          }
        `}</style>

        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-border)',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {isEn ? 'Invoice Details' : 'Chi tiết hóa đơn'}
            </span>
          </div>
          <button
            id="btn-close-invoice-drawer"
            aria-label={isEn ? 'Close invoice details' : 'Đóng chi tiết hóa đơn'}
            onClick={onClose}
            style={{
              width: '32px', height: '32px', borderRadius: '6px',
              border: 'none', backgroundColor: 'transparent',
              cursor: 'pointer', color: 'var(--color-text-muted)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '18px', lineHeight: 1,
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '0' }}>
          {isLoadingInvoice ? (
            <div style={{ padding: '20px', fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-muted)' }}>
              {isEn ? 'Loading...' : 'Đang tải...'}
            </div>
          ) : invoice ? (
            <>
              {invoice.bankReconciliation?.requiresReview ? <div role="status" style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
                <p>{isEn ? 'This invoice has bank transactions awaiting reconciliation. Review the bank evidence before requesting another payment.' : 'Hóa đơn có giao dịch ngân hàng chờ đối soát. Kiểm tra chứng từ trước khi yêu cầu thanh toán thêm.'}</p>
                <a href="/finance?tab=bank-receipts">{isEn ? 'View bank receipts' : 'Xem chứng từ chuyển khoản'}</a>
              </div> : null}
              {/* Invoice Header Section */}
              <div style={{ padding: '20px', borderBottom: '1px solid var(--color-border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                      {isEn ? 'Payment Code' : 'Mã thanh toán'}
                    </div>
                    <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                      {invoice.paymentCode}
                    </div>
                  </div>
                  <StatusBadge status={invoice.status} />
                </div>
                <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '24px', fontWeight: 800, color: 'var(--color-primary)', marginTop: '8px' }}>
                  {formatMoney(invoice.amount, invoice.currency, locale)}
                </div>

              </div>

              {/* Details Section */}
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 500, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                  {isEn ? 'General Info' : 'Thông tin chung'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {isEn ? 'Customer:' : 'Khách hàng:'}
                  </span>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', fontWeight: 500 }}>
                    {invoice.studentName ? `${invoice.studentName}${invoice.studentPhone ? ` (${invoice.studentPhone})` : ''}` : (invoice.customerProfileId ?? invoice.studentId ?? '—')}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {isEn ? 'Description:' : 'Mô tả:'}
                  </span>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>{invoice.description || '—'}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {isEn ? 'Created At:' : 'Ngày tạo:'}
                  </span>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>{new Date(invoice.issuedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px', marginBottom: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {isEn ? 'Due Date:' : 'Hạn thanh toán:'}
                  </span>
                  <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>{invoice.dueAt ? new Date(invoice.dueAt).toLocaleString(isEn ? 'en-US' : 'vi-VN') : '—'}</span>
                </div>
                {invoice.paidAt && (
                  <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px', marginBottom: '8px' }}>
                    <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                      {isEn ? 'Paid Date:' : 'Ngày thanh toán:'}
                    </span>
                    <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)' }}>{new Date(invoice.paidAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</span>
                  </div>
                )}
              </div>

              {/* VietQR Section for PENDING */}
              {invoice.status === 'PENDING' && (
                <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  {!isLoadingPayments && Array.isArray(payments) && payments.length === 0 && invoice.bankReconciliation?.requiresReview === false && invoice.currency === 'VND' && activeAccount?.bankCode && activeAccount?.bankAccount ? (
                    <>
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: '12px' }}>
                        {isEn
                          ? `Scan QR Code to pay (${activeAccount.bankCode} - ${activeAccount.bankAccount})`
                          : `Quét mã QR để thanh toán (${activeAccount.bankCode} - ${activeAccount.bankAccount})`}
                      </div>
                      <Image
                        unoptimized
                        width={200}
                        height={200}
                        src={`https://img.vietqr.io/image/${activeAccount.bankCode}-${activeAccount.bankAccount}-compact2.png?amount=${invoice.amount}&addInfo=${invoice.paymentCode}`}
                        alt="VietQR"
                        style={{ width: '200px', height: '200px', objectFit: 'contain', marginBottom: '12px', borderRadius: '8px', border: '1px solid var(--color-border)' }}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    </>
                  ) : (
                    <div style={{
                      padding: '12px 16px',
                      backgroundColor: 'var(--color-surface-muted)',
                      border: '1px dashed var(--color-border)',
                      borderRadius: 'var(--radius-input)',
                      fontFamily: 'var(--font-inter)',
                      fontSize: '13px',
                      color: 'var(--color-text-secondary)',
                      textAlign: 'center',
                      marginBottom: '12px',
                      width: '100%',
                    }}>
                      {isEn ? 'Check the outstanding balance and payment details before making a transfer.' : 'Vui lòng kiểm tra số dư công nợ và thông tin thanh toán trước khi chuyển khoản.'}
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', fontWeight: 500 }}>
                      {isEn ? 'Transfer memo:' : 'Nội dung CK:'} {invoice.paymentCode}
                    </span>
                    <button
                      onClick={() => navigator.clipboard.writeText(invoice.paymentCode)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-primary)' }}
                      title={isEn ? 'Copy memo' : 'Sao chép nội dung'}
                    >
                      <Copy size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* Payment History */}
              <div style={{ padding: '16px 20px' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 500, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                  {isEn ? 'Payment History' : 'Lịch sử thanh toán'}
                </div>
                {(() => {
                  const paymentList = Array.isArray(payments) ? payments : ((payments as unknown as { data?: typeof payments })?.data ?? [])
                  if (isLoadingPayments) {
                    return <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'Loading...' : 'Đang tải...'}</div>
                  }
                  if (!paymentList || paymentList.length === 0) {
                    return <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'No transactions recorded' : 'Chưa có giao dịch nào'}</div>
                  }
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {paymentList.map((payment) => (
                        <div key={payment.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', backgroundColor: 'var(--color-surface-muted)' }}>
                          <div>
                            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '4px' }}>
                              {formatMoney(payment.amount, invoice.currency, locale)}
                            </div>

                            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                              {new Date(payment.receivedAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)', marginBottom: '4px' }}>
                              {payment.provider}
                            </div>
                            <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', color: 'var(--color-text-muted)' }}>
                              {payment.externalTransactionId ?? payment.providerTransactionId ?? '—'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </div>
            </>
          ) : (
            <div style={{ padding: '20px', fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-danger)' }}>
              {isEn ? 'Invoice not found' : 'Không tìm thấy hóa đơn'}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div style={{
          padding: '16px 20px',
          borderTop: '1px solid var(--color-border)',
          display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0,
        }}>
          {invoice ? <ManualInvoiceCollection invoiceId={invoice.id} organizationId={invoice.organizationId} status={invoice.status} /> : null}
        </div>
      </aside>
    </>, document.body,
  )
}

export default InvoiceDrawer
