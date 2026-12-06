'use client'

import { Suspense, useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CaretLeft, Users, CalendarBlank, Check, X, Clock, Trash } from '@phosphor-icons/react'
import { apiClient } from '@stuvin/api-client'
import { PageHeader, FilterBar, SearchInput } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

import { formatDate, formatTime } from '@/lib/date-formatters'
import { useTranslations, useLocale } from 'next-intl'

function formatSessionStatus(status?: string, isEn?: boolean): string {
  switch (status) {
    case 'SCHEDULED': return isEn ? 'Scheduled' : 'Đã lên lịch'
    case 'ONGOING': return isEn ? 'Ongoing' : 'Đang diễn ra'
    case 'COMPLETED': return isEn ? 'Completed' : 'Đã hoàn thành'
    case 'CANCELLED': return isEn ? 'Cancelled' : 'Đã hủy'
    default: return status ?? (isEn ? 'Unknown' : 'Chưa xác định')
  }
}

function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-card)',
        padding: '14px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)' }}>{label}</span>
      <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '22px', fontWeight: 800, color }}>{value}</span>
    </div>
  )
}

type AttendanceStatusOption = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'

interface AttendanceRowProps {
  student: { studentId: string; fullName: string; phone: string | null }
  record: { id: string; status: string; note: string | null } | undefined
  isLocked: boolean
  isPending: boolean
  isDeleting: boolean
  onRecordAttendance: (payload: { studentId: string; status: AttendanceStatusOption; note?: string | undefined }) => void
  onDeleteRecord: (recordId: string) => void
}

