'use client'

import * as React from 'react'
import { useState, useEffect, useRef } from 'react'
import { useLocale } from 'next-intl'
import { SpecialtyTagInput } from '@/components/ui/shared'
import { authClient } from '@/lib/auth-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { teacherListScopeKey, type TeacherListScope } from '@/lib/teacher-list-scope'
import { TeacherCreateRequests } from '@/lib/teacher-create-request'
import { TEACHER_CREATE_LIMITS, type TeacherCreateResult } from '@/lib/teacher-create-contract'
import { t } from '@/lib/i18n'

/** Owned by the keyed page, not the conditional modal presentation. */
export function useTeacherCreate(readScope: TeacherListScope, onApplied: (teacher: TeacherCreateResult) => void) {
  const identity = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  const key = teacherListScopeKey(readScope)
  const owner = useRef<{ key: string; requests: TeacherCreateRequests } | null>(null)
  if (!owner.current || owner.current.key !== key) owner.current = { key, requests: new TeacherCreateRequests(readScope) }
  const requests = owner.current.requests
  const [, rerender] = useState(0)
  requests.changed = () => rerender(value => value + 1)
  requests.applied = onApplied
  requests.setAllowed(identity?.organizationId === readScope.organizationId && identity.viewerUserId === readScope.viewerUserId
    && session?.user.id === readScope.viewerUserId && session.session.id === readScope.viewerSessionId
    && typeof window !== 'undefined' && window.location.origin === readScope.origin
    && permissions.some(grant => matchesScopedPermission(grant, 'team.write')))
  useEffect(() => { requests.activate(); requests.restore(); return () => requests.deactivate() }, [requests])
  return requests
}

export interface CreateTeacherModalProps { open: boolean; onClose: () => void; requests: TeacherCreateRequests }

