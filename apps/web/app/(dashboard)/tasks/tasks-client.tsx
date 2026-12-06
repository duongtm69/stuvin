'use client'

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CheckSquare,
  Square,
  Plus,
  SpinnerGap,
  User,
  CalendarBlank,
  Trash,
  MagnifyingGlass,
  CheckCircle,
  Clock,
  ListChecks,
  X,
  Bell,
  ChalkboardTeacher,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { TaskDetailModal } from '@/components/tasks/task-detail-modal'

interface StaffMember {
  id: string
  fullName: string
  avatarUrl?: string | null
  email?: string | null
}

interface ClassItem {
  id: string
  name: string
  startAt: string
}

interface StudentItem {
  id: string
  fullName: string
  email?: string | null
  phone?: string | null
}

interface TaskItem {
  id: string
  title: string
  description?: string | null | undefined
  status: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'CANCELED'
  dueDate?: string | null | undefined
  assigneeId?: string | null | undefined
  assignee?: StaffMember | null | undefined
  assigneeName?: string | null | undefined
  classId?: string | null | undefined
  className?: string | null | undefined
  studentId?: string | null | undefined
  customerName?: string | null | undefined
  sendReminder?: boolean | null | undefined
  createdAt: string
  updatedAt: string
}

interface TasksResponse {
  success: boolean
  tasks: TaskItem[]
  summary: {
    total: number
    pending: number
    inProgress: number
    completed: number
  }
  staffMembers: StaffMember[]
  classes: ClassItem[]
  students: StudentItem[]
}

export interface TasksClientProps {
  hideHeader?: boolean
}

