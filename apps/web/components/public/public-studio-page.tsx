'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import Link from 'next/link'
import {
  Clock,
  MapPin,
  User,
  CaretLeft,
  CaretRight,
  CaretDown,
  List,
  Calendar,
  CheckCircle,
  Gift,
  Tag,
  QrCode,
  Copy,
  Check,
  X,
} from '@phosphor-icons/react'
import { formatCurrencyAmount } from '@stuvin/organization/org-preferences'
import {
  PublicAppointmentsView,
  type PublicAppointmentServiceItem,
} from './public-appointments-view'
import { PublicStudioHeader } from './public-studio-header'
import { useLocale } from 'next-intl'

interface Teacher {
  id: string
  fullName: string
  avatarUrl?: string | null
  specialties?: string[]
  bio?: string | null
}

interface Location {
  id: string
  name: string
  address?: string | null
}

interface ClassSessionItem {
  id: string
  classScheduleId: string
  name: string
  description: string
  startsAt: string
  endsAt: string
  durationMinutes: number
  teacherId: string
  teacherName: string
  teacherAvatar?: string | null
  teacherBio?: string | null
  locationId?: string | null
  locationName: string
  locationAddress: string
  priceAmount: number
  currency: string
  maxCapacity: number
  enrolledCount: number
  spotsLeft: number
  status: string
  classType?: string
  tags?: string[]
  bannerImageUrl?: string | null
}

interface OfferingItem {
  id: string
  name: string
  description: string
  type: string
  price: number
  currency: string
}

interface PublicStudioData {
  organization: {
    id: string
    name: string
    slug: string
    logo?: string | null
    bio?: string | null
    address: string
    phone: string
    email: string
    openingHours?: string
    website?: string
    instagram?: string
    facebook?: string
    amenities?: string[]
    timezone: string
    currency: string
    locale?: string
    hideBranding?: boolean
  }
  selectedDate: string
  teachers: Teacher[]
  locations: Location[]
  sessions: ClassSessionItem[]
  upcomingSessions?: ClassSessionItem[]
  datesWithSessions?: string[]
  offerings?: OfferingItem[]
  availableClassTypes?: string[]
  allTags?: string[]
  appointmentServices?: PublicAppointmentServiceItem[]
}

interface CheckoutSuccessData {
  invoiceId?: string
  paymentCode?: string
  totalAmount?: number
  amount?: number
  currency?: string
  vietqr?: {
    qrUrl?: string
    bankAccount?: string
    bankCode?: string
    accountName?: string
  }
  qrUrl?: string
  bankAccount?: string
  bankCode?: string
  accountName?: string
  transferContent?: string
}

interface PublicStudioPageProps {
  initialData?: PublicStudioData | null
  slug?: string
}

const MONTH_NAMES_VI = [
  'THÁNG 1', 'THÁNG 2', 'THÁNG 3', 'THÁNG 4', 'THÁNG 5', 'THÁNG 6',
  'THÁNG 7', 'THÁNG 8', 'THÁNG 9', 'THÁNG 10', 'THÁNG 11', 'THÁNG 12',
]

const MONTH_NAMES_EN = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
]

const DAYS_SHORT_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const DAYS_SHORT_EN = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const DAYS_WEEK_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const DAYS_WEEK_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

const DAY_FULL_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const DAY_FULL_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const MONTH_FULL_VI = ['tháng 1', 'tháng 2', 'tháng 3', 'tháng 4', 'tháng 5', 'tháng 6', 'tháng 7', 'tháng 8', 'tháng 9', 'tháng 10', 'tháng 11', 'tháng 12']
const MONTH_FULL_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']


function getTodayInTimezone(timezone: string = 'Asia/Ho_Chi_Minh'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  } catch {
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
}

function getLocalDateInTimezone(date: Date, timeZone: string = 'Asia/Ho_Chi_Minh'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

function formatDaySectionHeader(dateIso: string, timezone: string, isVi: boolean, todayStr: string): string {
  const localDateStr = getLocalDateInTimezone(new Date(dateIso), timezone)
  const parts = localDateStr.split('-')
  if (parts.length !== 3) return localDateStr
  const y = parseInt(parts[0]!, 10)
  const m = parseInt(parts[1]!, 10) - 1
  const d = parseInt(parts[2]!, 10)
  const dateObj = new Date(Date.UTC(y, m, d))
  const dayIndex = dateObj.getUTCDay()

  const isToday = localDateStr === todayStr
  const isFuture = localDateStr > todayStr

  if (isVi) {
    const dayName = DAY_FULL_VI[dayIndex] || ''
    const monthName = MONTH_FULL_VI[m] || `tháng ${m + 1}`
    const prefix = isToday ? 'HÔM NAY, ' : isFuture ? 'TỚI: ' : ''
    return `${prefix}${dayName}, ${d} ${monthName}`.toUpperCase()
  } else {
    const dayName = DAY_FULL_EN[dayIndex] || ''
    const monthName = MONTH_NAMES_EN[m] || ''
    const prefix = isToday ? 'TODAY, ' : isFuture ? 'NEXT ' : ''
    return `${prefix}${dayName}, ${monthName} ${d}`.toUpperCase()
  }
}

function formatDeterministicTime(isoStr: string, timezone: string = 'Asia/Ho_Chi_Minh'): string {
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d)
  } catch {
    let hours = d.getUTCHours() + 7
    if (hours >= 24) hours -= 24
    const minutes = d.getUTCMinutes()
    const ampm = hours >= 12 ? 'PM' : 'AM'
    const displayHours = hours % 12 || 12
    const displayMinutes = String(minutes).padStart(2, '0')
    return `${displayHours}:${displayMinutes} ${ampm}`
  }
}

function formatDeterministicDate(isoStr: string, isVi: boolean, timezone: string = 'Asia/Ho_Chi_Minh'): string {
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return ''
  try {
    const formatted = new Intl.DateTimeFormat(isVi ? 'vi-VN' : 'en-US', {
      timeZone: timezone,
      weekday: 'long',
      year: 'numeric',
      month: isVi ? 'numeric' : 'long',
      day: 'numeric',
    }).format(d)
    return formatted.charAt(0).toUpperCase() + formatted.slice(1)
  } catch {
    const y = d.getFullYear()
    const m = d.getMonth()
    const dt = d.getDate()
    const dayIndex = d.getDay()
    if (isVi) {
      return `${DAY_FULL_VI[dayIndex]}, ${dt} ${MONTH_FULL_VI[m]}, ${y}`
    }
    return `${DAY_FULL_EN[dayIndex]}, ${MONTH_FULL_EN[m]} ${dt}, ${y}`
  }
}

const TIME_SLOTS = ['08:00', '09:30', '11:00', '14:00', '15:30', '17:00', '18:30', '20:00']

function getClassTypeBadge(type: string | undefined, isVi: boolean): string {
  const t = (type || 'CLASS').toUpperCase()
  if (t === 'CLASS') return isVi ? 'LỚP HỌC' : 'CLASS'
  if (t === 'WORKSHOP') return 'WORKSHOP'
  if (t === 'COURSE') return isVi ? 'KHÓA HỌC' : 'COURSE'
  if (t === 'SEMESTER') return isVi ? 'KỲ HỌC' : 'SEMESTER'
  return t
}

function getOfferingTypeBadge(type: string, isVi: boolean): string {
  if (!isVi) return type
  switch (type) {
    case 'MEMBERSHIP': return 'GÓI HỘI VIÊN'
    case 'CREDIT_PACK':
    case 'PACKAGE': return 'GÓI BUỔI TẬP'
    case 'SERVICE': return 'DỊCH VỤ'
    case 'GIFT_CARD':
    case 'GIFT_VOUCHER': return 'THẺ QUÀ TẶNG'
    case 'RETAIL_PRODUCT':
    case 'PRODUCT': return 'SẢN PHẨM'
    default: return type
  }
}