export function CreateTeacherModal({ open, onClose, requests }: CreateTeacherModalProps) {
  const locale = useLocale(), isEn = locale === 'en'
  const [fullName, setFullName] = useState(''), [email, setEmail] = useState(''), [phone, setPhone] = useState('')
  const [specialties, setSpecialties] = useState<string[]>([]), [notes, setNotes] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (open && node && !node.open) node.showModal()
    return () => { if (node?.open) node.close() }
  }, [open])
  const snapshot = requests.state, intent = snapshot.intent, pending = snapshot.phase === 'PENDING'
  const frozen = !!intent || !requests.canWrite || ['LOADING', 'BLOCKED', 'CONFIRMED'].includes(snapshot.phase)
  const appliedSequence = useRef(snapshot.appliedSequence)
  useEffect(() => {
    if (snapshot.appliedSequence !== appliedSequence.current) {
      appliedSequence.current = snapshot.appliedSequence
      setFullName(''); setEmail(''); setPhone(''); setSpecialties([]); setNotes(''); setErrorMsg('')
    }
  }, [snapshot.appliedSequence])
  const editRejected = () => {
    const input = requests.editRejected()
    if (input) { setFullName(input.fullName); setEmail(input.email ?? ''); setPhone(input.phone ?? ''); setSpecialties(input.specialties); setNotes(input.notes ?? ''); setErrorMsg('') }
  }
  if (!open) return null
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault(); setErrorMsg('')
    if (snapshot.phase === 'CONFIRMED') { requests.completeConfirmed(); return }
    if (intent) { void requests.recover(); return }
    if (!fullName.trim()) { setErrorMsg(isEn ? 'Please enter the instructor name' : 'Vui lòng nhập tên giáo viên'); return }
    void requests.submit({ fullName, email, phone, specialties, notes })
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="create-teacher-title"
      aria-busy={pending}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }}
      className="m-auto border-0 p-0 backdrop:bg-black/40"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderRadius: 'var(--radius-modal, 16px)',
        boxShadow: 'var(--shadow-modal)',
        width: '420px', maxWidth: 'calc(100vw - 32px)',
        maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto',
        color: 'var(--color-text-primary)',
      }}
    >
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <h2 id="create-teacher-title" style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '18px', color: 'var(--color-text-primary)' }}>
            {isEn ? 'Add New Instructor' : t.teacher.add}
          </h2>

          <button
            type="button"
            aria-label={isEn ? 'Close' : 'Đóng'}
            onClick={onClose}
            style={{
              minWidth: '44px', minHeight: '44px', background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: 'var(--color-text-muted)'
            }}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {(errorMsg || snapshot.error) && (
            <div role="alert" style={{ padding: '10px 12px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '6px', fontSize: '13px', fontFamily: 'var(--font-inter)' }}>
              {errorMsg || snapshot.error}
            </div>
          )}

          {!requests.canWrite && (
            <p role="status">
              {isEn
                ? 'You need an active studio session and permission to add instructors.'
                : 'Bạn cần phiên studio hiện tại và quyền tạo giáo viên.'}
            </p>
          )}
          {intent && (
            <p role="status">
              {isEn
                ? 'Request details are preserved for reconciliation. Closing this form does not cancel a submitted request.'
                : 'Thông tin yêu cầu đã được giữ nguyên để đối chiếu. Đóng biểu mẫu không hủy yêu cầu đã gửi.'}
            </p>
          )}
          <fieldset disabled={frozen} style={{ border: 0, margin: 0, padding: 0, display: 'contents' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>

            <label htmlFor="create-teacher-fullname" style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              {isEn ? 'Full Name' : 'Họ và tên'} <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <input
              id="create-teacher-fullname"
              type="text"
              value={intent?.input.fullName ?? fullName}
              maxLength={TEACHER_CREATE_LIMITS.fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={isEn ? 'e.g. Sarah Do' : 'Nhập tên giáo viên'}
              style={{
                height: '44px', padding: '0 12px', borderRadius: 'var(--radius-input)',
                border: '1px solid var(--color-border)', fontSize: '14px', fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)'
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="create-teacher-email" style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              Email
            </label>
            <input
              id="create-teacher-email"
              type="email"
              value={intent ? (intent.input.email ?? '') : email}
              maxLength={TEACHER_CREATE_LIMITS.email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@gmail.com"
              style={{
                height: '44px', padding: '0 12px', borderRadius: 'var(--radius-input)',
                border: '1px solid var(--color-border)', fontSize: '14px', fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)'
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="create-teacher-phone" style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              {isEn ? 'Phone Number' : 'Số điện thoại'}
            </label>
            <input
              id="create-teacher-phone"
              type="text"
              value={intent ? (intent.input.phone ?? '') : phone}
              maxLength={TEACHER_CREATE_LIMITS.phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0912 345 678"
              style={{
                height: '44px', padding: '0 12px', borderRadius: 'var(--radius-input)',
                border: '1px solid var(--color-border)', fontSize: '14px', fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)'
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="create-teacher-specialties" style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              {isEn ? 'Specialties' : 'Chuyên môn'}
            </label>
            <SpecialtyTagInput
              id="create-teacher-specialties"
              value={intent?.input.specialties ?? specialties}
              onChange={setSpecialties}
              placeholder={isEn ? 'e.g. Yoga, Pilates, Modern Dance' : 'Ví dụ: Yoga, Pilates, Modern Dance'}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="create-teacher-notes" style={{ fontFamily: 'var(--font-inter)', fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              {isEn ? 'Notes' : 'Ghi chú'}
            </label>
            <textarea
              id="create-teacher-notes"
              value={intent ? (intent.input.notes ?? '') : notes}
              maxLength={TEACHER_CREATE_LIMITS.notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder={isEn ? 'Internal notes...' : 'Ghi chú nội bộ...'}
              style={{
                padding: '8px 12px', borderRadius: 'var(--radius-input)',
                border: '1px solid var(--color-border)', fontSize: '14px', fontFamily: 'var(--font-inter)',
                backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)'
              }}
            />
          </div>

          </fieldset>
          {snapshot.phase === 'REJECTED' && (
            <button type="button" disabled={!requests.canWrite || pending} onClick={editRejected}>
              {isEn ? 'Edit rejected request' : 'Chỉnh sửa yêu cầu bị từ chối'}
            </button>
          )}
          {snapshot.phase === 'BLOCKED' && (
            <button type="button" onClick={() => requests.restore()}>
              {isEn ? 'Reload recovery data' : 'Đọc lại dữ liệu khôi phục'}
            </button>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '0 16px', height: '44px', borderRadius: 'var(--radius-button)',
                border: '1px solid var(--color-border)', background: 'transparent',
                cursor: 'pointer', fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 500,
                color: 'var(--color-text-secondary)'
              }}
            >
              {pending || intent ? (isEn ? 'Close' : 'Đóng') : (isEn ? 'Cancel' : 'Hủy')}
            </button>
            <button
              id="btn-submit-create-teacher"
              type="submit"
              disabled={!requests.canWrite || pending || ['LOADING', 'BLOCKED'].includes(snapshot.phase)}
              style={{
                padding: '0 16px', height: '44px', borderRadius: 'var(--radius-button)',
                border: 'none', background: 'var(--color-primary)', color: 'white',
                cursor: 'pointer', fontFamily: 'var(--font-inter)', fontSize: '13px', fontWeight: 500,
                opacity: pending ? 0.7 : 1
              }}
            >
              {pending
                ? isEn ? 'Saving...' : 'Đang lưu...'
                : snapshot.phase === 'CONFIRMED'
                  ? isEn ? 'Complete reconciliation' : 'Hoàn tất đối chiếu'
                  : intent
                    ? isEn ? 'Reconcile saved request' : 'Đối chiếu yêu cầu đã lưu'
                    : isEn ? 'Add Instructor' : 'Thêm mới'}
            </button>
          </div>
        </form>
    </dialog>
  )
}
