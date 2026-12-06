'use client'

import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  WarningCircle,
  ArrowsClockwise,
  Eye,
} from '@phosphor-icons/react'
import { InvoiceReminder } from './invoice-reminder'
import { StatusBadge } from '@/components/ui/status-badge'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'

interface DunningItem {
  id: string
  invoiceNumber: string
  customerId: string | null
  customerName: string | null
  customerPhone: string | null
  customerEmail: string | null
  amount: string
  currency: string
  status: string
  createdAt: string
  dueAt: string | null
  failureReason: string | null
}

interface DunningResponse {
  success: boolean
  data: {
    items: DunningItem[]
    total: number
    summary: {
      failedCount: number
      overdueCount: number
      pendingCount: number
    }
  }
}

export function DunningWorkQueueTab({ onSelectInvoice }: { onSelectInvoice: (id: string) => void }) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [filter, setFilter] = useState<'ALL' | 'FAILED' | 'OVERDUE'>('ALL')

  const { data, isLoading, isError, refetch } = useQuery<DunningResponse>({
    queryKey: ['dunning-queue', filter],
    queryFn: async () => {
      const res = await fetch(`/api/finance/dunning?status=${filter === 'ALL' ? '' : filter}`)
      if (!res.ok) throw new Error(isEn ? 'Unable to load dunning queue' : 'Không thể tải danh sách xử lý nợ')
      return res.json()
    },
  })

  const items = data?.data?.items || []
  const summary = data?.data?.summary

  return (
    <div className="space-y-5 font-inter">
      {isError && <p role="alert" className="text-sm text-red-700">{isEn ? 'Could not load the invoice queue.' : 'Không thể tải hàng đợi hóa đơn.'}</p>}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button type="button" aria-pressed={filter === 'ALL'}
          id="filter-dunning-all"
          onClick={() => setFilter('ALL')}
          className={`p-4 text-left rounded-xl border cursor-pointer transition-all ${
            filter === 'ALL'
              ? 'bg-[var(--brand-surface)] border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--brand-primary)]'
          }`}
        >
          <span className="text-xs font-bold text-[var(--text-muted)] uppercase">
            {isEn ? 'Total Items In Queue' : 'Tổng mục cần xử lý'}
          </span>
          <span className="block text-2xl font-extrabold text-[var(--text-primary)] mt-1 font-manrope">
            {isLoading || isError ? '—' : (summary?.failedCount || 0) + (summary?.overdueCount || 0) + (summary?.pendingCount || 0)}
          </span>
        </button>

        <button type="button" aria-pressed={filter === 'FAILED'}
          id="filter-dunning-failed"
          onClick={() => setFilter('FAILED')}
          className={`p-4 text-left rounded-xl border cursor-pointer transition-all ${
            filter === 'FAILED'
              ? 'bg-[var(--state-danger-bg)] border-[var(--state-danger-text)] ring-1 ring-[var(--state-danger-text)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--state-danger-text)]'
          }`}
        >
          <span className="text-xs font-bold text-[var(--state-danger-text)] uppercase">
            {isEn ? 'Invoices With Failed Payments' : 'Hóa đơn có thanh toán thất bại'}
          </span>
          <span className="block text-2xl font-extrabold text-[var(--state-danger-text)] mt-1 font-manrope">
            {isLoading || isError ? '—' : summary?.failedCount || 0}
          </span>
        </button>

        <button type="button" aria-pressed={filter === 'OVERDUE'}
          id="filter-dunning-overdue"
          onClick={() => setFilter('OVERDUE')}
          className={`p-4 text-left rounded-xl border cursor-pointer transition-all ${
            filter === 'OVERDUE'
              ? 'bg-[var(--state-warning-bg)] border-[var(--state-warning-text)] ring-1 ring-[var(--state-warning-text)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--state-warning-text)]'
          }`}
        >
          <span className="text-xs font-bold text-[var(--state-warning-text)] uppercase">
            {isEn ? 'Overdue Invoices' : 'Hóa đơn quá hạn'}
          </span>
          <span className="block text-2xl font-extrabold text-[var(--state-warning-text)] mt-1 font-manrope">
            {isLoading || isError ? '—' : summary?.overdueCount || 0}
          </span>
        </button>
      </div>

      {/* Dunning Work Queue Table */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-[var(--border-default)] flex items-center justify-between">
          <h4 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <WarningCircle size={18} weight="bold" className="text-[var(--state-warning-text)]" />
            <span>{isEn ? 'Collections & Dunning Work Queue' : 'Hàng đợi xử lý công nợ & giao dịch lỗi'}</span>
          </h4>
          <Button id="btn-dunning-refresh" variant="secondary" size="sm" onClick={() => refetch()} icon={<ArrowsClockwise size={14} />}>
            {isEn ? 'Refresh' : 'Làm mới'}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-bold">
                <th className="py-3 px-4">{isEn ? 'CUSTOMER' : 'KHÁCH HÀNG'}</th>
                <th className="py-3 px-4">{isEn ? 'INVOICE CODE' : 'MÃ HÓA ĐƠN'}</th>
                <th className="py-3 px-4">{isEn ? 'AMOUNT' : 'SỐ TIỀN'}</th>
                <th className="py-3 px-4">{isEn ? 'DETAILS' : 'CHI TIẾT'}</th>
                <th className="py-3 px-4">{isEn ? 'STATUS' : 'TRẠNG THÁI'}</th>
                <th className="py-3 px-4 text-right">{isEn ? 'ACTIONS' : 'THAO TÁC XỬ LÝ'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[var(--text-secondary)]">
                    {isEn ? 'Loading queue items...' : 'Đang tải dữ liệu hàng đợi...'}
                  </td>
                </tr>
              ) : isError ? (
                <tr><td colSpan={6} className="py-8 text-center text-red-700">{isEn ? 'Could not load invoices.' : 'Không thể tải hóa đơn.'}</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[var(--text-secondary)]">
                    {isEn ? 'No pending invoices match this filter.' : 'Không có hóa đơn chờ thanh toán phù hợp bộ lọc.'}
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[var(--text-primary)]">{item.customerName || (isEn ? 'No customer linked' : 'Chưa liên kết khách hàng')}</div>
                      {item.customerPhone && <div className="text-[var(--text-muted)] text-[11px] font-mono">{item.customerPhone}</div>}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[var(--brand-primary)]">
                      {item.invoiceNumber}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-[var(--text-primary)]">
                      {formatMoney(item.amount, item.currency)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-[var(--text-secondary)]">{item.failureReason || (item.status === 'OVERDUE' ? (isEn ? 'Invoice due date passed' : 'Hóa đơn đã quá hạn') : (isEn ? 'Payment is pending' : 'Đang chờ thanh toán'))}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(item.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-semibold flex items-center gap-1"
                          title={isEn ? 'View invoice and record a verified payment' : 'Xem hóa đơn và ghi nhận thanh toán thực tế'}
                        >
                          <Eye size={14} weight="bold" />
                          <span>{isEn ? 'Open invoice' : 'Mở hóa đơn'}</span>
                        </button>
                        <InvoiceReminder invoiceId={item.id} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