export function PublicStudioPage({ initialData, slug }: PublicStudioPageProps) {
  const [data, setData] = useState<PublicStudioData | null>(initialData || null)
  const [loading, setLoading] = useState(!initialData)

  const intlLocale = useLocale()
  const [cookieLocale, setCookieLocale] = useState<string | null>(null)
  useEffect(() => {
    const match = document.cookie.match(/(?:^|;\s*)stuvin_locale=([^;]+)/)
    if (match?.[1]) {
      setCookieLocale(match[1])
    }
  }, [intlLocale])

  const studioLocale = (data?.organization?.locale || initialData?.organization?.locale || 'vi-VN').toLowerCase()
  const isVi = useMemo(() => {
    const effective = cookieLocale || intlLocale
    if (effective) {
      return effective === 'vi' || effective.startsWith('vi')
    }
    return studioLocale.startsWith('vi') || studioLocale.includes('vn')
  }, [cookieLocale, intlLocale, studioLocale])

  const studioTimezone = data?.organization?.timezone || initialData?.organization?.timezone || 'Asia/Ho_Chi_Minh'
  const todayDateString = useMemo(() => getTodayInTimezone(studioTimezone), [studioTimezone])

  const [selectedDate, setSelectedDate] = useState(() => {
    return initialData?.selectedDate || getTodayInTimezone(initialData?.organization?.timezone || 'Asia/Ho_Chi_Minh')
  })

  // Default to 'today' tab
  const [filterScope, setFilterScope] = useState<'all' | 'today' | 'date'>('today')

  const [currentYear, setCurrentYear] = useState(() => {
    const dateToUse = initialData?.selectedDate || getTodayInTimezone(initialData?.organization?.timezone || 'Asia/Ho_Chi_Minh')
    const [y] = dateToUse.split('-').map(Number)
    return y || new Date().getFullYear()
  })

  const [currentMonth, setCurrentMonth] = useState(() => {
    const dateToUse = initialData?.selectedDate || getTodayInTimezone(initialData?.organization?.timezone || 'Asia/Ho_Chi_Minh')
    const [, m] = dateToUse.split('-').map(Number)
    return m ? m - 1 : new Date().getMonth()
  })

  const [viewMode, setViewMode] = useState<'week' | 'month'>('month')
  const [selectedClassType, setSelectedClassType] = useState<string>('CLASS')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState<boolean>(false)
  const [bioModalTeacher, setBioModalTeacher] = useState<Teacher | null>(null)
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('')
  const [selectedLocationId, setSelectedLocationId] = useState<string>('')
  const [currentPage, setCurrentPage] = useState<number>(1)

  const CATEGORY_TABS_CONFIG = useMemo(() => [
    { key: 'CLASS', labelEn: 'Class', labelVi: 'Lớp học' },
    { key: 'WORKSHOP', labelEn: 'Workshop', labelVi: 'Workshop' },
    { key: 'COURSE', labelEn: 'Course', labelVi: 'Khóa học' },
    { key: 'SEMESTER', labelEn: 'Semester', labelVi: 'Kỳ học' },
  ], [])

  const availableTabs = useMemo(() => {
    const rawTypes = data?.availableClassTypes && data.availableClassTypes.length > 0
      ? data.availableClassTypes
      : ['CLASS']
    const matching = CATEGORY_TABS_CONFIG.filter((t) => rawTypes.includes(t.key))
    return matching.length > 0 ? matching : [CATEGORY_TABS_CONFIG[0]!]
  }, [data?.availableClassTypes, CATEGORY_TABS_CONFIG])

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.key === selectedClassType)) {
      setSelectedClassType(availableTabs[0]!.key)
    }
  }, [availableTabs, selectedClassType])

  // Main top tabs: Class Schedule | Book Appointments (STUVIN parity)
  const hasAppointmentServices = Boolean(
    data?.appointmentServices && data.appointmentServices.length > 0,
  )
  const [activeMainTab, setActiveMainTab] = useState<'schedule' | 'appointments'>('schedule')

  const [selectedOffering, setSelectedOffering] = useState<OfferingItem | null>(null)
  const [checkoutFirstName, setCheckoutFirstName] = useState('')
  const [checkoutLastName, setCheckoutLastName] = useState('')
  const [checkoutEmail, setCheckoutEmail] = useState('')
  const [checkoutPhone, setCheckoutPhone] = useState('')
  const [checkoutNotes, setCheckoutNotes] = useState('')
  const [aptTeacherId, setAptTeacherId] = useState('')
  const [aptDate, setAptDate] = useState(() => initialData?.selectedDate || new Date().toISOString().slice(0, 10))
  const [aptTime, setAptTime] = useState('09:30')
  const [giftRecipient, setGiftRecipient] = useState('')
  const [giftMessage, setGiftMessage] = useState('')
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [checkoutSuccessData, setCheckoutSuccessData] = useState<CheckoutSuccessData | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)

  const isInitialMount = React.useRef(true)

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      if (initialData) return
    }

    async function fetchSchedule() {
      setLoading(true)
      try {
        const query = new URLSearchParams()
        if (slug) query.set('slug', slug)
        query.set('date', selectedDate)
        if (selectedTeacherId) query.set('teacherId', selectedTeacherId)
        if (selectedLocationId) query.set('locationId', selectedLocationId)

        const res = await fetch(`/api/public/schedule?${query.toString()}`)
        if (res.ok) {
          const json = await res.json()
          setData(json)
        }
      } catch (err) {
        console.error('Failed to load schedule:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchSchedule()
  }, [selectedDate, selectedTeacherId, selectedLocationId, slug, initialData])

  const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay()
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate()
  const prevMonthDays = new Date(currentYear, currentMonth, 0).getDate()

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11)
      setCurrentYear((y) => y - 1)
    } else {
      setCurrentMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0)
      setCurrentYear((y) => y + 1)
    } else {
      setCurrentMonth((m) => m + 1)
    }
  }

  const handleSelectDate = useCallback((dateStr: string) => {
    setSelectedDate(dateStr)
    const [y, m] = dateStr.split('-').map(Number)
    if (y) setCurrentYear(y)
    if (m) setCurrentMonth(m - 1)
    if (dateStr === todayDateString) {
      setFilterScope('today')
    } else {
      setFilterScope('date')
    }
  }, [todayDateString])

  const handleSelectDay = (day: number) => {
    const mm = String(currentMonth + 1).padStart(2, '0')
    const dd = String(day).padStart(2, '0')
    handleSelectDate(`${currentYear}-${mm}-${dd}`)
  }

  const handleSetToday = () => {
    setFilterScope('today')
    setSelectedDate(todayDateString)
    const [y, m] = todayDateString.split('-').map(Number)
    if (y) setCurrentYear(y)
    if (m) setCurrentMonth(m - 1)
  }

  const handleShowAll = () => {
    setFilterScope('all')
    setSelectedTeacherId('')
    setSelectedLocationId('')
    setSelectedTags([])
    setCurrentPage(1)
  }

  const weekDays = useMemo(() => {
    const base = new Date(`${selectedDate}T00:00:00.000Z`)
    const dayOfWeek = base.getUTCDay()
    const startOfWeek = new Date(base)
    startOfWeek.setUTCDate(base.getUTCDate() - dayOfWeek)

    const list = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek)
      d.setUTCDate(startOfWeek.getUTCDate() + i)
      const y = d.getUTCFullYear()
      const m = String(d.getUTCMonth() + 1).padStart(2, '0')
      const dt = String(d.getUTCDate()).padStart(2, '0')
      const dateString = `${y}-${m}-${dt}`
      list.push({
        date: d,
        dateString,
        dayNum: d.getUTCDate(),
        dayOfWeekIndex: d.getUTCDay(),
      })
    }
    return list
  }, [selectedDate])

  const handlePrevWeek = () => {
    const base = new Date(`${selectedDate}T00:00:00.000Z`)
    base.setUTCDate(base.getUTCDate() - 7)
    const y = base.getUTCFullYear()
    const m = String(base.getUTCMonth() + 1).padStart(2, '0')
    const dt = String(base.getUTCDate()).padStart(2, '0')
    const newDate = `${y}-${m}-${dt}`
    setSelectedDate(newDate)
    setCurrentYear(base.getUTCFullYear())
    setCurrentMonth(base.getUTCMonth())
    if (filterScope !== 'all') {
      setFilterScope(newDate === todayDateString ? 'today' : 'date')
    }
  }

  const handleNextWeek = () => {
    const base = new Date(`${selectedDate}T00:00:00.000Z`)
    base.setUTCDate(base.getUTCDate() + 7)
    const y = base.getUTCFullYear()
    const m = String(base.getUTCMonth() + 1).padStart(2, '0')
    const dt = String(base.getUTCDate()).padStart(2, '0')
    const newDate = `${y}-${m}-${dt}`
    setSelectedDate(newDate)
    setCurrentYear(base.getUTCFullYear())
    setCurrentMonth(base.getUTCMonth())
    if (filterScope !== 'all') {
      setFilterScope(newDate === todayDateString ? 'today' : 'date')
    }
  }

  const studioName = data?.organization?.name || 'Studio'
  const studioBio = data?.organization?.bio?.trim() || ''

  const displayedSessions = useMemo(() => {
    if (!data) return []

    const filterSession = (s: ClassSessionItem) => {
      if (selectedClassType && (s.classType || 'CLASS') !== selectedClassType) return false
      if (selectedTeacherId && s.teacherId !== selectedTeacherId) return false
      if (selectedLocationId && s.locationId && s.locationId !== selectedLocationId) return false
      if (selectedTags.length > 0) {
        const sessionTags = Array.isArray(s.tags) ? s.tags : []
        const hasMatchingTag = selectedTags.some((tag) =>
          sessionTags.some((st) => st.toLowerCase() === tag.toLowerCase()),
        )
        if (!hasMatchingTag) return false
      }
      return true
    }

    if (filterScope === 'all') {
      const list = data.upcomingSessions || []
      return list.filter(filterSession)
    }

    const targetDate = filterScope === 'today' ? todayDateString : selectedDate
    const list = (data.sessions || []).filter((s) => {
      const sessionDate = getLocalDateInTimezone(new Date(s.startsAt), studioTimezone)
      if (sessionDate !== targetDate) return false
      return filterSession(s)
    })
    return list
  }, [
    data,
    filterScope,
    selectedClassType,
    selectedTags,
    selectedTeacherId,
    selectedLocationId,
    todayDateString,
    selectedDate,
    studioTimezone,
  ])

  useEffect(() => {
    setCurrentPage(1)
  }, [filterScope, selectedDate, selectedTeacherId, selectedLocationId, selectedClassType, selectedTags])

  const ITEMS_PER_PAGE = 20

  const totalPages = Math.max(1, Math.ceil(displayedSessions.length / ITEMS_PER_PAGE))
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages)

  const paginatedSessions = useMemo(() => {
    const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE
    return displayedSessions.slice(start, start + ITEMS_PER_PAGE)
  }, [displayedSessions, safeCurrentPage])

  const paginationItems = useMemo(() => {
    if (totalPages <= 1) return [1]
    if (totalPages <= 4) {
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }

    const items: (number | '...')[] = [1]

    if (safeCurrentPage > 2) {
      items.push('...')
    }

    if (safeCurrentPage !== 1 && safeCurrentPage !== totalPages) {
      items.push(safeCurrentPage)
    }

    if (safeCurrentPage < totalPages - 1) {
      items.push('...')
    }

    items.push(totalPages)

    return items
  }, [totalPages, safeCurrentPage])

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages || newPage === safeCurrentPage) return
    setCurrentPage(newPage)
    const elem = document.getElementById('studio-schedule-section')
    if (elem) {
      elem.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const timezoneDisplay = useMemo(() => {
    const tz = data?.organization?.timezone || 'Asia/Ho_Chi_Minh'
    if (tz.includes('Ho_Chi_Minh') || tz.includes('Saigon')) {
      return isVi ? 'Hồ Chí Minh GMT+7' : 'Saigon GMT+7'
    }
    return tz.replace('_', ' ')
  }, [data?.organization?.timezone, isVi])

  const renderTagsFilter = () => {
    const allStudioTags = data?.allTags || []
    if (allStudioTags.length === 0) return null

    const isGrouped = allStudioTags.length > 5

    if (!isGrouped) {
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
          {allStudioTags.map((tag) => {
            const isSelected = selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase())
            return (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setSelectedTags((prev) =>
                    prev.some((t) => t.toLowerCase() === tag.toLowerCase())
                      ? prev.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                      : [...prev, tag],
                  )
                }}
                style={{
                  padding: '7px 18px',
                  borderRadius: '9999px',
                  border: isSelected ? '1.5px solid #5850EC' : '1px solid #D1D5DB',
                  backgroundColor: isSelected ? '#EEF2FF' : '#FFFFFF',
                  color: isSelected ? '#5850EC' : '#111827',
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  letterSpacing: '0.04em',
                  transition: 'all 120ms ease',
                }}
              >
                {tag}
              </button>
            )
          })}
        </div>
      )
    }

    const labelText =
      selectedTags.length > 0
        ? (isVi ? `Thẻ: ${selectedTags.join(', ')}` : `Tags: ${selectedTags.join(', ')}`)
        : (isVi ? 'Thẻ' : 'Tags')

    return (
      <div style={{ position: 'relative', marginTop: '10px', display: 'inline-block' }}>
        <button
          type="button"
          onClick={() => setIsTagDropdownOpen((prev) => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 20px',
            borderRadius: '9999px',
            border: selectedTags.length > 0 ? '1.5px solid #5850EC' : '1px solid #D1D5DB',
            backgroundColor: selectedTags.length > 0 ? '#EEF2FF' : '#FFFFFF',
            color: selectedTags.length > 0 ? '#5850EC' : '#111827',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            maxWidth: '320px',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{labelText}</span>
          <CaretDown size={14} weight="bold" />
        </button>

        {isTagDropdownOpen && (
          <>
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 40,
              }}
              onClick={() => setIsTagDropdownOpen(false)}
            />
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                zIndex: 50,
                minWidth: '240px',
                maxHeight: '260px',
                overflowY: 'auto',
                backgroundColor: '#FFFFFF',
                border: '1px solid #E5E7EB',
                borderRadius: '16px',
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
                padding: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 8px 8px',
                  borderBottom: '1px solid #F3F4F6',
                  marginBottom: '4px',
                }}
              >
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>
                  {isVi ? 'Chọn thẻ' : 'Filter by tags'}
                </span>
                {selectedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTags([])}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#5850EC',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    {isVi ? 'Bỏ chọn' : 'Clear all'}
                  </button>
                )}
              </div>
              {allStudioTags.map((tag) => {
                const isChecked = selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase())
                return (
                  <label
                    key={tag}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontSize: '13px',
                      color: '#1F2937',
                      transition: 'background-color 100ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#F9FAFB'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {
                        setSelectedTags((prev) =>
                          prev.some((t) => t.toLowerCase() === tag.toLowerCase())
                            ? prev.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                            : [...prev, tag],
                        )
                      }}
                      style={{
                        accentColor: '#5850EC',
                        width: '16px',
                        height: '16px',
                        cursor: 'pointer',
                      }}
                    />
                    <span style={{ fontWeight: isChecked ? 600 : 500 }}>{tag}</span>
                  </label>
                )
              })}
            </div>
          </>
        )}
      </div>
    )
  }

  const renderSessionCard = (session: ClassSessionItem, badgeText?: string) => {
    const startTimeStr = formatDeterministicTime(session.startsAt, studioTimezone)
    const endTimeStr = formatDeterministicTime(session.endsAt, studioTimezone)
    const dateFormatted = formatDeterministicDate(session.startsAt, isVi, studioTimezone)
    const formattedPrice = formatCurrencyAmount(session.priceAmount, {
      currency: session.currency,
      locale: isVi ? 'vi-VN' : 'en-US',
    })

    return (
      <div
        key={session.id}
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #E5E7EB',
          borderRadius: '16px',
          padding: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '24px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
        }}
      >
        <div style={{ display: 'flex', gap: '20px', minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: '96px',
              height: '96px',
              borderRadius: '16px',
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              overflow: 'hidden',
            }}
          >
            {session.bannerImageUrl ? (
              <img
                src={session.bannerImageUrl}
                alt={session.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : data?.organization?.logo ? (
              <img
                src={data.organization.logo}
                alt={data.organization.name}
                style={{ width: '80%', height: '80%', objectFit: 'contain' }}
              />
            ) : (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  backgroundColor: '#EEF2FF',
                  color: '#5850EC',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: '22px',
                }}
              >
                {(session.name || 'S')[0]?.toUpperCase()}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#6B7280',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              {badgeText || getClassTypeBadge(session.classType, isVi)}
            </span>
            <h3
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: '22px',
                fontWeight: 800,
                color: '#111827',
                margin: 0,
                lineHeight: 1.25,
              }}
            >
              {session.name}
            </h3>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '13.5px',
                color: '#374151',
              }}
            >
              {session.teacherAvatar ? (
                <img
                  src={session.teacherAvatar}
                  alt={session.teacherName}
                  style={{ width: '18px', height: '18px', borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                <User size={16} weight="bold" color="#6B7280" />
              )}
              <span style={{ fontWeight: 600 }}>{session.teacherName}</span>
              <span style={{ color: '#9CA3AF' }}>•</span>
              <button
                type="button"
                onClick={() => {
                  const teacher = data?.teachers?.find((t) => t.id === session.teacherId) || {
                    id: session.teacherId,
                    fullName: session.teacherName,
                    avatarUrl: session.teacherAvatar,
                    bio: session.teacherBio,
                  }
                  setBioModalTeacher(teacher as Teacher)
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#6B7280',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                {isVi ? 'Xem giới thiệu' : 'Show bio'}
              </button>
            </div>
            <div style={{ fontSize: '13px', color: '#6B7280', margin: '1px 0' }}>
              {isVi ? 'mọi trình độ' : 'all levels welcome'}
            </div>
            {session.description && (
              <p
                style={{
                  fontSize: '13px',
                  color: '#6B7280',
                  margin: '2px 0 4px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {session.description}
              </p>
            )}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
                fontSize: '13px',
                color: '#4B5563',
                marginTop: '2px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={14} color="#6B7280" />
                <span>{dateFormatted}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={14} color="#6B7280" />
                <span>
                  {startTimeStr} - {endTimeStr} • {session.durationMinutes} {isVi ? 'phút' : 'min'}
                </span>
              </div>
              {session.locationName && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={14} color="#6B7280" />
                  <span>{session.locationName}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            height: '100%',
            minHeight: '90px',
            paddingLeft: '24px',
            borderLeft: '1px solid #F3F4F6',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              fontFamily: 'var(--font-manrope)',
              color: '#111827',
            }}
          >
            {formattedPrice}
          </div>
          <Link
            href={`/book/${session.id}`}
            style={{
              padding: '10px 24px',
              borderRadius: '10px',
              backgroundColor: '#5850EC',
              color: '#FFFFFF',
              fontSize: '14px',
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px rgba(88, 80, 236, 0.25)',
              transition: 'background-color 150ms ease, transform 120ms ease',
            }}
          >
            {isVi ? 'Đặt chỗ' : 'Book now'}
          </Link>
        </div>
      </div>
    )
  }

  const handleOpenOfferingCheckout = (offering: OfferingItem) => {
    setSelectedOffering(offering)
    setCheckoutError(null)
    setCheckoutSuccessData(null)
    if (data?.teachers && data.teachers.length > 0 && !aptTeacherId) {
      setAptTeacherId(data.teachers[0]!.id)
    }
  }

  const handleSubmitOfferingCheckout = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedOffering) return
    setCheckoutLoading(true)
    setCheckoutError(null)

    try {
      const payload = {
        offeringId: selectedOffering.id,
        slug: data?.organization.slug || slug,
        firstName: checkoutFirstName,
        lastName: checkoutLastName,
        email: checkoutEmail,
        phone: checkoutPhone,
        appointmentDate: selectedOffering.type === 'SERVICE' ? aptDate : undefined,
        appointmentTime: selectedOffering.type === 'SERVICE' ? aptTime : undefined,
        teacherId: selectedOffering.type === 'SERVICE' ? aptTeacherId : undefined,
        notes: checkoutNotes,
        recipientName: giftRecipient,
        giftMessage: giftMessage,
      }

      const res = await fetch('/api/public/offering-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || (isVi ? 'Thanh toán không thành công' : 'Checkout failed'))
      }

      setCheckoutSuccessData(json.data)
    } catch (err: unknown) {
      setCheckoutError(err instanceof Error ? err.message : (isVi ? 'Đã có lỗi xảy ra' : 'An error occurred'))
    } finally {
      setCheckoutLoading(false)
    }
  }

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text)
    setCopiedField(field)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const memberships = data?.offerings?.filter((o) => ['MEMBERSHIP', 'CREDIT_PACK', 'PACKAGE', 'FAMILY_MEMBERSHIP', 'GIFT_MEMBERSHIP', 'CORPORATE_MEMBERSHIP', 'BUNDLE_PACKAGE', 'PASS', 'SUBSCRIPTION'].includes(o.type)) || []
  const products = data?.offerings?.filter((o) => o.type === 'RETAIL_PRODUCT' || o.type === 'PRODUCT') || []
  const giftCards = data?.offerings?.filter((o) => o.type === 'GIFT_CARD' || o.type === 'GIFT_VOUCHER') || []



  return (
    <div
      suppressHydrationWarning
      style={{
        minHeight: '100dvh',
        backgroundColor: '#F8FAFC',
        color: '#111827',
        fontFamily: 'var(--font-inter)',
      }}
    >
      <PublicStudioHeader
        studioName={studioName}
        logoUrl={data?.organization?.logo}
        slug={data?.organization?.slug || slug}
      />
      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '36px 16px 64px' }}>
        
        {/* Studio Identity Header (Prominent Logo & Title) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', marginBottom: '28px', gap: '14px', textAlign: 'center' }}>
          <div
            style={{
              width: '88px',
              height: '88px',
              borderRadius: '24px',
              backgroundColor: '#FFFFFF',
              border: '2px solid #E2E8F0',
              color: '#6366F1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '32px',
              fontFamily: 'var(--font-manrope)',
              overflow: 'hidden',
              flexShrink: 0,
              boxShadow: '0 8px 24px -4px rgba(0,0,0,0.08)',
            }}
          >
            {data?.organization?.logo ? (
              <img
                src={data.organization.logo}
                alt={studioName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            ) : (
              studioName.charAt(0).toUpperCase()
            )}
          </div>
          <h1 style={{ fontFamily: 'var(--font-manrope)', fontSize: '26px', fontWeight: 800, margin: 0, color: '#111827', letterSpacing: '-0.02em' }}>
            {studioName}
          </h1>
        </div>

        <main
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '24px',
            border: '1px solid #E5E7EB',
            padding: '36px 36px 40px',
            boxShadow: '0 4px 20px -2px rgba(0,0,0,0.03)',
          }}
        >
          {/* Top Level Navigation: Class Schedule | Book Appointments (STUVIN Parity) */}
          {hasAppointmentServices && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '28px',
                borderBottom: '1px solid #E5E7EB',
                paddingBottom: '14px',
                marginBottom: '28px',
              }}
            >
              <button
                type="button"
                onClick={() => setActiveMainTab('schedule')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '4px 0 14px',
                  marginBottom: '-15px',
                  fontFamily: 'var(--font-manrope, sans-serif)',
                  fontSize: '16px',
                  fontWeight: 700,
                  color: activeMainTab === 'schedule' ? '#4F46E5' : '#64748B',
                  borderBottom: activeMainTab === 'schedule' ? '3px solid #4F46E5' : '3px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                {isVi ? 'Lịch Học' : 'Class Schedule'}
              </button>
              <button
                type="button"
                onClick={() => setActiveMainTab('appointments')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '4px 0 14px',
                  marginBottom: '-15px',
                  fontFamily: 'var(--font-manrope, sans-serif)',
                  fontSize: '16px',
                  fontWeight: 700,
                  color: activeMainTab === 'appointments' ? '#4F46E5' : '#64748B',
                  borderBottom: activeMainTab === 'appointments' ? '3px solid #4F46E5' : '3px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                {isVi ? 'Đặt Lịch Hẹn' : 'Book Appointments'}
              </button>
            </div>
          )}

          {activeMainTab === 'appointments' ? (
            <PublicAppointmentsView
              studioName={studioName}
              timezone={data?.organization?.timezone || 'Asia/Ho_Chi_Minh'}
              currency={data?.organization?.currency || 'VND'}
              locale={isVi ? 'vi' : 'en'}
              appointmentServices={data?.appointmentServices || []}
              locations={data?.locations || []}
              teachers={data?.teachers || []}
            />
          ) : (
            <>
              {studioBio ? (
            <div style={{ marginBottom: '28px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '28px', fontWeight: 800, margin: '0 0 16px', color: '#111827', letterSpacing: '-0.01em' }}>
                {isVi ? `Về ${studioName}` : `About ${studioName}`}
              </h2>
              <p style={{ fontSize: '14px', lineHeight: '1.6', color: '#4B5563', margin: 0, whiteSpace: 'pre-line' }}>
                {studioBio}
              </p>
            </div>
          ) : null}

          {/* Purchase Options: Rendered directly below About if available */}
          {memberships.length > 0 && (
            <div style={{ marginBottom: '32px' }}>
              <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '28px', fontWeight: 800, margin: '0 0 16px', color: '#111827', letterSpacing: '-0.01em' }}>
                {isVi ? 'Gói Dịch Vụ' : 'Purchase Options'}
              </h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {memberships.map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => handleOpenOfferingCheckout(pkg)}
                    style={{
                      padding: '8px 20px',
                      borderRadius: '9999px',
                      backgroundColor: '#EBE8FD',
                      color: '#3730A3',
                      fontSize: '14px',
                      fontWeight: 600,
                      border: 'none',
                      cursor: 'pointer',
                      transition: 'all 150ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#DDD6FE'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = '#EBE8FD'
                    }}
                  >
                    {pkg.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '28px', fontWeight: 800, margin: '0 0 12px', color: '#111827', letterSpacing: '-0.01em' }}>
            {isVi ? 'Lịch Học' : 'Schedule'}
          </h2>

          {/* Centered Timezone Pill (Matching Screenshots) */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '20px' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 18px',
                borderRadius: '9999px',
                border: '1px solid #E5E7EB',
                backgroundColor: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 600,
                color: '#374151',
                boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
              }}
            >
              <span>{timezoneDisplay}</span>
              <CaretDown size={13} weight="bold" color="#6B7280" />
            </div>
          </div>

          {/* Category Tabs & View Switcher Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '24px',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            {/* Category Tabs: Classes, Workshops, Courses, Semesters */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
              {availableTabs.map((tab) => {
                const isActive = selectedClassType === tab.key
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSelectedClassType(tab.key)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '6px 0',
                      fontSize: '15px',
                      fontFamily: 'var(--font-manrope, sans-serif)',
                      fontWeight: 700,
                      color: isActive ? '#4F46E5' : '#64748B',
                      cursor: 'pointer',
                      position: 'relative',
                      transition: 'color 150ms ease',
                    }}
                  >
                    <span>{isVi ? tab.labelVi : tab.labelEn}</span>
                    {isActive && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          height: '2.5px',
                          backgroundColor: '#4F46E5',
                          borderRadius: '2px',
                        }}
                      />
                    )}
                  </button>
                )
              })}
            </div>

            {/* [ Week | Month ] Switcher */}
            <div
              style={{
                display: 'flex',
                border: '1px solid #D1D5DB',
                borderRadius: '9999px',
                padding: '2px',
                backgroundColor: '#FFFFFF',
              }}
            >
              <button
                onClick={() => setViewMode('week')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 16px',
                  borderRadius: '9999px',
                  border: viewMode === 'week' ? '1px solid #5850EC' : '1px solid transparent',
                  backgroundColor: viewMode === 'week' ? '#FFFFFF' : 'transparent',
                  color: viewMode === 'week' ? '#5850EC' : '#374151',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                <List size={15} weight="bold" />
                <span>{isVi ? 'Tuần' : 'Week'}</span>
              </button>
              <button
                onClick={() => setViewMode('month')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 16px',
                  borderRadius: '9999px',
                  border: viewMode === 'month' ? '1px solid #5850EC' : '1px solid transparent',
                  backgroundColor: viewMode === 'month' ? '#FFFFFF' : 'transparent',
                  color: viewMode === 'month' ? '#5850EC' : '#374151',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                <Calendar size={15} weight="bold" />
                <span>{isVi ? 'Tháng' : 'Month'}</span>
              </button>
            </div>
          </div>

          <div id="studio-schedule-section">
            {viewMode === 'week' && (
                <div style={{ marginBottom: '28px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '20px' }}>
                    <button
                      onClick={handlePrevWeek}
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        border: '1px solid #E5E7EB',
                        backgroundColor: '#FFFFFF',
                        color: '#374151',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <CaretLeft size={16} weight="bold" />
                    </button>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', flex: 1, textAlign: 'center', gap: '4px' }}>
                      {weekDays.map((item) => {
                        const isSelected = filterScope !== 'all' && selectedDate === item.dateString
                        const dayLabel = isVi ? DAYS_WEEK_VI[item.dayOfWeekIndex] : DAYS_WEEK_EN[item.dayOfWeekIndex]

                        return (
                          <button
                            key={item.dateString}
                            onClick={() => handleSelectDate(item.dateString)}
                            style={{
                              border: 'none',
                              background: 'none',
                              cursor: 'pointer',
                              padding: '8px 4px',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              borderRadius: '8px',
                              transition: 'background-color 120ms',
                            }}
                          >
                            <span style={{ fontSize: '11px', fontWeight: 600, color: isSelected ? '#6366F1' : '#6B7280', textTransform: 'uppercase', marginBottom: '4px' }}>
                              {dayLabel}
                            </span>
                            <span style={{ fontSize: '15px', fontWeight: isSelected ? 800 : 600, color: isSelected ? '#6366F1' : '#111827' }}>
                              {item.dayNum}
                            </span>
                            {isSelected ? (
                              <div style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: '#6366F1', marginTop: '3px' }} />
                            ) : data?.datesWithSessions?.includes(item.dateString) ? (
                              <div style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: '#818CF8', marginTop: '3px' }} />
                            ) : (
                              <div style={{ width: '4px', height: '4px', marginTop: '3px' }} />
                            )}
                          </button>
                        )
                      })}
                    </div>

                    <button
                      onClick={handleNextWeek}
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        border: '1px solid #E5E7EB',
                        backgroundColor: '#FFFFFF',
                        color: '#374151',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <CaretRight size={16} weight="bold" />
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      onClick={handleShowAll}
                      style={{
                        padding: '8px 18px',
                        borderRadius: '9999px',
                        border: filterScope === 'all' ? '1.5px solid #6366F1' : '1px solid #E5E7EB',
                        backgroundColor: filterScope === 'all' ? '#6366F1' : '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: filterScope === 'all' ? '#FFFFFF' : '#374151',
                        cursor: 'pointer',
                        transition: 'all 150ms ease',
                        boxShadow: filterScope === 'all' ? '0 1px 3px rgba(99, 102, 241, 0.25)' : 'none',
                      }}
                    >
                      {isVi ? 'TẤT CẢ' : 'SHOW ALL'}
                    </button>
                    <button
                      onClick={handleSetToday}
                      style={{
                        padding: '8px 18px',
                        borderRadius: '9999px',
                        border: filterScope === 'today' ? '1.5px solid #6366F1' : '1px solid #E5E7EB',
                        backgroundColor: filterScope === 'today' ? '#6366F1' : '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: filterScope === 'today' ? '#FFFFFF' : '#374151',
                        cursor: 'pointer',
                        transition: 'all 150ms ease',
                        boxShadow: filterScope === 'today' ? '0 1px 3px rgba(99, 102, 241, 0.25)' : 'none',
                      }}
                    >
                      {isVi ? 'HÔM NAY' : 'TODAY'}
                    </button>

                    <div style={{ width: '1px', height: '24px', backgroundColor: '#E5E7EB', margin: '0 4px' }} />

                    <div style={{ position: 'relative', minWidth: '170px' }}>
                      <select
                        value={selectedTeacherId}
                        onChange={(e) => setSelectedTeacherId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '8px 32px 8px 14px',
                          borderRadius: '9999px',
                          border: '1px solid #E5E7EB',
                          backgroundColor: '#FFFFFF',
                          fontSize: '13px',
                          fontWeight: 600,
                          color: '#374151',
                          cursor: 'pointer',
                          outline: 'none',
                          appearance: 'none',
                        }}
                      >
                        <option value="">{isVi ? 'Huấn Luyện Viên' : 'Instructors'}</option>
                        {data?.teachers?.map((t) => (
                          <option key={t.id} value={t.id}>{t.fullName}</option>
                        ))}
                      </select>
                      <CaretDown size={14} weight="bold" color="#6B7280" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                    </div>

                    <div style={{ position: 'relative', minWidth: '170px' }}>
                      <select
                        value={selectedLocationId}
                        onChange={(e) => setSelectedLocationId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '8px 32px 8px 14px',
                          borderRadius: '9999px',
                          border: '1px solid #E5E7EB',
                          backgroundColor: '#FFFFFF',
                          fontSize: '13px',
                          fontWeight: 600,
                          color: '#374151',
                          cursor: 'pointer',
                          outline: 'none',
                          appearance: 'none',
                        }}
                      >
                        <option value="">{isVi ? 'Địa Điểm' : 'Locations'}</option>
                        {data?.locations?.map((l) => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                      <CaretDown size={14} weight="bold" color="#6B7280" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                    </div>
                  </div>
                  {renderTagsFilter()}
                </div>
              )}

              {viewMode === 'month' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 320px) 1fr', gap: '28px', marginBottom: '28px', alignItems: 'start' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '20px', marginBottom: '14px' }}>
                      <button
                        onClick={handlePrevMonth}
                        style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#374151', padding: '4px' }}
                      >
                        <CaretLeft size={16} weight="bold" />
                      </button>
                      <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827', letterSpacing: '0.04em' }}>
                        {isVi ? `${MONTH_NAMES_VI[currentMonth]} ${currentYear}` : `${MONTH_NAMES_EN[currentMonth]} ${currentYear}`}
                      </span>
                      <button
                        onClick={handleNextMonth}
                        style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#374151', padding: '4px' }}
                      >
                        <CaretRight size={16} weight="bold" />
                      </button>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', marginBottom: '8px' }}>
                      {(isVi ? DAYS_SHORT_VI : DAYS_SHORT_EN).map((d, i) => (
                        <span key={i} style={{ fontSize: '11px', fontWeight: 600, color: '#9CA3AF' }}>{d}</span>
                      ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center' }}>
                      {Array.from({ length: firstDayOfMonth }).map((_, i) => (
                        <div key={`prev-${i}`} style={{ padding: '6px 0', fontSize: '12.5px', color: '#D1D5DB' }}>
                          {prevMonthDays - firstDayOfMonth + i + 1}
                        </div>
                      ))}

                      {Array.from({ length: daysInMonth }).map((_, i) => {
                        const day = i + 1
                        const mm = String(currentMonth + 1).padStart(2, '0')
                        const dd = String(day).padStart(2, '0')
                        const dateString = `${currentYear}-${mm}-${dd}`
                        const isSelected = filterScope !== 'all' && selectedDate === dateString

                        return (
                          <button
                            key={`cur-${day}`}
                            onClick={() => handleSelectDay(day)}
                            style={{
                              border: 'none',
                              borderRadius: '50%',
                              width: '28px',
                              height: '28px',
                              margin: '0 auto',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '12.5px',
                              fontWeight: isSelected ? 800 : 500,
                              backgroundColor: isSelected ? '#EEF2FF' : 'transparent',
                              color: isSelected ? '#6366F1' : '#111827',
                              cursor: 'pointer',
                              position: 'relative',
                            }}
                          >
                            <span>{day}</span>
                            {isSelected ? (
                              <div style={{ width: '3px', height: '3px', borderRadius: '50%', backgroundColor: '#6366F1', position: 'absolute', bottom: '2px' }} />
                            ) : data?.datesWithSessions?.includes(dateString) ? (
                              <div style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: '#6366F1', position: 'absolute', bottom: '2px' }} />
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button
                        onClick={handleShowAll}
                        style={{
                          padding: '8px 18px',
                          borderRadius: '9999px',
                          border: filterScope === 'all' ? '1.5px solid #6366F1' : '1px solid #E5E7EB',
                          backgroundColor: filterScope === 'all' ? '#6366F1' : '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: filterScope === 'all' ? '#FFFFFF' : '#374151',
                          cursor: 'pointer',
                          transition: 'all 150ms ease',
                          boxShadow: filterScope === 'all' ? '0 1px 3px rgba(99, 102, 241, 0.25)' : 'none',
                        }}
                      >
                        {isVi ? 'TẤT CẢ' : 'SHOW ALL'}
                      </button>
                      <button
                        onClick={handleSetToday}
                        style={{
                          padding: '8px 18px',
                          borderRadius: '9999px',
                          border: filterScope === 'today' ? '1.5px solid #6366F1' : '1px solid #E5E7EB',
                          backgroundColor: filterScope === 'today' ? '#6366F1' : '#FFFFFF',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: filterScope === 'today' ? '#FFFFFF' : '#374151',
                          cursor: 'pointer',
                          transition: 'all 150ms ease',
                          boxShadow: filterScope === 'today' ? '0 1px 3px rgba(99, 102, 241, 0.25)' : 'none',
                        }}
                      >
                        {isVi ? 'HÔM NAY' : 'TODAY'}
                      </button>
                    </div>

                    <div style={{ position: 'relative' }}>
                      <select
                        value={selectedTeacherId}
                        onChange={(e) => setSelectedTeacherId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '10px 36px 10px 16px',
                          borderRadius: '9999px',
                          border: '1px solid #E5E7EB',
                          backgroundColor: '#FFFFFF',
                          fontSize: '13.5px',
                          fontWeight: 600,
                          color: '#374151',
                          cursor: 'pointer',
                          outline: 'none',
                          appearance: 'none',
                        }}
                      >
                        <option value="">{isVi ? 'Huấn Luyện Viên' : 'Instructors'}</option>
                        {data?.teachers?.map((t) => (
                          <option key={t.id} value={t.id}>{t.fullName}</option>
                        ))}
                      </select>
                      <CaretDown size={14} weight="bold" color="#6B7280" style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                    </div>

                    <div style={{ position: 'relative' }}>
                      <select
                        value={selectedLocationId}
                        onChange={(e) => setSelectedLocationId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '10px 36px 10px 16px',
                          borderRadius: '9999px',
                          border: '1px solid #E5E7EB',
                          backgroundColor: '#FFFFFF',
                          fontSize: '13.5px',
                          fontWeight: 600,
                          color: '#374151',
                          cursor: 'pointer',
                          outline: 'none',
                          appearance: 'none',
                        }}
                      >
                        <option value="">{isVi ? 'Địa Điểm' : 'Locations'}</option>
                        {data?.locations?.map((l) => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                      <CaretDown size={14} weight="bold" color="#6B7280" style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                    </div>

                    {renderTagsFilter()}
                  </div>
                </div>
              )}

              {loading ? (
                <div style={{ padding: '32px 0', textAlign: 'center', color: '#9CA3AF', fontSize: '14px' }}>
                  {isVi ? 'Đang tải lịch học...' : 'Loading schedule...'}
                </div>
              ) : displayedSessions.length > 0 ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {paginatedSessions.map((session, index) => {
                      const sessionDayStr = getLocalDateInTimezone(new Date(session.startsAt), studioTimezone)
                      const prevSessionDayStr =
                        index > 0
                          ? getLocalDateInTimezone(new Date(paginatedSessions[index - 1]!.startsAt), studioTimezone)
                          : null
                      const showDateHeader = sessionDayStr !== prevSessionDayStr

                      return (
                        <React.Fragment key={session.id}>
                          {showDateHeader && (
                            <div
                              style={{
                                fontSize: '13px',
                                fontWeight: 800,
                                color: '#4B5563',
                                letterSpacing: '0.04em',
                                marginTop: index > 0 ? '28px' : '4px',
                                marginBottom: '4px',
                                textTransform: 'uppercase',
                              }}
                            >
                              {formatDaySectionHeader(session.startsAt, studioTimezone, isVi, todayDateString)}
                            </div>
                          )}
                          {renderSessionCard(session)}
                        </React.Fragment>
                      )
                    })}
                  </div>

                  {/* Pagination Control (Demo Parity) */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '28px',
                      marginTop: '36px',
                      marginBottom: '16px',
                    }}
                  >
                    {/* Previous Button */}
                    <button
                      type="button"
                      onClick={() => handlePageChange(safeCurrentPage - 1)}
                      disabled={safeCurrentPage <= 1}
                      aria-label={isVi ? 'Trang trước' : 'Previous page'}
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '50%',
                        border: '1px solid #E5E7EB',
                        backgroundColor: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: safeCurrentPage <= 1 ? 'not-allowed' : 'pointer',
                        opacity: safeCurrentPage <= 1 ? 0.45 : 1,
                        color: safeCurrentPage <= 1 ? '#9CA3AF' : '#111827',
                        transition: 'all 150ms ease',
                        boxShadow: safeCurrentPage <= 1 ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.04)',
                      }}
                    >
                      <CaretLeft size={18} weight="bold" />
                    </button>

                    {/* Page numbers and ellipsis */}
                    {paginationItems.map((item, idx) => {
                      if (item === '...') {
                        return (
                          <span
                            key={`dots-${idx}`}
                            style={{
                              fontSize: '16px',
                              fontWeight: 500,
                              color: '#111827',
                              padding: '4px 2px',
                              userSelect: 'none',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                            }}
                          >
                            <span style={{ lineHeight: 1 }}>...</span>
                            <span style={{ height: '2.5px', marginTop: '4px' }} />
                          </span>
                        )
                      }

                      const isActive = item === safeCurrentPage

                      return (
                        <button
                          key={`page-${item}`}
                          type="button"
                          onClick={() => handlePageChange(item)}
                          disabled={isActive}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: '4px 6px',
                            cursor: isActive ? 'default' : 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '16px',
                              fontWeight: isActive ? 600 : 500,
                              color: isActive ? '#6366F1' : '#111827',
                              lineHeight: 1,
                              fontFamily: 'var(--font-inter), sans-serif',
                              transition: 'color 150ms ease',
                            }}
                          >
                            {item}
                          </span>
                          <span
                            style={{
                              width: '14px',
                              height: '2.5px',
                              backgroundColor: isActive ? '#6366F1' : 'transparent',
                              borderRadius: '2px',
                              marginTop: '4px',
                              transition: 'background-color 150ms ease',
                            }}
                          />
                        </button>
                      )
                    })}

                    {/* Next Button */}
                    <button
                      type="button"
                      onClick={() => handlePageChange(safeCurrentPage + 1)}
                      disabled={safeCurrentPage >= totalPages}
                      aria-label={isVi ? 'Trang tiếp theo' : 'Next page'}
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '50%',
                        border: '1px solid #E5E7EB',
                        backgroundColor: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: safeCurrentPage >= totalPages ? 'not-allowed' : 'pointer',
                        opacity: safeCurrentPage >= totalPages ? 0.45 : 1,
                        color: safeCurrentPage >= totalPages ? '#9CA3AF' : '#111827',
                        transition: 'all 150ms ease',
                        boxShadow: safeCurrentPage >= totalPages ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.04)',
                      }}
                    >
                      <CaretRight size={18} weight="bold" />
                    </button>
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div
                    style={{
                      padding: '28px 20px',
                      textAlign: 'center',
                      backgroundColor: '#F8FAFC',
                      borderRadius: '16px',
                      border: '1px dashed #E5E7EB',
                      color: '#6B7280',
                    }}
                  >
                    <p style={{ margin: 0, fontWeight: 600, fontSize: '14.5px', color: '#374151' }}>
                      {filterScope === 'today'
                        ? (isVi ? 'Hôm nay chưa có lịch học nào.' : 'No classes scheduled for today.')
                        : filterScope === 'all'
                        ? (isVi ? 'Hiện tại chưa có lớp học nào sắp tới.' : 'No upcoming classes scheduled at this time.')
                        : (isVi ? 'Chưa có lớp học nào trong ngày được chọn.' : 'No classes scheduled for this date.')}
                    </p>
                    {filterScope !== 'all' && (data?.upcomingSessions?.length ?? 0) > 0 && (
                      <button
                        onClick={handleShowAll}
                        style={{
                          marginTop: '12px',
                          padding: '7px 18px',
                          borderRadius: '9999px',
                          backgroundColor: '#EEF2FF',
                          color: '#4F46E5',
                          border: '1px solid #C7D2FE',
                          fontSize: '13px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {isVi ? `Xem tất cả ${data?.upcomingSessions?.length} lớp học sắp tới` : `View all ${data?.upcomingSessions?.length} upcoming classes`}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

          {/* Shop & Gift Cards (if available) */}
          {(giftCards.length > 0 || products.length > 0) && (
            <div style={{ marginTop: '48px', paddingTop: '32px', borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: '28px' }}>
              {giftCards.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Gift size={22} weight="bold" color="#6366F1" />
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '20px', fontWeight: 800, margin: 0, color: '#111827' }}>
                      {isVi ? 'Thẻ Quà Tặng Studio' : 'Gift Cards'}
                    </h2>
                  </div>
                  <p style={{ margin: '0 0 16px', fontSize: '13.5px', color: '#6B7280' }}>
                    {isVi ? `Tặng trải nghiệm rèn luyện tại ${studioName} cho người thân và bạn bè.` : `Give the gift of wellness at ${studioName}.`}
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                    {giftCards.map((gc) => (
                      <div key={gc.id} style={{ border: '1px solid #E5E7EB', borderRadius: '14px', padding: '20px', backgroundColor: '#FFFFFF' }}>
                        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px', color: '#111827' }}>{gc.name}</h3>
                        <p style={{ fontSize: '12.5px', color: '#6B7280', margin: '0 0 14px' }}>{gc.description}</p>
                        <div style={{ fontSize: '20px', fontWeight: 800, color: '#6366F1', fontFamily: 'var(--font-manrope)', marginBottom: '14px' }}>
                          {formatCurrencyAmount(gc.price, { currency: gc.currency, locale: isVi ? 'vi-VN' : 'en-US' })}
                        </div>
                        <button
                          onClick={() => handleOpenOfferingCheckout(gc)}
                          style={{
                            width: '100%',
                            padding: '10px',
                            borderRadius: '8px',
                            backgroundColor: '#6366F1',
                            color: '#FFFFFF',
                            border: 'none',
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                          }}
                        >
                          {isVi ? 'Mua Tặng Ngay' : 'Buy Gift Card'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {products.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Tag size={22} weight="bold" color="#6366F1" />
                    <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '20px', fontWeight: 800, margin: 0, color: '#111827' }}>
                      {isVi ? 'Dụng Cụ & Phụ Kiện' : 'Shop Products'}
                    </h2>
                  </div>
                  <p style={{ margin: '0 0 16px', fontSize: '13.5px', color: '#6B7280' }}>
                    {isVi ? 'Trang bị phụ kiện tập luyện tiêu chuẩn studio chính hãng.' : 'Official studio workout gear and accessories.'}
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                    {products.map((prod) => (
                      <div key={prod.id} style={{ border: '1px solid #E5E7EB', borderRadius: '14px', padding: '20px', backgroundColor: '#FFFFFF' }}>
                        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px', color: '#111827' }}>{prod.name}</h3>
                        <p style={{ fontSize: '12.5px', color: '#6B7280', margin: '0 0 14px' }}>{prod.description}</p>
                        <div style={{ fontSize: '20px', fontWeight: 800, color: '#111827', fontFamily: 'var(--font-manrope)', marginBottom: '14px' }}>
                          {formatCurrencyAmount(prod.price, { currency: prod.currency, locale: isVi ? 'vi-VN' : 'en-US' })}
                        </div>
                        <button
                          onClick={() => handleOpenOfferingCheckout(prod)}
                          style={{
                            width: '100%',
                            padding: '10px',
                            borderRadius: '8px',
                            backgroundColor: '#111827',
                            color: '#FFFFFF',
                            border: 'none',
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                          }}
                        >
                          {isVi ? 'Đặt Mua Online' : 'Buy Now'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Universal Offering Checkout Modal (VietQR Backed) */}
          {selectedOffering && (
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.65)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 999,
                padding: '20px',
              }}
            >
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  width: '100%',
                  maxWidth: '520px',
                  maxHeight: '90vh',
                  overflowY: 'auto',
                  boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
                  padding: '28px 32px',
                  position: 'relative',
                }}
              >
                {/* Close Button */}
                <button
                  onClick={() => setSelectedOffering(null)}
                  style={{
                    position: 'absolute',
                    top: '20px',
                    right: '20px',
                    border: 'none',
                    background: '#F1F5F9',
                    borderRadius: '50%',
                    width: '32px',
                    height: '32px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#64748B',
                  }}
                >
                  <X size={16} weight="bold" />
                </button>

                {!checkoutSuccessData ? (
                  <form onSubmit={handleSubmitOfferingCheckout}>
                    <div style={{ marginBottom: '20px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#6366F1', backgroundColor: '#EEF2FF', padding: '3px 8px', borderRadius: '6px' }}>
                        {getOfferingTypeBadge(selectedOffering.type, isVi)}
                      </span>
                      <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '20px', fontWeight: 800, margin: '8px 0 4px', color: '#111827' }}>
                        {selectedOffering.name}
                      </h2>
                      <div style={{ fontSize: '22px', fontWeight: 800, color: '#6366F1', fontFamily: 'var(--font-manrope)' }}>
                        {formatCurrencyAmount(selectedOffering.price, { currency: selectedOffering.currency, locale: isVi ? 'vi-VN' : 'en-US' })}
                      </div>
                    </div>

                    {checkoutError && (
                      <div style={{ padding: '10px 14px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '8px', color: '#DC2626', fontSize: '13px', marginBottom: '16px' }}>
                        {checkoutError}
                      </div>
                    )}

                    {/* If Appointment: Date & Time Selector */}
                    {selectedOffering.type === 'SERVICE' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                        <div>
                          <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                            {isVi ? 'Huấn luyện viên' : 'Instructor'}
                          </label>
                          <select
                            value={aptTeacherId}
                            onChange={(e) => setAptTeacherId(e.target.value)}
                            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                          >
                            {data?.teachers?.map((t) => (
                              <option key={t.id} value={t.id}>{t.fullName}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                            {isVi ? 'Ngày tập' : 'Date'}
                          </label>
                          <input
                            type="date"
                            value={aptDate}
                            onChange={(e) => setAptDate(e.target.value)}
                            style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px' }}
                          />
                        </div>
                        <div style={{ gridColumn: 'span 2' }}>
                          <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                            {isVi ? 'Khung giờ hẹn' : 'Time slot'}
                          </label>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {TIME_SLOTS.map((slot) => (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => setAptTime(slot)}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  border: aptTime === slot ? '1px solid #6366F1' : '1px solid #E5E7EB',
                                  backgroundColor: aptTime === slot ? '#EEF2FF' : '#FFFFFF',
                                  color: aptTime === slot ? '#6366F1' : '#4B5563',
                                  fontWeight: 600,
                                  fontSize: '12.5px',
                                  cursor: 'pointer',
                                }}
                              >
                                {slot}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Customer Details Form */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                      <div>
                        <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                          {isVi ? 'Họ & Tên đệm *' : 'First Name *'}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder={isVi ? 'Nguyễn Văn' : 'John'}
                          value={checkoutFirstName}
                          onChange={(e) => setCheckoutFirstName(e.target.value)}
                          style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                          {isVi ? 'Tên *' : 'Last Name *'}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder={isVi ? 'An' : 'Doe'}
                          value={checkoutLastName}
                          onChange={(e) => setCheckoutLastName(e.target.value)}
                          style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                        />
                      </div>
                    </div>

                    <div style={{ marginBottom: '14px' }}>
                      <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                        {isVi ? 'Địa chỉ Email *' : 'Email Address *'}
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="customer@example.com"
                        value={checkoutEmail}
                        onChange={(e) => setCheckoutEmail(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                      />
                    </div>
                    <div style={{ marginBottom: '14px' }}>
                      <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                        {isVi ? 'Số điện thoại *' : 'Phone Number *'}
                      </label>
                      <input
                        type="tel"
                        required
                        placeholder="0912 345 678"
                        value={checkoutPhone}
                        onChange={(e) => setCheckoutPhone(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                      />
                    </div>

                    {/* If Gift Card: Recipient Info */}
                    {selectedOffering.type === 'GIFT_CARD' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '14px' }}>
                        <div>
                          <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                            {isVi ? 'Tên người nhận quà' : 'Recipient Name'}
                          </label>
                          <input
                            type="text"
                            placeholder={isVi ? 'Người nhận (ví dụ: Mai Anh)' : 'Recipient Name'}
                            value={giftRecipient}
                            onChange={(e) => setGiftRecipient(e.target.value)}
                            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                            {isVi ? 'Lời chúc tặng kèm' : 'Gift Message'}
                          </label>
                          <input
                            type="text"
                            placeholder={isVi ? 'Chúc bạn luôn tràn đầy năng lượng!' : 'Best wishes!'}
                            value={giftMessage}
                            onChange={(e) => setGiftMessage(e.target.value)}
                            style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                          />
                        </div>
                      </div>
                    )}

                    <div style={{ marginBottom: '18px' }}>
                      <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#4B5563', display: 'block', marginBottom: '4px' }}>
                        {isVi ? 'Ghi chú thêm' : 'Notes'}
                      </label>
                      <input
                        type="text"
                        placeholder={isVi ? 'Yêu cầu đặc biệt...' : 'Special notes...'}
                        value={checkoutNotes}
                        onChange={(e) => setCheckoutNotes(e.target.value)}
                        style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13.5px' }}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={checkoutLoading}
                      style={{
                        width: '100%',
                        padding: '13px',
                        borderRadius: '10px',
                        backgroundColor: '#6366F1',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '15px',
                        fontWeight: 700,
                        cursor: checkoutLoading ? 'not-allowed' : 'pointer',
                        opacity: checkoutLoading ? 0.7 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <QrCode size={18} weight="bold" />
                      {checkoutLoading ? (isVi ? 'Đang tạo mã...' : 'Processing...') : (isVi ? 'Tiến hành thanh toán VietQR' : 'Proceed to VietQR Payment')}
                    </button>
                  </form>
                ) : (
                  /* VietQR Invoice Screen */
                  <div>
                    <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                      <CheckCircle size={44} weight="fill" color="#10B981" style={{ marginBottom: '6px' }} />
                      <h2 style={{ fontFamily: 'var(--font-manrope)', fontSize: '20px', fontWeight: 800, margin: 0, color: '#111827' }}>
                        {isVi ? 'Đăng Ký Thành Công!' : 'Registration Successful!'}
                      </h2>
                      <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#6B7280' }}>
                        {isVi ? 'Vui lòng quét mã VietQR bên dưới để hoàn tất thanh toán.' : 'Please scan the VietQR code below to complete payment.'}
                      </p>
                    </div>

                    {/* VietQR Image Container */}
                    <div style={{ textAlign: 'center', padding: '16px', backgroundColor: '#F8FAFC', borderRadius: '12px', border: '1px solid #E5E7EB', marginBottom: '16px' }}>
                      <img
                        src={checkoutSuccessData.vietqr?.qrUrl}
                        alt="VietQR Payment"
                        style={{ width: '220px', height: '220px', margin: '0 auto', display: 'block', borderRadius: '8px', border: '1px solid #CBD5E1' }}
                      />
                      <div style={{ marginTop: '10px', fontSize: '18px', fontWeight: 800, color: '#111827', fontFamily: 'var(--font-manrope)' }}>
                        {formatCurrencyAmount(checkoutSuccessData.totalAmount || checkoutSuccessData.amount || 0, { currency: 'VND', locale: isVi ? 'vi-VN' : 'en-US' })}
                      </div>
                    </div>

                    {/* Bank Transfer Details Table */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', marginBottom: '20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', backgroundColor: '#F1F5F9', borderRadius: '6px' }}>
                        <span style={{ color: '#6B7280' }}>{isVi ? 'Ngân hàng:' : 'Bank:'}</span>
                        <strong style={{ color: '#111827' }}>{checkoutSuccessData.vietqr?.bankCode}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', backgroundColor: '#F1F5F9', borderRadius: '6px' }}>
                        <span style={{ color: '#6B7280' }}>{isVi ? 'Số tài khoản:' : 'Account Number:'}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <strong style={{ color: '#111827' }}>{checkoutSuccessData.vietqr?.bankAccount}</strong>
                          <button
                            onClick={() => handleCopy(checkoutSuccessData.vietqr?.bankAccount || '', 'acc')}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#6366F1' }}
                          >
                            {copiedField === 'acc' ? <Check size={14} weight="bold" /> : <Copy size={14} />}
                          </button>
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', backgroundColor: '#F1F5F9', borderRadius: '6px' }}>
                        <span style={{ color: '#6B7280' }}>{isVi ? 'Nội dung CK:' : 'Transfer Note:'}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <strong style={{ color: '#6366F1', fontFamily: 'monospace' }}>{checkoutSuccessData.paymentCode}</strong>
                          <button
                            onClick={() => handleCopy(checkoutSuccessData.paymentCode || '', 'code')}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#6366F1' }}
                          >
                            {copiedField === 'code' ? <Check size={14} weight="bold" /> : <Copy size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => setSelectedOffering(null)}
                      style={{
                        width: '100%',
                        padding: '12px',
                        borderRadius: '10px',
                        backgroundColor: '#111827',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '14px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {isVi ? 'Đã hoàn tất / Đóng' : 'Done / Close'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
          {/* Teacher Biography Modal */}
          {bioModalTeacher && (
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0, 0, 0, 0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 100,
                padding: '16px',
                backdropFilter: 'blur(3px)',
              }}
              onClick={() => setBioModalTeacher(null)}
            >
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  padding: '28px',
                  maxWidth: '480px',
                  width: '100%',
                  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
                  position: 'relative',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setBioModalTeacher(null)}
                  style={{
                    position: 'absolute',
                    top: '20px',
                    right: '20px',
                    background: 'none',
                    border: 'none',
                    color: '#6B7280',
                    cursor: 'pointer',
                    padding: '4px',
                  }}
                >
                  <X size={20} weight="bold" />
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '20px' }}>
                  {bioModalTeacher.avatarUrl ? (
                    <img
                      src={bioModalTeacher.avatarUrl}
                      alt={bioModalTeacher.fullName}
                      style={{ width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '50%',
                        backgroundColor: '#EEF2FF',
                        color: '#5850EC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '20px',
                      }}
                    >
                      {bioModalTeacher.fullName[0]?.toUpperCase()}
                    </div>
                  )}
                  <div>
                    <h4 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#111827' }}>
                      {bioModalTeacher.fullName}
                    </h4>
                    {bioModalTeacher.specialties && bioModalTeacher.specialties.length > 0 && (
                      <div style={{ fontSize: '13px', color: '#6B7280', marginTop: '4px' }}>
                        {bioModalTeacher.specialties.join(', ')}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ fontSize: '14px', lineHeight: 1.6, color: '#4B5563', whiteSpace: 'pre-line' }}>
                  {bioModalTeacher.bio || (isVi ? 'Chưa có thông tin giới thiệu.' : 'No biography available yet.')}
                </div>
              </div>
            </div>
          )}
            </>
          )}

          {/* Footer: Exact match with http://pilot-studio.localhost:4000/dashboard */}
          {!data?.organization?.hideBranding && (
            <footer
              style={{
                paddingTop: '32px',
                paddingBottom: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                fontSize: '12px',
                color: '#94A3B8',
                fontFamily: 'var(--font-inter, inherit)',
                marginTop: 'auto',
              }}
            >
              <span>{isVi ? 'Vận hành bởi' : 'Powered by'}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div style={{ width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <img src="/logo-icon.png" alt="STUVIN Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                </div>
                <span style={{ fontFamily: 'var(--font-manrope)', fontWeight: 800, color: '#111827', letterSpacing: '0.02em', fontSize: '12px' }}>
                  STUVIN
                </span>
              </div>
            </footer>
          )}
        </main>
      </div>
    </div>
  )
}
