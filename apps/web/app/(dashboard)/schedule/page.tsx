'use client'

import React, { Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  List as ListIcon,
  CalendarBlank,
  Calendar,
  CalendarDots,
  CaretLeft,
  CaretRight,
  ArrowClockwise,
  SlidersHorizontal,
  DotsThreeVertical,
  Plus,
  MagnifyingGlass,
  MapPin,
  Users,
  Check,
  MegaphoneSimple,
  PencilSimple,
  EyeSlash,
  Tag,
  UserSwitch,
  Copy,
  Link as LinkIcon,
  X,
  Trash,
  SpinnerGap,
  DownloadSimple,
  Printer,
  CheckCircle,
  WarningCircle,
  ArrowRight,
  ArrowLeft,
  Lock,
} from '@phosphor-icons/react'
import { ClassRosterSheet } from '@/components/schedule/class-roster-sheet'

export interface CalendarSession {
  id: string
  classScheduleId: string
  className: string
  description?: string | null
  classType?: string
  isPrivate?: boolean
  scheduleType?: string
  tags?: string[]
  startsAt: string
  endsAt: string
  status: string
  version?: number
  teacherId?: string | null
  teacherName: string
  teacherAvatar?: string | null
  instructorProfileId?: string | null
  instructorName?: string | null
  instructorAvatar?: string | null
  roomId?: string | null
  roomName: string
  locationId?: string | null
  locationName: string
  capacity: number
  enrolledCount: number
  attendedCount?: number
  isFull: boolean
}

type ViewMode = 'list' | 'day' | 'week' | 'month'
type CategoryFilter = 'all' | 'classes' | 'workshops' | 'courses' | 'semesters' | 'private'
type TimeframeFilter = 'upcoming' | 'past'

function resolveSessionCategory(s: {
  classType?: string
  isPrivate?: boolean
  tags?: string[]
  className?: string
  name?: string
}): Exclude<CategoryFilter, 'all'> {
  const rawType = (s.classType || 'CLASS').toUpperCase()
  const title = (s.className || s.name || '').toLowerCase()
  const isPrivate =
    Boolean(s.isPrivate) ||
    rawType === 'PRIVATE_CLASS' ||
    Boolean(s.tags?.some((t) => t.toLowerCase().trim() === 'private'))
  if (isPrivate) return 'private'
  if (rawType === 'COURSE') return 'courses'
  if (rawType === 'SEMESTER') return 'semesters'
  if (rawType === 'WORKSHOP' || title.includes('workshop')) return 'workshops'
  return 'classes'
}

function getCategoryLabel(cat: CategoryFilter, isEn: boolean): string {
  switch (cat) {
    case 'classes':
      return isEn ? 'Classes' : 'Lớp học'
    case 'workshops':
      return isEn ? 'Workshops' : 'Hội thảo'
    case 'courses':
      return isEn ? 'Courses' : 'Khóa học'
    case 'semesters':
      return isEn ? 'Semesters' : 'Kỳ học'
    case 'private':
      return isEn ? 'Private classes' : 'Lớp riêng tư'
    default:
      return isEn ? 'All class types' : 'Tất cả loại lớp'
  }
}

