'use client'

import * as React from 'react'
import { useState, useEffect, useRef } from 'react'
import { useLocale } from 'next-intl'
import { apiClient } from '@stuvin/api-client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { StatusBadge } from '@/components/ui/status-badge'
import { AvatarInitials, SpecialtyTagInput } from '@/components/ui/shared'

import { t } from '@/lib/i18n'
import { teacherDrawerQueryKey, teacherListHeaders, type TeacherListScope } from '@/lib/teacher-list-scope'

export interface TeacherDrawerProps {
  teacherId: string | null
  onClose: () => void
  readScope?: TeacherListScope | undefined
  permissions?: string[] | undefined
}


export function TeacherDrawer({ teacherId, onClose, readScope }: TeacherDrawerProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()
  const [isEditing, setIsEditing] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  // Edit form state
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [specialties, setSpecialties] = useState<string[]>([])
  const [notes, setNotes] = useState('')

  const teacherQuery = useQuery({
    queryKey: readScope && teacherId ? teacherDrawerQueryKey(readScope, teacherId) : ['teacher', teacherId],
    queryFn: async ({ signal }) => {
      if (!readScope) return apiClient.teachers.get(teacherId!)
      const response = await fetch(new URL(`/api/teachers/${encodeURIComponent(teacherId!)}`, readScope.origin), { signal, cache: 'no-store', headers: teacherListHeaders(readScope) })
      if (!response.ok) throw new Error(isEn ? 'Failed to load instructor profile.' : 'Không tải được hồ sơ giáo viên.')
      const body = await response.json() as { data?: { instructor?: import('@stuvin/api-client').Teacher } }
      const row = body?.data?.instructor
      if (!row || row.id !== teacherId || row.organizationId !== readScope.organizationId) {
        throw new Error(isEn ? 'Instructor profile does not match the current studio.' : 'Hồ sơ giáo viên không khớp studio hiện tại.')
      }
      return row
    },
    enabled: !!teacherId,
    ...(readScope ? { retry: false, staleTime: 0, refetchOnMount: 'always' as const } : {}),
  })
  const { isLoading } = teacherQuery
  const teacherRaw = readScope && (teacherQuery.status !== 'success' || teacherQuery.fetchStatus !== 'idle' || teacherQuery.isPlaceholderData) ? undefined : teacherQuery.data

  type TeacherPayload = { data?: import('@stuvin/api-client').Teacher; id?: string } & Partial<import('@stuvin/api-client').Teacher>
  const payload = teacherRaw as TeacherPayload | undefined
  const teacher = payload?.data?.id
    ? payload.data
    : payload?.id
      ? (payload as import('@stuvin/api-client').Teacher)
      : undefined



  // Same-scope revalidation preserves an unsaved scoped edit; legacy callers retain behavior.
  const initializedEdit = useRef<string | null>(null)
  useEffect(() => {
    if (!isEditing) { initializedEdit.current = null; return }
    if (teacher && (!readScope || initializedEdit.current !== teacher.id)) {
      setFullName(teacher.fullName ?? '')
      setEmail(teacher.email ?? '')
      setPhone(teacher.phone ?? '')
      setSpecialties(teacher.specialties ?? [])
      setNotes(teacher.notes ?? '')
      initializedEdit.current = teacher.id
    }
  }, [isEditing, teacher, readScope])

  // Reset states when closed
  useEffect(() => {
    if (!teacherId) {
      setIsEditing(false)
      setShowConfirm(false)
      setFullName('')
      setEmail('')
      setPhone('')
      setSpecialties([])
      setNotes('')
    }
  }, [teacherId])

  const invalidateCache = () => {
    queryClient.invalidateQueries({ queryKey: ['teachers'] })
    queryClient.invalidateQueries({ queryKey: ['teacher', teacherId] })
  }

  const updateMutation = useMutation({
    mutationFn: (input: { fullName?: string; email?: string; phone?: string; specialties?: string[]; notes?: string }) => {
      const updateData: Parameters<typeof apiClient.teachers.update>[1] = {}
      if (input.fullName !== undefined) updateData.fullName = input.fullName
      if (input.email !== undefined) updateData.email = input.email
      if (input.phone !== undefined) updateData.phone = input.phone
      if (input.specialties !== undefined) updateData.specialties = input.specialties
      if (input.notes !== undefined) updateData.notes = input.notes
      return apiClient.teachers.update(teacherId!, updateData)
    },
    onSuccess: () => {
      invalidateCache()
      setIsEditing(false)
    },
  })


  const statusMutation = useMutation({
    mutationFn: (action: 'activate' | 'setOnLeave' | 'deactivate') => 
      apiClient.teachers[action](teacherId!),
    onSuccess: () => {
      invalidateCache()
      setShowConfirm(false)
    },
  })

  if (!teacherId) return null

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0,
          backgroundColor: 'rgba(0,0,0,0.4)',
          zIndex: 39,
        }}
        className="mobile-backdrop"
      />
      <style>{`
        @media (min-width: 768px) { .mobile-backdrop { display: none; } }
      `}</style>

      <aside
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: '480px', maxWidth: '100vw',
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

        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-border)',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {isLoading ? (isEn ? 'Loading...' : 'Đang tải...') : teacher?.fullName}
            </span>
            {teacher && (
              <StatusBadge 
                status={teacher.status} 
                label={
                  teacher.status === 'ACTIVE'
                    ? (isEn ? 'Active' : t.teacher.status.active)
                    : teacher.status === 'ON_LEAVE'
                    ? (isEn ? 'On Leave' : t.teacher.status.onLeave)
                    : (isEn ? 'Inactive' : t.teacher.status.inactive)
                } 

              />
            )}
          </div>
          <button
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Đóng'}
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

        <div style={{ flex: 1, overflowY: 'auto', padding: '0' }}>
          {readScope && teacherQuery.isError ? (
            <div role="alert" style={{ padding: '20px' }}>
              {isEn ? 'Failed to load instructor profile.' : 'Không tải được hồ sơ giáo viên.'}{' '}
              <button type="button" onClick={() => teacherQuery.refetch()} className="underline">
                {isEn ? 'Retry' : 'Thử lại'}
              </button>
            </div>
          ) : isLoading || !teacher ? (
            <div style={{ padding: '20px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-inter)', fontSize: '14px' }}>
              {isEn ? 'Loading data...' : 'Đang tải dữ liệu...'}
            </div>
          ) : (
            <>
              <div style={{ padding: '20px', borderBottom: '1px solid var(--color-border)', display: 'flex', gap: '14px', alignItems: 'center' }}>
                <AvatarInitials name={teacher.fullName} size={52} />
                <div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{teacher.email || '—'}</div>
                  <div style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>{teacher.phone || '—'}</div>
                </div>
              </div>

              {isEditing ? (
                <div style={{ padding: '20px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Full Name' : 'Họ và tên'}</label>
                      <input type="text" value={fullName ?? ''} onChange={e => setFullName(e.target.value)} style={{ padding: '8px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>Email</label>
                      <input type="email" value={email ?? ''} onChange={e => setEmail(e.target.value)} style={{ padding: '8px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Phone Number' : 'Số điện thoại'}</label>
                      <input type="text" value={phone ?? ''} onChange={e => setPhone(e.target.value)} style={{ padding: '8px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Specialties' : t.teacher.specialties}</label>
                      <SpecialtyTagInput

                        id="edit-teacher-specialties"
                        value={specialties}
                        onChange={setSpecialties}
                        placeholder={isEn ? 'e.g. Yoga, Pilates, Modern Dance' : 'Ví dụ: Yoga, Pilates, Modern Dance'}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Notes' : 'Ghi chú'}</label>
                      <textarea value={notes ?? ''} onChange={e => setNotes(e.target.value)} rows={3} style={{ padding: '8px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-input)' }} />
                    </div>

                    <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                      <button onClick={() => setIsEditing(false)} style={{ flex: 1, padding: '8px', background: 'transparent', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-button)', cursor: 'pointer' }}>{isEn ? 'Cancel' : 'Hủy'}</button>
                      <button onClick={() => {
                        const input: { fullName?: string; email?: string; phone?: string; specialties?: string[]; notes?: string } = { fullName }
                        if (email) input.email = email
                        if (phone) input.phone = phone
                        input.specialties = specialties
                        if (notes) input.notes = notes
                        updateMutation.mutate(input)
                      }} style={{ flex: 1, padding: '8px', background: 'var(--color-primary)', color: 'white', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer' }}>{updateMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save' : 'Lưu')}</button>
                    </div>
                    {updateMutation.isError && <div style={{ color: 'var(--color-danger)', fontSize: '12px' }}>{isEn ? 'An error occurred while saving' : 'Có lỗi xảy ra khi lưu'}</div>}
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 500, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                      {isEn ? 'Basic Info' : 'Thông tin cơ bản'}
                    </div>
                    {[
                      ['Email', teacher.email || '—'],
                      [isEn ? 'Phone' : 'SĐT', teacher.phone || '—'],
                      [isEn ? 'Specialties' : 'Chuyên môn', teacher.specialties && teacher.specialties.length > 0 ? teacher.specialties.join(', ') : '—'],
                      [isEn ? 'Start Date' : 'Ngày bắt đầu', new Date(teacher.createdAt).toLocaleDateString(isEn ? 'en-US' : 'vi-VN')],
                      [isEn ? 'Notes' : 'Ghi chú', teacher.notes || '—'],
                    ].map(([label, value]) => (

                      <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
                        <span style={{ fontFamily: 'var(--font-inter)', fontSize: '12px', color: 'var(--color-text-secondary)' }}>{label}</span>
                        <span style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-primary)', maxWidth: '240px', textAlign: 'right' }}>{value}</span>
                      </div>
                    ))}
                    <button
                      id="btn-edit-teacher"
                      onClick={() => setIsEditing(true)}
                      style={{ marginTop: '12px', width: '100%', padding: '8px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-button)', background: 'transparent', color: 'var(--color-primary)', cursor: 'pointer', fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 500 }}
                    >
                      {isEn ? 'Edit Info' : 'Chỉnh sửa thông tin'}
                    </button>

                  </div>

                  <div style={{ padding: '16px 20px' }}>
                    <div style={{ fontFamily: 'var(--font-inter)', fontSize: '11px', fontWeight: 500, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                      {isEn ? 'Status Actions' : 'Hành động trạng thái'}
                    </div>
                    {showConfirm ? (
                      <div style={{ padding: '12px', backgroundColor: 'var(--color-danger-bg)', borderRadius: 'var(--radius-card)', marginBottom: '16px' }}>
                        <p style={{ color: 'var(--color-danger)', fontSize: '13px', fontFamily: 'var(--font-inter)', margin: '0 0 12px 0' }}>
                          {isEn ? 'Confirm deactivating this instructor? This action may affect active teaching schedules.' : 'Xác nhận ngừng hoạt động giáo viên này? Hành động này có thể ảnh hưởng đến lịch dạy.'}
                        </p>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button onClick={() => setShowConfirm(false)} style={{ flex: 1, padding: '6px', fontSize: '12px', background: 'white', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-button)', cursor: 'pointer' }}>{isEn ? 'Cancel' : 'Hủy'}</button>
                          <button onClick={() => statusMutation.mutate('deactivate')} style={{ flex: 1, padding: '6px', fontSize: '12px', background: 'var(--color-danger)', color: 'white', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer' }}>{isEn ? 'Confirm' : 'Xác nhận'}</button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '10px' }}>
                        {teacher.status === 'ACTIVE' && (
                          <>
                            <button onClick={() => statusMutation.mutate('setOnLeave')} style={{ flex: 1, padding: '8px', background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer', fontWeight: 500, fontSize: '13px' }}>{isEn ? 'Put on Leave' : 'Cho nghỉ phép'}</button>
                            <button onClick={() => setShowConfirm(true)} style={{ flex: 1, padding: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer', fontWeight: 500, fontSize: '13px' }}>{isEn ? 'Deactivate' : 'Ngừng hoạt động'}</button>
                          </>
                        )}
                        {teacher.status === 'ON_LEAVE' && (
                          <>
                            <button onClick={() => statusMutation.mutate('activate')} style={{ flex: 1, padding: '8px', background: 'var(--color-success-bg)', color: 'var(--color-success)', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer', fontWeight: 500, fontSize: '13px' }}>{isEn ? 'Return to Active' : 'Trở lại làm'}</button>
                            <button onClick={() => setShowConfirm(true)} style={{ flex: 1, padding: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer', fontWeight: 500, fontSize: '13px' }}>{isEn ? 'Deactivate' : 'Ngừng hoạt động'}</button>
                          </>
                        )}
                        {teacher.status === 'INACTIVE' && (
                          <button onClick={() => statusMutation.mutate('activate')} style={{ flex: 1, padding: '8px', background: 'var(--color-primary)', color: 'white', border: 'none', borderRadius: 'var(--radius-button)', cursor: 'pointer', fontWeight: 500, fontSize: '13px' }}>{isEn ? 'Reactivate' : 'Kích hoạt lại'}</button>
                        )}
                      </div>
                    )}
                    {statusMutation.isError && <div style={{ color: 'var(--color-danger)', fontSize: '12px', marginTop: '8px' }}>{isEn ? 'An error occurred' : 'Có lỗi xảy ra'}</div>}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  )
}
