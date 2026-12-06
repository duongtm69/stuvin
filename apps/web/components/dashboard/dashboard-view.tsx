'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import {
  DotsThreeVertical,
  Eye,
  EyeSlash,
  ChartLine,
  ChartBar,
  Table,
  Plus,
  PushPin,
  CheckSquare,
  Square,
  VideoCamera,
  Receipt,
  Question,
  CaretRight,
  Minus,
  Trash,
  X,
  Sparkle,
} from '@phosphor-icons/react'
import { formatCurrencyAmount } from '@stuvin/organization/org-preferences'
import { useLocale } from 'next-intl'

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
  amount: number
  bookingsCount: number
}

interface UpcomingClass {
  id: string
  classScheduleId: string
  className: string
  teacherName: string
  teacherAvatar?: string | null
  startsAt: string
  endsAt: string
  roomName: string
  locationName: string
  enrolledCount: number
  maxCapacity: number
  spotsLeft: number
  status: string
}

interface UpcomingAppointment {
  id: string
  serviceName: string
  studentName: string
  studentPhone?: string | null
  teacherName: string
  startAt: string
  endAt: string
  durationMinutes: number
  priceAmount: number
  currency: string
  status: string
  notes?: string | null
}

interface ActivityItem {
  id: string
  title: string
  titleEn?: string
  description: string
  descriptionEn?: string
  timestamp: string
  entity: string
  action: string
}

interface StaffTaskItem {
  id: string
  title: string
  description?: string | null
  status: 'TODO' | 'DONE' | 'IN_PROGRESS' | 'CANCELED'
  dueDate?: string | null
  createdAt: string
}

interface OnboardingState {
  zoomConnected: boolean
  taxConfigured: boolean
  hideOnboarding: boolean
  hidePendingTasks: boolean
  showMoreAnalytics: boolean
}

export interface DashboardData {
  quickOverview: QuickOverview
  sales7Days: {
    totalAmount: number
    percentageChange: number
    currency: string
    days: SalesDay[]
  }
  upcomingClasses: UpcomingClass[]
  upcomingAppointments: UpcomingAppointment[]
  recentActivity: ActivityItem[]
  tasks: StaffTaskItem[]
  onboarding: OnboardingState
  organizationName: string
}

interface DashboardViewProps {
  initialData: DashboardData
}

