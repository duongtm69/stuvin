'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useLocale } from 'next-intl'
import {
  QrCode,
  CheckCircle,
  UserCheck,
  MagnifyingGlass,
  SpinnerGap,
  WarningCircle,
  ArrowsClockwise,
  CornersOut,
  CornersIn,
  Clock,
  Sparkle,
  CalendarDots,
  ShieldCheck,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

interface RosterItem {
  id: string
  studentName: string
  phone: string
  className: string
  sessionStartsAt: string | null
  sessionEndsAt: string | null
  status: string
  attendanceStatus: string
  checkInTime: string | null
  passName: string
}

export default function CheckInKioskDashboardPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [roster, setRoster] = useState<RosterItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successToast, setSuccessToast] = useState<{ studentName: string; className: string } | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const kioskRef = useRef<HTMLDivElement>(null)

  const fetchRoster = useCallback(async (query: string) => {
    try {
      setLoading(true)
      setErrorMessage(null)
      const url = query ? `/api/attendance/check-in?search=${encodeURIComponent(query)}` : '/api/attendance/check-in'
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(
          isVi
            ? `Không thể tải danh sách điểm danh (${res.status})`
            : `Failed to load attendance roster (${res.status})`
        )
      }
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setRoster(json.data)
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : isVi ? 'Lỗi kết nối máy chủ' : 'Server connection error'
      )
    } finally {
      setLoading(false)
    }
  }, [isVi])

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRoster(searchTerm)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchTerm, fetchRoster])

  // Clear success toast after 4s
  useEffect(() => {
    if (!successToast) return
    const timer = setTimeout(() => setSuccessToast(null), 4000)
    return () => clearTimeout(timer)
  }, [successToast])

  async function handleCheckIn(item: RosterItem) {
    setCheckingId(item.id)
    setErrorMessage(null)
    try {
      const res = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrollmentId: item.id, status: 'ATTENDED', checkInMethod: 'KIOSK' }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || (isVi ? 'Điểm danh thất bại' : 'Check-in failed'))
      }

      setRoster((prev) =>
        prev.map((r) =>
          r.id === item.id
            ? { ...r, status: 'ATTENDED', attendanceStatus: 'PRESENT', checkInTime: new Date().toISOString() }
            : r
        )
      )
      setSuccessToast({ studentName: item.studentName, className: item.className })
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : isVi ? 'Điểm danh thất bại' : 'Check-in failed'
      )
    } finally {
      setCheckingId(null)
    }
  }

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      kioskRef.current?.requestFullscreen().catch(() => {})
      setIsFullscreen(true)
    } else {
      document.exitFullscreen().catch(() => {})
      setIsFullscreen(false)
    }
  }

  const attendedCount = roster.filter(
    (r) => r.status === 'ATTENDED' || r.attendanceStatus === 'PRESENT' || r.attendanceStatus === 'LATE'
  ).length

  return (
    <div ref={kioskRef} className="space-y-6 max-w-4xl mx-auto relative bg-[var(--bg-app)]">
      {/* Success Notification */}
      {successToast && (
        <div className="fixed top-6 right-6 z-[100] animate-in fade-in slide-in-from-top-3 duration-200">
          <div className="flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-emerald-600 text-white shadow-2xl border border-emerald-500">
            <CheckCircle size={22} weight="fill" />
            <div>
              <p className="font-bold text-xs">{isVi ? 'Điểm danh thành công!' : 'Checked in successfully!'}</p>
              <p className="text-[11px] opacity-90">
                {successToast.studentName} &bull; {successToast.className}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <PageHeader
        title={isVi ? 'Kiosk Tự Điểm Danh' : 'Self Check-in Kiosk'}
        subtitle={
          isVi
            ? 'Màn hình tiếp đón lễ tân & tự điểm danh dành cho học viên và quầy check-in Studio'
            : 'Front-desk reception and self check-in screen for students and studio check-in kiosks'
        }
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchRoster(searchTerm)}
              disabled={loading}
              className="p-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              title={isVi ? 'Làm mới' : 'Refresh'}
            >
              <ArrowsClockwise size={15} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <>
                  <CornersIn size={14} weight="bold" />
                  <span>{isVi ? 'Thu nhỏ' : 'Exit fullscreen'}</span>
                </>
              ) : (
                <>
                  <CornersOut size={14} weight="bold" />
                  <span>{isVi ? 'Toàn màn hình' : 'Fullscreen'}</span>
                </>
              )}
            </button>
          </div>
        }
      />

      {/* Error alert */}
      {errorMessage && (
        <div className="p-4 rounded-2xl border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-xs flex items-center gap-3">
          <WarningCircle size={20} className="shrink-0 text-[var(--state-danger-text)]" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-medium">
            <span>{isVi ? 'Tổng học viên ca hôm nay' : "Today's Scheduled Students"}</span>
            <CalendarDots size={16} />
          </div>
          <div className="text-2xl font-bold font-manrope text-[var(--text-primary)] mt-1">{roster.length}</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--state-success-border)] shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--state-success-text)] font-medium">
            <span>{isVi ? 'Đã điểm danh' : 'Checked In'}</span>
            <CheckCircle size={16} weight="fill" className="text-[var(--state-success-text)]" />
          </div>
          <div className="text-2xl font-bold font-manrope text-[var(--state-success-text)] mt-1">{attendedCount}</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-medium">
            <span>{isVi ? 'Chờ điểm danh' : 'Pending Check-in'}</span>
            <Clock size={16} />
          </div>
          <div className="text-2xl font-bold font-manrope text-[var(--text-secondary)] mt-1">
            {Math.max(0, roster.length - attendedCount)}
          </div>
        </div>
      </div>

      {/* QR Banner & Scanner Card */}
      <div className="p-6 rounded-2xl border border-[var(--border-default)] bg-gradient-to-r from-indigo-50/70 to-blue-50/40 dark:from-indigo-950/20 dark:to-blue-950/20 flex flex-col sm:flex-row items-center gap-6 shadow-xs">
        <div className="w-20 h-20 rounded-2xl bg-[var(--bg-surface)] border-2 border-dashed border-[var(--brand-primary)]/50 flex items-center justify-center text-[var(--brand-primary)] shadow-sm shrink-0">
          <QrCode size={40} />
        </div>
        <div className="space-y-1 text-center sm:text-left flex-1">
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 mb-1">
            <Sparkle size={11} weight="fill" />
            <span>{isVi ? 'Kiosk Check-in Tự Động' : 'Automated Check-in Kiosk'}</span>
          </div>
          <h3 className="font-bold text-base text-[var(--text-primary)]">
            {isVi
              ? 'Học viên quét mã QR trên ứng dụng STUVIN Mobile Pass'
              : 'Students scan their QR code in the STUVIN Mobile Pass app'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isVi ? (
              <>
                Học viên mở ứng dụng STUVIN, chọn <strong>Thẻ thành viên / Lớp học</strong> và hướng mã QR vào máy quét tại quầy để tự động check-in trong 1 giây.
              </>
            ) : (
              <>
                Students open the STUVIN app, select <strong>Membership Pass / Classes</strong>, and hold their QR code up to the front-desk scanner for instant 1-second check-in.
              </>
            )}
          </p>
        </div>
      </div>

      {/* Search and Student Roster */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <span>{isVi ? 'Danh Sách Học Viên Trong Ca' : 'Session Roster'}</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
              {roster.length}
            </span>
          </h3>
        </div>

        {/* Search bar */}
        <div className="relative">
          <MagnifyingGlass size={16} className="absolute left-3.5 top-3 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder={
              isVi
                ? 'Tìm theo tên học viên, số điện thoại...'
                : 'Search by student name or phone number...'
            }
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] shadow-xs"
          />
        </div>

        {/* List */}
        {loading ? (
          <div className="p-12 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
            <SpinnerGap size={18} className="animate-spin text-[var(--brand-primary)]" />
            <span>{isVi ? 'Đang tải danh sách học viên...' : 'Loading student roster...'}</span>
          </div>
        ) : roster.length === 0 ? (
          <div className="p-12 text-center text-xs text-[var(--text-muted)] rounded-2xl border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)]">
            {isVi
              ? 'Không tìm thấy học viên nào trong ca học hôm nay phù hợp với từ khóa.'
              : "No students in today's sessions match your search."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {roster.map((item) => {
              const isChecked =
                item.status === 'ATTENDED' ||
                item.attendanceStatus === 'PRESENT' ||
                item.attendanceStatus === 'LATE'
              const isCurrent = checkingId === item.id

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    isChecked
                      ? 'bg-[var(--state-success-bg)] border-[var(--state-success-border)] shadow-xs'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--brand-primary)]/40 hover:shadow-md'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[var(--text-primary)] truncate">
                        {item.studentName}
                      </span>
                      {isChecked && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)] shrink-0">
                          <CheckCircle size={10} weight="fill" />
                          {isVi ? 'Đã điểm danh' : 'Checked in'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      {item.className}
                      {item.passName && (
                        <span className="text-[var(--text-muted)]"> &bull; {item.passName}</span>
                      )}
                    </div>
                    {item.phone && (
                      <div className="text-[11px] text-[var(--text-muted)] font-mono">
                        {item.phone}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCheckIn(item)}
                    disabled={isChecked || isCurrent}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer ${
                      isChecked
                        ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)] cursor-default opacity-80'
                        : 'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)] active:scale-95'
                    } disabled:opacity-60 disabled:cursor-not-allowed`}
                  >
                    {isCurrent ? (
                      <SpinnerGap size={14} className="animate-spin" />
                    ) : isChecked ? (
                      <ShieldCheck size={14} weight="bold" />
                    ) : (
                      <UserCheck size={14} weight="bold" />
                    )}
                    <span>
                      {isChecked
                        ? isVi
                          ? 'Đã Vào Lớp'
                          : 'Checked In'
                        : isVi
                          ? 'Điểm danh'
                          : 'Check in'}
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
