'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

type AttendanceStatus = 'PENDING' | 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'

interface TeachingSession {
  id: string
  className: string
  classType: string
  startsAt: string
  endsAt: string
  status: string
}

interface SessionListResponse {
  instructorLinked: boolean
  timezone: string
  sessions: TeachingSession[]
}

interface AttendanceStudent {
  enrollmentId: string
  customerProfileId: string
  name: string
  phone: string | null
  status: AttendanceStatus
  note: string | null
  locked: boolean
}

interface SessionAttendanceResponse {
  session: TeachingSession
  timezone: string
  canMark: boolean
  students: AttendanceStudent[]
}

const statusLabelsVi: Record<AttendanceStatus, string> = {
  PENDING: 'Chưa điểm danh',
  PRESENT: 'Có mặt',
  ABSENT: 'Vắng mặt',
  LATE: 'Đến muộn',
  EXCUSED: 'Vắng có phép',
}

const statusLabelsEn: Record<AttendanceStatus, string> = {
  PENDING: 'Not marked',
  PRESENT: 'Present',
  ABSENT: 'Absent',
  LATE: 'Late',
  EXCUSED: 'Excused',
}

function formatSessionDate(value: string, timezone: string, isVi: boolean): string {
  return new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
    timeZone: timezone,
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: !isVi,
  }).format(new Date(value))
}