function AttendanceRow({
  student,
  record,
  isLocked,
  isPending,
  isDeleting,
  onRecordAttendance,
  onDeleteRecord,
}: AttendanceRowProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [note, setNote] = useState(record?.note ?? '')

  useEffect(() => {
    setNote(record?.note ?? '')
  }, [record?.note])

  const status = record?.status
  const isMarked = Boolean(status && status !== 'PENDING')

  const handleStatusChange = (newStatus: AttendanceStatusOption) => {
    if (isLocked || isPending) return
    const trimmedNote = note.trim()
    const payload: { studentId: string; status: AttendanceStatusOption; note?: string } = {
      studentId: student.studentId,
      status: newStatus,
    }
    if (trimmedNote) {
      payload.note = trimmedNote
    }

    onRecordAttendance(payload)
  }

  return (
    <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
      <td style={{ padding: '14px 16px', fontFamily: 'var(--font-inter)', fontSize: '14px' }}>
        <div style={{ fontWeight: 700, color: 'var(--color-text-primary)', fontFamily: 'var(--font-manrope)' }}>{student.fullName}</div>
        {student.phone && <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>{student.phone}</div>}
      </td>

      <td style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            disabled={isLocked || isPending}
            onClick={() => handleStatusChange('PRESENT')}
            style={touchButtonStyle(status === 'PRESENT', 'var(--color-success)', 'var(--color-success-bg)')}
          >
            <Check size={16} weight="bold" />
            <span>{isEn ? 'Present' : 'Có mặt'}</span>
          </button>

          <button
            disabled={isLocked || isPending}
            onClick={() => handleStatusChange('ABSENT')}
            style={touchButtonStyle(status === 'ABSENT', 'var(--color-danger)', 'var(--color-danger-bg)')}
          >
            <X size={16} weight="bold" />
            <span>{isEn ? 'Absent' : 'Vắng'}</span>
          </button>

          <button
            disabled={isLocked || isPending}
            onClick={() => handleStatusChange('LATE')}
            style={touchButtonStyle(status === 'LATE', 'var(--color-warning)', 'var(--color-warning-bg)')}
          >
            <Clock size={16} weight="bold" />
            <span>{isEn ? 'Late' : 'Đi trễ'}</span>
          </button>

          <button
            disabled={isLocked || isPending}
            onClick={() => handleStatusChange('EXCUSED')}
            style={touchButtonStyle(status === 'EXCUSED', 'var(--color-info)', 'var(--color-info-bg)')}
          >
            <span>{isEn ? 'Excused' : 'Có phép'}</span>
          </button>

          {!isMarked ? (
            <Badge variant="neutral">{isEn ? 'Unmarked' : 'Chưa điểm danh'}</Badge>
          ) : (
            !isLocked && record && (
              <button
                disabled={isDeleting}
                onClick={() => onDeleteRecord(record.id)}
                title={isEn ? 'Clear attendance' : 'Bỏ điểm danh'}
                style={{
                  height: '40px',
                  width: '40px',
                  borderRadius: 'var(--radius-button)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-danger)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Trash size={16} weight="bold" />
              </button>
            )
          )}
        </div>
      </td>

      <td style={{ padding: '14px 16px' }}>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={isLocked || isPending}
          placeholder={isEn ? 'Add note...' : 'Thêm ghi chú...'}
          style={{
            width: '100%',
            height: '38px',
            padding: '0 12px',
            fontSize: '13px',
            fontFamily: 'var(--font-inter)',
            color: 'var(--color-text-primary)',
            backgroundColor: 'var(--color-surface-raised)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-input)',
            outline: 'none',
          }}
        />
      </td>
    </tr>
  )
}

function touchButtonStyle(isActive: boolean, activeColor: string, activeBg: string): React.CSSProperties {
  return {
    height: '42px',
    padding: '0 14px',
    borderRadius: 'var(--radius-button)',
    border: isActive ? `2px solid ${activeColor}` : '1px solid var(--color-border)',
    backgroundColor: isActive ? activeBg : 'var(--color-surface)',
    color: isActive ? activeColor : 'var(--color-text-secondary)',
    fontWeight: isActive ? 700 : 500,
    fontSize: '13px',
    fontFamily: 'var(--font-inter)',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    transition: 'all 120ms ease',
  }
}

function AttendanceContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'
  const tNav = useTranslations('navigation')

  const sessionIdParam = searchParams.get('sessionId')

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null)
  const [selectedClassName, setSelectedClassName] = useState<string>('')
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(sessionIdParam)
  const [classSearch, setClassSearch] = useState('')

  useEffect(() => {
    if (sessionIdParam) {
      setSelectedSessionId(sessionIdParam)
      setStep(3)
    }
  }, [sessionIdParam])

  const { data: classesData, isLoading: isLoadingClasses } = useQuery({
    queryKey: ['classes-for-attendance'],
    queryFn: () => apiClient.classes.list({ status: 'ONGOING' }),
    enabled: step === 1,
  })

  const { data: sessionsData, isLoading: isLoadingSessions } = useQuery({
    queryKey: ['sessions', selectedClassId ?? ''],
    queryFn: () => apiClient.classes.sessions.list(selectedClassId!),
    enabled: step === 2 && !!selectedClassId,
  })

  const activeSessionId = selectedSessionId || sessionIdParam
  const { data: sessionDetailsData, isLoading: isLoadingAttendance } = useQuery({
    queryKey: ['attendance-session', activeSessionId ?? ''],
    queryFn: () => apiClient.attendance.getSessionRecords(activeSessionId!),
    enabled: !!activeSessionId,
  })

  const recordAttendanceMutation = useMutation({
    mutationFn: ({ studentId, status, note }: { studentId: string; status: AttendanceStatusOption; note?: string | undefined }) => {
      if (!activeSessionId) throw new Error('No session selected')
      const payload: { studentId: string; status: AttendanceStatusOption; note?: string } = { studentId, status }
      if (note) payload.note = note
      return apiClient.attendance.recordAttendance(activeSessionId, payload)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance-session', activeSessionId] })
    },
  })

  const deleteAttendanceMutation = useMutation({
    mutationFn: (recordId: string) => apiClient.attendance.deleteRecord(recordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance-session', activeSessionId] })
    },
  })

  const handleSelectClass = (cls: { id: string; name?: string; title?: string }) => {
    setSelectedClassId(cls.id)
    setSelectedClassName(cls.name || cls.title || (isEn ? 'Class' : 'Lớp học'))
    setStep(2)
  }

  const handleSelectSession = (session: { id: string }) => {
    setSelectedSessionId(session.id)
    router.push(`/attendance?sessionId=${session.id}`)
    setStep(3)
  }

  const handleBackToClasses = () => {
    setStep(1)
    setSelectedClassId(null)
    setSelectedSessionId(null)
    router.push('/attendance')
  }

  const handleBackToSessions = () => {
    if (selectedClassId) {
      setStep(2)
      setSelectedSessionId(null)
      router.push('/attendance')
    } else {
      handleBackToClasses()
    }
  }

  const classesList = Array.isArray(classesData) ? classesData : (classesData as unknown as Record<string, unknown>)?.data || []
  const sessionsList = Array.isArray(sessionsData) ? sessionsData : (sessionsData as unknown as Record<string, unknown>)?.data || []

  const sessionDetails = sessionDetailsData?.data?.session
  const enrolledStudents = sessionDetailsData?.data?.enrolledStudents || []
  const attendanceRecords = sessionDetailsData?.data?.records || []

  const isSessionCancelled = sessionDetails?.status === 'CANCELLED'
  const isSessionLocked = sessionDetails?.status === 'LOCKED' || attendanceRecords.some((r) => Boolean((r as unknown as Record<string, unknown>).lockedAt))

  const filteredClasses = (classesList as Array<{ id: string; name?: string; title?: string; studentCount?: number; sessionCount?: number; teacherName?: string }>).filter(
    (c) => !classSearch || (c.name || c.title || '').toLowerCase().includes(classSearch.toLowerCase())
  )

  const filteredSessions = sessionsList as Array<{ id: string; startsAt?: string; status?: string; teacherName?: string }>

  const recordsByStudent = new Map(attendanceRecords.map((r) => [r.studentId, r]))
  const enrolledRecords = enrolledStudents.map((s: { studentId: string }) => recordsByStudent.get(s.studentId)).filter(Boolean) as Array<{ status: string }>

  const totalEnrolled = enrolledStudents.length
  const markedCount = enrolledRecords.filter((r) => r.status && r.status !== 'PENDING').length
  const presentCount = enrolledRecords.filter((r) => r.status === 'PRESENT').length
  const absentCount = enrolledRecords.filter((r) => r.status === 'ABSENT').length
  const lateCount = enrolledRecords.filter((r) => r.status === 'LATE').length
  const excusedCount = enrolledRecords.filter((r) => r.status === 'EXCUSED').length

  return (
    <div style={{ position: 'relative' }}>
      <PageHeader
        title={tNav('attendance')}
        subtitle={
          isEn
            ? 'Super-fast 1-tap student attendance tracking by class session'
            : 'Điểm danh 1-chạm siêu tốc cho học viên theo từng lớp học'
        }
      />

      {/* STEP 1: CLASS SELECTION */}
      {step === 1 && (
        <>
          <FilterBar>
            <SearchInput
              value={classSearch}
              onChange={setClassSearch}
              placeholder={isEn ? 'Search class name...' : 'Tìm tên lớp học...'}
              width="300px"
            />
          </FilterBar>

          {isLoadingClasses ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              {isEn ? 'Loading classes list...' : 'Đang tải danh sách lớp...'}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
              {filteredClasses.map((cls) => (
                <div
                  key={cls.id}
                  onClick={() => handleSelectClass(cls)}
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-card)',
                    padding: '18px',
                    cursor: 'pointer',
                    boxShadow: 'var(--shadow-card)',
                    transition: 'border-color 150ms',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = 'var(--color-primary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'var(--color-border)')}
                >
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 800, color: 'var(--color-text-primary)', marginBottom: '6px' }}>
                    {cls.name || cls.title || (isEn ? 'Unnamed Class' : 'Lớp chưa có tên')}
                  </h3>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)', marginBottom: '12px' }}>
                    {isEn ? 'Teacher: ' : 'GV: '}{cls.teacherName || (isEn ? 'Unassigned' : 'Chưa phân công')}
                  </div>
                  <div style={{ display: 'flex', gap: '12px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Users size={15} /> {cls.studentCount ?? 0} {isEn ? 'students' : 'học viên'}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <CalendarBlank size={15} /> {cls.sessionCount ?? 0} {isEn ? 'sessions' : 'buổi'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* STEP 2: SESSION SELECTION */}
      {step === 2 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <Button variant="secondary" size="sm" icon={<CaretLeft size={16} />} onClick={handleBackToClasses}>
              {isEn ? 'Back to classes list' : 'Quay lại danh sách lớp'}
            </Button>
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {isEn ? 'Class: ' : 'Lớp: '}{selectedClassName}
            </span>
          </div>

          {isLoadingSessions ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              {isEn ? 'Loading sessions list...' : 'Đang tải danh sách buổi học...'}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' }}>
              {filteredSessions.map((session) => {
                const startsAt = session.startsAt ? new Date(session.startsAt) : new Date()

                return (
                  <div
                    key={session.id}
                    style={{
                      backgroundColor: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-card)',
                      padding: '16px',
                      boxShadow: 'var(--shadow-card)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--font-manrope)', color: 'var(--color-text-primary)' }}>
                        {formatDate(startsAt, 'Asia/Ho_Chi_Minh', isEn ? 'en-US' : 'vi-VN')} · {formatTime(startsAt, 'Asia/Ho_Chi_Minh', isEn ? 'en-US' : 'vi-VN')}
                      </span>
                      <Badge variant="primary">{formatSessionStatus(session.status, isEn)}</Badge>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => handleSelectSession(session)} style={{ width: '100%', marginTop: '8px' }}>
                      {isEn ? 'Open Attendance Roster' : 'Vào điểm danh'}
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* STEP 3: ATTENDANCE ROSTER */}
      {step === 3 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <Button variant="secondary" size="sm" icon={<CaretLeft size={16} />} onClick={handleBackToSessions}>
              {isEn ? 'Back' : 'Quay lại'}
            </Button>
            {sessionDetails && (
              <span style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--font-manrope)', color: 'var(--color-text-primary)' }}>
                {sessionDetails.className} ({formatDate(sessionDetails.startsAt, 'Asia/Ho_Chi_Minh', isEn ? 'en-US' : 'vi-VN')})
              </span>
            )}
          </div>

          {sessionDetails && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginBottom: '16px' }}>
              <StatCard label={isEn ? 'Total Enrolled' : 'Tổng học viên'} value={totalEnrolled} color="var(--color-text-primary)" />
              <StatCard label={isEn ? 'Marked' : 'Đã điểm danh'} value={markedCount} color="var(--color-info)" />
              <StatCard label={isEn ? 'Present' : 'Có mặt'} value={presentCount} color="var(--color-success)" />
              <StatCard label={isEn ? 'Absent / Excused' : 'Vắng / Phép'} value={absentCount + excusedCount} color="var(--color-danger)" />
              <StatCard label={isEn ? 'Late' : 'Đi trễ'} value={lateCount} color="var(--color-warning)" />
            </div>
          )}

          {/* Roster Table */}
          <div style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', overflow: 'hidden', boxShadow: 'var(--shadow-card)' }}>
            {isLoadingAttendance ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                {isEn ? 'Loading attendance roster...' : 'Đang tải danh sách điểm danh...'}
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--color-surface-raised)' }}>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      {isEn ? 'Student' : 'Học viên'}
                    </th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      {isEn ? '1-Tap Attendance' : 'Điểm danh 1-chạm'}
                    </th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                      {isEn ? 'Notes' : 'Ghi chú'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {enrolledStudents.map((student: { studentId: string; fullName: string; phone: string | null }) => {
                    const record = recordsByStudent.get(student.studentId)
                    return (
                      <AttendanceRow
                        key={student.studentId}
                        student={student}
                        record={record}
                        isLocked={isSessionLocked || isSessionCancelled}
                        isPending={recordAttendanceMutation.isPending}
                        isDeleting={deleteAttendanceMutation.isPending}
                        onRecordAttendance={(payload) => recordAttendanceMutation.mutate(payload)}
                        onDeleteRecord={(recordId) => deleteAttendanceMutation.mutate(recordId)}
                      />
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default function AttendancePage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense fallback={<div style={{ padding: '40px', textAlign: 'center' }}>{isEn ? 'Loading attendance...' : 'Đang tải điểm danh...'}</div>}>
      <AttendanceContent />
    </Suspense>
  )
}
