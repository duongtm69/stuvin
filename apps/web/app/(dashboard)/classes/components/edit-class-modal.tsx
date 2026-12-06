'use client'

import * as React from 'react'
import { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { apiClient, ClassSchedule } from '@stuvin/api-client'
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'

export interface EditClassModalProps {
  isOpen: boolean
  onClose: () => void
  cls: ClassSchedule | null
}

export function EditClassModal({ isOpen, onClose, cls }: EditClassModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [name, setName] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [maxCapacity, setMaxCapacity] = useState('')
  const [enrollmentFeeAmount, setEnrollmentFeeAmount] = useState('')
  const [description, setDescription] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (cls) {
      setName(cls.name ?? '')
      setTeacherId(cls.teacherId ?? '')
      const cap = cls.maxCapacity ?? cls.capacity
      setMaxCapacity(cap != null ? String(cap) : '')
      setEnrollmentFeeAmount(cls.enrollmentFeeAmount ?? '')
      setDescription(cls.description ?? '')
      setErrorMsg(null)
    }
  }, [cls])

  // Fetch active teachers for teacher selection dropdown
  const { data: teachersRes } = useQuery({
    queryKey: ['teachers', 'active-list'],
    queryFn: () => apiClient.teachers.list({ page: 1, pageSize: 100, status: 'ACTIVE' }),
    enabled: isOpen,
  })
  const activeTeachers = teachersRes?.data ?? []

  // Fetch organization info for default currency
  const { data: orgRes } = useQuery({
    queryKey: ['organization'],
    queryFn: () => apiClient.organization.get(),
    enabled: isOpen,
  })
  const orgCurrency = orgRes?.currency ?? 'VND'
  const activeCurrency = cls?.enrollmentFeeCurrency ?? orgCurrency

  // Fetch current teacher details if not in active list (e.g. if ON_LEAVE/INACTIVE)
  const { data: currentTeacherData } = useQuery({
    queryKey: ['teacher', cls?.teacherId],
    queryFn: () => cls?.teacherId ? apiClient.teachers.get(cls.teacherId) : null,
    enabled: isOpen && !!cls?.teacherId && !activeTeachers.some(t => t.id === cls.teacherId),
  })
  type TeacherPayload = { data?: import('@stuvin/api-client').Teacher; id?: string } & Partial<import('@stuvin/api-client').Teacher>
  const payload = currentTeacherData as TeacherPayload | undefined
  const currentTeacher = payload?.data?.id ? payload.data : payload?.id ? payload : undefined

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof apiClient.classes.update>[1]) => apiClient.classes.update(cls!.id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] })
      queryClient.invalidateQueries({ queryKey: ['classes', 'class', cls?.id] })
      onClose()
    },
    onError: (err: unknown) => {
      const apiErr = err as { message?: string }
      setErrorMsg(apiErr.message ?? (isEn ? 'An error occurred while updating class.' : 'Có lỗi xảy ra khi cập nhật lớp học.'))
    },
  })

  if (!isOpen || !cls) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setErrorMsg(isEn ? 'Please enter class name.' : 'Vui lòng nhập tên lớp học.')
      return
    }
    if (!teacherId) {
      setErrorMsg(isEn ? 'Please select an assigned instructor.' : 'Vui lòng chọn giáo viên phụ trách.')
      return
    }

    const payload: Parameters<typeof apiClient.classes.update>[1] = {
      name: name.trim(),
      teacherId,
      description: description.trim() ? description.trim() : undefined,
      maxCapacity: maxCapacity ? parseInt(maxCapacity, 10) : undefined,
      capacity: maxCapacity ? parseInt(maxCapacity, 10) : undefined,
      enrollmentFeeAmount: enrollmentFeeAmount.trim() ? enrollmentFeeAmount.trim() : undefined,
      enrollmentFeeCurrency: enrollmentFeeAmount.trim() ? activeCurrency : undefined,
    }

    mutation.mutate(payload)
  }

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.4)',
          zIndex: 999,
        }}
      />

      <div
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-modal, 16px)',
          boxShadow: 'var(--shadow-modal)',
          width: '520px',
          maxWidth: '92vw',
          maxHeight: '90vh',
          overflowY: 'auto',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'var(--font-inter)',
        }}
      >
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            {isEn ? 'Edit Class' : 'Chỉnh sửa lớp học'}
          </h2>
          <button
            onClick={onClose}
            style={{
              border: 'none', background: 'transparent', cursor: 'pointer',
              fontSize: '20px', color: 'var(--color-text-muted)', padding: 0, lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {errorMsg && (
            <div style={{ padding: '10px 12px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '6px', fontSize: '13px' }}>
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Class Name' : 'Tên lớp học'} <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <input
              id="edit-class-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isEn ? 'Enter class name' : 'Nhập tên lớp học'}
              style={{ height: '38px', padding: '0 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Assigned Instructor' : 'Giáo viên phụ trách'} <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <select
              id="edit-class-teacher"
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value)}
              style={{ height: '38px', padding: '0 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px', backgroundColor: 'var(--color-surface)' }}
            >
              <option value="">{isEn ? '-- Select instructor --' : '-- Chọn giáo viên --'}</option>
              {currentTeacher && !activeTeachers.some(t => t.id === currentTeacher.id) && (
                <option key={currentTeacher.id} value={currentTeacher.id}>
                  {currentTeacher.fullName} ({currentTeacher.status === 'ON_LEAVE' ? (isEn ? 'On Leave' : 'Nghỉ phép') : (isEn ? 'Inactive' : 'Ngừng hoạt động')} - {isEn ? 'Currently Assigned' : 'Đang gán'})
                </option>
              )}
              {activeTeachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} {t.specialties && t.specialties.length > 0 ? `(${t.specialties.join(', ')})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                {isEn ? 'Max Capacity (Students)' : 'Sức chứa tối đa (Học viên)'}
              </label>
              <input
                id="edit-class-capacity"
                type="number"
                min="1"
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(e.target.value)}
                placeholder={isEn ? 'e.g. 15' : 'Ví dụ: 15'}
                style={{ height: '38px', padding: '0 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
                {isEn ? `Tuition Fee (${activeCurrency})` : `Học phí (${activeCurrency})`}
              </label>

              <input
                id="edit-class-fee"
                type="text"
                value={enrollmentFeeAmount}
                onChange={(e) => setEnrollmentFeeAmount(e.target.value)}
                placeholder={isEn ? 'e.g. 500000' : 'Ví dụ: 500000'}
                style={{ height: '38px', padding: '0 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
              {isEn ? 'Class Description' : 'Mô tả lớp học'}
            </label>
            <textarea
              id="edit-class-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isEn ? 'Detailed notes about the course...' : 'Ghi chú chi tiết về khóa học...'}
              style={{ padding: '8px 12px', borderRadius: 'var(--radius-input)', border: '1px solid var(--color-border)', fontSize: '13px', fontFamily: 'var(--font-inter)' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <Button variant="secondary" onClick={onClose} type="button">
              {isEn ? 'Cancel' : 'Hủy'}
            </Button>
            <Button
              id="btn-submit-edit-class"
              variant="primary"
              type="submit"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save Changes' : 'Lưu thay đổi')}
            </Button>
          </div>
        </form>
      </div>
    </>
  )
}
