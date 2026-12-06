'use client'

/**
 * apps/web/components/dashboard/dashboard-overview-client.tsx
 *
 * Studio Owner/Admin Dashboard — STUVIN Layout Parity
 * - 2-Column Asymmetric Layout:
 *   - Left Column: Quick Overview (with Interval selector), To-do list, Upcoming classes, Upcoming appointments
 *   - Right Column: Total sales (with Interval selector & interactive Line/Bar/Table chart), Recent activity
 * - 100% Production Data (no mock data), dynamic interval queries, STUVIN token design system
 */

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Clock,
  User,
  X,
  ChartLine,
  ChartBar,
  Table,
  List,
  Check,
  Bell,
  ChalkboardTeacher,
  CalendarBlank,
  Square,
  CheckSquare,
} from '@phosphor-icons/react'
import { formatMoney } from '@/lib/money'
import { CreateClassModal } from '@/app/(dashboard)/classes/components/create-class-modal'
import { TaskDetailModal } from '@/components/tasks/task-detail-modal'

// ── Types & Constants ──────────────────────────────────────────────────────

export type DashboardInterval =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7_days'
  | 'last_week'
  | 'this_month'
  | 'last_30_days'
  | 'last_month'

interface IntervalOption {
  id: DashboardInterval
  labelEn: string
  labelVi: string
  subtitleEn: string
  subtitleVi: string
}

const INTERVAL_OPTIONS: IntervalOption[] = [
  { id: 'today', labelEn: 'Today', labelVi: 'Hôm nay', subtitleEn: 'for today', subtitleVi: 'hôm nay' },
  { id: 'yesterday', labelEn: 'Yesterday', labelVi: 'Hôm qua', subtitleEn: 'for yesterday', subtitleVi: 'hôm qua' },
  { id: 'this_week', labelEn: 'This week', labelVi: 'Tuần này', subtitleEn: 'for this week', subtitleVi: 'tuần này' },
  { id: 'last_7_days', labelEn: 'Last 7 days', labelVi: '7 ngày qua', subtitleEn: 'for last 7 days', subtitleVi: '7 ngày qua' },
  { id: 'last_week', labelEn: 'Last week', labelVi: 'Tuần trước', subtitleEn: 'for last week', subtitleVi: 'tuần trước' },
  { id: 'this_month', labelEn: 'This month', labelVi: 'Tháng này', subtitleEn: 'for this month', subtitleVi: 'tháng này' },
  { id: 'last_30_days', labelEn: 'Last 30 days', labelVi: '30 ngày qua', subtitleEn: 'for last 30 days', subtitleVi: '30 ngày qua' },
  { id: 'last_month', labelEn: 'Last month', labelVi: 'Tháng trước', subtitleEn: 'for last month', subtitleVi: 'tháng trước' },
]

function getIntervalSubtitle(interval: DashboardInterval, isEn: boolean): string {
  const opt = INTERVAL_OPTIONS.find((o) => o.id === interval)
  if (!opt) return isEn ? 'for this week' : 'tuần này'
  return isEn ? opt.subtitleEn : opt.subtitleVi
}

interface QuickOverview {
  totalSales: number
  totalBookings: number
  newCustomers: number
  newMembers: number
  firstTimeVisitors: number
  introOfferExpirations: number
  newMembershipSales: { amount: number; count: number }
  renewalCancellations: { amount: number; count: number }
  recurringPayments: { amount: number; count: number }
  failedMembershipPayments: { amount: number; count: number }
  currency: string
}

interface SalesDay {
  date: string
  dateLabel: string
  dayName: string
  dayNameVi?: string
  amount: number
  bookingsCount: number
}

interface UpcomingClassItem {
  id: string
  classScheduleId?: string
  className: string
  teacherId?: string | null
  teacherName: string
  startsAt: string
  endsAt: string
  roomName?: string
  locationId?: string | null
  locationName?: string
  enrolledCount: number
  maxCapacity?: number
  capacity?: number
  spotsLeft?: number
  status?: string
}

interface UpcomingAppointmentItem {
  id: string
  serviceName: string
  studentId?: string | null
  studentName: string
  teacherId?: string | null
  teacherName: string
  startAt: string
  status: string
}

interface ActivityItem {
  id: string
  actorName?: string
  actorHref?: string | null
  actionText?: string
  actionTextVi?: string
  targetName?: string | null
  targetHref?: string | null
  title: string
  titleEn?: string
  description?: string
  descriptionEn?: string
  timestamp: string
  status?: string
  entity?: string
  action?: string
}

interface StaffTaskItem {
  id: string
  title: string
  description?: string | null
  status: string
  dueDate?: string | null
  createdAt?: string | null
  assigneeName?: string | null
  assigneeId?: string | null
  classId?: string | null
  className?: string | null
  studentId?: string | null
  customerName?: string | null
  sendReminder?: boolean | null
}

// ── Relative Time Helper ────────────────────────────────────────────────────

function formatRelativeTime(dateStr: string, isEn: boolean): string {
  const now = Date.now()
  const date = new Date(dateStr).getTime()
  const diffMs = date - now
  const absDiff = Math.abs(diffMs)
  const mins = Math.round(absDiff / 60000)
  const hours = Math.round(absDiff / 3600000)
  const days = Math.round(absDiff / 86400000)

  if (diffMs > 0) {
    // future
    if (mins < 60) return isEn ? `in ${mins}m` : `trong ${mins} phút`
    if (hours < 24) return isEn ? `in ${hours}h` : `trong ${hours} giờ`
    return isEn ? `in ${days} day${days !== 1 ? 's' : ''}` : `trong ${days} ngày`
  } else {
    // past
    if (mins < 1) return isEn ? 'just now' : 'vừa xong'
    if (mins < 60) return isEn ? `${mins}m ago` : `${mins} phút trước`
    if (hours < 24) return isEn ? `${hours}h ago` : `${hours} giờ trước`
    return isEn ? `${days}d ago` : `${days} ngày trước`
  }
}

// ── Activity Icon helper ─────────────────────────────────────────────────────

