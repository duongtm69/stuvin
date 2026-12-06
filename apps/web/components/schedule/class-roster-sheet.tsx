'use client'

import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  X,
  CheckCircle,
  XCircle,
  UserPlus,
  Clock,
  User,
  Users,
  CalendarBlank,
  Phone,
  ArrowUp,
  ArrowDown,
  Bell,
  Trash,
  UserSwitch,
  WarningDiamond,
  SpinnerGap,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import { WalkInModal } from './walk-in-modal'
import { useLocale } from 'next-intl'

interface ClassRosterSheetProps {
  sessionId: string | null
  isOpen: boolean
  onClose: () => void
}

interface RosterStudent {
  id: string
  fullName: string
  phoneNumber?: string | null
  avatarUrl?: string | null
  email?: string | null
}

interface RosterEntitlement {
  id: string
  name: string
  remainingCredits?: number | null
  status?: string
}

export interface RosterEnrollment {
  id: string
  status: 'BOOKED' | 'ACTIVE' | 'ATTENDED' | 'NO_SHOW' | 'WAITLISTED' | 'CANCELLED' | 'CANCELLED_EARLY' | 'CANCELLED_LATE' | 'CANCELLED_BY_STUDIO'
  enrolledAt: string
  waitlistPosition?: number | null
  cancellationReason?: string | null
  student: RosterStudent
  entitlement?: RosterEntitlement | null
}

interface RosterResponseData {
  session: {
    id: string
    classScheduleId: string
    className: string
    startsAt: string
    endsAt: string
    teacherName: string
    roomName: string
    locationName: string
    capacity: number | { maxCapacity?: number | null; bookedCount?: number; availableSlots?: number | null }
  }
  roster: {
    main: RosterEnrollment[]
    waitlist: RosterEnrollment[]
    cancelled: RosterEnrollment[]
  }
  stats: {
    totalBooked: number
    totalAttended: number
    totalNoShow: number
    totalWaitlisted: number
    capacity: number
  }
}

