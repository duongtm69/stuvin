'use client'

/**
 * apps/web/app/(dashboard)/payroll/hourly-rates/hourly-rates-client.tsx
 *
 * Dedicated Hourly Roles & Wages page — 100% production-ready.
 * Live sync with real database via /api/payroll/hourly-rates.
 */

import React, { useState, useEffect, Suspense } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Plus,
  CheckCircle,
  WarningCircle,
  Trash,
  X,
  CurrencyDollar,
  Clock,
  Coins,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'

export interface HourlyRateConfig {
  id: string
  instructorProfileId: string
  roleName: string
  hourlyRateVnd: number
  weekendMultiplier: number
  overtimeMultiplier: number
}

function HourlyRatesContent() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [showAddHourlyRateModal, setShowAddHourlyRateModal] = useState(false)
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  // Form states: Hourly rate
  const [hourlyInstructorId, setHourlyInstructorId] = useState('')
  const [newHourlyWage, setNewHourlyWage] = useState('40000')

  // Auto clear toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Query Hourly Rates
  const { data: hourlyRatesData, isLoading: isLoadingHourlyRates } = useQuery<{
    data: HourlyRateConfig[]
    instructors: Array<{ id: string; fullName: string }>
  }>({
    queryKey: ['payroll-hourly-rates'],
    queryFn: async () => {
      const res = await fetch('/api/payroll/hourly-rates')
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch hourly rates' : 'Không thể tải bảng lương theo giờ')
      return res.json()
    },
  })

  const hourlyRatesList = hourlyRatesData?.data || []
  const hourlyInstructors = hourlyRatesData?.instructors || []

  // Create Hourly Rate
  const createHourlyRateMutation = useMutation({
    mutationFn: async (payload: { instructorProfileId: string; hourlyRateVnd: number }) => {
      const res = await fetch('/api/payroll/hourly-rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || (isEn ? 'Failed to create hourly rate' : 'Tạo mức lương thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-hourly-rates'] })
      setShowAddHourlyRateModal(false)
      setHourlyInstructorId('')
      setToastMessage({
        type: 'success',
        message: isEn ? 'Hourly role rate added!' : 'Đã thêm mức lương theo giờ mới!',
      })
    },
    onError: (err: Error) => {
      setToastMessage({ type: 'error', message: err.message })
    },
  })

  // Delete Hourly Rate
  const deleteHourlyRateMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/payroll/hourly-rates?id=${id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to delete hourly rate' : 'Xóa mức lương thất bại')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-hourly-rates'] })
      setToastMessage({
        type: 'success',
        message: isEn ? 'Hourly rate deleted!' : 'Đã xóa mức lương theo giờ!',
      })
    },
    onError: (err: Error) => {
      setToastMessage({ type: 'error', message: err.message })
    },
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
            {isEn ? 'Hourly Roles & Wages' : 'Mức Lương Theo Giờ Theo Vị Trí'}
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
              ? 'Define hourly pay rates, weekend shift multipliers, and overtime (OT) scales for staff'
              : 'Thiết lập định mức thù lao theo giờ, hệ số ca cuối tuần và hệ số ca tăng ca cho nhân sự'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/payroll"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
          >
            <CurrencyDollar size={14} weight="bold" />
            <span>{isEn ? 'Payroll Periods' : 'Kỳ lương'}</span>
          </Link>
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
          <button
            id="btn-add-hourly-rate"
            type="button"
            onClick={() => setShowAddHourlyRateModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:bg-[var(--brand-primary-hover)] cursor-pointer"
          >
            <Plus size={15} weight="bold" />
            <span>{isEn ? 'Add Role Wage' : 'Thêm mức lương theo giờ'}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="space-y-4">
        <div className="flex items-center justify-between p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm text-[var(--text-primary)] font-manrope">
              {isEn
                ? `Hourly Wages by Role (${hourlyRatesList.length} roles)`
                : `Mức lương theo giờ theo Vị trí (${hourlyRatesList.length} vị trí)`}
            </h3>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-bold border-b border-[var(--border-default)]">
                <th className="p-3.5">{isEn ? 'Role' : 'Vị trí nhân sự'}</th>
                <th className="p-3.5">{isEn ? 'Base Hourly Rate' : 'Mức lương cơ bản / giờ'}</th>
                <th className="p-3.5">{isEn ? 'Weekend Multiplier' : 'Hệ số ca Cuối tuần'}</th>
                <th className="p-3.5">{isEn ? 'Overtime (OT) Multiplier' : 'Hệ số ca Tăng ca (OT)'}</th>
                <th className="p-3.5 text-right">{isEn ? 'Actions' : 'Thao tác'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {isLoadingHourlyRates ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'Loading role wages...' : 'Đang tải bảng lương theo giờ...'}
                  </td>
                </tr>
              ) : hourlyRatesList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'No hourly rates configured.' : 'Chưa có cấu hình lương theo giờ.'}
                  </td>
                </tr>
              ) : (
                hourlyRatesList.map((hrRate) => (
                  <tr key={hrRate.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                    <td className="p-3.5 font-bold text-[var(--text-primary)] font-manrope">{hrRate.roleName}</td>
                    <td className="p-3.5 font-extrabold text-[var(--brand-primary)] font-manrope">
                      {formatMoney(hrRate.hourlyRateVnd, 'VND')} {isEn ? '/ hr' : '/ giờ'}
                    </td>
                    <td className="p-3.5 font-semibold">x{hrRate.weekendMultiplier}</td>
                    <td className="p-3.5 font-semibold text-emerald-600">x{hrRate.overtimeMultiplier}</td>
                    <td className="p-3.5 text-right">
                      <button
                        id={`btn-delete-hourly-rate-${hrRate.id}`}
                        type="button"
                        onClick={() => {
                          if (confirm(isEn ? 'Remove this hourly rate?' : 'Xác nhận xóa mức lương theo giờ này?')) {
                            deleteHourlyRateMutation.mutate(hrRate.id)
                          }
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        title={isEn ? 'Delete' : 'Xóa'}
                      >
                        <Trash size={15} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Add Hourly Role Rate */}
      {showAddHourlyRateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Add Role Hourly Wage' : 'Thêm mức lương theo giờ'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddHourlyRateModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Staff / Instructor' : 'Nhân sự / Giảng viên'} *
                </label>
                <select
                  id="select-hourly-instructor"
                  value={hourlyInstructorId}
                  onChange={(e) => setHourlyInstructorId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-semibold"
                >
                  <option value="">{isEn ? 'Select staff...' : 'Chọn nhân sự...'}</option>
                  {hourlyInstructors.map((instructor) => (
                    <option key={instructor.id} value={instructor.id}>
                      {instructor.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Base Hourly Rate (VND)' : 'Mức lương cơ bản / giờ (VND)'} *
                </label>
                <input
                  id="input-role-wage"
                  type="number"
                  value={newHourlyWage}
                  onChange={(e) => setNewHourlyWage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setShowAddHourlyRateModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                id="btn-submit-hourly-rate"
                type="button"
                disabled={!hourlyInstructorId || createHourlyRateMutation.isPending}
                onClick={() => {
                  createHourlyRateMutation.mutate({
                    instructorProfileId: hourlyInstructorId,
                    hourlyRateVnd: Number(newHourlyWage) || 40000,
                  })
                }}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {createHourlyRateMutation.isPending
                  ? isEn
                    ? 'Saving...'
                    : 'Đang lưu...'
                  : isEn
                    ? 'Add Role Wage'
                    : 'Thêm mức lương'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function HourlyRatesClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading role wages...' : 'Đang tải bảng lương theo giờ...'}
        </div>
      }
    >
      <HourlyRatesContent />
    </Suspense>
  )
}