function ActivityIcon({ action }: { action?: string | undefined }) {
  const base = 'w-8 h-8 rounded-full flex items-center justify-center shrink-0'
  if (action === 'appointment_booked' || action === 'checked_in') {
    return (
      <span className={`${base} bg-[var(--brand-surface)]`}>
        <CalendarBlank size={14} className="text-[var(--brand-primary)]" />
      </span>
    )
  }
  if (action === 'paid' || action === 'enrolled' || action === 'ticket_purchased') {
    return (
      <span className={`${base} bg-[var(--state-success-bg)]`}>
        <Check size={14} className="text-[var(--state-success-text)]" />
      </span>
    )
  }
  return (
    <span className={`${base} bg-[var(--bg-surface-muted)]`}>
      <Bell size={14} className="text-[var(--text-muted)]" />
    </span>
  )
}

function renderAppointmentStatusBadge(statusRaw: string, isEn: boolean) {
  const status = (statusRaw || '').toUpperCase()

  if (status === 'PAID') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF5] text-[#059669]">
        {isEn ? 'Paid' : 'Đã TT'}
      </span>
    )
  }
  if (status === 'CONFIRMED' || status === 'CONFIRMED_REQUESTED' || status === 'CONFIRMED + REQUESTED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF5] text-[#059669]">
        {isEn ? 'Confirmed' : 'Đã xác nhận'}
      </span>
    )
  }
  if (status === 'REQUESTED' || status === 'PENDING') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFFBEB] text-[#D97706]">
        {isEn ? 'Requested' : 'Đang chờ'}
      </span>
    )
  }
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF5] text-[#059669]">
        {isEn ? 'Completed' : 'Hoàn thành'}
      </span>
    )
  }
  if (status === 'CANCELLED' || status === 'CANCELED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FEF2F2] text-[#DC2626]">
        {isEn ? 'Cancelled' : 'Đã hủy'}
      </span>
    )
  }

  const formatted = status ? status.charAt(0) + status.slice(1).toLowerCase() : ''
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
      {formatted}
    </span>
  )
}


interface DashboardApiResponse {
  canViewFinancials?: boolean
  userRole?: string
  quickOverview?: QuickOverview | null
  overviewInterval?: string
  salesInterval?: string
  sales7Days?: {
    totalAmount: number
    percentageChange: number
    currency: string
    days: SalesDay[]
  } | null
  upcomingClasses: UpcomingClassItem[]
  upcomingAppointments: UpcomingAppointmentItem[]
  recentActivity: ActivityItem[]
  tasks: StaffTaskItem[]
  organizationName?: string
}

// ── Interval Popover Component ─────────────────────────────────────────────

interface IntervalPopoverProps {
  interval: DashboardInterval
  onChange: (val: DashboardInterval) => void
  isOpen: boolean
  onToggle: () => void
  onClose: () => void
  isEn: boolean
}