export function TasksClient({ hideHeader = false }: TasksClientProps = {}) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [filterStatus, setFilterStatus] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newDueDate, setNewDueDate] = useState('')
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[]>([])
  const [newSendReminder, setNewSendReminder] = useState(false)
  const [newClassId, setNewClassId] = useState('')
  const [newStudentId, setNewStudentId] = useState('')
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null)
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null)

  // 1. Fetch Tasks, Summary & Staff List (100% Production DB)
  const { data, isLoading, isRefetching } = useQuery<TasksResponse>({
    queryKey: ['studio-tasks', filterStatus, searchQuery],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filterStatus !== 'ALL') params.set('status', filterStatus)
      if (searchQuery.trim()) params.set('q', searchQuery.trim())
      const res = await fetch(`/api/tasks?${params}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to load tasks' : 'Không thể tải danh sách tác vụ')
      return res.json()
    },
    staleTime: 1000 * 30,
  })

  // 2. Toggle Task Status (Checkbox Click)
  const toggleMutation = useMutation({
    mutationFn: async ({ taskId, currentStatus }: { taskId: string; currentStatus: string }) => {
      const isDone = currentStatus === 'DONE'
      const nextStatus = isDone ? 'TODO' : 'DONE'
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) throw new Error(isEn ? 'Update failed' : 'Cập nhật thất bại')
      return res.json()
    },
    onMutate: async ({ taskId, currentStatus }) => {
      await queryClient.cancelQueries({ queryKey: ['studio-tasks'] })
      const prev = queryClient.getQueryData<TasksResponse>(['studio-tasks', filterStatus, searchQuery])
      const nextStatus = (currentStatus === 'DONE' ? 'TODO' : 'DONE') as TaskItem['status']

      if (prev?.tasks) {
        queryClient.setQueryData<TasksResponse>(['studio-tasks', filterStatus, searchQuery], {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)),
        })
      }
      return { prev }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['studio-tasks', filterStatus, searchQuery], ctx.prev)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  // 3. Update Status from Dropdown
  const updateStatusMutation = useMutation({
    mutationFn: async ({ taskId, status }: { taskId: string; status: string }) => {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      if (!res.ok) throw new Error(isEn ? 'Update failed' : 'Cập nhật thất bại')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  // 4. Create New Task
  const createMutation = useMutation({
    mutationFn: async (payload: {
      title: string
      description?: string | undefined
      dueDate?: string | undefined
      assigneeId?: string | undefined
      classId?: string | undefined
      studentId?: string | undefined
      sendReminder?: boolean | undefined
    }) => {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(isEn ? 'Create failed' : 'Tạo thất bại')
      return res.json()
    },
    onSuccess: () => {
      setShowCreateModal(false)
      setNewTitle('')
      setNewDesc('')
      setNewDueDate('')
      setNewAssigneeIds([])
      setNewSendReminder(false)
      setNewClassId('')
      setNewStudentId('')
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard-data'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  // 5. Delete Task
  const deleteMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        console.error('DELETE /api/tasks/' + taskId + ' error:', res.status, errJson)
        throw new Error(errJson.error || (isEn ? 'Delete failed' : 'Xóa thất bại'))
      }
      return res.json()
    },
    onMutate: async (taskId: string) => {
      await queryClient.cancelQueries({ queryKey: ['studio-tasks'] })
      const prev = queryClient.getQueryData<TasksResponse>(['studio-tasks', filterStatus, searchQuery])
      if (prev?.tasks) {
        queryClient.setQueryData<TasksResponse>(['studio-tasks', filterStatus, searchQuery], {
          ...prev,
          tasks: prev.tasks.filter((t) => t.id !== taskId),
          summary: {
            ...prev.summary,
            total: Math.max(0, prev.summary.total - 1),
          },
        })
      }
      return { prev }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['studio-tasks', filterStatus, searchQuery], ctx.prev)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  const tasks = data?.tasks || []
  const summary = data?.summary || { total: 0, pending: 0, inProgress: 0, completed: 0 }
  const staffMembers = data?.staffMembers || []
  const classes = data?.classes || []
  const students = data?.students || []

  // Default due date: tomorrow at 17:38 (matching screenshot)
  const getDefaultDueDate = () => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    d.setHours(17, 38, 0, 0)
    return d.toISOString().slice(0, 16)
  }

  const openCreateModal = () => {
    setNewDueDate(getDefaultDueDate())
    setNewSendReminder(true)
    setShowCreateModal(true)
  }

  return (
    <div className="space-y-6 font-inter max-w-full overflow-hidden">
      {/* Page Header (Optional when embedded in tabs) */}
      {!hideHeader ? (
        <PageHeader
          title={isEn ? 'Operational Tasks' : 'Việc Cần Làm (Tasks)'}
          subtitle={
            isEn
              ? 'Unified studio task center • Synchronized with Dashboard in real-time'
              : 'Trung tâm quản lý công việc và tác vụ vận hành • Đồng bộ thời gian thực với Dashboard'
          }
          action={
            <div className="flex items-center gap-2.5">
              <Button
                id="btn-create-task"
                variant="primary"
                size="md"
                icon={<Plus size={16} weight="bold" />}
                onClick={() => openCreateModal()}
              >
                {isEn ? 'New Task' : 'Tạo việc mới'}
              </Button>
            </div>
          }
        />
      ) : (
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-[var(--text-muted)]">
            {isEn
              ? 'Assign and track operational staff tasks for your studio team.'
              : 'Phân công và theo dõi công việc vận hành hàng ngày của đội ngũ nhân sự.'}
          </p>
          <Button
            id="btn-create-task-tab"
            variant="primary"
            size="sm"
            icon={<Plus size={14} weight="bold" />}
            onClick={() => openCreateModal()}
          >
            {isEn ? 'Add Task' : 'Thêm việc mới'}
          </Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Tổng việc */}
        <div className="p-5 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              {isEn ? 'Total Tasks' : 'Tổng công việc'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
              <ListChecks size={18} weight="bold" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[var(--text-primary)] font-manrope">
            {summary.total}
          </p>
        </div>

        {/* Chờ xử lý */}
        <div className="p-5 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'To Do (Pending)' : 'Chờ xử lý'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] flex items-center justify-center border border-[var(--border-default)]">
              <Clock size={18} weight="bold" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[var(--text-primary)] font-manrope">
            {summary.pending}
          </p>
        </div>

        {/* Đang thực hiện */}
        <div className="p-5 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--state-warning-text)]">
              {isEn ? 'In Progress' : 'Đang thực hiện'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] flex items-center justify-center border border-[var(--state-warning-border)]">
              <Clock size={18} weight="bold" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[var(--state-warning-text)] font-manrope">
            {summary.inProgress}
          </p>
        </div>

        {/* Đã hoàn thành */}
        <div className="p-5 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--state-success-text)]">
              {isEn ? 'Completed' : 'Đã hoàn thành'}
            </span>
            <div className="w-8 h-8 rounded-xl bg-[var(--state-success-bg)] text-[var(--state-success-text)] flex items-center justify-center border border-[var(--state-success-border)]">
              <CheckCircle size={18} weight="bold" />
            </div>
          </div>
          <p className="text-2xl font-extrabold text-[var(--state-success-text)] font-manrope">
            {summary.completed}
          </p>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="p-4 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Filter Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-surface-muted)] rounded-2xl border border-[var(--border-subtle)] overflow-x-auto">
          {[
            { key: 'ALL', labelVi: 'Tất cả', labelEn: 'All', count: summary.total },
            { key: 'TODO', labelVi: 'Chờ xử lý', labelEn: 'To Do', count: summary.pending },
            { key: 'IN_PROGRESS', labelVi: 'Đang thực hiện', labelEn: 'In Progress', count: summary.inProgress },
            { key: 'DONE', labelVi: 'Đã xong', labelEn: 'Completed', count: summary.completed },
          ].map((tab) => {
            const isActive = filterStatus === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterStatus(tab.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <span>{isEn ? tab.labelEn : tab.labelVi}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-[var(--border-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Search Bar */}
        <div className="relative w-full sm:w-72">
          <MagnifyingGlass size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? 'Search tasks...' : 'Tìm kiếm công việc...'}
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
          />
        </div>
      </div>

      {/* Task List */}
      <div className="p-6 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[var(--text-primary)] text-base font-manrope">
            {isEn ? 'Task List' : 'Danh sách công việc'} ({tasks.length})
          </h3>
          {isRefetching && (
            <span className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
              <SpinnerGap size={14} className="animate-spin text-[var(--brand-text)]" />
              {isEn ? 'Syncing...' : 'Đang đồng bộ...'}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="p-12 flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-3">
            <SpinnerGap size={24} className="animate-spin text-[var(--brand-text)]" />
            <span>{isEn ? 'Loading operational tasks...' : 'Đang tải danh sách việc cần làm...'}</span>
          </div>
        ) : tasks.length === 0 ? (
          <div className="p-12 text-center text-xs text-[var(--text-muted)] bg-[var(--bg-surface-muted)] rounded-2xl space-y-2">
            <CheckCircle size={32} className="mx-auto text-[var(--brand-text)] opacity-70" />
            <p className="font-semibold text-sm text-[var(--text-primary)]">
              {isEn ? 'No tasks found' : 'Không có công việc nào'}
            </p>
            <p>
              {searchQuery
                ? isEn
                  ? 'No tasks match your search query.'
                  : 'Không tìm thấy công việc nào khớp với từ khóa tìm kiếm.'
                : isEn
                ? 'All operational tasks in this category have been cleared!'
                : 'Tất cả công việc trong mục này đã được xử lý hoàn tất!'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const isDone = task.status === 'DONE'
              const isInProgress = task.status === 'IN_PROGRESS'

              return (
                <div
                  key={task.id}
                  id={`task-row-${task.id}`}
                  onClick={() => setSelectedTask(task)}
                  className={`p-4 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer hover:shadow-xs ${
                    isDone
                      ? 'bg-[var(--bg-surface-muted)] border-transparent opacity-75'
                      : isInProgress
                      ? 'bg-[var(--bg-surface)] border-amber-200 hover:border-amber-300 shadow-xs'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--brand-primary)]'
                  }`}
                >
                  {/* Left: Checkbox & Info */}
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <button
                      id={`checkbox-task-${task.id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleMutation.mutate({ taskId: task.id, currentStatus: task.status })
                      }}
                      className="mt-0.5 shrink-0 cursor-pointer transition-transform hover:scale-110"
                      title={isDone ? (isEn ? 'Mark as To Do' : 'Đánh dấu Chưa làm') : (isEn ? 'Mark as Done' : 'Đánh dấu Đã xong')}
                    >
                      {isDone ? (
                        <CheckSquare size={22} weight="fill" className="text-[var(--state-success-text)]" />
                      ) : isInProgress ? (
                        <Square size={22} className="text-amber-500 hover:text-amber-600" />
                      ) : (
                        <Square size={22} className="text-[var(--border-strong)] hover:text-[var(--brand-primary)]" />
                      )}
                    </button>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h4
                          className={`text-sm font-bold truncate ${
                            isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)] font-manrope'
                          }`}
                        >
                          {task.title}
                        </h4>

                        {/* Status Badge */}
                        <span
                          id={`task-status-badge-${task.id}`}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 inline-flex items-center gap-1 ${
                            isDone
                              ? 'bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]'
                              : isInProgress
                              ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]'
                              : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)]'
                          }`}
                        >
                          {isInProgress && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          )}
                          {isDone
                            ? isEn
                              ? 'Completed'
                              : 'Đã hoàn thành'
                            : isInProgress
                            ? isEn
                              ? 'In Progress'
                              : 'Đang thực hiện'
                            : isEn
                            ? 'To Do'
                            : 'Chờ xử lý'}
                        </span>
                      </div>

                      {task.description && (
                        <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      {/* Metadata: Assignee & Due Date */}
                      <div className="flex items-center gap-4 text-[11px] text-[var(--text-muted)] pt-1 flex-wrap">
                        {task.assignee ? (
                          <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                            <User size={13} className="text-[var(--brand-text)]" />
                            <span>{task.assignee.fullName}</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[var(--text-muted)]">
                            <User size={13} />
                            <span>{isEn ? 'Unassigned' : 'Chưa phân công'}</span>
                          </span>
                        )}

                        {task.dueDate && (
                          <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                            <CalendarBlank size={13} className="text-[var(--brand-text)]" />
                            <span>
                              {isEn ? 'Due: ' : 'Hạn: '}
                              {new Date(task.dueDate).toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
                                weekday: 'short',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                              })}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions: Status Dropdown & Delete */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-2.5 shrink-0 self-end md:self-center"
                  >
                    <select
                      value={task.status}
                      onChange={(e) =>
                        updateStatusMutation.mutate({ taskId: task.id, status: e.target.value })
                      }
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] text-xs text-[var(--text-primary)] font-semibold focus:outline-none focus:border-[var(--brand-primary)] cursor-pointer"
                    >
                      <option value="TODO">{isEn ? 'To Do' : 'Chờ xử lý'}</option>
                      <option value="IN_PROGRESS">{isEn ? 'In Progress' : 'Đang thực hiện'}</option>
                      <option value="DONE">{isEn ? 'Completed' : 'Đã hoàn thành'}</option>
                    </select>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setDeletingTaskId(task.id)
                      }}
                      className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer"
                      title={isEn ? 'Delete task' : 'Xóa công việc'}
                    >
                      <Trash size={16} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Create Task Modal — STUVIN Layout ── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-[var(--border-subtle)]">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Add task' : 'Thêm việc cần làm'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto text-sm">
              {/* Task title */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Task title' : 'Tiêu đề công việc'}
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder=""
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all"
                />
              </div>

              {/* Task description */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Task description' : 'Mô tả công việc'}
                </label>
                <textarea
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all resize-y"
                />
              </div>

              {/* Due at */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Due at' : 'Hạn hoàn thành'}
                </label>
                <div className="relative">
                  <CalendarBlank
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                  />
                  <input
                    type="datetime-local"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  />
                </div>
              </div>

              {/* Assigned staff member */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Assigned staff member' : 'Nhân sự phụ trách'}
                </label>
                <div className="relative">
                  <select
                    value={newAssigneeIds[0] || ''}
                    onChange={(e) => setNewAssigneeIds(e.target.value ? [e.target.value] : [])}
                    className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  >
                    <option value="">{isEn ? 'Select one or more staff...' : 'Chọn nhân sự...'}</option>
                    {staffMembers.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.fullName}{staff.email ? ` — ${staff.email}` : ''}
                      </option>
                    ))}
                  </select>
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 4L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Send reminder toggle */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setNewSendReminder(!newSendReminder)}
                  className={`relative w-10 h-6 rounded-full transition-colors duration-200 cursor-pointer border-none outline-none shrink-0 ${
                    newSendReminder ? 'bg-[var(--brand-primary)]' : 'bg-[var(--border-default)]'
                  }`}
                  role="switch"
                  aria-checked={newSendReminder}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                      newSendReminder ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
                <span className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                  <Bell size={15} className="text-[var(--text-muted)]" />
                  {isEn ? 'Send reminder' : 'Gửi nhắc nhở'}
                </span>
              </div>

              {/* Task is for class (optional) */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Task is for class (optional)' : 'Gắn với lớp học (tùy chọn)'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={
                      newClassId
                        ? classes.find((c) => c.id === newClassId)?.name || ''
                        : ''
                    }
                    readOnly
                    placeholder={isEn ? 'Select a class...' : 'Chọn lớp học...'}
                    className="w-full px-3 pr-10 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none cursor-pointer"
                    onClick={(e) => {
                      const select = e.currentTarget.nextElementSibling as HTMLSelectElement | null
                      if (select) select.focus()
                    }}
                  />
                  <select
                    value={newClassId}
                    onChange={(e) => setNewClassId(e.target.value)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    aria-label="Select class"
                  >
                    <option value="">{isEn ? '-- No class --' : '-- Không gắn lớp --'}</option>
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]">
                    <ChalkboardTeacher size={16} />
                  </div>
                </div>
              </div>

              {/* Task is for customer (optional) */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Task is for customer (optional)' : 'Gắn với khách hàng (tùy chọn)'}
                </label>
                <div className="relative">
                  <select
                    value={newStudentId}
                    onChange={(e) => setNewStudentId(e.target.value)}
                    className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  >
                    <option value="">{isEn ? 'Select customer...' : 'Chọn khách hàng...'}</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName}{s.email ? ` — ${s.email}` : s.phone ? ` — ${s.phone}` : ''}
                      </option>
                    ))}
                  </select>
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 4L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setShowCreateModal(false)}
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </Button>
              <Button
                id="btn-submit-create-task"
                variant="primary"
                size="md"
                disabled={!newTitle.trim() || createMutation.isPending}
                onClick={() =>
                  createMutation.mutate({
                    title: newTitle,
                    description: newDesc || undefined,
                    dueDate: newDueDate || undefined,
                    assigneeId: newAssigneeIds[0] || undefined,
                    classId: newClassId || undefined,
                    studentId: newStudentId || undefined,
                    sendReminder: newSendReminder,
                  })
                }
              >
                {createMutation.isPending
                  ? isEn ? 'Creating...' : 'Đang tạo...'
                  : isEn ? 'Create task' : 'Tạo công việc'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Task Confirmation Modal */}
      {deletingTaskId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
              {isEn ? 'Delete Task' : 'Xóa công việc'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Are you sure you want to delete this task? This action cannot be undone.'
                : 'Bạn có chắc chắn muốn xóa công việc này không? Thao tác này không thể hoàn tác.'}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setDeletingTaskId(null)}>
                {isEn ? 'Cancel' : 'Hủy'}
              </Button>
              <Button
                id="btn-confirm-delete-task"
                variant="danger"
                size="sm"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (deletingTaskId) {
                    const id = deletingTaskId
                    setDeletingTaskId(null)
                    deleteMutation.mutate(id)
                  }
                }}
              >
                {deleteMutation.isPending
                  ? isEn ? 'Deleting...' : 'Đang xóa...'
                  : isEn ? 'Delete Task' : 'Xóa công việc'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Task Detail & Edit Modal */}
      <TaskDetailModal
        isOpen={!!selectedTask}
        task={selectedTask as any}
        onClose={() => setSelectedTask(null)}
        onToggleStatus={(taskId, currentStatus) => {
          toggleMutation.mutate({ taskId, currentStatus })
        }}
        onUpdateStatus={async (taskId, newStatus) => {
          await updateStatusMutation.mutateAsync({ taskId, status: newStatus })
        }}
        onTaskUpdated={(updatedTask) => {
          queryClient.setQueryData<TasksResponse>(
            ['studio-tasks', filterStatus, searchQuery],
            (prev) => {
              if (!prev) return prev
              return {
                ...prev,
                tasks: prev.tasks.map((t) => {
                  if (t.id !== updatedTask.id) return t
                  const mapped: TaskItem = {
                    ...t,
                    title: updatedTask.title,
                    description: updatedTask.description,
                    status: updatedTask.status as TaskItem['status'],
                    dueDate: updatedTask.dueDate,
                    assigneeId: updatedTask.assigneeId,
                    assignee: updatedTask.assignee || t.assignee,
                    assigneeName: updatedTask.assigneeName,
                    classId: updatedTask.classId,
                    className: updatedTask.className,
                    studentId: updatedTask.studentId,
                    customerName: updatedTask.customerName,
                    sendReminder: updatedTask.sendReminder,
                    createdAt: updatedTask.createdAt || t.createdAt,
                    updatedAt: new Date().toISOString(),
                  }
                  return mapped
                }),
              }
            }
          )
          setSelectedTask(updatedTask as any)
          queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
          queryClient.invalidateQueries({ queryKey: ['admin-dashboard-data'] })
        }}
        onTaskDeleted={(deletedTaskId) => {
          queryClient.setQueryData<TasksResponse>(
            ['studio-tasks', filterStatus, searchQuery],
            (prev) => {
              if (!prev) return prev
              return {
                ...prev,
                tasks: prev.tasks.filter((t) => t.id !== deletedTaskId),
              }
            }
          )
          setSelectedTask(null)
          queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
          queryClient.invalidateQueries({ queryKey: ['admin-dashboard-data'] })
        }}
        staffMembers={staffMembers}
        classes={classes}
        students={students}
      />
    </div>
  )
}
