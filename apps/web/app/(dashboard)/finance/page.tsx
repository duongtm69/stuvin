'use client'

import React, { useState, useEffect, useDeferredValue, Suspense } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Eye,
  DownloadSimple,
  FileCsv,
  FilePdf,
  CheckCircle,
} from '@phosphor-icons/react'
import { apiClient } from '@stuvin/api-client'
import { useStudioIdentity } from '@/components/studio-permissions'
import { PageHeader, FilterBar, SearchInput, SelectFilter } from '@/components/ui/shared'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatMoney } from '@/lib/money'
import { Button } from '@/components/ui/button'
import { InvoiceDrawer } from './components/invoice-drawer'
import { InvoiceReminder } from './components/invoice-reminder'
import { CreateManualInvoice } from './components/create-manual-invoice'
import { ClassCheckoutReviews } from './components/class-checkout-reviews'
import { DunningWorkQueueTab } from './components/dunning-work-queue'
import { BankReceipts } from './components/bank-receipts'

function FinanceContent() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const locale = useLocale()
  const isEn = locale === 'en'

  const tabParam = searchParams.get('tab')
  const activeTab = tabParam === 'dunning' || tabParam === 'settings' || tabParam === 'reviews' || tabParam === 'bank-receipts' ? tabParam : 'invoices'
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null)

  const handleTabChange = (tab: string) => {
    const params = new URLSearchParams(searchParams.toString())
    setSelectedInvoiceId(null)
    if (tab !== 'reviews') params.delete('reviewCaseId')
    if (tab === 'invoices') {
      params.delete('tab')
    } else {
      params.set('tab', tab)
    }
    router.push(`${pathname}${params.toString() ? `?${params.toString()}` : ''}`)
  }

  return (
    <div style={{ position: 'relative', fontFamily: 'var(--font-inter)' }}>
      <PageHeader
        action={<CreateManualInvoice onCreated={setSelectedInvoiceId} />}
        title={isEn ? 'Finance & Invoice Management' : 'Tài chính & Quản lý Hóa đơn'}
        subtitle={
          isEn
            ? 'Track recorded cash, bank transfers, and customer billing status'
            : 'Theo dõi tiền thực nhận, đối soát chuyển khoản và tình trạng thanh toán'
        }
      />

      {/* Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 20px', borderBottom: '1px solid var(--color-border)', marginBottom: '20px' }}>
        <button
          id="tab-btn-invoices"
          aria-pressed={activeTab === 'invoices'}
          onClick={() => handleTabChange('invoices')}
          style={{
            background: 'none',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            cursor: 'pointer',
            padding: '10px 0',
            fontFamily: 'var(--font-inter)',
            fontSize: '14px',
            fontWeight: activeTab === 'invoices' ? 700 : 500,
            color: activeTab === 'invoices' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            borderBottom: activeTab === 'invoices' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
          }}
        >
          {isEn ? 'Invoices List' : 'Danh sách Hóa đơn'}
        </button>
        <button
          id="tab-btn-dunning"
          aria-pressed={activeTab === 'dunning'}
          onClick={() => handleTabChange('dunning')}
          style={{
            background: 'none',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            cursor: 'pointer',
            padding: '10px 0',
            fontFamily: 'var(--font-inter)',
            fontSize: '14px',
            fontWeight: activeTab === 'dunning' ? 700 : 500,
            color: activeTab === 'dunning' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            borderBottom: activeTab === 'dunning' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
          }}
        >
          {isEn ? 'Dunning & Collections' : 'Xử lý nợ & Thanh toán lỗi (Dunning)'}
        </button>
        <button type="button" id="tab-btn-reviews" aria-pressed={activeTab === 'reviews'} onClick={() => handleTabChange('reviews')} style={{ background: 'none', border: 'none', borderBottom: activeTab === 'reviews' ? '2px solid var(--color-primary)' : '2px solid transparent', color: activeTab === 'reviews' ? 'var(--color-primary)' : 'var(--color-text-secondary)', fontWeight: activeTab === 'reviews' ? 700 : 500, fontSize: '14px', padding: '10px 0', cursor: 'pointer' }}>
          {isEn ? 'Class booking reviews' : 'Đối soát đặt lớp'}
        </button>
        <button type="button" id="tab-btn-bank-receipts" aria-pressed={activeTab === 'bank-receipts'} onClick={() => handleTabChange('bank-receipts')} style={{ background: 'none', border: 'none', borderBottom: activeTab === 'bank-receipts' ? '2px solid var(--color-primary)' : '2px solid transparent', color: activeTab === 'bank-receipts' ? 'var(--color-primary)' : 'var(--color-text-secondary)', fontWeight: activeTab === 'bank-receipts' ? 700 : 500, fontSize: '14px', padding: '10px 0', cursor: 'pointer' }}>
          {isEn ? 'Bank receipts' : 'Chứng từ chuyển khoản'}
        </button>
        <button
          id="tab-btn-settings"
          aria-pressed={activeTab === 'settings'}
          onClick={() => handleTabChange('settings')}
          style={{
            background: 'none',
            borderTop: 'none',
            borderLeft: 'none',
            borderRight: 'none',
            cursor: 'pointer',
            padding: '10px 0',
            fontFamily: 'var(--font-inter)',
            fontSize: '14px',
            fontWeight: activeTab === 'settings' ? 700 : 500,
            color: activeTab === 'settings' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            borderBottom: activeTab === 'settings' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
          }}
        >
          {isEn ? 'Payment Gateways (VietQR / SePay)' : 'Cấu hình Cổng thanh toán (VietQR / SePay)'}
        </button>
      </div>

      {activeTab === 'invoices' && <InvoicesTab onSelectInvoice={setSelectedInvoiceId} selectedInvoiceId={selectedInvoiceId} />}
      {activeTab === 'dunning' && <DunningWorkQueueTab onSelectInvoice={setSelectedInvoiceId} />}
      {activeTab === 'settings' && <SettingsTab />}
      {activeTab === 'reviews' && <ClassCheckoutReviews />}
      {activeTab === 'bank-receipts' && <BankReceipts onSelectInvoice={setSelectedInvoiceId} />}

      {/* Invoice Detail Drawer */}
      {selectedInvoiceId && <InvoiceDrawer
        invoiceId={selectedInvoiceId}
        onClose={() => setSelectedInvoiceId(null)}
      />}
    </div>
  )
}