export default function TeacherAttendancePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const statusLabels = isVi ? statusLabelsVi : statusLabelsEn
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const sessionList = useQuery<SessionListResponse>({
    queryKey: ['instructor-attendance-sessions'],
    gcTime: 0,
    queryFn: async () => {
      const response = await fetch('/api/instructor/attendance', { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải ca dạy (${response.status})` : `Unable to load sessions (${response.status})`)
      return response.json() as Promise<SessionListResponse>
    },
    refetchInterval: 60_000,
  })
  const activeSessionId = selectedSessionId ?? sessionList.data?.sessions[0]?.id ?? null
  const attendance = useQuery<SessionAttendanceResponse>({
    queryKey: ['instructor-attendance', activeSessionId],
    gcTime: 0,
    enabled: Boolean(activeSessionId),
    queryFn: async () => {
      const response = await fetch(`/api/instructor/attendance/${encodeURIComponent(activeSessionId!)}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(isVi ? `Không thể tải danh sách học viên (${response.status})` : `Unable to load roster (${response.status})`)
      return response.json() as Promise<SessionAttendanceResponse>
    },
  })
  const updateAttendance = useMutation({
    mutationFn: async ({ sessionId, customerProfileId, status, note }: {
      sessionId: string
      customerProfileId: string
      status: AttendanceStatus
      note: string | null
    }) => {
      const response = await fetch(`/api/instructor/attendance/${encodeURIComponent(sessionId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerProfileId, status, ...(note !== null ? { note } : {}) }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(result?.error ?? (isVi ? `Không thể cập nhật điểm danh (${response.status})` : `Unable to update attendance (${response.status})`))
      }
    },
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['instructor-attendance', variables.sessionId] })
    },
  })

  const students = attendance.data?.students ?? []
  const presentCount = students.filter((student) => student.status === 'PRESENT' || student.status === 'LATE').length
  const sessionLocked = attendance.data?.canMark === false

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Điểm Danh Ca Dạy' : 'Session Attendance'}</h1>
        <p className="text-sm text-slate-400 mt-1">{isVi ? 'Các ca được phân công gần đây và trong 7 ngày tới.' : 'Your recent assigned sessions and the next 7 days.'}</p>
      </div>

      {sessionList.isPending ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải ca dạy...' : 'Loading sessions...'}</p> : null}
      {sessionList.isError ? <p role="alert" className="text-sm text-rose-300">{sessionList.error.message}</p> : null}
      {sessionList.data?.instructorLinked === false ? (
        <p className="text-sm text-amber-300">{isVi ? 'Tài khoản chưa được liên kết với hồ sơ giảng viên trong studio này.' : 'This account is not linked to an instructor profile in this studio.'}</p>
      ) : null}
      {sessionList.data?.instructorLinked && sessionList.data.sessions.length === 0 ? (
        <p className="text-sm text-slate-400">{isVi ? 'Bạn chưa có ca dạy nào trong khoảng thời gian này.' : 'You have no assigned sessions in this period.'}</p>
      ) : null}

      {sessionList.data?.sessions.length ? (
        <div className="flex flex-wrap gap-2" aria-label={isVi ? 'Chọn ca dạy' : 'Select session'}>
          {sessionList.data.sessions.map((session) => (
            <button
              key={session.id}
              type="button"
              onClick={() => setSelectedSessionId(session.id)}
              aria-pressed={session.id === activeSessionId}
              className={`rounded-xl px-3 py-2 text-left text-xs border transition-colors ${
                session.id === activeSessionId
                  ? 'border-purple-500 bg-purple-500/15 text-purple-100'
                  : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span className="block font-semibold">{session.className}{session.classType === 'PRIVATE_CLASS' ? ' · Private Class' : ''}</span>
              <span className="block mt-1 text-[11px] opacity-80">{formatSessionDate(session.startsAt, sessionList.data.timezone, isVi)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {attendance.isPending && activeSessionId ? <p className="text-sm text-slate-400">{isVi ? 'Đang tải danh sách học viên...' : 'Loading roster...'}</p> : null}
      {attendance.isError ? <p role="alert" className="text-sm text-rose-300">{attendance.error.message}</p> : null}
      {updateAttendance.isError ? <p role="alert" className="text-sm text-rose-300">{updateAttendance.error.message}</p> : null}

      {attendance.data ? (
        <>
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">{attendance.data.session.className}</h2>
              <p className="text-xs text-slate-400 mt-1">{formatSessionDate(attendance.data.session.startsAt, attendance.data.timezone, isVi)}</p>
            </div>
            <span className="text-xs text-slate-300">{isVi ? 'Có mặt:' : 'Present:'} <strong className="text-emerald-400">{presentCount}</strong> / {students.length}</span>
          </div>

          {!attendance.data.canMark ? (
            <p className="text-xs text-amber-300">{isVi ? 'Ca học chưa đến giờ điểm danh hoặc đã kết thúc. Bạn chỉ có thể xem danh sách.' : 'This session is not open for attendance marking. Read-only view.'}</p>
          ) : null}

          {students.length === 0 ? <p className="text-sm text-slate-400">{isVi ? 'Ca học này chưa có học viên đăng ký.' : 'No students enrolled in this session.'}</p> : null}
          <div className="space-y-2">
            {students.map((student) => (
              <div key={student.customerProfileId} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">{student.name}</div>
                  {student.phone ? <div className="text-xs text-slate-400 mt-1">{student.phone}</div> : null}
                  {student.note ? <div className="text-xs text-slate-400 mt-1">{student.note}</div> : null}
                  {student.locked ? <div className="text-xs text-amber-300 mt-1">{isVi ? 'Đã khóa sau xử lý tài chính' : 'Locked after billing settlement'}</div> : null}
                </div>
                <select
                  aria-label={isVi ? `Điểm danh ${student.name}` : `Attendance for ${student.name}`}
                  value={student.status}
                  disabled={student.locked || sessionLocked || updateAttendance.isPending}
                  onChange={(event) => updateAttendance.mutate({
                    sessionId: attendance.data.session.id,
                    customerProfileId: student.customerProfileId,
                    status: event.target.value as AttendanceStatus,
                    note: student.note,
                  })}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white disabled:opacity-50"
                >
                  {(Object.keys(statusLabels) as AttendanceStatus[]).map((status) => (
                    <option key={status} value={status}>{statusLabels[status]}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
