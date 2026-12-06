'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  X,
  PencilSimple,
  Check,
  Trash,
  SpinnerGap,
  ArrowSquareOut,
  Clock,
} from '@phosphor-icons/react'

export interface TaskDetailData {
  id: string
  title: string
  description?: string | null
  status: string
  dueDate?: string | null
  createdAt?: string | null
  assigneeId?: string | null
  assigneeName?: string | null
  assignee?: {
    id: string
    fullName: string
    email?: string | null
    avatarUrl?: string | null
  } | null
  classId?: string | null
  className?: string | null
  studentId?: string | null
  customerName?: string | null
  sendReminder?: boolean | null
}

export interface TaskDetailModalProps {
  task: TaskDetailData | null
  isOpen: boolean
  onClose: () => void
  onToggleStatus?: (taskId: string, currentStatus: string) => Promise<void> | void
  onUpdateStatus?: (taskId: string, newStatus: string) => Promise<void> | void
  onTaskUpdated?: (updatedTask: TaskDetailData) => void
  onTaskDeleted?: (taskId: string) => void
  staffMembers?: Array<{ id: string; fullName: string; email?: string | null }>
  classes?: Array<{ id: string; name: string }>
  students?: Array<{ id: string; fullName: string; email?: string | null }>
}

export function TaskDetailModal({
  task,
  isOpen,
  onClose,
  onToggleStatus,
  onUpdateStatus,
  onTaskUpdated,
  onTaskDeleted,
  staffMembers = [],
  classes = [],
  students = [],
}: TaskDetailModalProps) {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [isEditing, setIsEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Edit form state
  const [editTitle, setEditTitle] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editStatus, setEditStatus] = useState('TODO')
  const [editDueDate, setEditDueDate] = useState('')
  const [editAssigneeId, setEditAssigneeId] = useState('')
  const [editClassId, setEditClassId] = useState('')
  const [editStudentId, setEditStudentId] = useState('')
  const [editSendReminder, setEditSendReminder] = useState(false)

  // Sync form state when task changes or edit mode enters
  useEffect(() => {
    if (task) {
      setEditTitle(task.title || '')
      setEditDesc(task.description || '')
      setEditStatus(task.status || 'TODO')
      setEditAssigneeId(task.assigneeId || task.assignee?.id || '')
      setEditClassId(task.classId || '')
      setEditStudentId(task.studentId || '')
      setEditSendReminder(Boolean(task.sendReminder))

      if (task.dueDate) {
        try {
          const d = new Date(task.dueDate)
          const pad = (n: number) => n.toString().padStart(2, '0')
          const localIso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
          setEditDueDate(localIso)
        } catch {
          setEditDueDate('')
        }
      } else {
        setEditDueDate('')
      }
    }
    setIsEditing(false)
    setError(null)
  }, [task, isOpen])

  if (!isOpen || !task) return null

  const isCompleted = task.status === 'DONE'

  // Format dates cleanly like STUVIN ("Wed, Sep 2, 2026 1:33 AM")
  const formatStuvinDate = (dateStr?: string | null) => {
    if (!dateStr) return isEn ? 'No due date' : 'Không có thời hạn'
    try {
      const d = new Date(dateStr)
      return d.toLocaleString(isEn ? 'en-US' : 'vi-VN', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    } catch {
      return dateStr
    }
  }

  // Resolve staff name
  const staffName =
    task.assignee?.fullName ||
    task.assigneeName ||
    staffMembers.find((s) => s.id === task.assigneeId)?.fullName ||
    (isEn ? 'Unassigned' : 'Chưa phân công')

  // Resolve customer name
  const matchedStudent = task.studentId
    ? students.find(
        (s) =>
          Boolean(s.id && s.id === task.studentId) ||
          Boolean((s as any).customerProfileId && (s as any).customerProfileId === task.studentId)
      )
    : null
  const customerName = task.studentId ? (task.customerName || matchedStudent?.fullName || null) : null

  // Resolve class name
  const matchedClass = task.classId
    ? classes.find((c) => Boolean(c.id && c.id === task.classId))
    : null
  const className = task.classId ? (task.className || matchedClass?.name || null) : null

  const handleSetStatus = async (newStatus: string) => {
    setLoading(true)
    setError(null)
    try {
      if (onUpdateStatus) {
        await onUpdateStatus(task.id, newStatus)
        if (onTaskUpdated) {
          onTaskUpdated({
            ...task,
            status: newStatus,
          })
        }
      } else if (onToggleStatus && (newStatus === 'DONE' || newStatus === 'TODO')) {
        await onToggleStatus(task.id, task.status)
        if (onTaskUpdated) {
          onTaskUpdated({
            ...task,
            status: newStatus,
          })
        }
      } else {
        const res = await fetch(`/api/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: newStatus }),
        })
        if (!res.ok) throw new Error('Failed to update status')
        const data = await res.json()
        if (onTaskUpdated) {
          onTaskUpdated({
            ...task,
            status: newStatus,
            className: data.task?.className || task.className,
            customerName: data.task?.customerName || task.customerName,
          })
        }
      }
      setEditStatus(newStatus)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const handleToggle = async () => {
    const nextStatus = task.status === 'DONE' ? 'TODO' : 'DONE'
    await handleSetStatus(nextStatus)
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTitle.trim()) {
      setError(isEn ? 'Task title is required' : 'Tiêu đề công việc không được để trống')
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDesc.trim() || null,
          status: editStatus,
          dueDate: editDueDate ? new Date(editDueDate).toISOString() : null,
          assigneeId: editAssigneeId || null,
          classId: editClassId || null,
          studentId: editStudentId || null,
          sendReminder: editSendReminder,
        }),
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => null)
        throw new Error(errData?.error || (isEn ? 'Failed to update task' : 'Cập nhật thất bại'))
      }

      const data = await res.json()
      const updated: TaskDetailData = {
        ...task,
        title: editTitle.trim(),
        description: editDesc.trim() || null,
        status: editStatus,
        dueDate: editDueDate ? new Date(editDueDate).toISOString() : null,
        assigneeId: editAssigneeId || null,
        assigneeName: staffMembers.find((s) => s.id === editAssigneeId)?.fullName || null,
        assignee: data.task?.assignee || null,
        classId: editClassId || null,
        className: data.task?.className || classes.find((c) => c.id === editClassId)?.name || null,
        studentId: editStudentId || null,
        customerName: data.task?.customerName || (editStudentId ? (students.find((s) => s.id === editStudentId || (s as any).customerProfileId === editStudentId)?.fullName || null) : null),
        sendReminder: editSendReminder,
      }

      if (onTaskUpdated) {
        onTaskUpdated(updated)
      }

      setIsEditing(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async () => {
    const confirmMsg = isEn
      ? 'Are you sure you want to delete this task?'
      : 'Bạn có chắc chắn muốn xóa công việc này không?'
    if (!window.confirm(confirmMsg)) return

    setLoading(true)
    try {
      const res = await fetch(`/api/tasks/${task.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(isEn ? 'Delete failed' : 'Xóa thất bại')
      if (onTaskDeleted) {
        onTaskDeleted(task.id)
      }
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      id="task-detail-modal-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        id="task-detail-modal"
        className="w-full max-w-lg bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150 font-inter"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
            {isEditing
              ? isEn
                ? 'Edit task'
                : 'Chỉnh sửa việc cần làm'
              : isEn
              ? 'Task detail'
              : 'Chi tiết việc cần làm'}
          </h3>
          <button
            id="btn-close-task-detail-modal"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer border-none bg-transparent"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mt-4 p-3 bg-[var(--state-error-bg)] text-[var(--state-error-text)] border border-[var(--state-error-border)] rounded-xl text-xs">
            {error}
          </div>
        )}

        {/* Modal Body */}
        {isEditing ? (
          <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
            {/* Title */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                {isEn ? 'Task title' : 'Tiêu đề công việc'} *
              </label>
              <input
                id="input-edit-task-title"
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            {/* Description */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                {isEn ? 'Task description' : 'Mô tả chi tiết'}
              </label>
              <textarea
                id="input-edit-task-desc"
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            {/* Status & Staff */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  {isEn ? 'Status' : 'Trạng thái'}
                </label>
                <select
                  id="select-edit-task-status"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="TODO">{isEn ? 'To Do' : 'Cần làm (To Do)'}</option>
                  <option value="IN_PROGRESS">{isEn ? 'In Progress' : 'Đang thực hiện (In Progress)'}</option>
                  <option value="DONE">{isEn ? 'Completed' : 'Hoàn thành (Completed)'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  {isEn ? 'Staff' : 'Nhân viên phụ trách'}
                </label>
                <select
                  id="select-edit-task-assignee"
                  value={editAssigneeId}
                  onChange={(e) => setEditAssigneeId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- Unassigned --' : '-- Chưa phân công --'}</option>
                  {staffMembers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} {s.email ? `(${s.email})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Due Date & Send Reminder */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  {isEn ? 'Due at' : 'Hạn hoàn thành'}
                </label>
                <input
                  id="input-edit-task-duedate"
                  type="datetime-local"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div className="flex items-center pt-6">
                <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  <input
                    id="checkbox-edit-task-reminder"
                    type="checkbox"
                    checked={editSendReminder}
                    onChange={(e) => setEditSendReminder(e.target.checked)}
                    className="w-4 h-4 rounded text-[var(--brand-primary)] focus:ring-0 cursor-pointer"
                  />
                  <span>{isEn ? 'Send reminder via email' : 'Gửi email nhắc nhở cho nhân viên'}</span>
                </label>
              </div>
            </div>

            {/* Customer & Class */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  {isEn ? 'Task is for customer (optional)' : 'Gắn với khách hàng (tùy chọn)'}
                </label>
                <select
                  id="select-edit-task-customer"
                  value={editStudentId}
                  onChange={(e) => setEditStudentId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- None --' : '-- Không chọn --'}</option>
                  {editStudentId && !students.some((stu) => stu.id === editStudentId || (stu as any).customerProfileId === editStudentId) && (
                    <option value={editStudentId}>
                      {customerName || editStudentId}
                    </option>
                  )}
                  {students.map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  {isEn ? 'Task is for class (optional)' : 'Gắn với lớp học (tùy chọn)'}
                </label>
                <select
                  id="select-edit-task-class"
                  value={editClassId}
                  onChange={(e) => setEditClassId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="">{isEn ? '-- None --' : '-- Không chọn --'}</option>
                  {editClassId && !classes.some((cls) => cls.id === editClassId) && (
                    <option value={editClassId}>
                      {className || editClassId}
                    </option>
                  )}
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Edit Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-[var(--border-subtle)]">
              <button
                id="btn-delete-task-in-edit"
                type="button"
                onClick={handleDelete}
                disabled={loading}
                className="px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer border-none bg-transparent"
              >
                <Trash size={15} />
                <span>{isEn ? 'Delete' : 'Xóa'}</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  disabled={loading}
                  className="px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] rounded-xl transition-colors cursor-pointer border-none bg-transparent"
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>

                <button
                  id="btn-save-task-edit"
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[var(--brand-primary)] hover:opacity-90 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer border-none"
                >
                  {loading && <SpinnerGap size={14} className="animate-spin" />}
                  <span>{isEn ? 'Save changes' : 'Lưu thay đổi'}</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          /* View Mode (STUVIN UX Parity matching user screenshot) */
          <div className="p-6 space-y-4">
            {/* Staff */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Staff' : 'Nhân viên phụ trách'}
              </span>
              <span id="task-detail-staff" className="block text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                {staffName}
              </span>
            </div>

            {/* Task title */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Task title' : 'Tiêu đề công việc'}
              </span>
              <span id="task-detail-title" className="block text-sm font-semibold text-[var(--text-primary)] font-manrope mt-0.5">
                {task.title}
              </span>
            </div>

            {/* Task description */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Task description' : 'Mô tả công việc'}
              </span>
              <p id="task-detail-desc" className="text-sm font-normal text-[var(--text-secondary)] mt-0.5 whitespace-pre-wrap">
                {task.description || (isEn ? 'None' : 'Không có mô tả')}
              </p>
            </div>

            {/* Status */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Status' : 'Trạng thái'}
              </span>
              <div className="mt-1 flex items-center gap-2">
                {task.status === 'DONE' ? (
                  <span id="task-detail-status-badge" className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
                    <Check size={13} weight="bold" />
                    <span>{isEn ? 'Completed' : 'Hoàn thành'}</span>
                  </span>
                ) : task.status === 'IN_PROGRESS' ? (
                  <span id="task-detail-status-badge" className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    <span>{isEn ? 'In Progress' : 'Đang thực hiện'}</span>
                  </span>
                ) : (
                  <span id="task-detail-status-badge" className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)]">
                    <span>{isEn ? 'To Do' : 'Cần làm'}</span>
                  </span>
                )}
              </div>
            </div>

            {/* Created at */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Created at' : 'Ngày tạo'}
              </span>
              <span id="task-detail-created" className="block text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                {formatStuvinDate(task.createdAt)}
              </span>
            </div>

            {/* Due at */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Due at' : 'Hạn hoàn thành'}
              </span>
              <span id="task-detail-due" className="block text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                {formatStuvinDate(task.dueDate)}
              </span>
            </div>

            {/* Send reminder */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Send reminder' : 'Gửi nhắc nhở'}
              </span>
              <span id="task-detail-reminder" className="block text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                {task.sendReminder ? (isEn ? 'Yes' : 'Có') : (isEn ? 'No' : 'Không')}
              </span>
            </div>

            {/* Task is for customer (optional) */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Task is for customer (optional)' : 'Khách hàng liên quan (tùy chọn)'}
              </span>
              {customerName ? (
                <Link
                  id="task-detail-customer"
                  href={task.studentId ? `/customers?id=${task.studentId}` : `/customers?search=${encodeURIComponent(customerName)}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:text-blue-700 hover:underline mt-0.5 group cursor-pointer"
                  title={isEn ? 'View customer details' : 'Xem chi tiết khách hàng'}
                >
                  <span>{customerName}</span>
                  <ArrowSquareOut size={14} className="opacity-70 group-hover:opacity-100 shrink-0" />
                </Link>
              ) : (
                <span className="block text-sm text-[var(--text-muted)] mt-0.5">
                  {isEn ? 'None' : 'Không có'}
                </span>
              )}
            </div>

            {/* Task is for class (optional) */}
            <div>
              <span className="block text-xs font-normal text-[var(--text-muted)]">
                {isEn ? 'Task is for class (optional)' : 'Lớp học liên quan (tùy chọn)'}
              </span>
              {className ? (
                <Link
                  id="task-detail-class"
                  href={task.classId ? `/classes/${task.classId}` : '/classes'}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4F46E5] hover:text-indigo-700 hover:underline mt-0.5 group cursor-pointer"
                  title={isEn ? 'View class details' : 'Xem chi tiết lớp học'}
                >
                  <span>{className}</span>
                  <ArrowSquareOut size={14} className="opacity-70 group-hover:opacity-100 shrink-0" />
                </Link>
              ) : (
                <span className="block text-sm text-[var(--text-muted)] mt-0.5">
                  {isEn ? 'None' : 'Không có'}
                </span>
              )}
            </div>

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-6 border-t border-[var(--border-subtle)]">
              {/* Edit task button (subtle lavender) */}
              <button
                id="btn-edit-task"
                type="button"
                onClick={() => setIsEditing(true)}
                className="px-3.5 py-2.5 rounded-xl bg-[#EEF2FF] text-[#4F46E5] hover:bg-[#E0E7FF] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border-none"
              >
                <PencilSimple size={15} weight="bold" />
                <span>{isEn ? 'Edit task' : 'Chỉnh sửa'}</span>
              </button>

              {/* In Progress Quick Action Button */}
              {task.status === 'TODO' && (
                <button
                  id="btn-mark-task-in-progress"
                  type="button"
                  onClick={() => handleSetStatus('IN_PROGRESS')}
                  disabled={loading}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] hover:opacity-90 border border-[var(--state-warning-border)]"
                >
                  <Clock size={15} weight="bold" />
                  <span>{isEn ? 'Mark in progress' : 'Bắt đầu thực hiện'}</span>
                </button>
              )}

              {task.status === 'IN_PROGRESS' && (
                <button
                  id="btn-mark-task-todo"
                  type="button"
                  onClick={() => handleSetStatus('TODO')}
                  disabled={loading}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] border border-[var(--border-default)]"
                >
                  <span>{isEn ? 'Move to To Do' : 'Chuyển về Cần làm'}</span>
                </button>
              )}

              {/* Mark as completed / incomplete button (mint green) */}
              <button
                id="btn-toggle-task-completed"
                type="button"
                onClick={handleToggle}
                disabled={loading}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border-none shadow-xs ${
                  isCompleted
                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                    : 'bg-[#DCFCE7] text-[#15803D] hover:bg-[#BBF7D0]'
                }`}
              >
                <Check size={16} weight="bold" />
                <span>
                  {isCompleted
                    ? isEn
                      ? 'Mark as incomplete'
                      : 'Đánh dấu chưa xong'
                    : isEn
                    ? 'Mark as completed'
                    : 'Đánh dấu hoàn thành'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
