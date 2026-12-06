'use client'

/**
 * apps/web/app/(dashboard)/payroll/pay-rates/pay-rates-client.tsx
 *
 * Dedicated Teacher Pay Rates configuration page — 100% production-ready.
 * Live sync with real database via /api/payroll/pay-rates.
 */

import React, { useState, useEffect, Suspense } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Plus,
  CheckCircle,
  WarningCircle,
  X,
  CurrencyDollar,
  Clock,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'

export interface TeacherPayRateConfig {
  id: string
  teacherId?: string
  teacherName: string
  rateType: 'PER_SESSION' | 'PERCENTAGE' | 'TIERED'
  baseRatePerSession: number
  headcountBonusPerStudent: number
  privateOneOnOnePercent: number
  minGuaranteeMonthly: number
  note?: string
  effectiveFrom?: string
}

function PayRatesContent() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [showAddTeacherRateModal, setShowAddTeacherRateModal] = useState(false)
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  // Form states: Teacher rate
  const [rateTeacherId, setRateTeacherId] = useState('')
  const [rateBasePerSession, setRateBasePerSession] = useState('250000')
  const [rateHeadcountBonus, setRateHeadcountBonus] = useState('20000')
  const [rateMinGuarantee, setRateMinGuarantee] = useState('10000000')
  const [rateNote, setRateNote] = useState('')

  // Auto clear toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Query Teacher Pay Rates
  const { data: payRatesData, isLoading: isLoadingPayRates } = useQuery<{
    data: TeacherPayRateConfig[]
    teachers: Array<{ id: string; fullName: string }>
  }>({
    queryKey: ['payroll-pay-rates'],
    queryFn: async () => {
      const res = await fetch('/api/payroll/pay-rates')
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch pay rates' : 'Không thể tải cấu hình thù lao')
      return res.json()
    },
  })

  const teacherRatesList = payRatesData?.data || []
  const activeTeachers = payRatesData?.teachers || []

  // Create Teacher Rate
  const createTeacherRateMutation = useMutation({
    mutationFn: async (payload: {
      teacherId: string
      baseRatePerSession: number
      headcountBonusPerStudent: number
      minGuaranteeMonthly: number
      note?: string
    }) => {
      const res = await fetch('/api/payroll/pay-rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || (isEn ? 'Failed to save rate' : 'Lưu thù lao thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-pay-rates'] })
      setShowAddTeacherRateModal(false)
      setRateNote('')
      setToastMessage({
        type: 'success',
        message: isEn ? 'Teacher pay rate saved!' : 'Đã lưu cấu hình thù lao giáo viên!',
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
            {isEn ? 'Teacher Pay Rates' : 'Cấu hình Mức thù lao Giáo viên'}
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
              ? 'Configure base session rates, headcount attendance bonuses, and minimum salary guarantees'
              : 'Thiết lập đơn giá theo buổi dạy nhóm, phụ cấp sĩ số học viên và mức lương bảo đảm tối thiểu'}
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
            href="/payroll/hourly-rates"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors no-underline"
          >
            <SlidersHorizontal size={14} weight="bold" />
            <span>{isEn ? 'Hourly Roles' : 'Lương theo giờ'}</span>
          </Link>
          <button
            id="btn-add-teacher-rate"
            type="button"
            onClick={() => setShowAddTeacherRateModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:bg-[var(--brand-primary-hover)] cursor-pointer"
          >
            <Plus size={15} weight="bold" />
            <span>{isEn ? 'Add Pay Config' : 'Cấu hình thù lao'}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="space-y-4">
        <div className="flex items-center justify-between p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm text-[var(--text-primary)] font-manrope">
              {isEn
                ? `Teacher Pay Rate Configuration (${teacherRatesList.length} configs)`
                : `Cấu hình Mức thù lao Giáo viên (${teacherRatesList.length} cấu hình)`}
            </h3>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-bold border-b border-[var(--border-default)]">
                <th className="p-3.5">{isEn ? 'Instructor' : 'Giáo viên / HLV'}</th>
                <th className="p-3.5">{isEn ? 'Formula Type' : 'Công thức tính'}</th>
                <th className="p-3.5">{isEn ? 'Base Rate / Class' : 'Đơn giá / Buổi nhóm'}</th>
                <th className="p-3.5">{isEn ? 'Headcount Bonus' : 'Phụ cấp sĩ số / Học viên'}</th>
                <th className="p-3.5">{isEn ? 'Monthly Min Guarantee' : 'Lương cứng tối thiểu'}</th>
                <th className="p-3.5">{isEn ? 'Notes' : 'Ghi chú'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {isLoadingPayRates ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'Loading teacher pay rates...' : 'Đang tải cấu hình thù lao...'}
                  </td>
                </tr>
              ) : teacherRatesList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'No teacher pay rate configurations found.' : 'Chưa có cấu hình thù lao nào.'}
                  </td>
                </tr>
              ) : (
                teacherRatesList.map((tr) => (
                  <tr key={tr.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                    <td className="p-3.5 font-bold text-[var(--text-primary)] font-manrope">{tr.teacherName}</td>
                    <td className="p-3.5 text-[var(--brand-primary)] font-semibold">{tr.rateType}</td>
                    <td className="p-3.5 font-extrabold font-manrope">{formatMoney(tr.baseRatePerSession, 'VND')}</td>
                    <td className="p-3.5 font-semibold text-emerald-600">
                      +{formatMoney(tr.headcountBonusPerStudent, 'VND')}
                    </td>
                    <td className="p-3.5 font-mono">{formatMoney(tr.minGuaranteeMonthly, 'VND')}</td>
                    <td className="p-3.5 text-[var(--text-muted)]">{tr.note || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Add Teacher Rate */}
      {showAddTeacherRateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Configure Teacher Pay Rate' : 'Cấu hình thù lao giáo viên'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddTeacherRateModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Instructor' : 'Giáo viên'} *
                </label>
                <select
                  id="select-teacher"
                  value={rateTeacherId}
                  onChange={(e) => setRateTeacherId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-semibold"
                >
                  <option value="">{isEn ? 'Select teacher...' : 'Chọn giáo viên...'}</option>
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Base Rate / Class (VND)' : 'Đơn giá cứng / Buổi dạy (VND)'} *
                </label>
                <input
                  id="input-rate-base"
                  type="number"
                  value={rateBasePerSession}
                  onChange={(e) => setRateBasePerSession(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Headcount Bonus / Student (VND)' : 'Phụ cấp sĩ số / Mỗi học viên (VND)'}
                </label>
                <input
                  id="input-rate-headcount"
                  type="number"
                  value={rateHeadcountBonus}
                  onChange={(e) => setRateHeadcountBonus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Monthly Min Guarantee (VND)' : 'Lương bảo đảm tối thiểu / Tháng (VND)'}
                </label>
                <input
                  id="input-rate-min"
                  type="number"
                  value={rateMinGuarantee}
                  onChange={(e) => setRateMinGuarantee(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">{isEn ? 'Note' : 'Ghi chú'}</label>
                <input
                  id="input-rate-note"
                  type="text"
                  placeholder={isEn ? 'e.g. Master Pilates Trainer tier' : 'VD: Bậc giáo viên Master Pilates'}
                  value={rateNote}
                  onChange={(e) => setRateNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setShowAddTeacherRateModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                id="btn-submit-teacher-rate"
                type="button"
                disabled={!rateTeacherId || createTeacherRateMutation.isPending}
                onClick={() => {
                  createTeacherRateMutation.mutate({
                    teacherId: rateTeacherId,
                    baseRatePerSession: Number(rateBasePerSession) || 200000,
                    headcountBonusPerStudent: Number(rateHeadcountBonus) || 0,
                    minGuaranteeMonthly: Number(rateMinGuarantee) || 0,
                    note: rateNote,
                  })
                }}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {createTeacherRateMutation.isPending
                  ? isEn
                    ? 'Saving...'
                    : 'Đang lưu...'
                  : isEn
                    ? 'Save Config'
                    : 'Lưu cấu hình'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function PayRatesClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading teacher pay rates...' : 'Đang tải cấu hình thù lao...'}
        </div>
      }
    >
      <PayRatesContent />
    </Suspense>
  )
}
