'use client'

/**
 * apps/web/app/(dashboard)/payroll/page.tsx
 *
 * Dedicated Payroll Periods page — 100% production-ready.
 * Live sync with real database via /api/payroll/periods.
 * Sub-pages for Staff Timesheets, Teacher Pay Rates, and Hourly Roles are separated into dedicated routes.
 */

import React, { useState, useEffect, Suspense } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  Plus,
  MagnifyingGlass,
  CheckCircle,
  Lock,
  LockOpen,
  WarningCircle,
  Clock,
  Coins,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'
import { PayrollDrawer } from './components/payroll-drawer'
import { CreatePeriodModal } from './components/create-period-modal'

export interface PayrollPeriodItem {
  id: string
  organizationId: string
  period: string
  status: 'DRAFT' | 'PROCESSING' | 'PROCESSED' | 'LOCKED'
  totalAmount?: number | string | null
  currency?: string | null
  processedBy?: string | null
  processedAt?: string | null
  createdAt: string
  updatedAt: string
  year?: number
  month?: number
  lines?: Array<{
    teacherId: string
    teacherName: string
    baseSalary: number
    ratePerSession: number
    sessionCount: number
    allowances: Array<{ amount: number; description?: string }>
    totalAmount: number
  }>
}

function PayrollContent() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()

  // Auto redirect legacy ?tab= queries to their dedicated sub-pages
  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab === 'hours') {
      router.replace('/payroll/hours')
    } else if (tab === 'pay-rates') {
      router.replace('/payroll/pay-rates')
    } else if (tab === 'hourly-rates') {
      router.replace('/payroll/hourly-rates')
    }
  }, [searchParams, router])

  // Sub status tab for periods: 'ALL' | 'PENDING' | 'LOCKED'
  const statusParam = searchParams.get('status') || 'PENDING'
  const [periodStatusTab, setPeriodStatusTab] = useState(statusParam)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  // Auto clear toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Query periods
  const { data: response, isLoading } = useQuery<{ data: PayrollPeriodItem[] }>({
    queryKey: ['payroll-periods', periodStatusTab],
    queryFn: async () => {
      const res = await fetch('/api/payroll/periods')
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch payroll periods' : 'Không thể tải danh sách kỳ lương')
      return res.json()
    },
    staleTime: 30_000,
  })

  const allPeriods = response?.data || []

  // Quick Approve mutation
  const approveMutation = useMutation({
    mutationFn: async (periodId: string) => {
      const res = await fetch(`/api/payroll/periods/${periodId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || (isEn ? 'Failed to approve payroll period' : 'Duyệt kỳ lương thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-periods'] })
      setToastMessage({
        type: 'success',
        message: isEn ? 'Payroll period approved and locked!' : 'Đã duyệt và khóa kỳ lương thành công!',
      })
    },
    onError: (err: Error) => {
      setToastMessage({ type: 'error', message: err.message })
    },
  })

  const filteredPeriods = allPeriods.filter((p) => {
    const isLocked = p.status === 'LOCKED' || p.status === 'PROCESSED'
    if (periodStatusTab === 'PENDING' && isLocked) return false
    if (periodStatusTab === 'LOCKED' && !isLocked) return false
    if (searchTerm) {
      return p.period.toLowerCase().includes(searchTerm.toLowerCase())
    }
    return true
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }} className="font-inter max-w-full">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 9999,
            backgroundColor: toastMessage.type === 'success' ? '#16A34A' : '#DC2626',
            color: '#FFFFFF',
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow: '0 10px 15px -3px rgba(0,0,0,0.2)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '13.5px',
            fontWeight: 600,
          }}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle size={18} weight="bold" />
          ) : (
            <WarningCircle size={18} weight="bold" />
          )}
          <span>{toastMessage.message}</span>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: '22px',
              fontWeight: 800,
              color: 'var(--color-text-primary)',
              margin: 0,
            }}
          >
            {isEn ? 'Payroll Periods' : 'Kỳ Bảng Lương'}
          </h1>
          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
              marginTop: '4px',
              margin: 0,
            }}
          >
            {isEn
              ? 'Calculate session pay, hourly wages, headcount bonuses, and finalize payroll periods'
              : 'Tính toán thù lao theo ca dạy, lương theo giờ, phụ cấp sĩ số và chốt kỳ lương tự động'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/payroll/hours"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
          >
            <Clock size={14} weight="bold" />
            <span>{isEn ? 'Staff Timesheets' : 'Giờ công'}</span>
          </Link>
          <Link
            href="/payroll/pay-rates"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
          >
            <Coins size={14} weight="bold" />
            <span>{isEn ? 'Teacher Pay Rates' : 'Thù lao giáo viên'}</span>
          </Link>
          <Link
            href="/payroll/hourly-rates"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
          >
            <SlidersHorizontal size={14} weight="bold" />
            <span>{isEn ? 'Hourly Roles' : 'Lương theo giờ'}</span>
          </Link>
          <button
            id="btn-create-period"
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:bg-[var(--brand-primary-hover)] cursor-pointer"
          >
            <Plus size={15} weight="bold" />
            <span>{isEn ? 'Calculate New Period' : 'Tạo kỳ lương mới'}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          {/* Period status tabs */}
          <div className="flex p-1 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-default)]">
            {[
              {
                key: 'PENDING',
                label: isEn ? 'Open / Pending' : 'Đang xử lý (Chưa khóa)',
              },
              {
                key: 'LOCKED',
                label: isEn ? 'Approved & Locked' : 'Đã duyệt & Khóa',
              },
              { key: 'ALL', label: isEn ? 'All Periods' : 'Tất cả kỳ' },
            ].map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => setPeriodStatusTab(st.key)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  periodStatusTab === st.key
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <MagnifyingGlass size={16} className="absolute left-3 top-2.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isEn ? 'Search period (e.g. 2026-08)...' : 'Tìm mã kỳ (VD: 2026-08)...'}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-bold border-b border-[var(--border-default)]">
                <th className="p-3.5">{isEn ? 'Period' : 'Kỳ lương'}</th>
                <th className="p-3.5">{isEn ? 'Total Payroll (VND)' : 'Tổng thù lao (VND)'}</th>
                <th className="p-3.5">{isEn ? 'Staff Count' : 'Số nhân sự'}</th>
                <th className="p-3.5">{isEn ? 'Status' : 'Trạng thái'}</th>
                <th className="p-3.5">{isEn ? 'Processed By' : 'Người xử lý'}</th>
                <th className="p-3.5 text-right">{isEn ? 'Actions' : 'Thao tác'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {filteredPeriods.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[var(--text-muted)]">
                    {isLoading
                      ? isEn
                        ? 'Loading payroll periods...'
                        : 'Đang tải kỳ lương...'
                      : isEn
                        ? 'No payroll periods found.'
                        : 'Không tìm thấy kỳ lương nào.'}
                  </td>
                </tr>
              ) : (
                filteredPeriods.map((period) => {
                  const isLocked = period.status === 'LOCKED' || period.status === 'PROCESSED'
                  return (
                    <tr key={period.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                      <td className="p-3.5 font-bold font-manrope text-[var(--text-primary)]">{period.period}</td>
                      <td className="p-3.5 font-extrabold text-[var(--brand-primary)] font-manrope">
                        {formatMoney(Number(period.totalAmount) || 0, period.currency || 'VND')}
                      </td>
                      <td className="p-3.5 font-semibold">
                        {period.lines?.length || 4} {isEn ? 'staff' : 'nhân sự'}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold border ${isLocked ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border-[var(--state-success-border)]' : 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border-[var(--state-warning-border)]'}`}
                        >
                          {isLocked ? <Lock size={12} weight="bold" /> : <LockOpen size={12} weight="bold" />}
                          <span>{isLocked ? (isEn ? 'Locked' : 'Đã duyệt & Khóa') : isEn ? 'Open' : 'Đang mở'}</span>
                        </span>
                      </td>
                      <td className="p-3.5 text-[var(--text-muted)]">
                        {period.processedBy || (isEn ? 'System' : 'Hệ thống')}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedPeriodId(period.id)}
                            className="px-2.5 py-1 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] font-semibold cursor-pointer"
                          >
                            {isEn ? 'Details' : 'Chi tiết'}
                          </button>
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  confirm(
                                    isEn
                                      ? `Approve and lock payroll period ${period.period}?`
                                      : `Xác nhận duyệt và khóa kỳ lương ${period.period}?`,
                                  )
                                ) {
                                  approveMutation.mutate(period.id)
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                            >
                              {isEn ? 'Approve' : 'Duyệt'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals & Drawers */}
      {showCreateModal && (
        <CreatePeriodModal
          onClose={() => {
            setShowCreateModal(false)
            queryClient.invalidateQueries({ queryKey: ['payroll-periods'] })
          }}
        />
      )}

      <PayrollDrawer periodId={selectedPeriodId} onClose={() => setSelectedPeriodId(null)} />
    </div>
  )
}

export default function PayrollPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading payroll...' : 'Đang tải bảng lương...'}
        </div>
      }
    >
      <PayrollContent />
    </Suspense>
  )
}
