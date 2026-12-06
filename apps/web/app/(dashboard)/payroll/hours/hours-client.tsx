'use client'

/**
 * apps/web/app/(dashboard)/payroll/hours/hours-client.tsx
 *
 * Dedicated Staff Timesheets & Hours page — 100% production-ready.
 * Live sync with real database via /api/payroll/hours, search, log hours modal, delete record.
 */

import React, { useState, useEffect, Suspense } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Plus,
  MagnifyingGlass,
  CheckCircle,
  WarningCircle,
  Trash,
  X,
  CurrencyDollar,
  Coins,
  SlidersHorizontal,
} from '@phosphor-icons/react'

export interface StaffHourRecord {
  id: string
  staffId?: string
  staffName: string
  role: string
  date: string
  clockIn: string
  clockOut: string
  totalHours: number
  task: string
  status: 'APPROVED' | 'PENDING'
  rateAmount?: number | null
  rateCurrency?: string | null
}

function HoursContent() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [searchTerm, setSearchTerm] = useState('')
  const [showLogHoursModal, setShowLogHoursModal] = useState(false)
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  // Form states: Log hours
  const [hourStaffId, setHourStaffId] = useState('')
  const [hourDate, setHourDate] = useState(new Date().toISOString().slice(0, 10))
  const [hourClockIn, setHourClockIn] = useState('08:30')
  const [hourClockOut, setHourClockOut] = useState('17:00')
  const [hourNotes, setHourNotes] = useState('')
  const [hourRateAmount, setHourRateAmount] = useState('80000')

  // Auto clear toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [toastMessage])

  // Query Staff Hours
  const { data: hoursData, isLoading: isLoadingHours } = useQuery<{
    data: StaffHourRecord[]
    summary: { totalRecords: number; totalHours: number; staffCount: number }
    staffProfiles: Array<{ id: string; fullName: string }>
  }>({
    queryKey: ['payroll-hours', searchTerm],
    queryFn: async () => {
      const url = searchTerm ? `/api/payroll/hours?q=${encodeURIComponent(searchTerm)}` : '/api/payroll/hours'
      const res = await fetch(url)
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch staff hours' : 'Không thể tải nhật ký giờ công')
      return res.json()
    },
  })

  const hoursList = hoursData?.data || []
  const staffProfiles = hoursData?.staffProfiles || []

  // Create Staff Hour
  const logHourMutation = useMutation({
    mutationFn: async (payload: {
      staffProfileId: string
      date: string
      clockIn: string
      clockOut: string
      notes: string
      rateAmount: number
    }) => {
      const res = await fetch('/api/payroll/hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || (isEn ? 'Failed to log hours' : 'Ghi nhận giờ công thất bại'))
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-hours'] })
      setShowLogHoursModal(false)
      setHourNotes('')
      setToastMessage({
        type: 'success',
        message: isEn ? 'Staff hours logged successfully!' : 'Đã ghi nhận giờ làm việc thành công!',
      })
    },
    onError: (err: Error) => {
      setToastMessage({ type: 'error', message: err.message })
    },
  })

  // Delete Staff Hour
  const deleteHourMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/payroll/hours?id=${id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(isEn ? 'Failed to delete record' : 'Xóa bản ghi thất bại')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payroll-hours'] })
      setToastMessage({
        type: 'success',
        message: isEn ? 'Hours record removed!' : 'Đã xóa bản ghi giờ làm!',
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
            {isEn ? 'Staff Timesheets' : 'Nhật ký Giờ công Làm việc'}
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
              ? 'Track staff shift clock-ins, duration logs, and verified attendance'
              : 'Theo dõi giờ làm việc, ca trực, chấm công và xác thực thời gian làm việc của nhân sự'}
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
            id="btn-log-hours"
            type="button"
            onClick={() => setShowLogHoursModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:bg-[var(--brand-primary-hover)] cursor-pointer"
          >
            <Plus size={15} weight="bold" />
            <span>{isEn ? 'Log Staff Hours' : 'Ghi nhận giờ làm'}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-sm text-[var(--text-primary)] font-manrope">
              {isEn
                ? `Timesheet & Attendance Logs (${hoursList.length} records)`
                : `Nhật ký giờ công & Điểm danh làm việc (${hoursList.length} lượt)`}
            </h3>
            {hoursData?.summary && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)] font-bold text-xs">
                {hoursData.summary.totalHours} {isEn ? 'hrs total' : 'tổng giờ'}
              </span>
            )}
            {hoursData?.summary?.staffCount !== undefined && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] font-semibold text-xs">
                {hoursData.summary.staffCount} {isEn ? 'staff' : 'nhân sự'}
              </span>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <MagnifyingGlass
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              id="input-search-hours"
              type="text"
              placeholder={isEn ? 'Search staff or notes...' : 'Tìm kiếm nhân sự hoặc ca...'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-bold border-b border-[var(--border-default)]">
                <th className="p-3.5">{isEn ? 'Staff / Instructor' : 'Nhân viên / HLV'}</th>
                <th className="p-3.5">{isEn ? 'Date' : 'Ngày làm việc'}</th>
                <th className="p-3.5">{isEn ? 'Clock In / Out' : 'Giờ vào / Ra'}</th>
                <th className="p-3.5">{isEn ? 'Total Hours' : 'Tổng số giờ'}</th>
                <th className="p-3.5">{isEn ? 'Task / Shift Summary' : 'Nội dung ca trực / Dạy'}</th>
                <th className="p-3.5">{isEn ? 'Status' : 'Trạng thái'}</th>
                <th className="p-3.5 text-right">{isEn ? 'Action' : 'Thao tác'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {isLoadingHours ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'Loading timesheet records...' : 'Đang tải dữ liệu giờ làm...'}
                  </td>
                </tr>
              ) : hoursList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[var(--text-muted)]">
                    {isEn ? 'No staff hour logs found.' : 'Chưa có bản ghi giờ làm nào.'}
                  </td>
                </tr>
              ) : (
                hoursList.map((hr) => (
                  <tr key={hr.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                    <td className="p-3.5 font-bold text-[var(--text-primary)] font-manrope">{hr.staffName}</td>
                    <td className="p-3.5 font-mono">{hr.date}</td>
                    <td className="p-3.5 font-mono">
                      {hr.clockIn} - {hr.clockOut}
                    </td>
                    <td className="p-3.5 font-extrabold text-[var(--brand-primary)]">
                      {hr.totalHours} {isEn ? 'hrs' : 'giờ'}
                    </td>
                    <td className="p-3.5 text-[var(--text-secondary)] max-w-xs truncate">{hr.task}</td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold border ${hr.status === 'APPROVED' ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border-[var(--state-success-border)]' : 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border-[var(--state-warning-border)]'}`}
                      >
                        {hr.status === 'APPROVED' ? (isEn ? 'Approved' : 'Đã duyệt') : isEn ? 'Pending' : 'Chờ duyệt'}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      <button
                        id={`btn-delete-hour-${hr.id}`}
                        type="button"
                        onClick={() => {
                          if (confirm(isEn ? 'Delete this hour record?' : 'Xác nhận xóa bản ghi giờ làm này?')) {
                            deleteHourMutation.mutate(hr.id)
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

      {/* Modal: Log Staff Hours */}
      {showLogHoursModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Log Staff Hours' : 'Ghi nhận giờ làm việc'}
              </h3>
              <button
                type="button"
                onClick={() => setShowLogHoursModal(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Staff Member' : 'Nhân sự / HLV'} *
                </label>
                <select
                  id="select-hour-staff"
                  value={hourStaffId}
                  onChange={(e) => setHourStaffId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-semibold"
                >
                  <option value="">{isEn ? 'Select staff...' : 'Chọn nhân sự...'}</option>
                  {staffProfiles.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">
                    {isEn ? 'Date' : 'Ngày'} *
                  </label>
                  <input
                    id="input-hour-date"
                    type="date"
                    value={hourDate}
                    onChange={(e) => setHourDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">
                    {isEn ? 'Clock In' : 'Giờ vào'} *
                  </label>
                  <input
                    id="input-hour-clockin"
                    type="time"
                    value={hourClockIn}
                    onChange={(e) => setHourClockIn(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[var(--text-secondary)] mb-1">
                    {isEn ? 'Clock Out' : 'Giờ ra'} *
                  </label>
                  <input
                    id="input-hour-clockout"
                    type="time"
                    value={hourClockOut}
                    onChange={(e) => setHourClockOut(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Hourly Rate (VND)' : 'Mức thù lao / giờ (VND)'}
                </label>
                <input
                  id="input-hour-rate"
                  type="number"
                  value={hourRateAmount}
                  onChange={(e) => setHourRateAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Task / Shift Notes' : 'Nội dung ca trực / Buổi dạy'}
                </label>
                <input
                  id="input-hour-notes"
                  type="text"
                  placeholder={
                    isEn
                      ? 'e.g. 4 Reformer classes, machine inspection...'
                      : 'VD: Dạy 4 ca Reformer, kiểm tra máy móc...'
                  }
                  value={hourNotes}
                  onChange={(e) => setHourNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setShowLogHoursModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                id="btn-submit-log-hours"
                type="button"
                disabled={!hourStaffId || logHourMutation.isPending}
                onClick={() => {
                  logHourMutation.mutate({
                    staffProfileId: hourStaffId,
                    date: hourDate,
                    clockIn: hourClockIn,
                    clockOut: hourClockOut,
                    notes: hourNotes,
                    rateAmount: Number(hourRateAmount) || 80000,
                  })
                }}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {logHourMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : isEn ? 'Save Hours' : 'Ghi nhận'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function HoursClient() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading timesheet records...' : 'Đang tải nhật ký giờ làm...'}
        </div>
      }
    >
      <HoursContent />
    </Suspense>
  )
}