function renderSessionTypeBadge(session: CalendarSession, isEn: boolean) {
  const cat = resolveSessionCategory(session)
  if (cat === 'workshops') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)] shrink-0">
        {isEn ? 'Workshop' : 'Hội thảo'}
      </span>
    )
  }
  if (cat === 'courses') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)] shrink-0">
        {isEn ? 'Course' : 'Khóa học'}
      </span>
    )
  }
  if (cat === 'semesters') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 shrink-0">
        {isEn ? 'Semester' : 'Kỳ học'}
      </span>
    )
  }
  if (cat === 'private') {
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] shrink-0"
        title={
          isEn
            ? "Private class: unlisted on public schedule; distribute signup link to specific customers"
            : 'Lớp học riêng tư: không hiển thị trên lịch công khai, chia sẻ link đăng ký trực tiếp cho khách hàng'
        }
      >
        <Lock size={10} weight="bold" className="text-[var(--text-muted)]" />
        {isEn ? 'Private' : 'Riêng tư'}
      </span>
    )
  }
  return null
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function toLocalDateString(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function getWeekMonday(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  const monday = new Date(d.setDate(diff))
  monday.setHours(0, 0, 0, 0)
  return monday
}

function getWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

function formatTime12(dateStr: string, isEn = true): string {
  const d = new Date(dateStr)
  let hours = d.getHours()
  const minutes = pad2(d.getMinutes())
  if (!isEn) {
    return `${pad2(hours)}:${minutes}`
  }
  const ampm = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12
  hours = hours ? hours : 12
  return `${hours}:${minutes} ${ampm}`
}

function formatDateRow(dateStr: string, isEn: boolean): string {
  const d = new Date(dateStr)
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatDayHeader(dateStr: string, isEn: boolean): string {
  const d = new Date(dateStr)
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatMonthTitle(d: Date, isEn: boolean): string {
  return d.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
    month: 'long',
    year: 'numeric',
  })
}

function getMonthCalendarGrid(year: number, month: number): Date[] {
  const firstDay = new Date(year, month, 1)
  const startDay = new Date(firstDay)
  startDay.setDate(startDay.getDate() - startDay.getDay()) // Starts on Sunday
  startDay.setHours(0, 0, 0, 0)

  const days: Date[] = []
  for (let i = 0; i < 35; i++) {
    const d = new Date(startDay)
    d.setDate(startDay.getDate() + i)
    days.push(d)
  }
  // If the 35 days don't cover the full month, extend to 42
  const lastOfMonth = new Date(year, month + 1, 0)
  const lastDay = days[days.length - 1]
  if (lastDay && lastDay < lastOfMonth) {
    for (let i = 35; i < 42; i++) {
      const d = new Date(startDay)
      d.setDate(startDay.getDate() + i)
      days.push(d)
    }
  }
  return days
}

function ScheduleContent() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  // URL State & View Modes
  const viewModeParam = (searchParams.get('view') as ViewMode) || 'list'
  const [viewMode, setViewMode] = useState<ViewMode>(
    ['list', 'day', 'week', 'month'].includes(viewModeParam) ? viewModeParam : 'list',
  )

  const [timeframe, setTimeframe] = useState<TimeframeFilter>(
    (searchParams.get('timeframe') as TimeframeFilter) || 'upcoming',
  )
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all')
  const [selectedClassScheduleId, setSelectedClassScheduleId] = useState<string>('')
  const [selectedTag, setSelectedTag] = useState<string>('')

  const dateParamFromUrl = searchParams.get('date') || searchParams.get('weekStart')
  const [currentDate, setCurrentDate] = useState<Date>(() => {
    if (dateParamFromUrl) {
      const parsed = new Date(dateParamFromUrl)
      if (!isNaN(parsed.getTime())) return parsed
    }
    return new Date()
  })

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('')
  const [selectedLocationId, setSelectedLocationId] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)
  const [isOptionsOpen, setIsOptionsOpen] = useState(false)
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false)
  const [showCancelled, setShowCancelled] = useState(false)

  // Selection & Row Actions
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set())
  const [activeMenuSessionId, setActiveMenuSessionId] = useState<string | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    searchParams.get('sessionId') || null,
  )

  // Specific Modals
  const [substituteSession, setSubstituteSession] = useState<CalendarSession | null>(null)
  const [substituteTeacherId, setSubstituteTeacherId] = useState('')
  const [substituteReason, setSubstituteReason] = useState('')
  const [locationSession, setLocationSession] = useState<CalendarSession | null>(null)
  const [newLocationId, setNewLocationId] = useState('')

  // Toast State
  const [toast, setToast] = useState<{ message: string; type?: 'success' | 'info' | 'error' } | null>(null)
  const showToast = useCallback((message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }, [])

  // Date picker hidden ref
  const dateInputRef = useRef<HTMLInputElement | null>(null)

  // Sync viewMode changes to URL
  const updateViewMode = (newView: ViewMode) => {
    setViewMode(newView)
    const params = new URLSearchParams(searchParams.toString())
    params.set('view', newView)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  // Active filter count
  const activeFilterCount = useMemo(() => {
    let count = 0
    if (selectedTeacherId) count++
    if (selectedLocationId) count++
    if (statusFilter !== 'ALL') count++
    if (categoryFilter !== 'all') count++
    if (selectedClassScheduleId) count++
    if (selectedTag) count++
    return count
  }, [selectedTeacherId, selectedLocationId, statusFilter, categoryFilter, selectedClassScheduleId, selectedTag])

  // Calculated date ranges
  const monday = useMemo(() => getWeekMonday(currentDate), [currentDate])
  const weekStartStr = useMemo(() => toLocalDateString(monday), [monday])
  const dateStr = useMemo(() => toLocalDateString(currentDate), [currentDate])
  const monthStr = useMemo(() => `${currentDate.getFullYear()}-${pad2(currentDate.getMonth() + 1)}`, [currentDate])

  // Query Schedule Data
  const {
    data: scheduleData,
    isLoading,
    isRefetching,
    refetch,
  } = useQuery<{
    success: boolean
    data: CalendarSession[]
    meta?: {
      nextUpcomingSession?: {
        id: string
        className: string
        startsAt: string
      } | null
    }
  }>({
    queryKey: [
      'schedule',
      viewMode,
      viewMode === 'list' ? timeframe : viewMode === 'month' ? monthStr : viewMode === 'week' ? weekStartStr : dateStr,
      selectedTeacherId,
      selectedLocationId,
      statusFilter,
      categoryFilter,
      selectedClassScheduleId,
      showCancelled,
    ],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (viewMode === 'list') {
        params.set('timeframe', timeframe)
        params.set('limit', '100')
      } else if (viewMode === 'day') {
        params.set('date', dateStr)
      } else if (viewMode === 'week') {
        params.set('weekStart', weekStartStr)
      } else if (viewMode === 'month') {
        params.set('month', monthStr)
      }

      if (selectedTeacherId) params.set('teacherId', selectedTeacherId)
      if (selectedLocationId) params.set('locationId', selectedLocationId)
      if (statusFilter !== 'ALL') params.set('status', statusFilter)
      if (categoryFilter !== 'all') params.set('classType', categoryFilter)
      if (selectedClassScheduleId) params.set('classScheduleId', selectedClassScheduleId)
      if (showCancelled || statusFilter === 'CANCELLED') params.set('includeCancelled', 'true')

      const res = await fetch(`/api/schedule?${params.toString()}`)
      if (!res.ok) throw new Error(isEn ? 'Unable to load schedule' : 'Không thể tải lịch học')
      return res.json()
    },
    staleTime: 1000 * 20,
  })

  // Query Locations
  const { data: locationsRes } = useQuery<{ data: Array<{ id: string; name: string }> }>({
    queryKey: ['locations'],
    queryFn: async () => {
      const res = await fetch('/api/locations')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    staleTime: 1000 * 60 * 5,
  })
  const locationsData = locationsRes?.data || []

  // Query Teachers
  const { data: teachersRes } = useQuery<{ data: Array<{ id: string; fullName: string }> }>({
    queryKey: ['teachers'],
    queryFn: async () => {
      const res = await fetch('/api/teachers')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    staleTime: 1000 * 60 * 5,
  })
  const teachersData = teachersRes?.data || []

  // Query Studio Class Schedules (Templates) for Filter Dropdown
  const { data: classesRes } = useQuery<{
    data: Array<{
      id: string
      name: string
      classType?: string
      isPrivate?: boolean
      maxCapacity?: number
      tags?: string[]
    }>
  }>({
    queryKey: ['classes', 'filter-list'],
    queryFn: async () => {
      const res = await fetch('/api/classes?pageSize=100')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    staleTime: 1000 * 60 * 5,
  })
  const classesData = useMemo(() => classesRes?.data || [], [classesRes?.data])

  const rawSessions = useMemo(() => scheduleData?.data || [], [scheduleData?.data])

  const filteredClassTemplates = useMemo(() => {
    if (categoryFilter === 'all') return classesData
    return classesData.filter((c) => resolveSessionCategory(c) === categoryFilter)
  }, [classesData, categoryFilter])

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>()
    classesData.forEach((c) => c.tags?.forEach((t) => tagSet.add(t)))
    rawSessions.forEach((s) => s.tags?.forEach((t) => tagSet.add(t)))
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b))
  }, [classesData, rawSessions])

  // Filter sessions in-memory for live search & sub-tabs
  const filteredSessions = useMemo(() => {
    return rawSessions.filter((s) => {
      // Category / Class Type Filter (All vs Classes vs Workshops vs Courses vs Semesters vs Private)
      if (categoryFilter !== 'all' && resolveSessionCategory(s) !== categoryFilter) {
        return false
      }

      // Specific Class Template filter
      if (selectedClassScheduleId && s.classScheduleId !== selectedClassScheduleId) {
        return false
      }

      // Tag filter
      if (selectedTag && !s.tags?.some((t) => t.toLowerCase() === selectedTag.toLowerCase())) {
        return false
      }

      // Cancelled status option
      if (!showCancelled && statusFilter !== 'CANCELLED' && s.status === 'CANCELLED') return false
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const matchName = s.className.toLowerCase().includes(q)
        const matchTeacher = (s.instructorName || s.teacherName).toLowerCase().includes(q)
        const matchLocation = s.locationName.toLowerCase().includes(q)
        const matchRoom = (s.roomName || '').toLowerCase().includes(q)
        if (!matchName && !matchTeacher && !matchLocation && !matchRoom) return false
      }

      return true
    })
  }, [rawSessions, categoryFilter, selectedClassScheduleId, selectedTag, showCancelled, statusFilter, searchQuery])

  // Grouped sessions by day string (for Day & Week views)
  const sessionsByDate = useMemo(() => {
    const map = new Map<string, CalendarSession[]>()
    filteredSessions.forEach((s) => {
      const key = toLocalDateString(new Date(s.startsAt))
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(s)
    })
    return map
  }, [filteredSessions])

  // Sessions map for Month view
  const sessionsByMonthDate = useMemo(() => {
    const map = new Map<string, CalendarSession[]>()
    filteredSessions.forEach((s) => {
      const key = toLocalDateString(new Date(s.startsAt))
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(s)
    })
    return map
  }, [filteredSessions])

  // Navigation handlers
  const handlePrev = () => {
    const d = new Date(currentDate)
    if (viewMode === 'month') {
      d.setMonth(d.getMonth() - 1)
    } else if (viewMode === 'week') {
      d.setDate(d.getDate() - 7)
    } else if (viewMode === 'day') {
      d.setDate(d.getDate() - 1)
    }
    setCurrentDate(d)
  }

  const handleNext = () => {
    const d = new Date(currentDate)
    if (viewMode === 'month') {
      d.setMonth(d.getMonth() + 1)
    } else if (viewMode === 'week') {
      d.setDate(d.getDate() + 7)
    } else if (viewMode === 'day') {
      d.setDate(d.getDate() + 1)
    }
    setCurrentDate(d)
  }

  // Row selection handlers
  const toggleSelectAll = () => {
    if (selectedRowIds.size === filteredSessions.length && filteredSessions.length > 0) {
      setSelectedRowIds(new Set())
    } else {
      setSelectedRowIds(new Set(filteredSessions.map((s) => s.id)))
    }
  }

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedRowIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedRowIds(next)
  }

  // Cancel Session Mutation
  const cancelSessionMutation = useMutation({
    mutationFn: async (session: CalendarSession) => {
      const res = await fetch(`/api/classes/${session.classScheduleId}/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'CANCELLED',
          overrideNote: isEn ? 'Cancelled via schedule actions' : 'Hủy buổi học qua thao tác trên lịch',
          expectedVersion: session.version ?? 1,
        }),
      })
      if (!res.ok) throw new Error(isEn ? 'Unable to cancel class session' : 'Không thể hủy buổi học')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
      showToast(isEn ? 'Class session cancelled successfully.' : 'Đã hủy buổi học thành công.')
      setActiveMenuSessionId(null)
    },
    onError: (err: Error) => {
      showToast(err.message, 'error')
    },
  })

  // Delete Session Mutation
  const deleteSessionMutation = useMutation({
    mutationFn: async (session: CalendarSession) => {
      const res = await fetch(`/api/classes/${session.classScheduleId}/sessions/${session.id}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new Error(isEn ? 'Unable to delete class session' : 'Không thể xóa buổi học')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
      showToast(isEn ? 'Class session deleted successfully.' : 'Đã xóa buổi học thành công.')
      setActiveMenuSessionId(null)
    },
    onError: (err: Error) => {
      showToast(err.message, 'error')
    },
  })

  // Substitute Instructor Mutation
  const substituteMutation = useMutation({
    mutationFn: async ({ sessionId, teacherId, reason }: { sessionId: string; teacherId: string; reason: string }) => {
      const res = await fetch(`/api/classes/sessions/${sessionId}/substitute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          substituteTeacherId: teacherId === '__RESET__' ? null : teacherId,
          reason: reason || undefined,
        }),
      })
      if (!res.ok) throw new Error(isEn ? 'Unable to change instructor' : 'Không thể đổi giáo viên')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
      showToast(isEn ? 'Instructor updated successfully.' : 'Đã thay đổi giáo viên thành công.')
      setSubstituteSession(null)
      setSubstituteTeacherId('')
      setSubstituteReason('')
    },
    onError: (err: Error) => {
      showToast(err.message, 'error')
    },
  })

  // Change Location Mutation
  const changeLocationMutation = useMutation({
    mutationFn: async ({ session, locationId }: { session: CalendarSession; locationId: string }) => {
      const res = await fetch(`/api/classes/${session.classScheduleId}/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overrideRoomId: locationId,
          expectedVersion: session.version ?? 1,
        }),
      })
      if (!res.ok) throw new Error(isEn ? 'Unable to change location / room' : 'Không thể đổi cơ sở / phòng')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['schedule'] })
      showToast(isEn ? 'Location updated successfully.' : 'Đã cập nhật cơ sở thành công.')
      setLocationSession(null)
      setNewLocationId('')
    },
    onError: (err: Error) => {
      showToast(err.message, 'error')
    },
  })

  // Copy Signup Link
  const copySignupLink = (session: CalendarSession) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const url = `${origin}/book/${session.id}`
    navigator.clipboard.writeText(url)
    showToast(isEn ? 'Signup link copied to clipboard!' : 'Đã sao chép link đăng ký vào bộ nhớ tạm!')
    setActiveMenuSessionId(null)
  }

  // Export Schedule to CSV
  const handleExportCsv = () => {
    if (filteredSessions.length === 0) {
      showToast(isEn ? 'No sessions to export.' : 'Không có ca dạy nào để xuất.', 'info')
      return
    }
    const headers = isEn
      ? ['Class Name', 'Date', 'Start Time', 'End Time', 'Instructor', 'Location', 'Capacity', 'Enrolled', 'Status']
      : ['Tên lớp', 'Ngày', 'Giờ bắt đầu', 'Giờ kết thúc', 'Giáo viên', 'Cơ sở', 'Sức chứa', 'Đã đăng ký', 'Trạng thái']
    const rows = filteredSessions.map((s) => [
      `"${s.className.replace(/"/g, '""')}"`,
      `"${toLocalDateString(new Date(s.startsAt))}"`,
      `"${formatTime12(s.startsAt, isEn)}"`,
      `"${formatTime12(s.endsAt, isEn)}"`,
      `"${(s.instructorName || s.teacherName).replace(/"/g, '""')}"`,
      `"${s.locationName.replace(/"/g, '""')}"`,
      s.capacity,
      s.enrolledCount,
      s.status,
    ])
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `schedule_${viewMode}_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showToast(isEn ? 'Schedule exported to CSV.' : 'Đã xuất lịch ra file CSV.')
    setIsActionsMenuOpen(false)
  }

  // Close popup menus when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.dropdown-container')) {
        setActiveMenuSessionId(null)
        setIsActionsMenuOpen(false)
        setIsOptionsOpen(false)
      }
    }
    document.addEventListener('click', handleOutsideClick)
    return () => document.removeEventListener('click', handleOutsideClick)
  }, [])

  // Month Calendar Days Grid
  const monthCalendarDays = useMemo(() => {
    return getMonthCalendarGrid(currentDate.getFullYear(), currentDate.getMonth())
  }, [currentDate])

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday)
      d.setDate(monday.getDate() + i)
      return d
    })
  }, [monday])

  return (
    <div className="space-y-4 font-inter max-w-full text-[var(--text-primary)]">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xl text-sm animate-fade-in border border-[var(--border-default)]">
          {toast.type === 'error' ? (
            <WarningCircle size={18} className="text-[var(--state-danger-text)] shrink-0" />
          ) : (
            <CheckCircle size={18} className="text-[var(--state-success-text)] shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Hidden date input for native picker click */}
      <input
        ref={dateInputRef}
        type="date"
        className="sr-only"
        value={toLocalDateString(currentDate)}
        onChange={(e) => {
          if (e.target.value) {
            setCurrentDate(new Date(e.target.value))
          }
        }}
      />

      {/* ── Top Bar: Title & Primary Actions ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] font-manrope">
          {isEn ? 'Schedule' : 'Lịch học'}
        </h1>

        <div className="flex items-center gap-2.5">
          <Link href="/classes?create=true" className="no-underline">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-semibold rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <Plus size={16} weight="bold" />
              <span>{isEn ? 'New class' : 'Tạo lớp mới'}</span>
            </button>
          </Link>

          {/* Actions Dropdown */}
          <div className="relative dropdown-container">
            <button
              type="button"
              onClick={() => setIsActionsMenuOpen(!isActionsMenuOpen)}
              className="inline-flex items-center gap-1 px-3.5 py-2 bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-sm font-semibold rounded-xl border border-[var(--brand-primary)]/25 transition-all cursor-pointer"
            >
              <span>{isEn ? 'Actions' : 'Thao tác'}</span>
              <DotsThreeVertical size={16} weight="bold" />
            </button>

            {isActionsMenuOpen && (
              <div className="absolute right-0 mt-2 w-52 bg-[var(--bg-surface)] rounded-xl shadow-lg border border-[var(--border-default)] py-1.5 z-40 text-sm">
                <Link
                  href="/classes?create=true&type=private"
                  className="flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] no-underline"
                  onClick={() => setIsActionsMenuOpen(false)}
                >
                  <Lock size={15} />
                  <span>{isEn ? 'New private class' : 'Tạo lớp riêng tư'}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                >
                  <DownloadSimple size={15} />
                  <span>{isEn ? 'Export schedule' : 'Xuất danh sách (CSV)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.print()
                    setIsActionsMenuOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                >
                  <Printer size={15} />
                  <span>{isEn ? 'Print schedule' : 'In lịch dạy'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── View Switcher & Timeframe Row ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: 4-Tab View Switcher (List | Day | Week | Month) */}
        <div className="inline-flex items-center p-1 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-default)]">
          <button
            type="button"
            onClick={() => updateViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              viewMode === 'list'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ListIcon size={14} weight="bold" />
            <span>{isEn ? 'List' : 'Danh sách'}</span>
          </button>
          <button
            type="button"
            onClick={() => updateViewMode('day')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              viewMode === 'day'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CalendarBlank size={14} weight="bold" />
            <span>{isEn ? 'Day' : 'Ngày'}</span>
          </button>
          <button
            type="button"
            onClick={() => updateViewMode('week')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              viewMode === 'week'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Calendar size={14} weight="bold" />
            <span>{isEn ? 'Week' : 'Tuần'}</span>
          </button>
          <button
            type="button"
            onClick={() => updateViewMode('month')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              viewMode === 'month'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CalendarDots size={14} weight="bold" />
            <span>{isEn ? 'Month' : 'Tháng'}</span>
          </button>
        </div>

        {/* Right: List View Timeframe Toggle (Past vs Upcoming) */}
        {viewMode === 'list' && (
          <div className="inline-flex items-center p-1 bg-[var(--bg-surface-muted)] rounded-xl border border-[var(--border-default)]">
            <button
              type="button"
              onClick={() => setTimeframe('past')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                timeframe === 'past'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ArrowLeft size={13} weight="bold" />
              <span>{isEn ? 'Past' : 'Đã diễn ra'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTimeframe('upcoming')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                timeframe === 'upcoming'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{isEn ? 'Upcoming' : 'Sắp diễn ra'}</span>
              <ArrowRight size={13} weight="bold" />
            </button>
          </div>
        )}
      </div>

      {/* ── Main Schedule Card Container ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] shadow-xs overflow-hidden">
        {/* Sub-Tabs Row matching STUVIN 5 Class Types */}
        <div className="px-5 pt-3.5 pb-2.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'All' : 'Tất cả'}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('classes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'classes'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Classes' : 'Lớp học'}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('workshops')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'workshops'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Workshops' : 'Hội thảo'}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('courses')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'courses'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Courses' : 'Khóa học'}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('semesters')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'semesters'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Semesters' : 'Kỳ học'}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('private')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              categoryFilter === 'private'
                ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Private classes' : 'Lớp riêng tư'}
          </button>
        </div>

        {/* Private classes notice banner (STUVIN Parity) */}
        {categoryFilter === 'private' && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <Lock size={15} weight="bold" className="text-[var(--text-secondary)] shrink-0" />
              <span>
                {isEn
                  ? "Private classes don't show on your schedule, so you can distribute the signup link to specific customers."
                  : 'Lớp học riêng tư không hiển thị trên lịch công khai, bạn có thể gửi link đăng ký trực tiếp cho khách hàng cụ thể.'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0 hidden md:inline">
              {isEn ? 'Max participants configured in class setup' : 'Số học viên tối đa được thiết lập khi tạo lớp'}
            </span>
          </div>
        )}

        {/* Toolbar: Date Navigator (if Day/Week/Month), Search, Refresh, Options, Filters */}
        <div className="p-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          {/* Left: Date Navigator in Day/Week/Month */}
          {viewMode !== 'list' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrev}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
                title={isEn ? 'Previous' : 'Trước'}
              >
                <CaretLeft size={16} weight="bold" />
              </button>

              <button
                type="button"
                onClick={() => dateInputRef.current?.showPicker?.()}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] text-xs sm:text-sm font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <CalendarBlank size={16} className="text-[var(--text-muted)]" />
                <span>
                  {viewMode === 'day' &&
                    currentDate.toLocaleDateString(isEn ? 'en-US' : 'vi-VN', {
                      weekday: 'long',
                      month: '2-digit',
                      day: '2-digit',
                      year: 'numeric',
                    })}
                  {viewMode === 'week' &&
                    (isEn
                      ? `Week ${getWeekNumber(monday)}, ${monday.getFullYear()}`
                      : `Tuần ${getWeekNumber(monday)}, ${monday.getFullYear()}`)}
                  {viewMode === 'month' && formatMonthTitle(currentDate, isEn)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
                title={isEn ? 'Next' : 'Tiếp'}
              >
                <CaretRight size={16} weight="bold" />
              </button>
            </div>
          ) : (
            /* Left Search Box in List view */
            <div className="relative w-full sm:w-72">
              <MagnifyingGlass size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search classes...' : 'Tìm kiếm lớp học...'}
                className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
              />
            </div>
          )}

          {/* Right Tools: Search (if not list), Refresh, Options, Filters */}
          <div className="flex items-center gap-2 ml-auto">
            {viewMode !== 'list' && viewMode !== 'month' && (
              <div className="relative w-44 sm:w-64 hidden md:block">
                <MagnifyingGlass size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search classes...' : 'Tìm kiếm lớp...'}
                  className="w-full pl-9 pr-3.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>
            )}

            {/* Refresh Button */}
            <button
              id="btn-schedule-refresh"
              type="button"
              disabled={isRefetching}
              onClick={async () => {
                try {
                  await Promise.all([
                    refetch(),
                    queryClient.invalidateQueries({ queryKey: ['teachers'] }),
                    queryClient.invalidateQueries({ queryKey: ['locations'] }),
                    queryClient.invalidateQueries({ queryKey: ['classes'] }),
                  ])
                  showToast(isEn ? 'Schedule refreshed.' : 'Đã làm mới dữ liệu lịch.')
                } catch {
                  showToast(isEn ? 'Failed to refresh schedule.' : 'Không thể làm mới lịch học.', 'error')
                }
              }}
              className="w-9 h-9 flex items-center justify-center rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer border border-[var(--border-default)] disabled:opacity-60"
              title={isEn ? 'Refresh schedule' : 'Làm mới'}
            >
              <ArrowClockwise size={16} className={isRefetching ? 'animate-spin text-[var(--brand-text)]' : ''} />
            </button>

            {/* Options Dropdown */}
            <div className="relative dropdown-container">
              <button
                id="btn-schedule-options"
                type="button"
                onClick={() => setIsOptionsOpen(!isOptionsOpen)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-xs font-semibold transition-colors cursor-pointer border border-[var(--border-default)]"
              >
                <SlidersHorizontal size={14} />
                <span>{isEn ? 'Options' : 'Tùy chọn'}</span>
              </button>

              {isOptionsOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-[var(--bg-surface)] rounded-xl shadow-lg border border-[var(--border-default)] p-2 z-40 text-xs space-y-1">
                  <label className="flex items-center gap-2.5 px-2.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCancelled}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setShowCancelled(checked)
                        showToast(
                          checked
                            ? isEn
                              ? 'Showing cancelled classes.'
                              : 'Đã bật hiển thị ca đã hủy.'
                            : isEn
                            ? 'Hidden cancelled classes.'
                            : 'Đã ẩn các ca đã hủy.',
                        )
                      }}
                      className="rounded border-[var(--border-strong)] text-[var(--brand-text)] focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>{isEn ? 'Show cancelled classes' : 'Hiển thị ca đã hủy'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentDate(new Date())
                      if (viewMode === 'list') {
                        setTimeframe('upcoming')
                      }
                      setIsOptionsOpen(false)
                      showToast(isEn ? 'Jumped to today.' : 'Đã chuyển về lịch hôm nay.')
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer text-left"
                  >
                    <CalendarBlank size={14} className="text-[var(--text-muted)]" />
                    <span>{isEn ? 'Jump to today' : 'Chuyển về hôm nay'}</span>
                  </button>
                  <div className="border-t border-[var(--border-subtle)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false)
                      handleExportCsv()
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer text-left"
                  >
                    <DownloadSimple size={14} className="text-[var(--text-muted)]" />
                    <span>{isEn ? 'Export schedule (CSV)' : 'Xuất danh sách (CSV)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false)
                      window.print()
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer text-left"
                  >
                    <Printer size={14} className="text-[var(--text-muted)]" />
                    <span>{isEn ? 'Print schedule' : 'In lịch dạy'}</span>
                  </button>
                  {(activeFilterCount > 0 || showCancelled) && (
                    <>
                      <div className="border-t border-[var(--border-subtle)] my-1" />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTeacherId('')
                          setSelectedLocationId('')
                          setStatusFilter('ALL')
                          setCategoryFilter('all')
                          setSelectedClassScheduleId('')
                          setSelectedTag('')
                          setShowCancelled(false)
                          setIsOptionsOpen(false)
                          showToast(isEn ? 'All filters reset.' : 'Đã đặt lại toàn bộ bộ lọc.')
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] rounded-lg cursor-pointer text-left font-medium"
                      >
                        <X size={14} />
                        <span>{isEn ? 'Reset all filters' : 'Đặt lại tất cả bộ lọc'}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Filters Button (STUVIN Brand Indigo Standard) */}
            <button
              id="btn-schedule-filters"
              type="button"
              onClick={() => setIsFilterModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-semibold transition-all cursor-pointer shadow-xs"
            >
              <SlidersHorizontal size={14} weight="bold" />
              <span>{isEn ? 'Filters' : 'Bộ lọc'}</span>
              {activeFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-white text-indigo-600 text-[10px] font-bold flex items-center justify-center">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* ── Active Filter Chips Bar ── */}
        {(activeFilterCount > 0 || showCancelled) && (
          <div className="px-4 py-2.5 bg-[var(--brand-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--text-muted)] font-medium">
              {isEn ? 'Active filters:' : 'Đang lọc theo:'}
            </span>
            {categoryFilter !== 'all' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>{getCategoryLabel(categoryFilter, isEn)}</span>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {selectedClassScheduleId && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>
                  {classesData.find((c) => c.id === selectedClassScheduleId)?.name ||
                    (isEn ? 'Class' : 'Lớp học')}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedClassScheduleId('')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {selectedTag && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>#{selectedTag}</span>
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {selectedTeacherId && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>
                  {teachersData.find((t) => t.id === selectedTeacherId)?.fullName ||
                    (isEn ? 'Instructor' : 'Giáo viên')}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTeacherId('')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {selectedLocationId && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>
                  {locationsData.find((l) => l.id === selectedLocationId)?.name ||
                    (isEn ? 'Location' : 'Cơ sở')}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedLocationId('')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {statusFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/25 font-medium">
                <span>
                  {statusFilter === 'SCHEDULED'
                    ? isEn ? 'Scheduled' : 'Đã lên lịch'
                    : statusFilter === 'ONGOING'
                    ? isEn ? 'Ongoing' : 'Đang diễn ra'
                    : statusFilter === 'COMPLETED'
                    ? isEn ? 'Completed' : 'Đã kết thúc'
                    : statusFilter === 'CANCELLED'
                    ? isEn ? 'Cancelled' : 'Đã hủy'
                    : statusFilter}
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('ALL')}
                  className="hover:text-[var(--brand-primary)] cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            {showCancelled && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)] font-medium">
                <span>{isEn ? 'Including cancelled' : 'Kèm ca đã hủy'}</span>
                <button
                  type="button"
                  onClick={() => setShowCancelled(false)}
                  className="hover:opacity-80 cursor-pointer"
                >
                  <X size={12} weight="bold" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedTeacherId('')
                setSelectedLocationId('')
                setStatusFilter('ALL')
                setCategoryFilter('all')
                setSelectedClassScheduleId('')
                setSelectedTag('')
                setShowCancelled(false)
              }}
              className="text-[var(--brand-text)] hover:text-[var(--brand-primary)] hover:underline font-semibold ml-auto cursor-pointer"
            >
              {isEn ? 'Clear all' : 'Xóa tất cả'}
            </button>
          </div>
        )}

        {/* ── Batch Selection Bar ── */}
        {selectedRowIds.size > 0 && (
          <div className="px-5 py-2.5 bg-[var(--brand-surface)] border-b border-[var(--brand-primary)]/25 flex items-center justify-between text-xs text-[var(--brand-text)]">
            <span className="font-semibold">
              {isEn ? `${selectedRowIds.size} classes selected` : `Đã chọn ${selectedRowIds.size} ca học`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedRowIds(new Set())}
                className="px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer"
              >
                {isEn ? 'Deselect all' : 'Bỏ chọn'}
              </button>
            </div>
          </div>
        )}

        {/* ── Content Views ── */}
        {isLoading ? (
          <div className="py-24 text-center space-y-3">
            <SpinnerGap size={32} className="animate-spin text-[var(--brand-text)] mx-auto" />
            <p className="text-xs text-[var(--text-muted)] font-medium">{isEn ? 'Loading classes...' : 'Đang tải lịch học...'}</p>
          </div>
        ) : filteredSessions.length === 0 && viewMode !== 'month' ? (
          <div className="py-20 text-center space-y-3">
            <CalendarDots size={40} className="text-[var(--text-muted)] mx-auto" />
            <p className="text-sm font-semibold text-[var(--text-secondary)]">
              {isEn ? 'No classes scheduled.' : 'Không có lớp học nào phù hợp.'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {isEn ? 'Try adjusting your filters or date period.' : 'Hãy thử thay đổi bộ lọc hoặc ngày xem lịch.'}
            </p>
            <Link href="/classes?create=true" className="inline-block mt-2">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg shadow-xs"
              >
                <Plus size={14} weight="bold" />
                <span>{isEn ? 'Schedule class' : 'Tạo lớp ngay'}</span>
              </button>
            </Link>
          </div>
        ) : viewMode === 'list' ? (
          /* ══════════════ LIST VIEW (Image 1 Parity) ══════════════ */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider bg-[var(--bg-surface)]">
                  <th className="py-3.5 pl-5 pr-3 w-10">
                    <input
                      type="checkbox"
                      checked={selectedRowIds.size === filteredSessions.length && filteredSessions.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded border-[var(--border-strong)] text-[var(--brand-text)] focus:ring-indigo-500 cursor-pointer"
                    />
                  </th>
                  <th className="py-3.5 px-3 underline cursor-pointer hover:text-[var(--text-primary)]">
                    {isEn ? 'Date' : 'Ngày'}
                  </th>
                  <th className="py-3.5 px-4">{isEn ? 'Class name' : 'Tên lớp'}</th>
                  <th className="py-3.5 px-4">{isEn ? 'Instructor' : 'Giáo viên'}</th>
                  <th className="py-3.5 px-4">{isEn ? 'Location' : 'Cơ sở'}</th>
                  <th className="py-3.5 px-4">{isEn ? 'Signups' : 'Đăng ký'}</th>
                  <th className="py-3.5 pr-5 pl-2 text-right w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
                {filteredSessions.map((session) => {
                  const isChecked = selectedRowIds.has(session.id)
                  const isMenuOpen = activeMenuSessionId === session.id
                  const instructorName =
                    session.instructorName || session.teacherName || (isEn ? 'Unassigned' : 'Chưa phân công')

                  return (
                    <tr
                      key={session.id}
                      className="hover:bg-[var(--bg-surface-hover)] transition-colors group cursor-pointer"
                      onClick={(e) => {
                        const target = e.target as HTMLElement
                        if (target.closest('input[type="checkbox"]') || target.closest('button')) return
                        setSelectedSessionId(session.id)
                      }}
                    >
                      {/* Checkbox */}
                      <td className="py-3.5 pl-5 pr-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectRow(session.id)}
                          className="rounded border-[var(--border-strong)] text-[var(--brand-text)] focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>

                      {/* Date & Time with Blue Calendar Icon */}
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-[var(--brand-surface)] border border-[var(--brand-primary)]/25 flex items-center justify-center shrink-0 text-[var(--brand-text)]">
                            <CalendarBlank size={16} weight="bold" />
                          </div>
                          <div>
                            <p className="font-semibold text-[var(--text-primary)] leading-tight">
                              {formatDateRow(session.startsAt, isEn)}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                              {formatTime12(session.startsAt, isEn)} - {formatTime12(session.endsAt, isEn)}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Class name */}
                      <td className="py-3.5 px-4 font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-text)] transition-colors">
                        <div className="flex items-center gap-2">
                          <span>{session.className}</span>
                          {renderSessionTypeBadge(session, isEn)}
                        </div>
                      </td>

                      {/* Instructor (Underlined Link) */}
                      <td className="py-3.5 px-4">
                        <span className="text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--brand-primary)] font-medium">
                          {instructorName}
                        </span>
                      </td>

                      {/* Location with Purple Pin Icon */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <MapPin size={14} className="text-[var(--brand-text)] shrink-0" weight="fill" />
                          <span className="truncate max-w-[180px]">{session.locationName}</span>
                        </div>
                      </td>

                      {/* Signups with Users Icon & Megaphone Badge */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                            <Users size={14} className="text-[var(--text-muted)]" />
                            <span>
                              {session.enrolledCount}/{session.capacity}
                            </span>
                          </span>
                          <span
                            className="text-[var(--brand-text)] bg-[var(--brand-surface)] p-1 rounded-md"
                            title={isEn ? 'Broadcast / Notification' : 'Thông báo lớp học'}
                          >
                            <MegaphoneSimple size={13} weight="fill" />
                          </span>
                          {resolveSessionCategory(session) === 'private' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                copySignupLink(session)
                              }}
                              className="text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] p-1 rounded-md transition-colors cursor-pointer"
                              title={
                                isEn
                                  ? 'Copy signup link to distribute to specific customers'
                                  : 'Sao chép link đăng ký để gửi cho học viên chỉ định'
                              }
                            >
                              <LinkIcon size={13} />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* 3-dots Menu Button */}
                      <td className="py-3.5 pr-5 pl-2 text-right relative dropdown-container" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setActiveMenuSessionId(isMenuOpen ? null : session.id)}
                          className="w-8 h-8 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer ml-auto"
                        >
                          <DotsThreeVertical size={18} weight="bold" />
                        </button>

                        {/* STUVIN-Style 3-Dots Action Dropdown Menu */}
                        {isMenuOpen && (
                          <div className="absolute right-5 top-10 w-52 bg-[var(--bg-surface)] rounded-xl shadow-xl border border-[var(--border-default)] py-1.5 z-50 text-left text-xs divide-y divide-[var(--border-subtle)]">
                            <div className="py-1">
                              <Link
                                href={`/classes/${session.classScheduleId}`}
                                className="flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] no-underline"
                                onClick={() => setActiveMenuSessionId(null)}
                              >
                                <PencilSimple size={14} />
                                <span>{isEn ? 'Edit this class' : 'Chỉnh sửa lớp này'}</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  cancelSessionMutation.mutate(session)
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                              >
                                <EyeSlash size={14} />
                                <span>{isEn ? 'Un-publish class' : 'Gỡ xuất bản lớp'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  showToast(isEn ? 'Tag editor opened.' : 'Chỉnh sửa thẻ tag.')
                                  setActiveMenuSessionId(null)
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                              >
                                <Tag size={14} />
                                <span>{isEn ? 'Edit tags' : 'Chỉnh sửa thẻ'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSubstituteSession(session)
                                  setSubstituteTeacherId(session.instructorProfileId || session.teacherId || '')
                                  setActiveMenuSessionId(null)
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                              >
                                <UserSwitch size={14} />
                                <span>{isEn ? 'Change instructor' : 'Đổi giáo viên'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLocationSession(session)
                                  setNewLocationId(session.locationId || '')
                                  setActiveMenuSessionId(null)
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                              >
                                <MapPin size={14} />
                                <span>{isEn ? 'Change location' : 'Đổi cơ sở / phòng'}</span>
                              </button>
                              <Link
                                href={`/classes?duplicate=${session.classScheduleId}`}
                                className="flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] no-underline"
                                onClick={() => setActiveMenuSessionId(null)}
                              >
                                <Copy size={14} />
                                <span>{isEn ? 'Duplicate class' : 'Nhân bản lớp học'}</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => copySignupLink(session)}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                              >
                                <LinkIcon size={14} />
                                <span>{isEn ? 'Copy class signup link' : 'Sao chép link đăng ký'}</span>
                              </button>
                            </div>

                            <div className="py-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(isEn ? 'Are you sure you want to cancel this class session?' : 'Bạn có chắc chắn muốn hủy ca học này không?')) {
                                    cancelSessionMutation.mutate(session)
                                  }
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-left cursor-pointer font-medium"
                              >
                                <X size={14} />
                                <span>{isEn ? 'Cancel class' : 'Hủy ca học'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(isEn ? 'Are you sure you want to delete this session permanently?' : 'Bạn có chắc chắn muốn xóa ca học này vĩnh viễn không?')) {
                                    deleteSessionMutation.mutate(session)
                                  }
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-left cursor-pointer font-medium"
                              >
                                <Trash size={14} />
                                <span>{isEn ? 'Delete class' : 'Xóa ca học'}</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : viewMode === 'day' ? (
          /* ══════════════ DAY VIEW (Image 2 Parity) ══════════════ */
          <div>
            {/* Header / Summary Bar for the Date */}
            <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between text-xs bg-[var(--bg-surface-muted)]">
              <div className="flex items-center gap-6">
                <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-elevated)] font-semibold text-[var(--text-primary)]">
                  {formatDayHeader(dateStr, isEn)}
                </span>
                <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] hidden sm:inline">
                  {isEn ? 'Class name' : 'Tên lớp'}
                </span>
              </div>
              <div className="flex items-center gap-5 text-[var(--text-secondary)] font-semibold">
                <span className="flex items-center gap-1">
                  <Users size={14} className="text-[var(--text-muted)]" />
                  <span>
                    {filteredSessions.reduce((acc, s) => acc + s.enrolledCount, 0)}/
                    {filteredSessions.reduce((acc, s) => acc + s.capacity, 0)}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <Check size={14} className="text-[var(--state-success-text)]" />
                  <span>
                    {filteredSessions.reduce((acc, s) => acc + (s.attendedCount || 0), 0)}/
                    {filteredSessions.reduce((acc, s) => acc + s.enrolledCount, 0)}
                  </span>
                </span>
              </div>
            </div>

            {/* List of sessions for this day */}
            <div className="divide-y divide-[var(--border-subtle)]">
              {filteredSessions.map((session) => (
                <div
                  key={session.id}
                  onClick={() => setSelectedSessionId(session.id)}
                  className="px-5 py-3.5 flex items-center justify-between hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer group text-xs"
                >
                  <div className="flex items-center gap-3 sm:gap-6 flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)] shrink-0 w-36">
                      <CalendarBlank size={15} className="text-[var(--brand-text)] shrink-0" />
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatTime12(session.startsAt, isEn)} - {formatTime12(session.endsAt, isEn)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-text)] transition-colors truncate max-w-[260px]">
                      <span className="truncate">{session.className}</span>
                      {renderSessionTypeBadge(session, isEn)}
                    </div>

                    <div className="text-[var(--text-secondary)] underline underline-offset-2 truncate max-w-[150px] hidden md:block">
                      {session.instructorName || session.teacherName}
                    </div>

                    <div className="flex items-center gap-1 text-[var(--text-muted)] truncate max-w-[160px] hidden lg:flex">
                      <MapPin size={13} className="text-[var(--brand-text)] shrink-0" weight="fill" />
                      <span className="truncate">{session.locationName}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                      <Users size={14} className="text-[var(--text-muted)]" />
                      <span>
                        {session.enrolledCount}/{session.capacity}
                      </span>
                    </span>
                    <span className="text-[var(--brand-text)] bg-[var(--brand-surface)] p-1 rounded-md">
                      <MegaphoneSimple size={13} weight="fill" />
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setActiveMenuSessionId(activeMenuSessionId === session.id ? null : session.id)
                      }}
                      className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <DotsThreeVertical size={16} weight="bold" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : viewMode === 'week' ? (
          /* ══════════════ WEEK VIEW (Image 3 Parity - Grouped by Day) ══════════════ */
          <div>
            {weekDays.map((dayDate) => {
              const dayKey = toLocalDateString(dayDate)
              const daySessions = sessionsByDate.get(dayKey) || []
              if (daySessions.length === 0) return null

              const totalEnrolled = daySessions.reduce((acc, s) => acc + s.enrolledCount, 0)
              const totalCapacity = daySessions.reduce((acc, s) => acc + s.capacity, 0)
              const totalAttended = daySessions.reduce((acc, s) => acc + (s.attendedCount || 0), 0)

              return (
                <div key={dayKey} className="border-b last:border-b-0 border-[var(--border-subtle)]">
                  {/* Group Header for Date */}
                  <div className="px-5 py-3 bg-[var(--bg-surface-muted)] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-6">
                      <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-elevated)] font-semibold text-[var(--text-primary)]">
                        {formatDayHeader(dayKey, isEn)}
                      </span>
                      <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] hidden sm:inline">
                        {isEn ? 'Class name' : 'Tên lớp'}
                      </span>
                    </div>

                    <div className="flex items-center gap-5 text-[var(--text-secondary)] font-semibold">
                      <span className="flex items-center gap-1">
                        <Users size={14} className="text-[var(--text-muted)]" />
                        <span>
                          {totalEnrolled}/{totalCapacity}
                        </span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Check size={14} className="text-[var(--state-success-text)]" />
                        <span>
                          {totalAttended}/{totalEnrolled}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Sessions under this day */}
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {daySessions.map((session) => (
                      <div
                        key={session.id}
                        onClick={() => setSelectedSessionId(session.id)}
                        className="px-5 py-3.5 flex items-center justify-between hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer group text-xs"
                      >
                        <div className="flex items-center gap-3 sm:gap-6 flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-[var(--text-secondary)] shrink-0 w-36">
                            <CalendarBlank size={15} className="text-[var(--brand-text)] shrink-0" />
                            <span className="font-medium text-[var(--text-primary)]">
                              {formatTime12(session.startsAt, isEn)} - {formatTime12(session.endsAt, isEn)}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-text)] transition-colors truncate max-w-[260px]">
                            <span className="truncate">{session.className}</span>
                            {renderSessionTypeBadge(session, isEn)}
                          </div>

                          <div className="text-[var(--text-secondary)] underline underline-offset-2 truncate max-w-[150px] hidden md:block">
                            {session.instructorName || session.teacherName}
                          </div>

                          <div className="flex items-center gap-1 text-[var(--text-muted)] truncate max-w-[160px] hidden lg:flex">
                            <MapPin size={13} className="text-[var(--brand-text)] shrink-0" weight="fill" />
                            <span className="truncate">{session.locationName}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                            <Users size={14} className="text-[var(--text-muted)]" />
                            <span>
                              {session.enrolledCount}/{session.capacity}
                            </span>
                          </span>
                          <span className="text-[var(--brand-text)] bg-[var(--brand-surface)] p-1 rounded-md">
                            <MegaphoneSimple size={13} weight="fill" />
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setActiveMenuSessionId(activeMenuSessionId === session.id ? null : session.id)
                            }}
                            className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            <DotsThreeVertical size={16} weight="bold" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* ══════════════ MONTH VIEW (Image 4 Parity - Calendar Grid) ══════════════ */
          <div>
            {/* 7 Day Names Header: Sun, Mon, Tue, Wed, Thu, Fri, Sat */}
            <div className="grid grid-cols-7 border-b border-[var(--border-default)] bg-[var(--bg-surface)] text-center text-xs font-semibold text-[var(--text-secondary)] py-2.5">
              <div>{isEn ? 'Sun' : 'CN'}</div>
              <div>{isEn ? 'Mon' : 'T2'}</div>
              <div>{isEn ? 'Tue' : 'T3'}</div>
              <div>{isEn ? 'Wed' : 'T4'}</div>
              <div>{isEn ? 'Thu' : 'T5'}</div>
              <div>{isEn ? 'Fri' : 'T6'}</div>
              <div>{isEn ? 'Sat' : 'T7'}</div>
            </div>

            {/* Calendar Cells Grid */}
            <div className="grid grid-cols-7 border-collapse divide-x divide-y divide-[var(--border-subtle)]">
              {monthCalendarDays.map((dayDate, idx) => {
                const dayKey = toLocalDateString(dayDate)
                const isCurrentMonth = dayDate.getMonth() === currentDate.getMonth()
                const isToday = toLocalDateString(new Date()) === dayKey
                const daySessions = sessionsByMonthDate.get(dayKey) || []

                return (
                  <div
                    key={idx}
                    className={`min-h-[120px] sm:min-h-[135px] p-1.5 sm:p-2 flex flex-col justify-between transition-colors ${
                      isCurrentMonth ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                    }`}
                  >
                    {/* Top Row: Date Number */}
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-xs font-semibold ${
                          isToday
                            ? 'text-[var(--brand-text)] font-bold'
                            : isCurrentMonth
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {dayDate.getDate()}
                      </span>
                    </div>

                    {/* Events list inside cell */}
                    <div className="space-y-1.5 flex-1 overflow-y-auto max-h-[100px]">
                      {daySessions.map((session) => (
                        <div
                          key={session.id}
                          onClick={() => setSelectedSessionId(session.id)}
                          className="p-1.5 rounded-lg bg-[var(--brand-surface)] border border-[var(--brand-primary)]/25 hover:bg-[var(--brand-primary)]/20 hover:shadow-xs transition-all cursor-pointer group"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-text)] truncate leading-tight">
                              {session.className}
                            </span>
                            <MegaphoneSimple size={11} className="text-[var(--brand-text)] shrink-0" weight="fill" />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-[var(--brand-text)] mt-1 font-medium">
                            <span>{formatTime12(session.startsAt, isEn)}</span>
                            <span className="flex items-center gap-0.5">
                              <Users size={10} />
                              <span>
                                {session.enrolledCount}/{session.capacity}
                              </span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* ── Slide-Over / Modal: Filters ── */}
      {isFilterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-default)] w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="font-bold text-[var(--text-primary)] text-base flex items-center gap-2">
                <SlidersHorizontal size={18} className="text-[var(--brand-text)]" />
                <span>{isEn ? 'Filter Schedule' : 'Bộ lọc lịch học'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsFilterModalOpen(false)}
                className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Class Type Filter (All 5 STUVIN Class Types) */}
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Class type' : 'Loại hình lớp học'}
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    const nextCat = e.target.value as CategoryFilter
                    setCategoryFilter(nextCat)
                    setSelectedClassScheduleId('')
                  }}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="all">{isEn ? 'All class types' : 'Tất cả loại hình lớp'}</option>
                  <option value="classes">{isEn ? 'Classes' : 'Lớp học'}</option>
                  <option value="workshops">{isEn ? 'Workshops' : 'Hội thảo / Chuyên đề'}</option>
                  <option value="courses">{isEn ? 'Courses' : 'Khóa học'}</option>
                  <option value="semesters">{isEn ? 'Semesters' : 'Kỳ học / Học kỳ'}</option>
                  <option value="private">{isEn ? 'Private classes' : 'Lớp riêng tư'}</option>
                </select>
              </div>

              {/* Specific Class Template Filter */}
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Class template' : 'Lớp học cụ thể'}
                </label>
                <select
                  value={selectedClassScheduleId}
                  onChange={(e) => setSelectedClassScheduleId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="">{isEn ? 'All classes' : 'Tất cả các lớp học'}</option>
                  {filteredClassTemplates.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tag Filter */}
              {availableTags.length > 0 && (
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                    {isEn ? 'Tag' : 'Thẻ phân loại'}
                  </label>
                  <select
                    value={selectedTag}
                    onChange={(e) => setSelectedTag(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                  >
                    <option value="">{isEn ? 'All tags' : 'Tất cả thẻ phân loại'}</option>
                    {availableTags.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Instructor Filter */}
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Instructor' : 'Giáo viên hướng dẫn'}
                </label>
                <select
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="">{isEn ? 'All instructors' : 'Tất cả giáo viên'}</option>
                  {teachersData.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              {/* Location Filter */}
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Location' : 'Cơ sở / Chi nhánh'}
                </label>
                <select
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="">{isEn ? 'All locations' : 'Tất cả chi nhánh'}</option>
                  {locationsData.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Status' : 'Trạng thái lớp'}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    const nextStatus = e.target.value
                    setStatusFilter(nextStatus)
                    if (nextStatus === 'CANCELLED') {
                      setShowCancelled(true)
                    }
                  }}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="ALL">{isEn ? 'All statuses' : 'Tất cả trạng thái'}</option>
                  <option value="SCHEDULED">{isEn ? 'Scheduled' : 'Đã lên lịch'}</option>
                  <option value="ONGOING">{isEn ? 'Ongoing' : 'Đang diễn ra'}</option>
                  <option value="COMPLETED">{isEn ? 'Completed' : 'Đã kết thúc'}</option>
                  <option value="CANCELLED">{isEn ? 'Cancelled' : 'Đã hủy'}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => {
                  setSelectedTeacherId('')
                  setSelectedLocationId('')
                  setStatusFilter('ALL')
                  setCategoryFilter('all')
                  setSelectedClassScheduleId('')
                  setSelectedTag('')
                  setShowCancelled(false)
                  showToast(isEn ? 'Filters reset to default.' : 'Đã đặt lại bộ lọc mặc định.')
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium cursor-pointer"
              >
                {isEn ? 'Reset all' : 'Đặt lại mặc định'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsFilterModalOpen(false)
                  showToast(isEn ? 'Filters applied.' : 'Đã áp dụng bộ lọc.')
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl shadow-xs cursor-pointer"
              >
                {isEn ? 'Apply filters' : 'Áp dụng bộ lọc'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Substitute Instructor Modal ── */}
      {substituteSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-default)] w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="font-bold text-[var(--text-primary)] text-base">{isEn ? 'Change Instructor' : 'Thay đổi giáo viên đứng lớp'}</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{substituteSession.className}</p>
              </div>
              <button
                type="button"
                onClick={() => setSubstituteSession(null)}
                className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Select substitute instructor' : 'Chọn giáo viên thay thế'}
                </label>
                <select
                  value={substituteTeacherId}
                  onChange={(e) => setSubstituteTeacherId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="">{isEn ? '-- Select instructor --' : '-- Chọn giáo viên --'}</option>
                  <option value="__RESET__">{isEn ? '↺ Reset to original instructor' : '↺ Khôi phục giáo viên mặc định'}</option>
                  {teachersData.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Reason for change (optional)' : 'Lý do thay đổi (tùy chọn)'}
                </label>
                <input
                  type="text"
                  value={substituteReason}
                  onChange={(e) => setSubstituteReason(e.target.value)}
                  placeholder={isEn ? 'e.g. Schedule conflict, sick leave' : 'VD: Bận lịch đột xuất, nghỉ phép'}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => setSubstituteSession(null)}
                className="px-3.5 py-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] font-medium"
              >
                {isEn ? 'Cancel' : 'Hủy bỏ'}
              </button>
              <button
                type="button"
                disabled={!substituteTeacherId || substituteMutation.isPending}
                onClick={() =>
                  substituteMutation.mutate({
                    sessionId: substituteSession.id,
                    teacherId: substituteTeacherId,
                    reason: substituteReason,
                  })
                }
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl shadow-xs disabled:opacity-50"
              >
                {substituteMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : isEn ? 'Save change' : 'Xác nhận đổi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Change Location Modal ── */}
      {locationSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-default)] w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="font-bold text-[var(--text-primary)] text-base">{isEn ? 'Change Location / Room' : 'Thay đổi cơ sở / phòng tập'}</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{locationSession.className}</p>
              </div>
              <button
                type="button"
                onClick={() => setLocationSession(null)}
                className="w-7 h-7 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Select Location' : 'Chọn cơ sở'}
                </label>
                <select
                  value={newLocationId}
                  onChange={(e) => setNewLocationId(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-[var(--text-primary)] bg-[var(--bg-surface)]"
                >
                  <option value="">{isEn ? '-- Select location --' : '-- Chọn chi nhánh --'}</option>
                  {locationsData.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => setLocationSession(null)}
                className="px-3.5 py-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] font-medium"
              >
                {isEn ? 'Cancel' : 'Hủy bỏ'}
              </button>
              <button
                type="button"
                disabled={!newLocationId || changeLocationMutation.isPending}
                onClick={() =>
                  changeLocationMutation.mutate({
                    session: locationSession,
                    locationId: newLocationId,
                  })
                }
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl shadow-xs disabled:opacity-50"
              >
                {changeLocationMutation.isPending ? (isEn ? 'Saving...' : 'Đang lưu...') : isEn ? 'Save' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Slide-Over Class Roster Drawer ── */}
      <ClassRosterSheet
        sessionId={selectedSessionId}
        isOpen={Boolean(selectedSessionId)}
        onClose={() => setSelectedSessionId(null)}
      />
    </div>
  )
}

export default function SchedulePage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-xs text-[var(--text-muted)]">
          {isEn ? 'Loading schedule interface...' : 'Đang tải giao diện lịch học...'}
        </div>
      }
    >
      <ScheduleContent />
    </Suspense>
  )
}
