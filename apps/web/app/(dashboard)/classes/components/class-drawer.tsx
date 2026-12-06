'use client'

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@stuvin/api-client'
import { StatusBadge } from '@/components/ui/status-badge'
import { AvatarInitials } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { useLocale } from 'next-intl'
import { Plus } from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'
import { EditClassModal } from './edit-class-modal'


interface ClassDrawerProps {
  classId: string | null
  onClose: () => void
}

type TabKey = 'info' | 'students' | 'sessions'

export function ClassDrawer({ classId, onClose }: ClassDrawerProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [activeTab, setActiveTab] = useState<TabKey>('info')
  const [isAddingStudent, setIsAddingStudent] = useState(false)
  const [selectedStudentId, setSelectedStudentId] = useState('')
  const [enrollmentError, setEnrollmentError] = useState<string | null>(null)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [isAddingSession, setIsAddingSession] = useState(false)
  const [sessionStartsAt, setSessionStartsAt] = useState('')
  const [sessionEndsAt, setSessionEndsAt] = useState('')
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [shareLinkCopied, setShareLinkCopied] = useState(false)
  const queryClient = useQueryClient()

  const { data: classData, isLoading: isLoadingClass } = useQuery({
    queryKey: ['classes', 'class', classId],
    queryFn: () => classId ? apiClient.classes.get(classId) : Promise.reject('No classId'),
    enabled: !!classId,
  })

  const { data: orgRes } = useQuery({
    queryKey: ['organization'],
    queryFn: () => apiClient.organization.get(),
    enabled: !!classId,
  })
  const orgCurrency = orgRes?.currency ?? 'VND'

  type ClassPayload = { data?: import('@stuvin/api-client').ClassSchedule; id?: string } & Partial<import('@stuvin/api-client').ClassSchedule>
  const payload = classData as ClassPayload | undefined
  const cls = payload?.data?.id
    ? payload.data
    : payload?.id
      ? (payload as import('@stuvin/api-client').ClassSchedule)
      : undefined

  // Fetch teachers for name lookup & operational conflict check
  const { data: teachersRes } = useQuery({
    queryKey: ['teachers', 'all'],
    queryFn: () => apiClient.teachers.list({ page: 1, pageSize: 100 }),
  })
  const teachersMap = (teachersRes?.data ?? []).reduce((acc, t) => {
    acc[t.id] = t.fullName
    return acc
  }, {} as Record<string, string>)
  const teachersObjMap = (teachersRes?.data ?? []).reduce((acc, t) => {
    acc[t.id] = t
    return acc
  }, {} as Record<string, import('@stuvin/api-client').Teacher>)
  const assignedTeacher = cls?.teacherId ? teachersObjMap[cls.teacherId] : undefined

  // Fetch active students for enrollment form
  const { data: activeStudentsRes } = useQuery({
    queryKey: ['students', 'active-list'],
    queryFn: () => apiClient.students.list({ page: 1, pageSize: 100, status: 'ACTIVE' }),
    enabled: !!classId && activeTab === 'students' && isAddingStudent,
  })
  const activeStudents = activeStudentsRes?.data ?? []

  const updateClassMutation = useMutation({
    mutationFn: (status: 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED') => 
      apiClient.classes.update(classId!, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] })
    }
  })

  // Fetch enrollments for students tab
  const { data: enrollmentsRes, isLoading: isLoadingEnrollments } = useQuery({
    queryKey: ['classes', 'enrollments', classId],
    queryFn: () => classId ? apiClient.classes.enrollments.list(classId) : Promise.reject('No classId'),
    enabled: !!classId && activeTab === 'students',
  })
  const enrollments = enrollmentsRes?.data ?? []

  const createEnrollmentMutation = useMutation({
    mutationFn: (studentId: string) => apiClient.classes.enrollments.create(classId!, { studentId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes', 'enrollments', classId] })
      queryClient.invalidateQueries({ queryKey: ['classes', 'class', classId] })
      setIsAddingStudent(false)
      setSelectedStudentId('')
      setEnrollmentError(null)
    },
    onError: (err: unknown) => {
      const errorMsg = (err as { error?: { message?: string } })?.error?.message ?? (isEn ? 'Failed to enroll student' : 'Không thể ghi danh học viên')
      setEnrollmentError(errorMsg)
    }
  })

  const cancelEnrollmentMutation = useMutation({
    mutationFn: (enrollmentId: string) => apiClient.enrollments.cancel(enrollmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes', 'enrollments', classId] })
      queryClient.invalidateQueries({ queryKey: ['classes', 'class', classId] })
    }
  })

  const promoteMutation = useMutation({
    mutationFn: (enrollmentId: string) => apiClient.enrollments.promote(enrollmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes', 'enrollments', classId] })
      queryClient.invalidateQueries({ queryKey: ['classes', 'class', classId] })
    }
  })

  // Fetch sessions for sessions tab
  const { data: sessionsRes, isLoading: isLoadingSessions } = useQuery({
    queryKey: ['classes', 'sessions', classId],
    queryFn: () => classId ? apiClient.classes.sessions.list(classId) : Promise.reject('No classId'),
    enabled: !!classId && activeTab === 'sessions',
  })
  const sessions = sessionsRes?.data ?? []

  const createSessionMutation = useMutation({
    mutationFn: (data: { startsAt: string; endsAt: string }) => apiClient.classes.sessions.create(classId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes', 'sessions', classId] })
      setIsAddingSession(false)
      setSessionStartsAt('')
      setSessionEndsAt('')
      setSessionError(null)
    },
    onError: (err: unknown) => {
      const errorMsg = (err as { error?: { message?: string } })?.error?.message ?? (isEn ? 'Failed to create session' : 'Không thể tạo buổi học')
      setSessionError(errorMsg)
    }
  })

  const updateSessionMutation = useMutation({
    mutationFn: ({ sessionId, status, expectedVersion }: { sessionId: string; status: 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED'; expectedVersion?: number }) =>
      apiClient.classes.sessions.update(classId!, sessionId, { status, ...(expectedVersion !== undefined ? { expectedVersion } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes', 'sessions', classId] })
    }
  })

  if (!classId) return null

  return (
    <>
      <div 
        onClick={onClose}
        style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.3)',
          zIndex: 39,
        }}
      />
      <aside
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '500px',
          maxWidth: '100vw',
          backgroundColor: 'var(--color-surface)',
          borderLeft: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-drawer)',
          zIndex: 40,
          display: 'flex',
          flexDirection: 'column',
          animation: 'slideInRight 200ms ease-out',
        }}
      >
        <style>{`
          @keyframes slideInRight {
            from { transform: translateX(100%); opacity: 0; }
            to   { transform: translateX(0);    opacity: 1; }
          }
        `}</style>

        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-border)',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {isLoadingClass ? (isEn ? 'Loading...' : 'Đang tải...') : cls?.name ?? (isEn ? 'Class Details' : 'Chi tiết lớp học')}
            </span>
            {cls && <StatusBadge status={cls.status} />}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {cls?.id && (cls.isPrivate || cls.classType === 'PRIVATE_CLASS') && (
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(`${window.location.origin}/customer/classes?classScheduleId=${encodeURIComponent(cls.id)}`)
                  setShareLinkCopied(true)
                }}
                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-2 py-1 text-xs font-semibold text-[var(--brand-text)]"
              >
                {shareLinkCopied ? (isEn ? 'Link copied' : 'Đã sao chép link') : (isEn ? 'Copy private link' : 'Sao chép link riêng tư')}
              </button>
            )}
            {cls?.id && (
              <a
                href={`/classes/${cls.id}`}
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--color-primary)',
                  textDecoration: 'none',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title={isEn ? 'Open Full Page' : 'Mở trang chi tiết'}
              >
                {isEn ? 'Full View ↗' : 'Xem chi tiết ↗'}
              </a>
            )}
            <button
              onClick={onClose}
              style={{
                width: '32px', height: '32px', borderRadius: '6px',
                border: 'none', backgroundColor: 'transparent',
                cursor: 'pointer', color: 'var(--color-text-muted)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '18px', lineHeight: 1,
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div style={{
          display: 'flex', borderBottom: '1px solid var(--color-border)',
          padding: '0 20px', gap: '20px',
        }}>
          {[
            { key: 'info', label: isEn ? 'Info' : 'Thông tin', id: 'tab-class-info' },
            { key: 'students', label: isEn ? 'Students' : 'Học viên', id: 'tab-class-students' },
            { key: 'sessions', label: isEn ? 'Sessions' : 'Buổi học', id: 'tab-class-sessions' }
          ].map((tab) => {
            const isActive = activeTab === tab.key
            return (
              <button
                id={tab.id}
                key={tab.key}
                onClick={() => setActiveTab(tab.key as TabKey)}
                style={{
                  background: 'none',
                  borderTop: 'none',
                  borderLeft: 'none',
                  borderRight: 'none',
                  padding: '12px 0',
                  fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: isActive ? 600 : 500,
                  color: isActive ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                  borderBottom: isActive ? '2px solid var(--color-primary)' : '2px solid transparent',
                  cursor: 'pointer',
                  marginBottom: '-1px',
                }}
              >
                {tab.label}
              </button>
            )
          })}

        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          {activeTab === 'info' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {isLoadingClass ? (
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'Loading...' : 'Đang tải...'}</div>
              ) : cls ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Description' : 'Mô tả'}</span>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)' }}>{cls.description || (isEn ? 'No description' : 'Không có mô tả')}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Instructor' : 'Giáo viên'}</span>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)' }}>
                        {cls.teacherId ? (teachersMap[cls.teacherId] || cls.teacherId) : (isEn ? 'Unassigned' : 'Chưa phân công')}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Capacity' : 'Sức chứa'}</span>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)' }}>{(cls.maxCapacity ?? cls.capacity) ? `${cls.maxCapacity ?? cls.capacity} ${isEn ? 'people' : 'người'}` : (isEn ? 'Unlimited' : 'Không giới hạn')}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Tuition / Price' : 'Học phí'}</span>
                      <span style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', color: 'var(--color-text-primary)' }}>
                        {cls.enrollmentFeeAmount ? formatMoney(cls.enrollmentFeeAmount, cls.enrollmentFeeCurrency ?? orgCurrency) : (isEn ? 'Free / Membership plan' : 'Miễn phí')}
                      </span>
                    </div>
                  </div>

                  {assignedTeacher && assignedTeacher.status !== 'ACTIVE' && (
                    <div style={{ padding: '12px 14px', backgroundColor: 'var(--state-warning-bg)', border: '1px solid var(--state-warning-border)', borderRadius: '8px', display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <span style={{ fontSize: '16px', lineHeight: 1 }}>⚠️</span>
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--state-warning-text)' }}>
                        <strong>{isEn ? 'Operational Conflict:' : 'Xung đột vận hành:'}</strong> {isEn ? `Assigned teacher (${assignedTeacher.fullName}) is currently ` : `Giáo viên phụ trách (${assignedTeacher.fullName}) hiện ở trạng thái `}
                        <strong>{assignedTeacher.status === 'ON_LEAVE' ? (isEn ? 'On Leave' : 'Nghỉ phép') : (isEn ? 'Inactive' : 'Ngừng hoạt động')}</strong>. {isEn ? 'Class schedule remains unchanged without auto-reassignment.' : 'Lịch học giữ nguyên, không tự động phân công lại.'}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <Button id="btn-open-edit-class" variant="secondary" onClick={() => setIsEditModalOpen(true)} style={{ width: '100%' }}>
                      {isEn ? 'Edit Class' : 'Chỉnh sửa lớp học'}
                    </Button>
                  </div>
                  
                  <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '20px', display: 'flex', gap: '12px' }}>
                    {cls.status === 'SCHEDULED' && (
                      <>
                        <Button variant="primary" onClick={() => updateClassMutation.mutate('ONGOING')} style={{ flex: 1 }}>{isEn ? 'Start Class (Ongoing)' : 'Đổi sang Đang diễn ra'}</Button>
                        <Button variant="danger-outlined" onClick={() => updateClassMutation.mutate('CANCELLED')}>{isEn ? 'Cancel Class' : 'Hủy lớp'}</Button>
                      </>
                    )}
                    {cls.status === 'ONGOING' && (
                      <>
                        <Button variant="primary" onClick={() => updateClassMutation.mutate('COMPLETED')} style={{ flex: 1 }}>{isEn ? 'Complete Class' : 'Hoàn thành lớp'}</Button>
                        <Button variant="danger-outlined" onClick={() => updateClassMutation.mutate('CANCELLED')}>{isEn ? 'Cancel Class' : 'Hủy lớp'}</Button>
                      </>
                    )}
                    {(cls.status === 'COMPLETED' || cls.status === 'CANCELLED') && (
                      <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'Class has ended.' : 'Lớp học đã kết thúc.'}</div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}

          <EditClassModal
            isOpen={isEditModalOpen}
            onClose={() => setIsEditModalOpen(false)}
            cls={cls ?? null}
          />


          {activeTab === 'students' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                  {isEn ? 'Enrolled Students List' : 'Danh sách học viên ghi danh'}
                </span>
                {!isAddingStudent && (
                  <Button
                    id="btn-add-student-to-class"
                    variant="primary"
                    size="sm"
                    icon={<span style={{ fontSize: '14px' }}>+</span>}
                    onClick={() => setIsAddingStudent(true)}
                  >
                    {isEn ? 'Enroll Student' : 'Ghi danh học viên'}
                  </Button>
                )}
              </div>

              {isAddingStudent && (
                <div style={{ padding: '14px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', backgroundColor: 'var(--bg-surface-muted)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Enroll New Student into Class' : 'Ghi danh học viên mới vào lớp'}
                  </div>

                  {enrollmentError && (
                    <div style={{ padding: '8px 10px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '4px', fontSize: '12px' }}>
                      {enrollmentError}
                    </div>
                  )}

                  <select
                    id="select-student-to-enroll"
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    style={{ height: '36px', padding: '0 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
                  >
                    <option value="">{isEn ? '-- Select student --' : '-- Chọn học viên --'}</option>
                    {activeStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} ({s.phone || s.email || (isEn ? 'No phone' : 'Không có SĐT')})
                      </option>
                    ))}
                  </select>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                    <Button variant="secondary" size="sm" onClick={() => { setIsAddingStudent(false); setEnrollmentError(null); }}>{isEn ? 'Cancel' : 'Hủy'}</Button>
                    <Button
                      id="btn-confirm-enroll-student"
                      variant="primary"
                      size="sm"
                      disabled={!selectedStudentId || createEnrollmentMutation.isPending}
                      onClick={() => {
                        if (selectedStudentId) createEnrollmentMutation.mutate(selectedStudentId)
                      }}
                    >
                      {createEnrollmentMutation.isPending ? (isEn ? 'Processing...' : 'Đang xử lý...') : (isEn ? 'Confirm Enrollment' : 'Xác nhận ghi danh')}
                    </Button>
                  </div>
                </div>
              )}


              {isLoadingEnrollments ? (
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'Loading...' : 'Đang tải...'}</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {enrollments.map((enr: import('@stuvin/api-client').Enrollment) => (
                    <div key={enr.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <AvatarInitials name={enr.studentName ?? enr.studentId} size={36} />
                        <div>
                          <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                            {enr.studentName ?? enr.studentId.slice(0, 8)}
                          </div>
                          <div style={{ marginTop: '4px' }}>
                            <StatusBadge status={enr.status} />
                            {enr.status === 'WAITLISTED' && enr.waitlistPosition && (
                              <span style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)', marginLeft: '8px' }}>
                                {isEn ? 'Position: ' : 'Vị trí: '}{enr.waitlistPosition}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        {enr.status === 'WAITLISTED' && (
                          <Button variant="secondary" size="sm" onClick={() => promoteMutation.mutate(enr.id)}>
                            {isEn ? 'Promote' : 'Xếp vào lớp'}
                          </Button>
                        )}
                        {enr.status !== 'CANCELLED' && (
                          <Button variant="danger-outlined" size="sm" onClick={() => cancelEnrollmentMutation.mutate(enr.id)}>
                            {isEn ? 'Cancel' : 'Hủy'}
                          </Button>
                        )}


                      </div>
                    </div>
                  ))}
                  {enrollments.length === 0 && (
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)', textAlign: 'center', padding: '20px 0' }}>
                      {isEn ? 'No enrolled students yet.' : 'Chưa có học viên nào.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'sessions' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                  {isEn ? `Total Sessions: ${sessions.length}` : `Tổng số buổi học: ${sessions.length}`}
                </div>
                {!isAddingSession && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Plus size={14} weight="bold" />}
                    onClick={() => {
                      const now = new Date()
                      now.setMinutes(0, 0, 0)
                      const nextHour = new Date(now.getTime() + 3600000)
                      const nextHourEnd = new Date(now.getTime() + 3600000 * 2.5)
                      const formatDt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
                      setSessionStartsAt(formatDt(nextHour))
                      setSessionEndsAt(formatDt(nextHourEnd))
                      setIsAddingSession(true)
                    }}
                  >
                    {isEn ? 'Add Session' : 'Thêm buổi học'}
                  </Button>
                )}
              </div>

              {isAddingSession && (
                <div style={{ padding: '16px', border: '1px solid var(--color-primary-light)', borderRadius: 'var(--radius-card)', backgroundColor: 'var(--bg-surface-muted)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Create New Session' : 'Tạo buổi học mới'}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                      {isEn ? 'Starts At:' : 'Bắt đầu:'}
                    </label>
                    <input
                      type="datetime-local"
                      value={sessionStartsAt}
                      onChange={(e) => setSessionStartsAt(e.target.value)}
                      className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)', fontFamily: 'var(--font-inter)', fontSize: '13px' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                      {isEn ? 'Ends At:' : 'Kết thúc:'}
                    </label>
                    <input
                      type="datetime-local"
                      value={sessionEndsAt}
                      onChange={(e) => setSessionEndsAt(e.target.value)}
                      className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      style={{ width: '100%', padding: '8px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)', fontFamily: 'var(--font-inter)', fontSize: '13px' }}
                    />
                  </div>

                  {sessionError && (
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-danger)' }}>
                      {sessionError}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                    <Button variant="secondary" size="sm" onClick={() => { setIsAddingSession(false); setSessionError(null); }}>{isEn ? 'Cancel' : 'Hủy'}</Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={createSessionMutation.isPending || !sessionStartsAt || !sessionEndsAt}
                      onClick={() => createSessionMutation.mutate({
                        startsAt: new Date(sessionStartsAt).toISOString(),
                        endsAt: new Date(sessionEndsAt).toISOString(),
                      })}
                    >
                      {createSessionMutation.isPending ? (isEn ? 'Creating...' : 'Đang tạo...') : (isEn ? 'Create Session' : 'Tạo buổi học')}
                    </Button>
                  </div>
                </div>
              )}

              {isLoadingSessions ? (
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)' }}>{isEn ? 'Loading...' : 'Đang tải...'}</div>
              ) : (
                sessions.map((sess: import('@stuvin/api-client').ClassSession & { teacherName?: string }) => (
                  <div key={sess.id} style={{ padding: '12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-card)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ fontFamily: 'var(--font-inter)', fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                          {new Date(sess.startsAt).toLocaleString(isEn ? 'en-US' : 'vi-VN')}
                        </div>
                        <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                          {isEn ? 'Instructor: ' : 'Giáo viên: '}{sess.teacherName || (sess.overrideTeacherId ? (teachersMap[sess.overrideTeacherId] || sess.overrideTeacherId) : undefined) || (cls?.teacherId ? (teachersMap[cls.teacherId] || cls.teacherId) : undefined) || (isEn ? 'Unassigned' : 'Chưa xếp')}
                        </div>

                      </div>
                      <StatusBadge status={sess.status} />
                    </div>
                    
                    <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
                      {sess.status === 'SCHEDULED' && (
                        <>
                          <Button variant="primary" size="sm" onClick={() => updateSessionMutation.mutate({ sessionId: sess.id, status: 'ONGOING', expectedVersion: sess.version })} style={{ flex: 1 }}>{isEn ? 'Start (Ongoing)' : 'Đổi sang Đang diễn ra'}</Button>
                          <Button variant="danger-outlined" size="sm" onClick={() => updateSessionMutation.mutate({ sessionId: sess.id, status: 'CANCELLED', expectedVersion: sess.version })}>{isEn ? 'Cancel' : 'Hủy'}</Button>
                        </>
                      )}
                      {sess.status === 'ONGOING' && (
                        <>
                          <Button variant="primary" size="sm" onClick={() => updateSessionMutation.mutate({ sessionId: sess.id, status: 'COMPLETED', expectedVersion: sess.version })} style={{ flex: 1 }}>{isEn ? 'Complete' : 'Hoàn thành'}</Button>
                          <Button variant="danger-outlined" size="sm" onClick={() => updateSessionMutation.mutate({ sessionId: sess.id, status: 'CANCELLED', expectedVersion: sess.version })}>{isEn ? 'Cancel' : 'Hủy'}</Button>
                          <Button variant="secondary" size="sm" onClick={() => window.location.href = `/attendance?sessionId=${sess.id}`}>{isEn ? 'Attendance →' : 'Điểm danh →'}</Button>
                        </>
                      )}
                      {sess.status === 'COMPLETED' && (
                        <Button variant="secondary" size="sm" onClick={() => window.location.href = `/attendance?sessionId=${sess.id}`}>{isEn ? 'Attendance →' : 'Điểm danh →'}</Button>
                      )}
                    </div>
                  </div>
                ))
              )}
              {!isLoadingSessions && sessions.length === 0 && (
                <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-muted)', textAlign: 'center', padding: '20px 0' }}>
                  {isEn ? 'No sessions scheduled.' : 'Không có buổi học nào.'}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