export function ClassRosterSheet({ sessionId, isOpen, onClose }: ClassRosterSheetProps) {
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  const [activeTab, setActiveTab] = useState<'MAIN' | 'WAITLIST' | 'CANCELLED'>('MAIN')
  const [isWalkInOpen, setIsWalkInOpen] = useState(false)
  const [isSubstituteOpen, setIsSubstituteOpen] = useState(false)
  const [selectedSubstituteId, setSelectedSubstituteId] = useState<string>('')
  const [substituteReason, setSubstituteReason] = useState<string>('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  // Modals for Waitlist Operations
  const [forceBookTarget, setForceBookTarget] = useState<{
    enrollmentId: string
    studentName: string
  } | null>(null)
  const [forceBookReason, setForceBookReason] = useState('')

  const [reorderTarget, setReorderTarget] = useState<{
    enrollmentId: string
    studentName: string
    currentPosition: number
    maxPosition: number
  } | null>(null)
  const [reorderNewPosition, setReorderNewPosition] = useState<number>(1)
  const [reorderReason, setReorderReason] = useState('')

  const [removeTarget, setRemoveTarget] = useState<{
    enrollmentId: string
    studentName: string
  } | null>(null)
  const [removeReason, setRemoveReason] = useState('')

  // Fetch teachers
  const { data: teachersData } = useQuery<{ data: Array<{ id: string; fullName: string; phone?: string }> }>({
    queryKey: ['teachers'],
    queryFn: async () => {
      const res = await fetch('/api/teachers?pageSize=50')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    enabled: isOpen && isSubstituteOpen,
  })

  // Fetch roster
  const { data: rosterData, isLoading, isError } = useQuery<{ success: boolean; data: RosterResponseData }>({
    queryKey: ['roster', sessionId],
    queryFn: async () => {
      if (!sessionId) throw new Error(isEn ? 'Session ID not found' : 'Không tìm thấy mã buổi học')
      const res = await fetch(`/api/classes/sessions/${sessionId}/roster`)
      if (!res.ok) throw new Error(isEn ? 'Unable to load attendance roster' : 'Không thể tải danh sách điểm danh')
      return res.json()
    },
    enabled: Boolean(isOpen && sessionId),
  })

  // Substitute mutation
  const substituteMutation = useMutation({
    mutationFn: async (teacherId: string | null) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/substitute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          substituteTeacherId: teacherId,
          reason: substituteReason || undefined,
        }),
      })

      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Unable to assign substitute instructor' : 'Không thể đổi giáo viên dạy thay'))
      return json
    },
    onSuccess: (data) => {
      setIsSubstituteOpen(false)
      setSelectedSubstituteId('')
      setSubstituteReason('')
      setActionSuccess(data.message || (isEn ? 'Substitute instructor updated successfully!' : 'Đã đổi giáo viên dạy thay thành công!'))
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  // Attendance mutation
  const attendanceMutation = useMutation({
    mutationFn: async ({
      enrollmentId,
      status,
    }: {
      enrollmentId: string
      status: 'ATTENDED' | 'NO_SHOW' | 'BOOKED'
    }) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrollmentId, status }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to update attendance' : 'Có lỗi xảy ra khi cập nhật điểm danh'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  // Waitlist: Promote mutation
  const promoteMutation = useMutation({
    mutationFn: async ({
      enrollmentId,
      force,
      reason,
    }: {
      enrollmentId: string
      force?: boolean
      reason?: string
    }) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/waitlist/promote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enrollmentId, force, reason }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Failed to promote student' : 'Thăng hạng thất bại'))
      return json
    },
    onSuccess: (data) => {
      setForceBookTarget(null)
      setForceBookReason('')
      setActionSuccess(data.message || (isEn ? 'Student promoted to main roster' : 'Đã thăng hạng học viên thành công'))
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
    },
    onError: (err: Error, vars) => {
      if (err.message.includes('full capacity') && !vars.force) {
        const student = rosterData?.data?.roster.waitlist.find((w) => w.id === vars.enrollmentId)
        setForceBookTarget({
          enrollmentId: vars.enrollmentId,
          studentName: student?.student.fullName || (isEn ? 'Student' : 'Học viên'),
        })
      } else {
        setActionError(err.message)
      }
    },
  })

  // Waitlist: Reorder mutation
  const reorderMutation = useMutation({
    mutationFn: async ({
      enrollmentId,
      newPosition,
      reason,
    }: {
      enrollmentId: string
      newPosition: number
      reason: string
    }) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/waitlist/${enrollmentId}/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPosition, reason }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Unable to reorder waitlist' : 'Không thể đổi thứ tự hàng chờ'))
      return json
    },
    onSuccess: (data) => {
      setReorderTarget(null)
      setReorderReason('')
      setActionSuccess(data.message || (isEn ? 'Waitlist order updated' : 'Đã cập nhật thứ tự hàng chờ'))
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  // Waitlist: Notify mutation
  const notifyMutation = useMutation({
    mutationFn: async (enrollmentId: string) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/waitlist/${enrollmentId}/notify`, {
        method: 'POST',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Unable to send notification' : 'Không thể gửi thông báo'))
      return json
    },
    onSuccess: () => {
      setActionSuccess(isEn ? 'Reminder notification resent to student' : 'Đã gửi lại thông báo nhắc nhở cho học viên')
    },
    onError: (err: Error) => setActionError(err.message),
  })

  // Waitlist: Remove mutation
  const removeMutation = useMutation({
    mutationFn: async ({
      enrollmentId,
      reason,
    }: {
      enrollmentId: string
      reason?: string | undefined
    }) => {
      setActionError(null)
      const res = await fetch(`/api/classes/sessions/${sessionId}/waitlist/${enrollmentId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || (isEn ? 'Unable to remove from waitlist' : 'Không thể xóa khỏi hàng chờ'))
      return json
    },
    onSuccess: () => {
      setRemoveTarget(null)
      setRemoveReason('')
      setActionSuccess(isEn ? 'Student removed from waitlist' : 'Đã xóa học viên khỏi danh sách chờ')
      queryClient.invalidateQueries({ queryKey: ['roster', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  if (!isOpen || !sessionId) return null

  const session = rosterData?.data?.session
  const roster = rosterData?.data?.roster

  const mainList = roster?.main || []
  const waitlist = roster?.waitlist || []
  const cancelledList = roster?.cancelled || []

  const formatTime = (isoString?: string) => {
    if (!isoString) return ''
    const d = new Date(isoString)
    return d.toLocaleTimeString(isEn ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })
  }

  const formatDate = (isoString?: string) => {
    if (!isoString) return ''
    const d = new Date(isoString)
    return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', { weekday: 'long', day: '2-digit', month: isEn ? 'short' : '2-digit', year: 'numeric' })
  }

  const teacherDisplayName =
    (session as unknown as { teacher?: { fullName?: string } })?.teacher?.fullName ||
    session?.teacherName ||
    (isEn ? 'Unassigned' : 'Chưa phân công')

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
      />

      {/* Drawer */}
      <div
        className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-[var(--bg-surface)] shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 border-l border-[var(--border-default)]"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] flex items-start justify-between">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--brand-surface)] text-[var(--brand-text)] font-inter">
              <Clock size={13} weight="bold" />
              <span>{formatTime(session?.startsAt)} - {formatTime(session?.endsAt)}</span>
            </span>

            <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] font-manrope">
              {session?.className || (isEn ? 'Class Details' : 'Chi tiết lớp học')}
            </h2>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] font-inter pt-1">
              <span className="flex items-center gap-1">
                <CalendarBlank size={14} />
                {formatDate(session?.startsAt)}
              </span>
              <span>•</span>
              <button
                type="button"
                onClick={() => setIsSubstituteOpen(true)}
                className="flex items-center gap-1 text-[var(--brand-text)] font-semibold hover:underline cursor-pointer"
              >
                <User size={14} />
                <span>{isEn ? 'Instructor:' : 'HLV:'} {teacherDisplayName}</span>
                <UserSwitch size={13} className="ml-0.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-[var(--border-default)] px-6 bg-[var(--bg-surface)] font-inter">
          <button
            type="button"
            onClick={() => setActiveTab('MAIN')}
            className={`py-3 px-4 font-semibold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'MAIN'
                ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{isEn ? 'Main Roster' : 'Danh sách chính'}</span>
            <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--bg-surface-muted)]">
              {mainList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('WAITLIST')}
            className={`py-3 px-4 font-semibold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'WAITLIST'
                ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{isEn ? 'Waitlist' : 'Hàng chờ'}</span>
            {waitlist.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] font-bold">
                {waitlist.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('CANCELLED')}
            className={`py-3 px-4 font-semibold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'CANCELLED'
                ? 'border-[var(--brand-primary)] text-[var(--brand-text)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{isEn ? 'Cancelled' : 'Đã hủy'}</span>
            <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--bg-surface-muted)]">
              {cancelledList.length}
            </span>
          </button>
        </div>

        {/* Feedback alerts */}
        {actionError && (
          <div className="mx-6 mt-4 p-3 text-xs rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border,var(--state-danger-text))]/30 flex items-center justify-between font-inter">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {actionSuccess && (
          <div className="mx-6 mt-4 p-3 text-xs rounded-xl bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border,var(--state-success-text))]/30 flex items-center justify-between font-inter">
            <span>{actionSuccess}</span>
            <button type="button" onClick={() => setActionSuccess(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3 font-inter">
          {isLoading && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] animate-pulse flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[var(--bg-surface)]" />
                    <div className="space-y-1.5">
                      <div className="w-32 h-4 bg-[var(--bg-surface)] rounded" />
                      <div className="w-20 h-3 bg-[var(--bg-surface)] rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* MAIN TAB */}
          {!isLoading && !isError && activeTab === 'MAIN' && (
            <>
              {mainList.length === 0 ? (
                <div className="text-center py-16 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[var(--bg-surface-muted)] flex items-center justify-center mx-auto text-[var(--text-muted)]">
                    <Users size={24} />
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{isEn ? 'No students enrolled in this session yet.' : 'Chưa có học viên nào đặt chỗ cho lớp này.'}</p>
                </div>
              ) : (
                mainList.map((enr) => {
                  const isAttended = enr.status === 'ATTENDED'
                  const isNoShow = enr.status === 'NO_SHOW'
                  const isBooked = enr.status === 'BOOKED' || enr.status === 'ACTIVE'

                  const studentName = enr.student?.fullName || (isEn ? 'Student' : 'Học viên')
                  const studentInitial = studentName.charAt(0).toUpperCase()
                  const studentPhone = enr.student?.phoneNumber || null
                  const entitlementName = enr.entitlement?.name || (isEn ? 'Single ticket / Unpaid' : 'Tập thử / Vé lẻ')

                  return (
                    <div
                      key={enr.id}
                      className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isAttended
                          ? 'bg-[var(--state-success-bg)] border-[var(--state-success-border,var(--state-success-text))]/30'
                          : isNoShow
                          ? 'bg-[var(--state-danger-bg)] border-[var(--state-danger-border,var(--state-danger-text))]/30 opacity-80'
                          : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--brand-primary)]/40'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative">
                          <div className="w-10 h-10 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold flex items-center justify-center text-sm font-manrope">
                            {studentInitial}
                          </div>
                          {isAttended && (
                            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[var(--state-success-text)] text-white flex items-center justify-center">
                              <CheckCircle size={12} weight="fill" />
                            </span>
                          )}
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                              {studentName}
                            </h4>
                            {isAttended && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)]">
                                {isEn ? 'ATTENDED' : 'CÓ MẶT'}
                              </span>
                            )}
                            {isNoShow && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]">
                                {isEn ? 'NO-SHOW' : 'VẮNG MẶT'}
                              </span>
                            )}
                            {isBooked && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-surface)] text-[var(--brand-text)]">
                                {isEn ? 'BOOKED' : 'ĐÃ ĐẶT'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)] flex items-center gap-2 mt-0.5">
                            {studentPhone && (
                              <span className="flex items-center gap-1">
                                <Phone size={12} />
                                {studentPhone}
                              </span>
                            )}
                            <span>•</span>
                            <span className="text-[var(--brand-text)] font-medium">
                              {entitlementName}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                          type="button"
                          onClick={() => attendanceMutation.mutate({ enrollmentId: enr.id, status: 'ATTENDED' })}
                          disabled={attendanceMutation.isPending || isAttended}
                          className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                            isAttended
                              ? 'bg-[var(--state-success-text)] text-white shadow-xs'
                              : 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] hover:opacity-80 border border-[var(--state-success-border,var(--state-success-text))]/30'
                          }`}
                        >
                          <CheckCircle size={15} weight={isAttended ? 'fill' : 'bold'} />
                          <span>{isEn ? 'Attended' : 'Có mặt'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => attendanceMutation.mutate({ enrollmentId: enr.id, status: 'NO_SHOW' })}
                          disabled={attendanceMutation.isPending || isNoShow}
                          className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                            isNoShow
                              ? 'bg-[var(--state-danger-text)] text-white shadow-xs'
                              : 'bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] hover:opacity-80 border border-[var(--state-danger-border,var(--state-danger-text))]/30'
                          }`}
                        >
                          <XCircle size={15} weight={isNoShow ? 'fill' : 'bold'} />
                          <span>{isEn ? 'No-Show' : 'Vắng'}</span>
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </>
          )}

          {/* WAITLIST TAB */}
          {!isLoading && !isError && activeTab === 'WAITLIST' && (
            <div className="space-y-3">
              {waitlist.length === 0 ? (
                <div className="text-center py-16 space-y-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    {isEn ? 'No students currently on the waitlist.' : 'Hiện không có học viên trong danh sách chờ.'}
                  </p>
                </div>
              ) : (
                waitlist.map((enr, idx) => {
                  const sName = enr.student?.fullName || (isEn ? 'Student' : 'Học viên')
                  const sPhone = enr.student?.phoneNumber || '—'
                  const pos = enr.waitlistPosition || idx + 1
                  const entitlementName = enr.entitlement?.name || (isEn ? 'Unpaid / Single ticket' : 'Chưa thanh toán / Vé lẻ')
                  const enrolledDate = new Date(enr.enrolledAt).toLocaleTimeString(isEn ? 'en-US' : 'vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit',
                  })

                  return (
                    <div
                      key={enr.id}
                      className="p-4 rounded-2xl border border-[var(--state-warning-border,var(--state-warning-text))]/30 bg-[var(--bg-surface)] shadow-xs space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border,var(--state-warning-text))]/30 font-bold text-xs flex items-center justify-center font-manrope">
                            #{pos}
                          </div>
                          <div>
                            <h4 className="text-sm font-semibold text-[var(--text-primary)]">{sName}</h4>
                            <p className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                              <span>{sPhone}</span>
                              <span>•</span>
                              <span className="text-[var(--brand-text)] font-medium">{entitlementName}</span>
                            </p>
                          </div>
                        </div>

                        <span className="text-xs text-[var(--text-muted)] font-medium">
                          {isEn ? 'Joined:' : 'Vào hàng:'} {enrolledDate}
                        </span>
                      </div>

                      {/* Action buttons on Waitlist item */}
                      <div className="flex flex-wrap items-center justify-between pt-2 border-t border-[var(--border-subtle)] gap-2">
                        <div className="flex items-center gap-1">
                          {/* Move Up */}
                          <button
                            type="button"
                            disabled={pos <= 1 || reorderMutation.isPending}
                            onClick={() =>
                              reorderMutation.mutate({
                                enrollmentId: enr.id,
                                newPosition: pos - 1,
                                reason: 'Staff reordered priority UP',
                              })
                            }
                            className="p-1.5 rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] disabled:opacity-30 cursor-pointer"
                            title={isEn ? 'Move up (Higher priority)' : 'Tăng ưu tiên (Lên 1 bậc)'}
                          >
                            <ArrowUp size={14} weight="bold" />
                          </button>

                          {/* Move Down */}
                          <button
                            type="button"
                            disabled={pos >= waitlist.length || reorderMutation.isPending}
                            onClick={() =>
                              reorderMutation.mutate({
                                enrollmentId: enr.id,
                                newPosition: pos + 1,
                                reason: 'Staff reordered priority DOWN',
                              })
                            }
                            className="p-1.5 rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] disabled:opacity-30 cursor-pointer"
                            title={isEn ? 'Move down (Lower priority)' : 'Giảm ưu tiên (Xuống 1 bậc)'}
                          >
                            <ArrowDown size={14} weight="bold" />
                          </button>

                          {/* Set specific position */}
                          <button
                            type="button"
                            onClick={() => {
                              setReorderTarget({
                                enrollmentId: enr.id,
                                studentName: sName,
                                currentPosition: pos,
                                maxPosition: waitlist.length,
                              })
                              setReorderNewPosition(pos)
                            }}
                            className="p-1.5 rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                            title={isEn ? 'Set custom position' : 'Tùy chỉnh số thứ tự'}
                          >
                            <SlidersHorizontal size={14} weight="bold" />
                          </button>

                          {/* Notify again */}
                          <button
                            type="button"
                            disabled={notifyMutation.isPending}
                            onClick={() => notifyMutation.mutate(enr.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                          >
                            <Bell size={13} weight="bold" />
                            <span>{isEn ? 'Remind' : 'Nhắc lại'}</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {/* Remove from waitlist */}
                          <button
                            type="button"
                            onClick={() =>
                              setRemoveTarget({
                                enrollmentId: enr.id,
                                studentName: sName,
                              })
                            }
                            className="p-1.5 rounded-lg text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] cursor-pointer"
                            title={isEn ? 'Remove from waitlist' : 'Xóa khỏi hàng chờ'}
                          >
                            <Trash size={15} />
                          </button>

                          {/* Promote to Main Roster */}
                          <button
                            type="button"
                            disabled={promoteMutation.isPending}
                            onClick={() => promoteMutation.mutate({ enrollmentId: enr.id })}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer font-inter"
                          >
                            <UserPlus size={14} weight="bold" />
                            <span>{isEn ? 'Promote' : 'Thăng hạng'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          )}

          {/* CANCELLED TAB */}
          {!isLoading && !isError && activeTab === 'CANCELLED' && (
            <div className="space-y-3">
              {cancelledList.length === 0 ? (
                <div className="text-center py-16 space-y-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    {isEn ? 'No cancellations for this session yet.' : 'Chưa có lượt hủy nào cho ca học này.'}
                  </p>
                </div>
              ) : (
                cancelledList.map((enr) => {
                  const sName = enr.student?.fullName || (isEn ? 'Student' : 'Học viên')
                  return (
                    <div
                      key={enr.id}
                      className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] opacity-80 flex items-center justify-between"
                    >
                      <div>
                        <h4 className="text-sm font-medium text-[var(--text-primary)]">{sName}</h4>
                        <p className="text-xs text-[var(--text-muted)]">
                          {isEn ? 'Reason:' : 'Lý do:'}{' '}
                          {enr.cancellationReason ||
                            (enr as unknown as { cancelReason?: string | null }).cancelReason ||
                            (isEn ? 'No reason provided' : 'Không có lý do')}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[var(--bg-surface)] text-[var(--text-muted)]">
                        {enr.status}
                      </span>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="p-4 px-6 border-t border-[var(--border-default)] bg-[var(--bg-surface-muted)] flex items-center justify-between font-inter">
          <span className="text-xs text-[var(--text-muted)]">
            {mainList.filter((i) => i.status === 'ATTENDED').length} / {mainList.length}{' '}
            {isEn ? 'checked in' : 'đã điểm danh'}
          </span>

          <button
            type="button"
            onClick={() => setIsWalkInOpen(true)}
            className="flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white shadow-md transition-all cursor-pointer font-inter"
          >
            <UserPlus size={16} weight="bold" />
            <span>{isEn ? '+ Walk-in' : '+ Khách vãng lai'}</span>
          </button>
        </div>
      </div>

      {/* Force Book / Over Capacity Modal */}
      {forceBookTarget && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-inter">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-[var(--state-warning-text)]">
              <WarningDiamond size={24} weight="bold" />
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Class is full — Force book anyway?' : 'Lớp đã đầy chỗ — Đặt chỗ vượt sức chứa?'}
              </h3>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isEn ? (
                <>
                  This class has reached maximum capacity. To promote <strong>{forceBookTarget.studentName}</strong>, manager permission and an audit reason are required.
                </>
              ) : (
                <>
                  Lớp học đã đạt sức chứa tối đa. Để thăng hạng cho <strong>{forceBookTarget.studentName}</strong>, bạn cần quyền Quản lý và cung cấp lý do kiểm toán bắt buộc.
                </>
              )}
            </p>

            <div>
              <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                {isEn ? 'Force book reason' : 'Lý do đặt chỗ vượt sức chứa'} <span className="text-[var(--state-danger-text)]">*</span>
              </label>
              <textarea
                value={forceBookReason}
                onChange={(e) => setForceBookReason(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. VIP member direct registration / Approved by studio owner...'
                    : 'VD: Khách VIP đăng ký trực tiếp / Được sự phê duyệt của Chủ Studio...'
                }
                rows={3}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setForceBookTarget(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={!forceBookReason.trim() || promoteMutation.isPending}
                onClick={() =>
                  promoteMutation.mutate({
                    enrollmentId: forceBookTarget.enrollmentId,
                    force: true,
                    reason: forceBookReason.trim(),
                  })
                }
                className="flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--state-danger-text)] hover:opacity-90 text-white disabled:opacity-50 transition-colors shadow-md cursor-pointer"
              >
                {promoteMutation.isPending ? <SpinnerGap size={16} className="animate-spin" /> : null}
                <span>{isEn ? 'Confirm force book' : 'Xác nhận đặt chỗ'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reorder Modal */}
      {reorderTarget && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-inter">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
              {isEn ? 'Adjust waitlist order' : 'Điều chỉnh thứ tự hàng chờ'}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {isEn ? 'Student:' : 'Học viên:'} <strong>{reorderTarget.studentName}</strong> (
              {isEn ? 'Current position:' : 'Vị trí hiện tại:'} #{reorderTarget.currentPosition})
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                  {isEn ? `New position (1 to ${reorderTarget.maxPosition})` : `Vị trí mới (1 đến ${reorderTarget.maxPosition})`}
                </label>
                <input
                  type="number"
                  min={1}
                  max={reorderTarget.maxPosition}
                  value={reorderNewPosition}
                  onChange={(e) => setReorderNewPosition(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                  {isEn ? 'Reason for priority change' : 'Lý do thay đổi thứ tự ưu tiên'} <span className="text-[var(--state-danger-text)]">*</span>
                </label>
                <input
                  type="text"
                  value={reorderReason}
                  onChange={(e) => setReorderReason(e.target.value)}
                  placeholder={
                    isEn
                      ? 'e.g. Student rescheduled early / VIP membership priority'
                      : 'VD: Học viên đã đổi lịch sớm / Ưu tiên hội viên cao cấp'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setReorderTarget(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={!reorderReason.trim() || reorderMutation.isPending}
                onClick={() =>
                  reorderMutation.mutate({
                    enrollmentId: reorderTarget.enrollmentId,
                    newPosition: reorderNewPosition,
                    reason: reorderReason.trim(),
                  })
                }
                className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white disabled:opacity-50 transition-colors shadow-md cursor-pointer"
              >
                {reorderMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save position' : 'Lưu vị trí')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove Confirmation Modal */}
      {removeTarget && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-inter">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[var(--state-danger-text)] font-manrope">
              {isEn ? 'Remove from waitlist?' : 'Xóa khỏi hàng chờ?'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn ? (
                <>
                  Are you sure you want to remove <strong>{removeTarget.studentName}</strong> from this session&apos;s waitlist?
                </>
              ) : (
                <>
                  Bạn có chắc chắn muốn xóa <strong>{removeTarget.studentName}</strong> khỏi danh sách chờ của lớp học này?
                </>
              )}
            </p>

            <div>
              <label className="text-xs font-semibold text-[var(--text-primary)] block mb-1">
                {isEn ? 'Reason (optional)' : 'Lý do xóa (tùy chọn)'}
              </label>
              <input
                type="text"
                value={removeReason}
                onChange={(e) => setRemoveReason(e.target.value)}
                placeholder={isEn ? 'e.g. Student cancelled by phone' : 'VD: Học viên báo hủy qua điện thoại'}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={removeMutation.isPending}
                onClick={() =>
                  removeMutation.mutate({
                    enrollmentId: removeTarget.enrollmentId,
                    reason: removeReason.trim() || undefined,
                  })
                }
                className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--state-danger-text)] hover:opacity-90 text-white disabled:opacity-50 transition-colors shadow-md cursor-pointer"
              >
                {removeMutation.isPending ? (isEn ? 'Removing...' : 'Đang xóa...') : (isEn ? 'Confirm removal' : 'Xác nhận xóa')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Walk-in Modal */}
      <WalkInModal
        sessionId={sessionId}
        className={session?.className || (isEn ? 'Class' : 'Lớp học')}
        isOpen={isWalkInOpen}
        onClose={() => setIsWalkInOpen(false)}
      />

      {/* Substitute Teacher Modal */}
      {isSubstituteOpen && (
        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-inter">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Assign substitute instructor' : 'Gán giáo viên dạy thay'}
              </h3>
              <button
                type="button"
                onClick={() => setIsSubstituteOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div>
                <span className="text-xs text-[var(--text-muted)] font-medium block">
                  {isEn ? 'Class / Session' : 'Lớp học / Buổi học'}
                </span>
                <p className="font-semibold text-[var(--text-primary)]">{session?.className} ({formatTime(session?.startsAt)} - {formatTime(session?.endsAt)})</p>
              </div>

              <div>
                <span className="text-xs text-[var(--text-muted)] font-medium block">
                  {isEn ? 'Current instructor' : 'Giáo viên hiện tại'}
                </span>
                <p className="font-medium text-[var(--text-primary)]">{teacherDisplayName}</p>
              </div>

              <div>
                <label className="text-xs text-[var(--text-muted)] font-medium block mb-1">
                  {isEn ? 'Select substitute instructor' : 'Chọn giáo viên dạy thay'}
                </label>
                <select
                  value={selectedSubstituteId}
                  onChange={(e) => setSelectedSubstituteId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- Select instructor --' : '-- Chọn giáo viên --'}</option>
                  <option value="__RESET__">{isEn ? '↺ Restore original instructor' : '↺ Khôi phục giáo viên phân công gốc'}</option>
                  {(teachersData?.data || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} {t.phone ? `(${t.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-[var(--text-muted)] font-medium block mb-1">
                  {isEn ? 'Reason for substitution (optional)' : 'Lý do dạy thay (tùy chọn)'}
                </label>
                <input
                  type="text"
                  placeholder={isEn ? 'e.g. Primary instructor unavailable' : 'VD: Giáo viên chính bận việc đột xuất'}
                  value={substituteReason}
                  onChange={(e) => setSubstituteReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                />
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-surface-muted)] text-xs text-[var(--text-muted)] space-y-1">
                <p>• {isEn ? 'Original assignment history will be preserved.' : 'Lịch sử phân công gốc sẽ được bảo toàn.'}</p>
                <p>• {isEn ? 'Session payroll will automatically use the substitute instructor pay rate.' : 'Lương của buổi học sẽ được tự động tính theo biểu phí của giáo viên dạy thay.'}</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setIsSubstituteOpen(false)}
                className="px-4 py-2 text-xs sm:text-sm font-medium rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={!selectedSubstituteId || substituteMutation.isPending}
                onClick={() => {
                  const targetId = selectedSubstituteId === '__RESET__' ? null : selectedSubstituteId
                  substituteMutation.mutate(targetId)
                }}
                className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white disabled:opacity-50 transition-colors shadow-md cursor-pointer"
              >
                {substituteMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Confirm change' : 'Xác nhận đổi')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