function IntervalPopover({
  interval,
  onChange,
  isOpen,
  onToggle,
  onClose,
  isEn,
}: IntervalPopoverProps) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="w-7 h-7 rounded-full border border-[var(--border-default)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer flex items-center justify-center bg-[var(--bg-surface)] shadow-xs"
        title={isEn ? 'Change interval' : 'Chọn khoảng thời gian'}
      >
        <List size={14} weight="bold" />
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div className="absolute right-0 top-full mt-2 w-44 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100 font-inter">
            <div className="px-3 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              {isEn ? 'Interval' : 'Khoảng thời gian'}
            </div>
            {INTERVAL_OPTIONS.map((opt) => {
              const isSelected = opt.id === interval
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChange(opt.id)
                    onClose()
                  }}
                  className={`w-full px-3 py-1.5 text-xs text-left flex items-center justify-between transition-colors cursor-pointer border-none bg-transparent ${
                    isSelected
                      ? 'font-bold text-[var(--brand-primary)] bg-[var(--brand-surface)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <span>{isEn ? opt.labelEn : opt.labelVi}</span>
                  {isSelected && <Check size={13} weight="bold" className="text-[var(--brand-primary)]" />}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ── Main Dashboard Component ───────────────────────────────────────────────

export function DashboardOverviewClient() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  // Intervals: Quick Overview & Total Sales can be controlled independently
  const [overviewInterval, setOverviewInterval] = useState<DashboardInterval>('this_week')
  const [salesInterval, setSalesInterval] = useState<DashboardInterval>('last_7_days')

  // Interval menu popovers
  const [showOverviewIntervalMenu, setShowOverviewIntervalMenu] = useState(false)
  const [showSalesIntervalMenu, setShowSalesIntervalMenu] = useState(false)

  // Chart view mode for Total Sales
  const [chartViewMode, setChartViewMode] = useState<'chart' | 'bar' | 'table'>('chart')
  const [hoveredPoint, setHoveredPoint] = useState<SalesDay | null>(null)

  // Add Task Modal State
  const [showAddTaskModal, setShowAddTaskModal] = useState(false)
  const [showCreateClassModal, setShowCreateClassModal] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskDesc, setNewTaskDesc] = useState('')
  const [newTaskDueDate, setNewTaskDueDate] = useState('')
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState('')
  const [newTaskClassId, setNewTaskClassId] = useState('')
  const [newTaskStudentId, setNewTaskStudentId] = useState('')
  const [newTaskSendReminder, setNewTaskSendReminder] = useState(false)
  const [taskLoading, setTaskLoading] = useState(false)
  const [taskError, setTaskError] = useState<string | null>(null)

  const openAddTaskModal = () => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    d.setHours(17, 38, 0, 0)
    setNewTaskDueDate(d.toISOString().slice(0, 16))
    setNewTaskSendReminder(true)
    setTaskError(null)
    setShowAddTaskModal(true)
  }

  const closeAddTaskModal = () => {
    setShowAddTaskModal(false)
    setTaskError(null)
    setNewTaskTitle('')
    setNewTaskDesc('')
    setNewTaskDueDate('')
    setNewTaskAssigneeId('')
    setNewTaskSendReminder(false)
    setNewTaskClassId('')
    setNewTaskStudentId('')
  }

  // Fetch complete Dashboard data dynamically from single route
  const { data: dashboardData } = useQuery<DashboardApiResponse>({
    queryKey: ['admin-dashboard-data', overviewInterval, salesInterval],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard?overviewInterval=${overviewInterval}&salesInterval=${salesInterval}`)
      if (!res.ok) {
        throw new Error('Failed to fetch dashboard data')
      }
      return res.json()
    },
    staleTime: 1000 * 30, // 30 seconds
    refetchOnWindowFocus: true,
  })

  // Fetch Form Metadata for Add Task dialog
  const { data: taskFormData } = useQuery<{
    staffMembers: { id: string; fullName: string; email: string | null }[]
    classes: { id: string; name: string }[]
    students: { id: string; fullName: string; email?: string | null; phone?: string | null }[]
  }>({
    queryKey: ['dashboard-task-form-data'],
    queryFn: async () => {
      const res = await fetch('/api/tasks')
      if (!res.ok) return { staffMembers: [], classes: [], students: [] }
      const data = await res.json()
      return {
        staffMembers: data.staffMembers || [],
        classes: data.classes || [],
        students: data.students || [],
      }
    },
    staleTime: 1000 * 60 * 5,
  })

  const taskFormStaff = taskFormData?.staffMembers || []
  const taskFormClasses = taskFormData?.classes || []
  const taskFormStudents = taskFormData?.students || []

  // Selected task for Task Detail Modal
  const [selectedTask, setSelectedTask] = useState<StaffTaskItem | null>(null)
  const [localTasks, setLocalTasks] = useState<StaffTaskItem[] | null>(null)

  useEffect(() => {
    if (dashboardData?.tasks && localTasks === null) {
      setLocalTasks(dashboardData.tasks)
    }
  }, [dashboardData?.tasks, localTasks])

  const displayTasks = localTasks !== null ? localTasks : (dashboardData?.tasks || [])

  // Toggle Task mutation with Optimistic Update (retains task in list with strikethrough & completed badge until page refresh)
  const toggleTaskMutation = useMutation({
    mutationFn: async ({ taskId, currentStatus }: { taskId: string; currentStatus: string }) => {
      const nextStatus = currentStatus === 'DONE' ? 'TODO' : 'DONE'
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) throw new Error('Failed to update task')
      return res.json()
    },
    onMutate: async ({ taskId, currentStatus }) => {
      const nextStatus = currentStatus === 'DONE' ? 'TODO' : 'DONE'
      setLocalTasks((prev) =>
        prev ? prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)) : null
      )
      if (selectedTask && selectedTask.id === taskId) {
        setSelectedTask((prev) => (prev ? { ...prev, status: nextStatus } : null))
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  // Explicit Task Status mutation (supports TODO, IN_PROGRESS, DONE)
  const updateTaskStatusMutation = useMutation({
    mutationFn: async ({ taskId, status }: { taskId: string; status: string }) => {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      if (!res.ok) throw new Error('Failed to update task status')
      return res.json()
    },
    onMutate: async ({ taskId, status }) => {
      setLocalTasks((prev) =>
        prev ? prev.map((t) => (t.id === taskId ? { ...t, status } : t)) : null
      )
      if (selectedTask && selectedTask.id === taskId) {
        setSelectedTask((prev) => (prev ? { ...prev, status } : null))
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] })
    },
  })

  // Create Task handler
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTaskTitle.trim()) return
    setTaskLoading(true)
    setTaskError(null)
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          description: newTaskDesc.trim() || undefined,
          dueDate: newTaskDueDate || undefined,
          assigneeId: newTaskAssigneeId || undefined,
          classId: newTaskClassId || undefined,
          studentId: newTaskStudentId || undefined,
          sendReminder: newTaskSendReminder,
        }),
      })
      if (res.ok) {
        const createdData = await res.json().catch(() => null)
        const createdTaskObj = createdData?.task
        const newTaskItem: StaffTaskItem = {
          id: createdTaskObj?.id || `task_${Date.now()}`,
          title: newTaskTitle.trim(),
          description: newTaskDesc.trim() || null,
          status: 'TODO',
          dueDate: newTaskDueDate ? new Date(newTaskDueDate).toISOString() : null,
          createdAt: new Date().toISOString(),
          assigneeId: newTaskAssigneeId || null,
          assigneeName: taskFormStaff.find((s) => s.id === newTaskAssigneeId)?.fullName || null,
          classId: newTaskClassId || null,
          className: taskFormClasses.find((c) => c.id === newTaskClassId)?.name || null,
          studentId: newTaskStudentId || null,
          customerName: taskFormStudents.find((s) => s.id === newTaskStudentId)?.fullName || null,
          sendReminder: newTaskSendReminder,
        }
        setLocalTasks((prev) => (prev ? [newTaskItem, ...prev] : [newTaskItem]))
        closeAddTaskModal()
        queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
      } else {
        const errData = await res.json().catch(() => null)
        setTaskError(errData?.error || (isEn ? 'Failed to create task' : 'Không thể tạo công việc'))
      }
    } catch (err: unknown) {
      setTaskError(err instanceof Error ? err.message : (isEn ? 'Failed to create task' : 'Không thể tạo công việc'))
    } finally {
      setTaskLoading(false)
    }
  }

  const handleTaskUpdatedInModal = (updated: StaffTaskItem) => {
    setLocalTasks((prev) =>
      prev ? prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)) : null
    )
    setSelectedTask(updated)
    queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
  }

  const handleTaskDeletedInModal = (deletedId: string) => {
    setLocalTasks((prev) => (prev ? prev.filter((t) => t.id !== deletedId) : null))
    setSelectedTask(null)
    queryClient.invalidateQueries({ queryKey: ['studio-tasks'] })
  }

  // Safe accessors with zero fallback
  const currency = dashboardData?.quickOverview?.currency || 'VND'
  const canViewFinancials = dashboardData?.canViewFinancials !== false && Boolean(dashboardData?.quickOverview)
  const quickOverview = dashboardData?.quickOverview || {
    totalSales: 0,
    totalBookings: 0,
    newCustomers: 0,
    newMembers: 0,
    firstTimeVisitors: 0,
    introOfferExpirations: 0,
    newMembershipSales: { amount: 0, count: 0 },
    renewalCancellations: { amount: 0, count: 0 },
    recurringPayments: { amount: 0, count: 0 },
    failedMembershipPayments: { amount: 0, count: 0 },
    currency: 'VND',
  }

  const sales7Days = dashboardData?.sales7Days || {
    totalAmount: 0,
    percentageChange: 0,
    currency: 'VND',
    days: [],
  }

  const upcomingClasses = dashboardData?.upcomingClasses || []
  const upcomingAppointments = dashboardData?.upcomingAppointments || []
  const recentActivities = dashboardData?.recentActivity || []

  // Compute SVG coordinates for the Sales Trend Line Chart
  const days = sales7Days.days || []
  const maxSales = Math.max(...days.map((d) => d.amount), 4)
  const chartHeight = 180
  const chartWidth = 540
  const paddingX = 40
  const paddingY = 20

  const points = days.map((day, idx) => {
    const x = paddingX + (idx / Math.max(days.length - 1, 1)) * (chartWidth - paddingX * 2)
    const y = chartHeight - paddingY - (day.amount / maxSales) * (chartHeight - paddingY * 2)
    return { x, y, day }
  })

  const linePath = points.length > 0
    ? points.reduce((acc, curr, idx) => (idx === 0 ? `M ${curr.x} ${curr.y}` : `${acc} L ${curr.x} ${curr.y}`), '')
    : ''

  const areaPath = points.length > 0
    ? `${linePath} L ${points[points.length - 1]!.x} ${chartHeight - paddingY} L ${points[0]!.x} ${chartHeight - paddingY} Z`
    : ''

  const todoListCard = (
    <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
        <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
          {isEn ? 'To-do list' : 'Việc cần làm'}
        </h2>
        <div className="flex items-center gap-2">
          <Link
            href="/tasks"
            className="text-xs font-semibold hover:underline no-underline !text-[var(--brand-primary)] hover:!text-[var(--brand-primary)]"
          >
            {isEn ? 'Show all' : 'Xem tất cả'}
          </Link>
          <button
            type="button"
            onClick={() => openAddTaskModal()}
            className="w-6 h-6 rounded-lg !bg-[var(--brand-surface)] !text-[var(--brand-primary)] hover:!bg-[var(--brand-primary)] hover:!text-white active:scale-95 flex items-center justify-center transition-all cursor-pointer border-none shadow-xs group"
            title={isEn ? 'Add task' : 'Thêm công việc'}
          >
            <Plus size={14} weight="bold" />
          </button>
        </div>
      </div>

      {displayTasks.length === 0 ? (
        <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
          {isEn ? "You don't have any pending tasks." : 'Bạn không có công việc nào đang chờ.'}
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {displayTasks.slice(0, 5).map((task) => {
            const isDone = task.status === 'DONE'
            return (
              <div
                key={task.id}
                id={`task-item-${task.id}`}
                onClick={() => setSelectedTask(task)}
                className={`px-5 py-3.5 flex items-start gap-3 transition-colors cursor-pointer hover:bg-[var(--bg-surface-muted)]/50 ${
                  isDone ? 'opacity-70 bg-[var(--bg-surface-muted)]/30' : ''
                }`}
              >
                {/* Checkbox on the LEFT (matches /tasks style) */}
                <button
                  id={`checkbox-task-${task.id}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleTaskMutation.mutate({ taskId: task.id, currentStatus: task.status })
                  }}
                  className="mt-0.5 text-[var(--brand-primary)] shrink-0 cursor-pointer transition-transform hover:scale-110 border-none bg-transparent p-0"
                  title={
                    isDone
                      ? isEn
                        ? 'Mark as incomplete'
                        : 'Đánh dấu chưa làm'
                      : isEn
                      ? 'Mark as done'
                      : 'Đánh dấu hoàn thành'
                  }
                >
                  {isDone ? (
                    <CheckSquare size={20} weight="fill" className="text-[var(--state-success-text)]" />
                  ) : task.status === 'IN_PROGRESS' ? (
                    <Square size={20} className="text-amber-500 hover:text-amber-600" />
                  ) : (
                    <Square size={20} className="text-[var(--border-strong)] hover:text-[var(--brand-primary)]" />
                  )}
                </button>

                {/* Content info */}
                <div className="flex-1 min-w-0">
                  {/* Top row: created date + due badge + status badge */}
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {task.createdAt
                        ? new Date(task.createdAt).toLocaleString(isEn ? 'en-US' : 'vi-VN', {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isDone && (
                        <span id={`task-completed-badge-${task.id}`} className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
                          {isEn ? 'Completed' : 'Đã hoàn thành'}
                        </span>
                      )}
                      {task.status === 'IN_PROGRESS' && (
                        <span id={`task-in-progress-badge-${task.id}`} className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          {isEn ? 'In Progress' : 'Đang thực hiện'}
                        </span>
                      )}
                      {task.dueDate && (
                        <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <Clock size={11} />
                          {formatRelativeTime(task.dueDate, isEn)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Title */}
                  <h4
                    className={`text-xs font-bold font-manrope ${
                      isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {task.title}
                  </h4>

                  {/* Description */}
                  {task.description && (
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 line-clamp-2">
                      {task.description}
                    </p>
                  )}

                  {/* Bottom row: Assignee ("for Anh Tuan") */}
                  {task.assigneeName && (
                    <div className="mt-2 pt-0.5 text-[11px] text-[var(--text-muted)]">
                      {isEn ? 'for' : 'cho'}{' '}
                      <span className="font-medium text-[var(--text-secondary)]">
                        {task.assigneeName}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )

  if (!mounted) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-16 animate-pulse font-inter">
        <div className="h-8 bg-[var(--bg-surface-muted)] rounded-xl w-40" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            <div className="h-72 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)]" />
            <div className="h-60 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)]" />
          </div>
          <div className="lg:col-span-6 space-y-6">
            <div className="h-96 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)]" />
            <div className="h-64 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)]" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 font-inter max-w-7xl mx-auto pb-16">
      {/* ── 1. TOP HEADER (CLEAN, NO REFRESH/ACTIONS BUTTONS) ── */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight font-manrope">
          Dashboard
        </h1>
      </div>

      {/* ── 2. MAIN 2-COLUMN ASYMMETRIC GRID ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ── LEFT COLUMN (lg:col-span-6) ── */}
        <div className="lg:col-span-6 space-y-6">
          {/* Card 1: Quick Overview with Interval Popover (Admin/Financial roles only) */}
          {canViewFinancials && (
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-baseline gap-1.5">
                <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                  {isEn ? 'Quick overview' : 'Tổng quan nhanh'}
                </h2>
                <span className="text-xs text-[var(--text-secondary)] font-normal">
                  {getIntervalSubtitle(overviewInterval, isEn)}
                </span>
              </div>
              <IntervalPopover
                interval={overviewInterval}
                onChange={setOverviewInterval}
                isOpen={showOverviewIntervalMenu}
                onToggle={() => setShowOverviewIntervalMenu(!showOverviewIntervalMenu)}
                onClose={() => setShowOverviewIntervalMenu(false)}
                isEn={isEn}
              />
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-left">
              {/* Row 1 */}
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Total sales' : 'Tổng doanh thu'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {formatMoney(quickOverview.totalSales, currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Total bookings' : 'Tổng lượt đặt chỗ'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {quickOverview.totalBookings}
                </p>
              </div>

              {/* Row 2 */}
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'New customers' : 'Khách hàng mới'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {quickOverview.newCustomers}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'New members' : 'Hội viên mới'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {quickOverview.newMembers}
                </p>
              </div>

              {/* Row 3 */}
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'First-time visitors' : 'Khách đến lần đầu'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {quickOverview.firstTimeVisitors}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Intro offer expirations' : 'Gói trải nghiệm hết hạn'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {quickOverview.introOfferExpirations}
                </p>
              </div>

              {/* Row 4 */}
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'New membership sales' : 'Doanh số gói hội viên mới'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {formatMoney(quickOverview.newMembershipSales.amount, currency)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {quickOverview.newMembershipSales.count} {isEn ? 'memberships' : 'gói'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Renewal cancellations' : 'Hủy gia hạn tự động'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {formatMoney(quickOverview.renewalCancellations.amount, currency)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {quickOverview.renewalCancellations.count} {isEn ? 'memberships' : 'gói'}
                </p>
              </div>

              {/* Row 5 */}
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Recurring payments' : 'Thanh toán định kỳ'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {formatMoney(quickOverview.recurringPayments.amount, currency)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {quickOverview.recurringPayments.count} {isEn ? 'payments' : 'giao dịch'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] font-medium">
                  {isEn ? 'Failed membership payments' : 'Thanh toán hội viên lỗi'}
                </p>
                <p className="text-sm font-bold text-[var(--brand-primary)] font-manrope mt-0.5">
                  {formatMoney(quickOverview.failedMembershipPayments.amount, currency)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {quickOverview.failedMembershipPayments.count} {isEn ? 'payments' : 'giao dịch'}
                </p>
              </div>
            </div>
          </div>
        )}

          {/* Card 2: To-do list (Rendered in left column if financial roles) */}
          {canViewFinancials && todoListCard}

          {/* Card 3: Upcoming classes */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Upcoming classes' : 'Lớp học sắp tới'}
              </h2>
              <div className="flex items-center gap-2">
                <Link href="/classes" className="text-xs font-semibold !text-[var(--brand-primary)] hover:underline no-underline">
                  {isEn ? 'Show all' : 'Xem tất cả'}
                </Link>
                <button
                  type="button"
                  onClick={() => setShowCreateClassModal(true)}
                  className="w-6 h-6 rounded-lg !bg-[var(--brand-surface)] !text-[var(--brand-primary)] hover:!bg-[var(--brand-primary)] hover:!text-white active:scale-95 flex items-center justify-center transition-all cursor-pointer border-none shadow-xs group"
                  title={isEn ? 'Add class' : 'Thêm lớp học'}
                >
                  <Plus size={14} weight="bold" />
                </button>
              </div>
            </div>

            {upcomingClasses.length === 0 ? (
              <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
                {isEn ? 'You have no upcoming class yet.' : 'Chưa có lớp học nào sắp tới.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {upcomingClasses.slice(0, 5).map((cls) => (
                  <div key={cls.id} className="px-5 py-3.5">
                    {/* Top row: datetime + relative time */}
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {new Date(cls.startsAt).toLocaleString(isEn ? 'en-US' : 'vi-VN', {
                          weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
                          hour: '2-digit', minute: '2-digit',
                        })}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <Clock size={11} />
                        {formatRelativeTime(cls.startsAt, isEn)}
                      </span>
                    </div>

                    {/* Class name (link) + teacher (link) + location (link) */}
                    <div className="text-xs text-[var(--text-secondary)]">
                      <Link
                        href={`/classes/${cls.classScheduleId || cls.id}`}
                        className="font-semibold !text-[var(--brand-primary)] hover:underline no-underline"
                      >
                        {cls.className}
                      </Link>
                      {' '}
                      {isEn ? 'with' : 'cùng'}{' '}
                      <Link
                        href={cls.teacherId ? `/teachers/${cls.teacherId}` : '/team'}
                        className="font-medium text-[var(--text-secondary)] hover:!text-[var(--brand-primary)] hover:underline no-underline"
                      >
                        {cls.teacherName}
                      </Link>
                      {cls.locationName && (
                        <>
                          {' '}{isEn ? 'at' : 'tại'}{' '}
                          <Link
                            href="/settings?tab=locations"
                            className="font-medium text-[var(--text-secondary)] hover:!text-[var(--brand-primary)] hover:underline no-underline"
                          >
                            {cls.locationName}
                          </Link>
                        </>
                      )}
                    </div>

                    {/* Signups badge */}
                    <div className="mt-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        <User size={11} />
                        {cls.enrolledCount} {isEn ? 'signups' : 'đăng ký'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 4: Upcoming appointments */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Upcoming appointments' : 'Lịch hẹn 1-1 sắp tới'}
              </h2>
              <Link href="/appointments" className="text-xs font-semibold !text-[var(--brand-primary)] hover:underline no-underline">
                {isEn ? 'Show all' : 'Xem tất cả'}
              </Link>
            </div>

            {upcomingAppointments.length === 0 ? (
              <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
                {isEn ? 'You have no upcoming appointments yet.' : 'Chưa có lịch hẹn 1-1 nào.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {upcomingAppointments.slice(0, 4).map((apt) => (
                  <div key={apt.id} className="px-5 py-3.5">
                    {/* Top row: datetime + relative time */}
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {new Date(apt.startAt).toLocaleString(isEn ? 'en-US' : 'vi-VN', {
                          weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
                          hour: '2-digit', minute: '2-digit',
                        })}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <Clock size={11} />
                        {formatRelativeTime(apt.startAt, isEn)}
                      </span>
                    </div>

                    {/* Student (link) - Service (link) with Teacher (link) */}
                    <div className="text-xs text-[var(--text-secondary)]">
                      {apt.studentName && (
                        <>
                          <Link
                            href={apt.studentId ? `/customers/${apt.studentId}` : '/customers'}
                            className="font-medium text-[var(--text-secondary)] hover:!text-[var(--brand-primary)] hover:underline no-underline"
                          >
                            {apt.studentName}
                          </Link>
                          {' - '}
                        </>
                      )}
                      <Link
                        href="/appointments"
                        className="font-semibold !text-[var(--brand-primary)] hover:underline no-underline"
                      >
                        {apt.serviceName}
                      </Link>
                      {' '}{isEn ? 'with' : 'cùng'}{' '}
                      <Link
                        href={apt.teacherId ? `/teachers/${apt.teacherId}` : '/team'}
                        className="font-medium text-[var(--text-secondary)] hover:!text-[var(--brand-primary)] hover:underline no-underline"
                      >
                        {apt.teacherName}
                      </Link>
                    </div>

                    {/* Bottom badges: attendees + status */}
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        <User size={11} />
                        1 {isEn ? 'attendee' : 'người'}
                      </span>
                      {renderAppointmentStatusBadge(apt.status, isEn)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>


        {/* ── RIGHT COLUMN (lg:col-span-6) — TOTAL SALES & RECENT ACTIVITY ── */}
        <div className="lg:col-span-6 space-y-6">
          {/* Card 1: Total Sales with Interval Selector & Charts (Admin/Financial roles only) */}
          {canViewFinancials && (
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
            {/* Header with Tools */}
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-baseline gap-1.5">
                <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                  {isEn ? 'Total sales' : 'Tổng doanh thu'}
                </h2>
                <span className="text-xs text-[var(--text-secondary)] font-normal">
                  {getIntervalSubtitle(salesInterval, isEn)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setChartViewMode('table')}
                  style={{
                    color: chartViewMode === 'table' ? 'var(--brand-primary)' : 'var(--text-muted)',
                  }}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer border-none ${
                    chartViewMode === 'table'
                      ? 'bg-[var(--brand-surface)] text-[var(--brand-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                  title={isEn ? 'Table view' : 'Xem dạng bảng'}
                >
                  <Table size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setChartViewMode('bar')}
                  style={{
                    color: chartViewMode === 'bar' ? 'var(--brand-primary)' : 'var(--text-muted)',
                  }}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer border-none ${
                    chartViewMode === 'bar'
                      ? 'bg-[var(--brand-surface)] text-[var(--brand-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                  title={isEn ? 'Bar chart view' : 'Xem biểu đồ cột'}
                >
                  <ChartBar size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setChartViewMode('chart')}
                  style={{
                    color: chartViewMode === 'chart' ? 'var(--brand-primary)' : 'var(--text-muted)',
                  }}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer border-none ${
                    chartViewMode === 'chart'
                      ? 'bg-[var(--brand-surface)] text-[var(--brand-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                  title={isEn ? 'Line chart view' : 'Xem biểu đồ đường'}
                >
                  <ChartLine size={15} />
                </button>

                {/* Hamburger menu for Total sales interval selector */}
                <IntervalPopover
                  interval={salesInterval}
                  onChange={setSalesInterval}
                  isOpen={showSalesIntervalMenu}
                  onToggle={() => setShowSalesIntervalMenu(!showSalesIntervalMenu)}
                  onClose={() => setShowSalesIntervalMenu(false)}
                  isEn={isEn}
                />
              </div>
            </div>

            {/* Big Metric + Growth Badge */}
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] font-manrope">
                {formatMoney(sales7Days.totalAmount, currency)}
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center gap-1">
                <span className={`w-1.5 h-1.5 rounded-full ${sales7Days.percentageChange >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                {sales7Days.percentageChange >= 0 ? '+' : ''}{sales7Days.percentageChange}%
              </span>
            </div>

            {/* View Mode 1: Interactive SVG Line Chart */}
            {chartViewMode === 'chart' && (
              <div className="space-y-2 pt-2">
                <div className="relative w-full h-[220px]">
                  <svg
                    viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                    className="w-full h-full overflow-visible"
                  >
                    <defs>
                      <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--brand-primary)" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="var(--brand-primary)" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Grid lines */}
                    {[0.25, 0.5, 0.75, 1.0].map((frac, idx) => {
                      const y = chartHeight - paddingY - frac * (chartHeight - paddingY * 2)
                      const tickValue = Math.round(maxSales * frac)
                      return (
                        <g key={idx}>
                          <line
                            x1={paddingX}
                            y1={y}
                            x2={chartWidth - paddingX}
                            y2={y}
                            stroke="var(--border-subtle)"
                            strokeDasharray="3 3"
                            strokeWidth="1"
                          />
                          <text
                            x={paddingX - 8}
                            y={y + 3}
                            textAnchor="end"
                            fill="var(--text-muted)"
                            fontSize="9"
                            fontFamily="var(--font-inter)"
                          >
                            {tickValue >= 1000000 ? `${(tickValue / 1000000).toFixed(0)}M` : tickValue >= 1000 ? `${(tickValue / 1000).toFixed(0)}k` : tickValue}
                          </text>
                        </g>
                      )
                    })}

                    {/* Area fill under curve */}
                    {areaPath && (
                      <path d={areaPath} fill="url(#salesGrad)" />
                    )}

                    {/* Main Line path */}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="var(--brand-primary)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Data Points */}
                    {points.map((pt, idx) => (
                      <g key={idx} className="cursor-pointer">
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={hoveredPoint?.date === pt.day.date ? '5' : '3.5'}
                          fill="var(--bg-surface)"
                          stroke="var(--brand-primary)"
                          strokeWidth="2.5"
                          onMouseEnter={() => setHoveredPoint(pt.day)}
                          onMouseLeave={() => setHoveredPoint(null)}
                        />
                      </g>
                    ))}

                    {/* X Axis Base Line */}
                    <line
                      x1={paddingX}
                      y1={chartHeight - paddingY}
                      x2={chartWidth - paddingX}
                      y2={chartHeight - paddingY}
                      stroke="var(--border-default)"
                      strokeWidth="1"
                    />

                    {/* X Axis Labels */}
                    {points.map((pt, idx) => {
                      const displayDayName = isEn ? (pt.day.dayName || 'Day') : (pt.day.dayNameVi || pt.day.dayName || 'Ngày')
                      return (
                        <text
                          key={idx}
                          x={pt.x}
                          y={chartHeight - 4}
                          textAnchor="middle"
                          fill={hoveredPoint?.date === pt.day.date ? 'var(--brand-primary)' : 'var(--text-muted)'}
                          fontSize="9"
                          fontWeight={hoveredPoint?.date === pt.day.date ? '700' : '500'}
                          fontFamily="var(--font-inter)"
                        >
                          {days.length <= 7 ? displayDayName : pt.day.date.slice(8)}
                        </text>
                      )
                    })}
                  </svg>

                  {/* Tooltip on Hover */}
                  {hoveredPoint && (
                    <div className="absolute top-2 right-2 bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-[var(--shadow-dropdown)] px-3 py-1.5 rounded-xl text-xs space-y-0.5 animate-in fade-in z-20">
                      <p className="font-bold text-[var(--text-primary)] font-manrope">
                        {formatMoney(hoveredPoint.amount, currency)}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {hoveredPoint.dateLabel} ({isEn ? hoveredPoint.dayName : (hoveredPoint.dayNameVi || hoveredPoint.dayName)}) · {hoveredPoint.bookingsCount} {isEn ? 'bookings' : 'đơn'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* View Mode 2: Bar Chart (English Day Names in EN, Vietnamese in VI) */}
            {chartViewMode === 'bar' && (
              <div className="space-y-2 pt-2">
                <div className="flex items-end gap-1.5 sm:gap-2 h-[200px] pt-4 px-2">
                  {days.map((d, i) => {
                    const pct = maxSales > 0 ? Math.max((d.amount / maxSales) * 100, 4) : 4
                    const isToday = i === days.length - 1
                    const displayDayName = isEn ? (d.dayName || 'Day') : (d.dayNameVi || d.dayName || 'Ngày')

                    return (
                      <div key={d.date} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                        <div
                          title={`${d.dateLabel} (${displayDayName}): ${formatMoney(d.amount, currency)}`}
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-lg transition-all ${
                            isToday
                              ? 'bg-[var(--brand-primary)]'
                              : 'bg-[var(--brand-surface)] group-hover:bg-[var(--brand-primary)]/80'
                          }`}
                        />
                        <span className={`text-[10px] font-inter ${isToday ? 'font-bold text-[var(--brand-primary)]' : 'text-[var(--text-muted)]'}`}>
                          {days.length <= 7 ? displayDayName : d.date.slice(8)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* View Mode 3: Table View */}
            {chartViewMode === 'table' && (
              <div className="rounded-xl border border-[var(--border-default)] overflow-hidden">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[var(--bg-surface-muted)] border-b border-[var(--border-default)] text-[11px] font-semibold text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2">{isEn ? 'Date' : 'Ngày'}</th>
                      <th className="px-3.5 py-2">{isEn ? 'Bookings' : 'Số đơn'}</th>
                      <th className="px-3.5 py-2 text-right">{isEn ? 'Revenue' : 'Doanh thu'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                    {days.map((d) => {
                      const displayDayName = isEn ? (d.dayName || 'Day') : (d.dayNameVi || d.dayName || 'Ngày')
                      return (
                        <tr key={d.date} className="hover:bg-[var(--bg-surface-muted)]/50 transition-colors">
                          <td className="px-3.5 py-2.5 font-medium text-[var(--text-primary)]">
                            {d.dateLabel} ({displayDayName})
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">{d.bookingsCount}</td>
                          <td className="px-3.5 py-2.5 text-right font-bold font-manrope text-[var(--brand-primary)]">
                            {formatMoney(d.amount, currency)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

          {/* For non-financial roles (Instructor, Front Desk), To-do list is shown here above Recent activity */}
          {!canViewFinancials && todoListCard}

          {/* Card 2: Recent activity (Moved to Right Column) */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
            {/* Header */}
            <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Recent activity' : 'Hoạt động gần đây'}
              </h2>
            </div>

            {recentActivities.length === 0 ? (
              <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
                {isEn ? 'You have no recent activity yet.' : 'Chưa có hoạt động nào gần đây.'}
              </div>
            ) : (
              <div className="px-5 py-3">
                {recentActivities.slice(0, 8).map((act, idx) => {
                  const isLast = idx === Math.min(recentActivities.length, 8) - 1

                  // Actor name & fallback href
                  let actorName = act.actorName || ''
                  let actorHref = act.actorHref || null
                  let actionText = (isEn ? act.actionText : (act.actionTextVi || act.actionText)) || ''
                  let targetName = act.targetName || ''
                  let targetHref = act.targetHref || null

                  // If old format (plain string in title/titleEn):
                  if (!actorName && act.title) {
                    const fullText = (isEn && act.titleEn ? act.titleEn : act.title) || ''
                    const parts = fullText.split(/(enrolled in class|booked|paid|completed|checked in|created|đã đăng ký|đã đặt|đã thanh toán|hoàn thành|điểm danh)/i)
                    actorName = parts[0]?.trim() || ''
                    actionText = parts[1]?.trim() || ''
                    targetName = (isEn && act.descriptionEn ? act.descriptionEn : act.description) || parts.slice(2).join(' ').trim()
                  }

                  if (!actorHref) {
                    if (act.action === 'checked_in') actorHref = '/team'
                    else if (act.action === 'task_completed') actorHref = '/team'
                    else actorHref = '/customers'
                  }

                  if (!targetHref) {
                    if (act.action === 'appointment_booked') targetHref = '/appointments'
                    else if (act.action === 'enrolled' || act.action === 'checked_in' || act.action === 'ticket_purchased') targetHref = '/classes'
                    else if (act.action === 'paid') targetHref = '/finance'
                    else if (act.action === 'task_completed') targetHref = '/tasks'
                    else targetHref = '/dashboard'
                  }

                  return (
                    <div key={act.id} className="flex gap-3 py-3">
                      {/* Left: relative timestamp */}
                      <div className="w-20 shrink-0 text-right">
                        <span className="text-[11px] text-[var(--text-muted)] leading-tight">
                          {formatRelativeTime(act.timestamp, isEn)}
                        </span>
                      </div>

                      {/* Center: vertical line + icon */}
                      <div className="flex flex-col items-center shrink-0">
                        <ActivityIcon action={act.action} />
                        {!isLast && (
                          <div className="w-px flex-1 bg-[var(--border-subtle)] mt-1" />
                        )}
                      </div>

                      {/* Right: content with clickable Actor and Target */}
                      <div className="flex-1 pb-1 min-w-0">
                        <p className="text-xs text-[var(--text-secondary)] leading-snug">
                          {actorName && (
                            <Link
                              href={actorHref}
                              className="font-semibold !text-[var(--brand-primary)] hover:underline no-underline"
                            >
                              {actorName}
                            </Link>
                          )}
                          {actionText && <span> {actionText} </span>}
                          {targetName && (
                            <Link
                              href={targetHref}
                              className="font-semibold !text-[var(--brand-primary)] hover:underline no-underline"
                            >
                              {targetName}
                            </Link>
                          )}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── ADD TASK MODAL — Full Featured ── */}
      {showAddTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-[var(--border-subtle)]">
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isEn ? 'Add task' : 'Thêm việc cần làm'}
              </h3>
              <button
                type="button"
                onClick={closeAddTaskModal}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleCreateTask} className="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto text-sm">
              {taskError && (
                <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-xs font-semibold">
                  {taskError}
                </div>
              )}

              {/* Task title */}
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isEn ? 'Task title' : 'Tiêu đề công việc'}
                </label>
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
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
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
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
                    value={newTaskDueDate}
                    onChange={(e) => setNewTaskDueDate(e.target.value)}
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
                    value={newTaskAssigneeId}
                    onChange={(e) => setNewTaskAssigneeId(e.target.value)}
                    className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  >
                    <option value="">{isEn ? 'Select one or more staff...' : 'Chọn nhân sự...'}</option>
                    {taskFormStaff.map((staff) => (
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
                  onClick={() => setNewTaskSendReminder(!newTaskSendReminder)}
                  className={`relative w-10 h-6 rounded-full transition-colors duration-200 cursor-pointer border-none outline-none shrink-0 ${
                    newTaskSendReminder ? 'bg-[var(--brand-primary)]' : 'bg-[var(--border-default)]'
                  }`}
                  role="switch"
                  aria-checked={newTaskSendReminder}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                      newTaskSendReminder ? 'translate-x-4' : 'translate-x-0'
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
                  <select
                    value={newTaskClassId}
                    onChange={(e) => setNewTaskClassId(e.target.value)}
                    className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  >
                    <option value="">{isEn ? '-- No class --' : '-- Không gắn lớp --'}</option>
                    {taskFormClasses.map((cls) => (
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
                    value={newTaskStudentId}
                    onChange={(e) => setNewTaskStudentId(e.target.value)}
                    className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
                  >
                    <option value="">{isEn ? 'Select customer...' : 'Chọn khách hàng...'}</option>
                    {taskFormStudents.map((s) => (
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
            </form>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={closeAddTaskModal}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                onClick={() => { void handleCreateTask({ preventDefault: () => {} } as React.FormEvent) }}
                disabled={taskLoading || !newTaskTitle.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-[var(--text-inverse)] text-xs font-bold hover:bg-[var(--brand-primary-hover)] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              >
                <Check size={14} weight="bold" />
                {taskLoading
                  ? isEn ? 'Creating...' : 'Đang tạo...'
                  : isEn ? 'Create task' : 'Tạo công việc'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Class Modal with Multi-Day Recurrence */}
      <CreateClassModal
        isOpen={showCreateClassModal}
        onClose={() => setShowCreateClassModal(false)}
      />

      {/* Task Detail & Edit Modal */}
      <TaskDetailModal
        isOpen={!!selectedTask}
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onToggleStatus={(taskId, currentStatus) => {
          toggleTaskMutation.mutate({ taskId, currentStatus })
        }}
        onUpdateStatus={async (taskId, newStatus) => {
          await updateTaskStatusMutation.mutateAsync({ taskId, status: newStatus })
        }}
        onTaskUpdated={handleTaskUpdatedInModal}
        onTaskDeleted={handleTaskDeletedInModal}
        staffMembers={taskFormStaff}
        classes={taskFormClasses}
        students={taskFormStudents}
      />
    </div>
  )
}