function InvoicesTab({
  onSelectInvoice,
  selectedInvoiceId,
}: {
  onSelectInvoice: (id: string) => void
  selectedInvoiceId: string | null
}) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const scope = useStudioIdentity()
  const statusOptions = [
    { label: isEn ? 'ALL STATUSES' : 'TẤT CẢ TRẠNG THÁI', value: '' },
    { label: isEn ? 'PAID' : 'PAID (Đã thanh toán)', value: 'PAID' },
    { label: isEn ? 'PENDING' : 'PENDING (Chờ thanh toán)', value: 'PENDING' },
    { label: isEn ? 'FAILED' : 'FAILED (Thanh toán lỗi)', value: 'FAILED' },
    { label: isEn ? 'OVERDUE' : 'OVERDUE (Quá hạn)', value: 'OVERDUE' },
    { label: isEn ? 'CANCELLED' : 'CANCELLED (Đã hủy)', value: 'CANCELLED' },
    { label: isEn ? 'REFUNDED' : 'REFUNDED (Đã hoàn tiền)', value: 'REFUNDED' },
  ]

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [page, setPage] = useState(1)
  const deferredSearch = useDeferredValue(search)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const { data, isLoading, error: invoiceError } = useQuery({
    queryKey: ['finance', scope?.organizationId, scope?.viewerUserId, 'invoices', { status: statusFilter, search: deferredSearch, page }],
    queryFn: () =>
      apiClient.finance.invoices.list({
        page, pageSize: 20, search: deferredSearch,
        ...(statusFilter !== '' ? { status: statusFilter as 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'FAILED' | 'OVERDUE' } : {}),
      }),
  })

  const invoices = data?.data ?? []
  const filtered = invoices
  const overview = useQuery({ queryKey: ['finance', scope?.organizationId, scope?.viewerUserId, 'overview'], queryFn: () => apiClient.finance.overview(), retry: false })
  function overviewAmounts(field: 'recordedCash' | 'outstanding') {
    if (overview.isPending) return isEn ? 'Loading…' : 'Đang tải…'
    if (overview.error || !overview.data) return '—'
    return overview.data.currencies.map(item => <div key={item.currency}>
      {formatMoney(item[field], item.currency, locale)}
      {(field === 'recordedCash' ? item.cashReviewCount : item.outstandingReviewCount) > 0 ? <span className="ml-2 text-xs">{isEn ? 'Review required' : 'Cần đối soát'}</span> : null}
    </div>)
  }

  // Export to CSV
  const handleExportCSV = () => {
    setShowExportMenu(false)
    const csvCell = (value: unknown) => {
      const text = String(value ?? '')
      const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text
      return `"${safe.replaceAll('"', '""')}"`
    }
    const rows = [
      isEn ? ['Payment code', 'Customer', 'Invoice amount', 'Currency', 'Status', 'Created at'] : ['Mã thanh toán', 'Khách hàng', 'Giá trị hóa đơn', 'Tiền tệ', 'Trạng thái', 'Ngày tạo'],
      ...filtered.map(inv => [inv.paymentCode, inv.studentName ?? '', inv.amount, inv.currency, inv.status, inv.createdAt]),
    ]
    const href = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = href; link.download = `STUVIN_Invoices_Page_${page}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(href), 1000)
    setToastMessage(isEn ? 'CSV for the current page has been downloaded.' : 'Đã tải CSV của trang hiện tại.')
    setTimeout(() => setToastMessage(null), 3000)
  }


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 9999,
            padding: '12px 18px',
            backgroundColor: '#166534',
            color: '#FFFFFF',
            borderRadius: '8px',
            fontSize: '13.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
          }}
        >
          <CheckCircle size={18} weight="bold" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* KPI Cards Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
            {isEn ? 'Recorded cash — past 30 days' : 'Tiền ghi nhận — 30 ngày qua'}
          </span>
          <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#059669' }}>
            {overviewAmounts('recordedCash')}
          </div>
          <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
            {isEn ? 'Receipts less recorded refunds, plus recorded refund returns; includes POS.' : 'Tiền nhận trừ hoàn tiền, cộng tiền hoàn trả lại đã ghi nhận; gồm POS.'}
          </span>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
            {isEn ? 'Outstanding — all pending invoices' : 'Dư nợ — toàn bộ hóa đơn đang chờ'}
          </span>
          <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#D97706' }}>
            {overviewAmounts('outstanding')}
          </div>
          <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
            {isEn ? 'Includes partial receipts. Unresolved balances require review.' : 'Đã trừ tiền nhận một phần. Dư nợ chưa rõ cần được đối soát.'}
          </span>
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-card)',
            boxShadow: 'var(--shadow-card)',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
            {isEn ? 'Overdue Invoices' : 'Hóa đơn quá hạn thanh toán'}
          </span>
          <div style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color: '#DC2626' }}>
            {overview.data?.overdueCount ?? '—'} {isEn ? 'invoices' : 'hóa đơn'}
          </div>
          <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
            {isEn ? 'Requires dunning follow-up' : 'Cần xử lý nhắc phí / dunning'}
          </span>
        </div>
      </div>

      {/* ── Toolbar & Filter Bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <FilterBar>
          <SearchInput
            value={search}
            onChange={value => { setSearch(value); setPage(1) }}
            placeholder={isEn ? 'Search payment code, customer name, phone...' : 'Tìm mã thanh toán, tên hoặc SĐT khách hàng...'}
            width="320px"
          />
          <SelectFilter
            value={statusFilter}
            onChange={value => { setStatusFilter(value); setPage(1) }}
            options={statusOptions}
            width="220px"
          />
        </FilterBar>

        {/* Export Report Dropdown */}
        <div style={{ position: 'relative' }}>
          <button
            id="btn-export-dropdown"
            onClick={() => setShowExportMenu(!showExportMenu)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <DownloadSimple size={16} />
            <span>{isEn ? 'Export Report' : 'Xuất báo cáo'}</span>
          </button>

          {showExportMenu && (
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: '100%',
                marginTop: '6px',
                width: '180px',
                backgroundColor: 'var(--bg-surface)',
                borderRadius: '8px',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-dropdown)',
                zIndex: 50,
                overflow: 'hidden',
              }}
            >
              <button
                id="btn-export-csv"
                onClick={handleExportCSV}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'none',
                  fontSize: '13px',
                  color: '#334155',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F1F5F9')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <FileCsv size={16} style={{ color: '#16A34A' }} />
                <span>{isEn ? 'Export this page as CSV' : 'Xuất CSV trang hiện tại'}</span>
              </button>

              <button
                id="btn-export-pdf"
                onClick={() => {
                  window.print()
                  setShowExportMenu(false)
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 14px',
                  borderTop: '1px solid #F1F5F9',
                  borderBottom: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  background: 'none',
                  fontSize: '13px',
                  color: '#334155',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F1F5F9')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <FilePdf size={16} style={{ color: '#DC2626' }} />
                <span>{isEn ? 'Print / Export PDF' : 'In / Xuất PDF'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {overview.error ? <p role="alert">{isEn ? 'Unable to load finance totals.' : 'Không thể tải tổng hợp tài chính.'}</p> : null}
      {invoiceError ? <p role="alert">{isEn ? 'Unable to load invoices.' : 'Không thể tải hóa đơn.'}</p> : null}
      {/* ── Invoices Data Table ── */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)',
          overflow: 'hidden',
          marginRight: selectedInvoiceId ? '496px' : 0,
          transition: 'margin-right 200ms ease',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ backgroundColor: 'var(--color-surface-muted)' }}>
              {[
                isEn ? 'Invoice Code' : 'Mã hóa đơn',
                isEn ? 'Customer' : 'Khách hàng',
                isEn ? 'Amount' : 'Số tiền',
                isEn ? 'Method' : 'Phương thức',
                isEn ? 'Created At' : 'Ngày tạo',
                isEn ? 'Status' : 'Trạng thái',
                isEn ? 'Actions' : 'Thao tác',
              ].map((col) => (
                <th
                  key={col}
                  style={{
                    padding: '10px 16px',
                    textAlign: 'left',
                    fontFamily: 'var(--font-inter)',
                    fontSize: '11px',
                    fontWeight: 500,
                    color: 'var(--color-text-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    borderBottom: '1px solid var(--color-border)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  {isEn ? 'Loading invoices list...' : 'Đang tải danh sách hóa đơn...'}
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  {invoiceError ? (isEn ? 'Invoice list unavailable.' : 'Chưa tải được danh sách hóa đơn.') : (isEn ? 'No matching invoices found.' : 'Không tìm thấy hóa đơn nào phù hợp.')}
                </td>
              </tr>
            ) : (
              filtered.map((invoice) => {
                const studentDisplayName = invoice.studentName || (isEn ? 'Customer' : 'Khách hàng')

                return (
                  <tr
                    key={invoice.id}
                    style={{
                      borderBottom: '1px solid var(--color-border)',
                      backgroundColor: selectedInvoiceId === invoice.id ? 'var(--color-primary-light)' : 'transparent',
                    }}
                  >
                    {/* Payment Code */}
                    <td style={{ padding: '12px 16px', fontSize: '13px', fontWeight: 600, fontFamily: 'monospace' }}>
                      <span style={{ color: 'var(--color-primary)' }}>#{invoice.paymentCode}</span>
                    </td>

                    {/* Student Info */}
                    <td style={{ padding: '12px 16px', fontSize: '13px' }}>
                      <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{studentDisplayName}</div>
                      {invoice.studentPhone && (
                        <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)' }}>{invoice.studentPhone}</div>
                      )}
                    </td>

                    {/* Amount */}
                    <td style={{ padding: '12px 16px', fontSize: '13px', fontWeight: 700 }}>
                      {formatMoney(invoice.amount, invoice.currency)}
                    </td>

                    {/* Payment Method Badge */}
                    <td style={{ padding: '12px 16px', fontSize: '12px' }}>
                      <span style={{ padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {(invoice as unknown as { paymentMethod?: string }).paymentMethod || '—'}
                      </span>
                    </td>

                    {/* Date */}
                    <td style={{ padding: '12px 16px', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                      {new Date(invoice.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')}
                    </td>

                    {/* Status */}
                    <td style={{ padding: '12px 16px' }}>
                      <StatusBadge status={invoice.displayStatus ?? invoice.status} />
                    </td>

                    {/* Actions */}
                    <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                          id={`btn-view-invoice-${invoice.id}`}
                          onClick={() => onSelectInvoice(invoice.id)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--color-border)',
                            backgroundColor: 'var(--color-surface)',
                            color: 'var(--color-text-primary)',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <Eye size={14} />
                          <span>{isEn ? 'Details' : 'Chi tiết'}</span>
                        </button>

                        {invoice.status === 'PENDING' && <InvoiceReminder invoiceId={invoice.id} />}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
        <nav aria-label={isEn ? 'Invoice pages' : 'Trang hóa đơn'} className="flex flex-wrap items-center justify-end gap-3 p-4 text-sm">
          <span>{isEn ? 'Page' : 'Trang'} {page} / {data?.pagination.totalPages ?? '—'} · {data?.pagination.total ?? '—'} {isEn ? 'invoices' : 'hóa đơn'}</span>
          <Button variant="secondary" disabled={page <= 1 || isLoading} onClick={() => setPage(value => value - 1)}>{isEn ? 'Previous' : 'Trước'}</Button>
          <Button variant="secondary" disabled={isLoading || !data || page >= data.pagination.totalPages} onClick={() => setPage(value => value + 1)}>{isEn ? 'Next' : 'Sau'}</Button>
        </nav>
      </div>
    </div>
  )
}

function SettingsTab() {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [bankAccount, setBankAccount] = useState('')
  const [bankName, setBankName] = useState('')
  const [accountName, setAccountName] = useState('')
  const [isSaved, setIsSaved] = useState(false)

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/finance/vietqr`
      : 'https://pilot-studio.stuvin.vn/api/finance/vietqr'

  // Fetch real provider accounts from DB
  const { data: accountsData } = useQuery({
    queryKey: ['finance', 'provider-accounts'],
    queryFn: async () => {
      const res = await fetch('/api/finance/provider-accounts')
      if (!res.ok) return []
      const json = await res.json()
      return json.data || []
    },
  })

  useEffect(() => {
    if (Array.isArray(accountsData) && accountsData.length > 0) {
      const acc = accountsData[0]
      if (acc.bankAccount) setBankAccount(acc.bankAccount)
      if (acc.bankCode) setBankName(acc.bankCode)
    }
  }, [accountsData])

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async (payload: { bankAccount: string; bankCode: string }) => {
      const res = await fetch('/api/finance/provider-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'SEPAY',
          bankAccount: payload.bankAccount,
          bankCode: payload.bankCode,
        }),
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to save gateway configuration' : 'Không thể lưu cấu hình cổng thanh toán')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['finance', 'provider-accounts'] })
      setIsSaved(true)
      setTimeout(() => setIsSaved(false), 3000)
    },
  })

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    saveMutation.mutate({ bankAccount, bankCode: bankName })
  }

  return (
    <div style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <form
        onSubmit={handleSave}
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-card)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
          {isEn ? 'VietQR / SePay Payment Gateway Configuration' : 'Cấu hình Tài khoản Nhận Tiền VietQR / SePay'}
        </h3>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
          {isEn
            ? 'The system generates dynamic VietQR codes per invoice and automatically reconciles incoming bank transfers via SePay webhooks.'
            : 'Hệ thống sẽ tự động sinh mã VietQR động theo từng hóa đơn và đối soát khớp lệnh tức thì qua SePay webhook.'}
        </p>

        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
            {isEn ? 'Beneficiary Bank' : 'Ngân hàng thụ hưởng'}
          </label>
          <input
            id="input-bank-name"
            type="text"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', fontSize: '13.5px' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
            {isEn ? 'Bank Account Number' : 'Số tài khoản ngân hàng'}
          </label>
          <input
            id="input-bank-account"
            type="text"
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', fontSize: '13.5px', fontFamily: 'monospace' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
            {isEn ? 'Account Holder Name (Uppercase)' : 'Tên chủ tài khoản (In hoa không dấu)'}
          </label>
          <input
            id="input-account-name"
            type="text"
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', fontSize: '13.5px' }}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
            {isEn ? 'Webhook Endpoint (Paste into SePay)' : 'Webhook Endpoint (Điền vào SePay)'}
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              readOnly
              value={webhookUrl}
              style={{ flex: 1, padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', fontSize: '13px', backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', fontFamily: 'monospace' }}
            />
            <button
              type="button"
              onClick={() => handleCopy(webhookUrl, 'webhook')}
              style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
            >
              {copiedKey === 'webhook' ? (isEn ? 'Copied ✓' : 'Đã chép ✓') : (isEn ? 'Copy' : 'Sao chép')}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '10px' }}>
          <Button
            id="btn-save-finance-settings"
            variant="primary"
            size="md"
            disabled={saveMutation.isPending}
          >
            {isSaved
              ? (isEn ? 'Configuration Saved ✓' : 'Đã lưu cấu hình ✓')
              : saveMutation.isPending
              ? (isEn ? 'Saving...' : 'Đang lưu...')
              : (isEn ? 'Save Settings' : 'Lưu cài đặt')}
          </Button>
        </div>
      </form>
    </div>
  )
}

export default function FinancePage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[var(--color-text-muted)]">{isEn ? 'Loading finance...' : 'Đang tải tài chính...'}</div>}>
      <FinanceContent />
    </Suspense>
  )
}