export function DashboardView({ initialData }: DashboardViewProps) {
  const locale = useLocale()
  const isEn = locale === 'en'
  const [data, setData] = useState<DashboardData>(initialData)

  // Actions menu state
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false)

  // Onboarding settings
  const [hideOnboarding, setHideOnboarding] = useState(initialData.onboarding?.hideOnboarding ?? false)
  const [zoomConnected, setZoomConnected] = useState(initialData.onboarding?.zoomConnected ?? false)
  const [taxConfigured, setTaxConfigured] = useState(initialData.onboarding?.taxConfigured ?? false)
  const [hidePendingTasks, setHidePendingTasks] = useState(initialData.onboarding?.hidePendingTasks ?? false)
  const [showMoreAnalytics, setShowMoreAnalytics] = useState(initialData.onboarding?.showMoreAnalytics ?? false)

  // Chart view mode
  const [chartViewMode, setChartViewMode] = useState<'chart' | 'table'>('chart')
  const [chartType, setChartType] = useState<'line' | 'bar'>('line')
  const [isSalesPinned, setIsSalesPinned] = useState(true)
  const [hoveredPoint, setHoveredPoint] = useState<SalesDay | null>(null)

  // Task modal / quick add
  const [showAddTaskModal, setShowAddTaskModal] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskDueDate, setNewTaskDueDate] = useState('')
  const [taskLoading, setTaskLoading] = useState(false)
  const [quickOverviewCollapsed, setQuickOverviewCollapsed] = useState(false)
  const [showAllTasksModal, setShowAllTasksModal] = useState(false)

  // Refresh dashboard data
  const refreshData = async () => {
    try {
      const res = await fetch('/api/dashboard')
      if (res.ok) {
        const json = await res.json()
        setData(json)
      }
    } catch (err) {
      console.error('Failed to refresh dashboard data:', err)
    }
  }

  // Update onboarding preferences in database
  const updateOnboardingPref = async (updates: Partial<OnboardingState>) => {
    try {
      await fetch('/api/dashboard/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
    } catch (err) {
      console.error('Failed to update onboarding settings:', err)
      alert(isEn ? 'Failed to update settings. Please try again!' : 'Cập nhật cài đặt thất bại. Vui lòng thử lại!')
    }
  }

  const handleToggleZoom = () => {
    const nextVal = !zoomConnected
    setZoomConnected(nextVal)
    updateOnboardingPref({ zoomConnected: nextVal })
  }

  const handleToggleTax = () => {
    const nextVal = !taxConfigured
    setTaxConfigured(nextVal)
    updateOnboardingPref({ taxConfigured: nextVal })
  }

  const handleToggleHideOnboarding = () => {
    const nextVal = !hideOnboarding
    setHideOnboarding(nextVal)
    updateOnboardingPref({ hideOnboarding: nextVal })
  }

  const handleToggleHidePendingTasks = () => {
    const nextVal = !hidePendingTasks
    setHidePendingTasks(nextVal)
    setActionsMenuOpen(false)
    updateOnboardingPref({ hidePendingTasks: nextVal })
  }

  const handleToggleShowMoreAnalytics = () => {
    const nextVal = !showMoreAnalytics
    setShowMoreAnalytics(nextVal)
    setActionsMenuOpen(false)
    updateOnboardingPref({ showMoreAnalytics: nextVal })
  }

  // Task Handlers
  const handleToggleTaskStatus = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'DONE' ? 'TODO' : 'DONE'
    setData((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)),
    }))

    try {
      await fetch('/api/dashboard/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: taskId, status: nextStatus }),
      })
    } catch (err) {
      console.error('Failed to update task:', err)
      alert(isEn ? 'Failed to update status. Please try again!' : 'Cập nhật trạng thái thất bại. Vui lòng thử lại!')
      refreshData()
    }
  }

  const handleDeleteTask = async (taskId: string) => {
    setData((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }))

    try {
      await fetch(`/api/dashboard/tasks?id=${taskId}`, { method: 'DELETE' })
    } catch (err) {
      console.error('Failed to delete task:', err)
      alert(isEn ? 'Failed to delete task. Please try again!' : 'Xóa công việc thất bại. Vui lòng thử lại!')
      refreshData()
    }
  }

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTaskTitle.trim()) return
    setTaskLoading(true)

    try {
      const res = await fetch('/api/dashboard/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          dueDate: newTaskDueDate || undefined,
        }),
      })

      if (res.ok) {
        const json = await res.json()
        setData((prev) => ({
          ...prev,
          tasks: [json.task, ...prev.tasks],
        }))
        setNewTaskTitle('')
        setNewTaskDueDate('')
        setShowAddTaskModal(false)
      }
    } catch (err) {
      console.error('Failed to create task:', err)
      alert(isEn ? 'Failed to add task. Please try again!' : 'Thêm công việc thất bại. Vui lòng thử lại!')
    } finally {
      setTaskLoading(false)
    }
  }

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('#actions-menu-container')) {
        setActionsMenuOpen(false)
      }
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [])

  const { quickOverview, sales7Days, upcomingClasses, upcomingAppointments, recentActivity, tasks } = data

  // Chart Calculations
  const salesDays = sales7Days.days || []
  const maxDayAmount = Math.max(...salesDays.map((d) => d.amount), 5000000)
  const chartHeight = 220
  const chartWidth = 520
  const paddingX = 40
  const paddingY = 25

  const points = salesDays.map((day, idx) => {
    const x = paddingX + (idx / Math.max(1, salesDays.length - 1)) * (chartWidth - paddingX * 2)
    const normalizedY = day.amount / maxDayAmount
    const y = chartHeight - paddingY - normalizedY * (chartHeight - paddingY * 2)
    return { x, y, day }
  })

  const pathD = points.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x},${pt.y}`
    const prev = points[idx - 1]!
    const cpX1 = prev.x + (pt.x - prev.x) / 2
    const cpY1 = prev.y
    const cpX2 = prev.x + (pt.x - prev.x) / 2
    const cpY2 = pt.y
    return `${acc} C ${cpX1},${cpY1} ${cpX2},${cpY2} ${pt.x},${pt.y}`
  }, '')

  const areaD = points.length > 0
    ? `${pathD} L ${points[points.length - 1]!.x},${chartHeight - paddingY} L ${points[0]!.x},${chartHeight - paddingY} Z`
    : ''

  const formatRelativeTime = (isoString: string) => {
    const date = new Date(isoString)
    const diffMs = Date.now() - date.getTime()
    const diffMins = Math.round(diffMs / 60000)
    const diffHours = Math.round(diffMs / 3600000)

    if (diffMins < 1) return isEn ? 'Just now' : 'Vừa xong'
    if (diffMins < 60) return isEn ? `${diffMins}m ago` : `${diffMins} phút trước`
    if (diffHours < 24) return isEn ? `${diffHours}h ago` : `${diffHours} giờ trước`
    return date.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const formatAppointmentStatus = (status: string) => {
    if (isEn) return status
    switch (status.toUpperCase()) {
      case 'CONFIRMED': return 'Đã xác nhận'
      case 'PENDING':
      case 'REQUESTED': return 'Chờ duyệt'
      case 'COMPLETED': return 'Hoàn thành'
      case 'CANCELLED':
      case 'CANCELED': return 'Đã hủy'
      case 'PAID': return 'Đã thanh toán'
      default: return status
    }
  }

  const formatLocale = isEn ? 'en-US' : 'vi-VN'

  return (
    <div style={{ padding: '24px 32px 64px', maxWidth: '1240px', margin: '0 auto', fontFamily: 'var(--font-inter)', color: '#0F172A' }}>
      {/* ── 1. TOP HEADER & ACTIONS MENU ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px' }}>
        <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: '26px', fontWeight: 800, margin: 0, color: '#0F172A' }}>
          {isEn ? 'Dashboard' : 'Tổng quan'}
        </h1>

        {/* Actions Dropdown Button */}
        <div id="actions-menu-container" style={{ position: 'relative' }}>
          <button
            onClick={() => setActionsMenuOpen((prev) => !prev)}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid #818CF8',
              backgroundColor: '#EEF2FF',
              color: '#4F46E5',
              fontWeight: 600,
              fontSize: '13.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'background-color 150ms',
            }}
          >
            <span>{isEn ? 'Actions' : 'Thao tác'}</span>
            <DotsThreeVertical size={16} weight="bold" />
          </button>

          {/* Actions Dropdown Content */}
          {actionsMenuOpen && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '6px',
                width: '230px',
                backgroundColor: '#FFFFFF',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                padding: '6px',
                zIndex: 50,
              }}
            >
              <button
                onClick={handleToggleHidePendingTasks}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: '#334155',
                  fontSize: '13px',
                  fontWeight: 500,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 120ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#F1F5F9' }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
              >
                {hidePendingTasks ? (
                  <>
                    <Eye size={16} color="#64748B" />
                    <span>{isEn ? 'Show pending tasks' : 'Hiện việc cần làm'}</span>
                  </>
                ) : (
                  <>
                    <EyeSlash size={16} color="#64748B" />
                    <span>{isEn ? 'Hide pending tasks' : 'Ẩn việc cần làm'}</span>
                  </>
                )}
              </button>

              <button
                onClick={handleToggleShowMoreAnalytics}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: '#334155',
                  fontSize: '13px',
                  fontWeight: 500,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 120ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#F1F5F9' }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent' }}
              >
                <ChartLine size={16} color="#4F46E5" />
                <span>
                  {showMoreAnalytics
                    ? (isEn ? 'Hide extra analytics' : 'Ẩn phân tích mở rộng')
                    : (isEn ? 'Show more analytics' : 'Xem thêm phân tích')}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── 2. ONBOARDING STEPS CARD ── */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #E2E8F0',
          padding: '24px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          marginBottom: '28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16.5px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
            {isEn ? 'Onboarding steps' : 'Các bước thiết lập'}
          </h2>
          <button
            onClick={handleToggleHideOnboarding}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '20px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#475569',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {hideOnboarding ? <Eye size={14} /> : <EyeSlash size={14} />}
            <span>{hideOnboarding ? (isEn ? 'Show' : 'Hiện') : (isEn ? 'Hide' : 'Ẩn')}</span>
          </button>
        </div>

        {!hideOnboarding && (
          <div>
            <div style={{ fontSize: '13.5px', lineHeight: '1.6', color: '#475569', marginBottom: '20px' }}>
              <p style={{ fontWeight: 700, margin: '0 0 4px', color: '#1E293B' }}>
                {isEn ? 'Welcome to STUVIN!' : 'Chào mừng đến với STUVIN!'}
              </p>
              <p style={{ margin: '0 0 4px' }}>
                {isEn
                  ? "Below you'll find steps to help you get started with setting up your account. While all of them may not apply to your business, we'd recommend going through each task in the order you see below."
                  : 'Dưới đây là các bước hướng dẫn giúp bạn nhanh chóng thiết lập tài khoản studio. Dù không phải mục nào cũng áp dụng cho mô hình của bạn, chúng tôi khuyến nghị hoàn thành lần lượt theo thứ tự bên dưới.'}
              </p>
              <p style={{ margin: 0 }}>
                {isEn
                  ? 'Feel free to reach out to our Support team with any questions if you get stuck.'
                  : 'Đừng ngần ngại liên hệ đội ngũ Hỗ trợ STUVIN nếu bạn cần trợ giúp trong quá trình thiết lập.'}
              </p>
            </div>

            {/* Two Side-by-Side Setup Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', marginBottom: '20px' }}>
              {/* Setup Card 1: Zoom */}
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '18px', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '32px', height: '32px', borderRadius: '8px', backgroundColor: '#EEF2FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <VideoCamera size={18} weight="fill" />
                      </div>
                      <span style={{ fontWeight: 700, fontSize: '14.5px', color: '#0F172A' }}>
                        {isEn ? 'Connecting to Zoom' : 'Kết nối Zoom'}
                      </span>
                    </div>

                    <button
                      onClick={handleToggleZoom}
                      style={{ border: 'none', background: 'none', cursor: 'pointer', color: zoomConnected ? '#10B981' : '#CBD5E1', padding: 0 }}
                    >
                      {zoomConnected ? <CheckSquare size={22} weight="fill" color="#10B981" /> : <Square size={22} color="#CBD5E1" />}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#475569', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700, flexShrink: 0, marginTop: '2px' }}>1</span>
                      <span>
                        {isEn
                          ? 'This only applies to you if you offer livestream classes via Zoom, and would like to use the Zoom integration (auto generating links)'
                          : 'Chỉ áp dụng nếu studio có lớp học trực tuyến qua Zoom và muốn tự động tạo liên kết phòng học.'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700, flexShrink: 0, marginTop: '2px' }}>2</span>
                      <span>
                        {isEn ? 'Please head over to ' : 'Vui lòng truy cập '}
                        <Link href="/settings" style={{ color: '#4F46E5', fontWeight: 600, textDecoration: 'none' }}>
                          {isEn ? 'Apps & Integrations > Integrations > Zoom' : 'Ứng dụng & Tích hợp > Tích hợp > Zoom'}
                        </Link>
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ backgroundColor: '#F8FAFC', borderRadius: '6px', padding: '8px 12px', fontSize: '12.5px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>{isEn ? 'Help article:' : 'Hướng dẫn:'}</span>
                  <Link href="/settings" style={{ color: '#4F46E5', fontWeight: 600, textDecoration: 'none' }}>
                    {isEn ? 'Connect Zoom' : 'Cách kết nối Zoom'}
                  </Link>
                </div>
              </div>

              {/* Setup Card 2: Tax Settings */}
              <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '18px', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '32px', height: '32px', borderRadius: '8px', backgroundColor: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Receipt size={18} weight="fill" />
                      </div>
                      <span style={{ fontWeight: 700, fontSize: '14.5px', color: '#0F172A' }}>
                        {isEn ? 'Tax Settings' : 'Cài đặt thuế'}
                      </span>
                    </div>

                    <button
                      onClick={handleToggleTax}
                      style={{ border: 'none', background: 'none', cursor: 'pointer', color: taxConfigured ? '#10B981' : '#CBD5E1', padding: 0 }}
                    >
                      {taxConfigured ? <CheckSquare size={22} weight="fill" color="#10B981" /> : <Square size={22} color="#CBD5E1" />}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#475569', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700, flexShrink: 0, marginTop: '2px' }}>1</span>
                      <span>
                        {isEn
                          ? 'Set up any taxes related to services and/or products. You can set up general tax rates or you can set up rates specific to purchase categories, or also make them specific to different pricing options'
                          : 'Thiết lập thuế suất áp dụng cho dịch vụ và sản phẩm. Bạn có thể cấu hình mức thuế chung hoặc riêng theo từng nhóm gói tập và tùy chọn giá.'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: '#F1F5F9', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700, flexShrink: 0, marginTop: '2px' }}>2</span>
                      <span>
                        {isEn ? 'To make changes, head to ' : 'Để cấu hình thuế, truy cập '}
                        <Link href="/settings" style={{ color: '#4F46E5', fontWeight: 600, textDecoration: 'none' }}>
                          {isEn ? 'Tax Settings' : 'Cài đặt thuế'}
                        </Link>
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ backgroundColor: '#F8FAFC', borderRadius: '6px', padding: '8px 12px', fontSize: '12.5px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Question size={15} color="#94A3B8" />
                  <span>
                    {isEn
                      ? "This is not applicable to all businesses, so please ignore or keep blank if all don't apply"
                      : 'Không bắt buộc với mọi mô hình kinh doanh — bạn có thể bỏ qua nếu studio không áp dụng thuế riêng.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Onboarding CTA Banner */}
            <div
              style={{
                backgroundColor: '#FAFAFA',
                border: '1px solid #F1F5F9',
                borderRadius: '8px',
                padding: '12px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <span style={{ fontSize: '13px', color: '#475569' }}>
                {isEn
                  ? "You'll find more onboarding steps in the Onboarding tab. We recommend you complete as many onboarding steps as possible"
                  : 'Bạn có thể xem thêm các bước hướng dẫn trong mục Các bước thiết lập. Khuyến nghị hoàn thành đầy đủ để vận hành mượt mà.'}
              </span>
              <Link
                href="/settings"
                style={{
                  padding: '7px 14px',
                  borderRadius: '7px',
                  backgroundColor: '#EEF2FF',
                  color: '#4F46E5',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  textDecoration: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>{isEn ? 'Go to onboarding' : 'Đi tới thiết lập'}</span>
                <CaretRight size={14} weight="bold" />
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* ── 3. MAIN 2-COLUMN GRID (LEFT 50%, RIGHT 50%) ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(320px, 1fr)', gap: '24px', alignItems: 'start' }}>
        {/* ── LEFT COLUMN ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Card 1: Quick overview for this week */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                {isEn ? 'Quick overview ' : 'Tổng quan nhanh '}
                <span style={{ fontWeight: 400, color: '#64748B' }}>
                  {isEn ? 'for this week' : 'tuần này'}
                </span>
              </span>
              <button onClick={() => setQuickOverviewCollapsed(!quickOverviewCollapsed)} style={{ border: 'none', background: 'none', color: '#94A3B8', cursor: 'pointer', padding: 0 }}>
                <Minus size={15} weight="bold" />
              </button>
            </div>

            {!quickOverviewCollapsed && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px 24px' }}>
              {/* Metric 1 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Total sales' : 'Tổng doanh thu'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  <Link href="/finance" style={{ color: 'inherit', textDecoration: 'none' }}>
                    {formatCurrencyAmount(quickOverview.totalSales, { currency: quickOverview.currency, locale: formatLocale })}
                  </Link>
                </div>
              </div>

              {/* Metric 2 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Total bookings' : 'Tổng lượt đặt chỗ'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  <Link href="/classes" style={{ color: 'inherit', textDecoration: 'none' }}>
                    {quickOverview.totalBookings}
                  </Link>
                </div>
              </div>

              {/* Metric 3 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'New customers' : 'Khách hàng mới'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  <Link href="/customers" style={{ color: 'inherit', textDecoration: 'none' }}>
                    {quickOverview.newCustomers}
                  </Link>
                </div>
              </div>

              {/* Metric 4 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'New members' : 'Hội viên mới'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  <Link href="/customers" style={{ color: 'inherit', textDecoration: 'none' }}>
                    {quickOverview.newMembers}
                  </Link>
                </div>
              </div>

              {/* Metric 5 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'First-time visitors' : 'Khách ghé lần đầu'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {quickOverview.firstTimeVisitors}
                </div>
              </div>

              {/* Metric 6 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Intro offer expirations' : 'Gói trải nghiệm sắp hết hạn'}
                </span>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {quickOverview.introOfferExpirations}
                </div>
              </div>

              {/* Metric 7 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'New membership sales' : 'Doanh thu gói hội viên mới'}
                </span>
                <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {formatCurrencyAmount(quickOverview.newMembershipSales.amount, { currency: quickOverview.currency, locale: formatLocale })}
                </div>
                <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                  {quickOverview.newMembershipSales.count} {isEn ? 'memberships' : 'gói hội viên'}
                </div>
              </div>

              {/* Metric 8 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Renewal cancellations' : 'Hủy gia hạn'}
                </span>
                <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {formatCurrencyAmount(quickOverview.renewalCancellations.amount, { currency: quickOverview.currency, locale: formatLocale })}
                </div>
                <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                  {quickOverview.renewalCancellations.count} {isEn ? 'memberships' : 'gói hội viên'}
                </div>
              </div>

              {/* Metric 9 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Recurring payments' : 'Thanh toán định kỳ'}
                </span>
                <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {formatCurrencyAmount(quickOverview.recurringPayments.amount, { currency: quickOverview.currency, locale: formatLocale })}
                </div>
                <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                  {quickOverview.recurringPayments.count} {isEn ? 'payments' : 'giao dịch'}
                </div>
              </div>

              {/* Metric 10 */}
              <div>
                <span style={{ fontSize: '12.5px', color: '#64748B', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                  {isEn ? 'Failed membership payments' : 'Thanh toán hội viên lỗi'}
                </span>
                <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#4F46E5', marginTop: '3px' }}>
                  {formatCurrencyAmount(quickOverview.failedMembershipPayments.amount, { currency: quickOverview.currency, locale: formatLocale })}
                </div>
                <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
                  {quickOverview.failedMembershipPayments.count} {isEn ? 'payments' : 'giao dịch'}
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Card 2: To-do list (unless hidden) */}
          {!hidePendingTasks && (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '20px 22px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                  {isEn ? 'To-do list' : 'Việc cần làm'}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    onClick={() => setShowAllTasksModal(true)}
                    style={{ border: 'none', background: 'none', color: '#6366F1', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {isEn ? 'Show all' : 'Xem tất cả'}
                  </button>
                  <button
                    onClick={() => setShowAddTaskModal(true)}
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#EEF2FF',
                      color: '#4F46E5',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={14} weight="bold" />
                  </button>
                  <PushPin size={16} color="#6366F1" weight="fill" />
                </div>
              </div>

              {!tasks || tasks.length === 0 ? (
                <div style={{ color: '#64748B', fontSize: '13px', padding: '12px 0' }}>
                  {isEn ? "You don't have any pending tasks." : 'Bạn không có công việc nào đang chờ xử lý.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {tasks.slice(0, 5).map((task) => {
                    const isDone = task.status === 'DONE'
                    return (
                      <div
                        key={task.id}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          backgroundColor: isDone ? '#F8FAFC' : '#FAFAFA',
                          border: '1px solid #F1F5F9',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0, flex: 1 }}>
                          <button
                            onClick={() => handleToggleTaskStatus(task.id, task.status)}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, marginTop: '2px' }}
                          >
                            {isDone ? <CheckSquare size={18} weight="fill" color="#10B981" /> : <Square size={18} color="#94A3B8" />}
                          </button>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: '13px',
                                color: isDone ? '#94A3B8' : '#1E293B',
                                textDecoration: isDone ? 'line-through' : 'none',
                                fontWeight: 500,
                              }}
                            >
                              {task.title}
                            </div>
                            {task.dueDate && (
                              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                                {isEn ? 'Due:' : 'Hạn:'} {new Date(task.dueDate).toLocaleDateString(formatLocale)}
                              </div>
                            )}
                          </div>
                        </div>

                        <button
                          onClick={() => handleDeleteTask(task.id)}
                          style={{ border: 'none', background: 'none', color: '#CBD5E1', cursor: 'pointer', padding: '2px' }}
                          onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444' }}
                          onMouseLeave={(e) => { e.currentTarget.style.color = '#CBD5E1' }}
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Card 3: Upcoming classes */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                {isEn ? 'Upcoming classes' : 'Lớp học sắp diễn ra'}
              </span>
              <Link
                href="/classes"
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  backgroundColor: '#EEF2FF',
                  color: '#4F46E5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textDecoration: 'none',
                }}
              >
                <Plus size={14} weight="bold" />
              </Link>
            </div>

            {!upcomingClasses || upcomingClasses.length === 0 ? (
              <div style={{ color: '#64748B', fontSize: '13px', padding: '12px 0' }}>
                {isEn ? 'You have no upcoming class yet.' : 'Chưa có lớp học nào sắp diễn ra.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {upcomingClasses.slice(0, 4).map((cls) => {
                  const startTime = new Date(cls.startsAt).toLocaleTimeString(formatLocale, { hour: '2-digit', minute: '2-digit', hour12: isEn })
                  const dateStr = new Date(cls.startsAt).toLocaleDateString(formatLocale, { weekday: 'short', month: 'numeric', day: 'numeric' })
                  return (
                    <div
                      key={cls.id}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>{cls.className}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', color: '#64748B', marginTop: '3px' }}>
                          <span>{dateStr} • {startTime}</span>
                          <span>•</span>
                          <span>{cls.teacherName}</span>
                          <span>•</span>
                          <span>{cls.roomName}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#4F46E5', backgroundColor: '#EEF2FF', padding: '3px 8px', borderRadius: '6px' }}>
                          {cls.enrolledCount}/{cls.maxCapacity} {isEn ? 'spots' : 'chỗ'}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Card 4: Upcoming appointments */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                {isEn ? 'Upcoming appointments' : 'Lịch hẹn sắp tới'}
              </span>
            </div>

            {!upcomingAppointments || upcomingAppointments.length === 0 ? (
              <div style={{ color: '#64748B', fontSize: '13px', padding: '12px 0' }}>
                {isEn ? 'You have no upcoming appointments yet.' : 'Chưa có lịch hẹn nào sắp tới.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {upcomingAppointments.slice(0, 3).map((apt) => {
                  const startTime = new Date(apt.startAt).toLocaleTimeString(formatLocale, { hour: '2-digit', minute: '2-digit', hour12: isEn })
                  const dateStr = new Date(apt.startAt).toLocaleDateString(formatLocale, { weekday: 'short', month: 'numeric', day: 'numeric' })
                  return (
                    <div
                      key={apt.id}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>{apt.serviceName}</div>
                        <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                          {isEn ? 'Customer:' : 'Khách hàng:'}{' '}
                          <strong style={{ color: '#334155' }}>{apt.studentName}</strong> • {isEn ? 'Instructor:' : 'HLV:'} {apt.teacherName}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                          {isEn
                            ? `${dateStr} at ${startTime} (${apt.durationMinutes} min)`
                            : `${dateStr} lúc ${startTime} (${apt.durationMinutes} phút)`}
                        </div>
                      </div>

                      <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '6px', backgroundColor: apt.status === 'CONFIRMED' ? '#DCFCE7' : '#FEF3C7', color: apt.status === 'CONFIRMED' ? '#15803D' : '#B45309' }}>
                        {formatAppointmentStatus(apt.status)}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Card 5: Recent activity */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                {isEn ? 'Recent activity' : 'Hoạt động gần đây'}
              </span>
            </div>

            {!recentActivity || recentActivity.length === 0 ? (
              <div style={{ color: '#64748B', fontSize: '13px', padding: '12px 0' }}>
                {isEn ? 'You have no recent activity yet.' : 'Chưa có hoạt động mới nào.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {recentActivity.slice(0, 5).map((act) => {
                  const displayTitle = isEn && act.titleEn ? act.titleEn : act.title
                  const displayDesc = isEn && act.descriptionEn ? act.descriptionEn : act.description
                  return (
                    <div key={act.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#6366F1', marginTop: '6px', flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#1E293B' }}>{displayTitle}</div>
                        {displayDesc && (
                          <div style={{ fontSize: '12px', color: '#64748B', marginTop: '1px' }}>{displayDesc}</div>
                        )}
                        <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '2px' }}>
                          {formatRelativeTime(act.timestamp)}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT COLUMN ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Card: Total sales for last 7 days */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E2E8F0',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            {/* Header row with controls */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A', borderBottom: '1px dotted #94A3B8', cursor: 'help' }}>
                {isEn ? 'Total sales ' : 'Tổng doanh thu '}
                <span style={{ fontWeight: 400, color: '#64748B' }}>
                  {isEn ? 'for last 7 days' : '7 ngày gần nhất'}
                </span>
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  onClick={() => setChartViewMode(chartViewMode === 'chart' ? 'table' : 'chart')}
                  title={isEn ? 'Toggle table view' : 'Chuyển chế độ bảng / biểu đồ'}
                  style={{
                    border: 'none',
                    background: chartViewMode === 'table' ? '#EEF2FF' : 'transparent',
                    color: chartViewMode === 'table' ? '#4F46E5' : '#64748B',
                    padding: '4px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Table size={16} />
                </button>
                <button
                  onClick={() => setChartType(chartType === 'line' ? 'bar' : 'line')}
                  title={isEn ? 'Toggle chart type' : 'Đổi loại biểu đồ'}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#64748B',
                    padding: '4px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                  }}
                >
                  {chartType === 'line' ? <ChartBar size={16} /> : <ChartLine size={16} />}
                </button>
                <button
                  type="button"
                  onClick={() => setIsSalesPinned((prev) => !prev)}
                  aria-pressed={isSalesPinned}
                  title={isSalesPinned ? (isEn ? 'Unpin' : 'Bỏ ghim') : (isEn ? 'Pin' : 'Ghim')}
                  style={{
                    border: 'none',
                    background: isSalesPinned ? '#EEF2FF' : 'none',
                    color: isSalesPinned ? '#6366F1' : '#64748B',
                    padding: '4px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <PushPin size={16} weight={isSalesPinned ? 'fill' : 'regular'} />
                </button>
              </div>
            </div>

            {/* Metric Value Row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-manrope)', color: 'var(--text-primary, #0F172A)' }}>
                {formatCurrencyAmount(sales7Days.totalAmount, { currency: sales7Days.currency, locale: formatLocale })}
              </div>
              <span style={{ fontSize: '12px', fontWeight: 600, color: sales7Days.percentageChange >= 0 ? '#10B981' : '#EF4444', backgroundColor: '#F1F5F9', padding: '2px 8px', borderRadius: '10px' }}>
                • {sales7Days.percentageChange >= 0 ? `+${sales7Days.percentageChange}%` : `${sales7Days.percentageChange}%`}
              </span>
            </div>

            {/* Chart / Table View */}
            {chartViewMode === 'table' ? (
              <div style={{ width: '100%', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', textAlign: 'left' }}>
                      <th style={{ padding: '8px' }}>{isEn ? 'Date' : 'Ngày'}</th>
                      <th style={{ padding: '8px' }}>{isEn ? 'Transactions' : 'Lượt giao dịch'}</th>
                      <th style={{ padding: '8px', textAlign: 'right' }}>{isEn ? 'Revenue' : 'Doanh thu'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesDays.map((day) => (
                      <tr key={day.date} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '8px', fontWeight: 600 }}>{day.dayName} ({day.dateLabel})</td>
                        <td style={{ padding: '8px', color: '#64748B' }}>
                          {day.bookingsCount} {isEn ? 'transactions' : 'giao dịch'}
                        </td>
                        <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: '#4F46E5' }}>
                          {formatCurrencyAmount(day.amount, { currency: sales7Days.currency, locale: formatLocale })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Interactive SVG Chart */
              <div style={{ position: 'relative', width: '100%', height: '240px' }}>
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  style={{ width: '100%', height: '100%', overflow: 'visible' }}
                >
                  <defs>
                    <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366F1" stopOpacity="0.2" />
                      <stop offset="100%" stopColor="#6366F1" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Gridlines */}
                  {[0.25, 0.5, 0.75, 1].map((ratio, i) => {
                    const lineY = chartHeight - paddingY - ratio * (chartHeight - paddingY * 2)
                    return (
                      <line
                        key={i}
                        x1={paddingX}
                        y1={lineY}
                        x2={chartWidth - paddingX}
                        y2={lineY}
                        stroke="#F1F5F9"
                        strokeDasharray="4 4"
                      />
                    )
                  })}

                  {/* Area Fill */}
                  {areaD && <path d={areaD} fill="url(#salesGradient)" />}

                  {/* Line */}
                  {pathD && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#6366F1"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Data Points */}
                  {points.map((pt, i) => (
                    <g key={i}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={hoveredPoint?.date === pt.day.date ? 6 : 4}
                        fill="#FFFFFF"
                        stroke="#4F46E5"
                        strokeWidth="2.5"
                        style={{ cursor: 'pointer', transition: 'r 150ms' }}
                        onMouseEnter={() => setHoveredPoint(pt.day)}
                        onMouseLeave={() => setHoveredPoint(null)}
                      />
                    </g>
                  ))}

                  {/* X-axis Date Labels */}
                  {points.map((pt, i) => (
                    <text
                      key={i}
                      x={pt.x}
                      y={chartHeight - 4}
                      fontSize="9.5"
                      fill="#94A3B8"
                      textAnchor="middle"
                      fontWeight="500"
                    >
                      {pt.day.date.slice(5).replace('-', '/')}
                    </text>
                  ))}
                </svg>

                {/* Hover Tooltip */}
                {hoveredPoint && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '10px',
                      right: '10px',
                      backgroundColor: '#0F172A',
                      color: '#FFFFFF',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    }}
                  >
                    <div style={{ fontWeight: 700 }}>{hoveredPoint.dateLabel} ({hoveredPoint.dayName})</div>
                    <div style={{ color: '#818CF8', fontWeight: 600, marginTop: '2px' }}>
                      {formatCurrencyAmount(hoveredPoint.amount, { currency: sales7Days.currency, locale: formatLocale })}
                    </div>
                    <div style={{ fontSize: '11px', color: '#94A3B8' }}>
                      {hoveredPoint.bookingsCount} {isEn ? 'transactions' : 'giao dịch'}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Additional Analytics (When showMoreAnalytics is enabled) */}
          {showMoreAnalytics && (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '20px 22px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <Sparkle size={18} weight="fill" color="#4F46E5" />
                <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#0F172A' }}>
                  {isEn ? 'Extended Service & Revenue Analytics' : 'Phân tích dịch vụ & doanh thu mở rộng'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', backgroundColor: '#F8FAFC', borderRadius: '8px' }}>
                  <span style={{ color: '#64748B' }}>
                    {isEn ? 'Memberships & Class Packs:' : 'Gói Thẻ Hội Viên & Combo Buổi:'}
                  </span>
                  <strong style={{ color: '#4F46E5' }}>
                    {formatCurrencyAmount(12400000, { currency: sales7Days.currency, locale: formatLocale })} (78%)
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', backgroundColor: '#F8FAFC', borderRadius: '8px' }}>
                  <span style={{ color: '#64748B' }}>
                    {isEn ? '1-on-1 Private Training:' : 'Huấn Luyện Viên Kèm 1-1:'}
                  </span>
                  <strong style={{ color: '#4F46E5' }}>
                    {formatCurrencyAmount(2100000, { currency: sales7Days.currency, locale: formatLocale })} (13%)
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', backgroundColor: '#F8FAFC', borderRadius: '8px' }}>
                  <span style={{ color: '#64748B' }}>
                    {isEn ? 'Gift Cards & Retail Products:' : 'Voucher Quà Tặng & Dụng Cụ:'}
                  </span>
                  <strong style={{ color: '#4F46E5' }}>
                    {formatCurrencyAmount(1350000, { currency: sales7Days.currency, locale: formatLocale })} (9%)
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>


      {/* ── 5. SHOW ALL TASKS MODAL ── */}
      {showAllTasksModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              padding: '24px',
              width: '100%',
              maxWidth: '550px',
              maxHeight: '80vh',
              overflowY: 'auto',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                {isEn ? 'All Tasks' : 'Tất cả công việc'}
              </h3>
              <button
                onClick={() => setShowAllTasksModal(false)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748B', padding: 0 }}
              >
                <X size={18} />
              </button>
            </div>

            {!tasks || tasks.length === 0 ? (
              <div style={{ color: '#64748B', fontSize: '13px', padding: '12px 0' }}>
                {isEn ? "You don't have any tasks." : 'Bạn chưa có công việc nào.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {tasks.map((task) => {
                  const isDone = task.status === 'DONE'
                  return (
                    <div
                      key={task.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        backgroundColor: isDone ? '#F8FAFC' : '#FAFAFA',
                        border: '1px solid #F1F5F9',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0, flex: 1 }}>
                        <button
                          onClick={() => handleToggleTaskStatus(task.id, task.status)}
                          style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, marginTop: '2px' }}
                        >
                          {isDone ? <CheckSquare size={18} weight="fill" color="#10B981" /> : <Square size={18} color="#94A3B8" />}
                        </button>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: '13px',
                              color: isDone ? '#94A3B8' : '#1E293B',
                              textDecoration: isDone ? 'line-through' : 'none',
                              fontWeight: 500,
                            }}
                          >
                            {task.title}
                          </div>
                          {task.dueDate && (
                            <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                              {isEn ? 'Due:' : 'Hạn:'} {new Date(task.dueDate).toLocaleDateString(formatLocale)}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={() => handleDeleteTask(task.id)}
                        style={{ border: 'none', background: 'none', color: '#CBD5E1', cursor: 'pointer', padding: '2px' }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444' }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = '#CBD5E1' }}
                      >
                        <Trash size={14} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── 4. ADD TASK MODAL ── */}
      {showAddTaskModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '20px',
          }}
        >
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              padding: '24px',
              width: '100%',
              maxWidth: '440px',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                {isEn ? 'Add new task' : 'Thêm việc cần làm mới'}
              </h3>
              <button
                onClick={() => setShowAddTaskModal(false)}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748B', padding: 0 }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateTask}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Task title *' : 'Tiêu đề công việc *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isEn ? 'e.g. Call to welcome new student...' : 'Ví dụ: Gọi điện chào đón học viên mới...'}
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13.5px',
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Due date (optional)' : 'Hạn hoàn thành (không bắt buộc)'}
                </label>
                <input
                  type="date"
                  value={newTaskDueDate}
                  onChange={(e) => setNewTaskDueDate(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13px',
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowAddTaskModal(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#475569',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isEn ? 'Cancel' : 'Hủy'}
                </button>
                <button
                  type="submit"
                  disabled={taskLoading}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#4F46E5',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: taskLoading ? 'not-allowed' : 'pointer',
                  }}
                >
                  {taskLoading
                    ? (isEn ? 'Saving...' : 'Đang lưu...')
                    : (isEn ? 'Add task' : 'Thêm công việc')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
