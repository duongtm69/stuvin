'use client'

import React, { useState, useMemo, useEffect, useRef, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CalendarBlank,
  Clock,
  User,
  Plus,
  MagnifyingGlass,
  MapPin,
  CheckCircle,
  X,
  GridFour,
  CaretLeft,
  CaretRight,
  Eye,
  SpinnerGap,
} from '@phosphor-icons/react'
import { AppointmentCatalogManager } from '@/components/appointments/appointment-catalog-manager'
import { AppointmentBoardsManager } from '@/components/appointments/appointment-boards-manager'
import { appointmentBoardsQuery, type BoardScope } from '@/lib/appointment-board-client'
import { appointmentVenueOptions, appointmentVenueFilter, appointmentVenueValue, readAppointmentVenueValue, appointmentMatchesVenue } from '@/lib/appointment-venue-filter'
import type { AppointmentBoardView } from '@stuvin/location/appointment-board-contract'
import type { AppointmentBookingService,AppointmentBookingOptions,AppointmentQuoteView } from '@stuvin/location/appointment-catalog-contract'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { AvatarInitials } from '@/components/ui/shared'
import { formatMoney } from '@/lib/money'
import { studioLocalDateTimeToISO } from '@stuvin/api-client'
import { authClient } from '@/lib/auth-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { studioScopeHeaders } from '@/lib/studio-scope-contract'
import {
  StaffAppointmentAttemptTracker, isDefinitiveAppointmentRejection,
  readAppointmentCustomerChoices, readStaffAppointmentReceipt,
  restoreStaffAppointment, storeStaffAppointment, clearStoredStaffAppointment,
  markStoredStaffAppointmentForReview, staffAppointmentStorageKey,
  storeStaffAppointmentRetryKey, isAppointmentReviewConflict, readStaffAppointmentLookup,
  redactStoredStaffAppointment,
  type AppointmentCustomerChoice, type StaffAppointmentDraft,
} from '@/lib/appointment-create-attempt'

export interface AppointmentItem {
  id: string
  offeringId?: string
  boardId?: string | null
  organizationId?: string
  locationId?: string | null
  location?: { id: string; organizationId?: string; name: string } | null
  room?: { id: string; name: string } | null
  customerId?: string
  customerProfileId?: string
  customerName: string
  customerPhone: string
  serviceName: string
  teacherName: string
  roomName: string
  resourceName?: string
  date: string // YYYY-MM-DD
  startTime: string // HH:mm
  endTime: string // HH:mm
  durationMinutes?: number
  price: string | null
  currency: string | null
  status: 'REQUESTED' | 'HELD' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'DECLINED' | 'NO_SHOW' | 'EXPIRED'
  notes?: string
  cancellationReason?: string
}

export type ServiceItem = AppointmentBookingService

export type AppointmentBoard = AppointmentBoardView

export interface AppointmentsClientProps {
  fixedTab?: 'schedule' | 'reservations' | 'requests' | 'services' | 'boards'
}

function bookingStorage(): Storage | null {
  try { return window.sessionStorage } catch { return null }
}

function AppointmentsClientContent({ fixedTab }: AppointmentsClientProps) {
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'
  const studioIdentity = useStudioIdentity()
  const permissions = useStudioPermissions()
  const { data: bookingSession } = authClient.useSession()
  const bookingOrigin = typeof window === 'undefined' ? '' : window.location.origin
  const bookingScopeKey = studioIdentity && bookingSession?.user.id === studioIdentity.viewerUserId && bookingSession.session.id
    ? JSON.stringify([studioIdentity.organizationId, studioIdentity.viewerUserId, bookingSession.session.id, bookingOrigin])
    : null
  const currentBookingScope = useRef(bookingScopeKey)
  currentBookingScope.current = bookingScopeKey
  const canSearchCustomers = permissions.some(grant => matchesScopedPermission(grant, 'customer.read'))
  const canCreateAppointment = permissions.some(grant => matchesScopedPermission(grant, 'appointment.manage'))
  const bookingStorageKey = studioIdentity ? staffAppointmentStorageKey(studioIdentity.organizationId, studioIdentity.viewerUserId) : null

  // Active Top Tab: 'schedule' | 'reservations' | 'requests' | 'services' | 'boards'
  const activeTab = fixedTab || searchParams.get('tab') || 'schedule'

  // Filters & State
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [teacherFilter, setTeacherFilter] = useState<string>('')
  const [boardSelection, setBoardSelection] = useState<{scopeKey:string|null; id:string}>({scopeKey:null,id:'ALL'})
  const [venueSelection, setVenueSelection] = useState<{scopeKey:string|null; id:string|null}>({scopeKey:null,id:null})

  // Reservations Scope: 'ALL' | 'UPCOMING' | 'PAST'
  const [reservationsScope, setReservationsScope] = useState<'ALL' | 'UPCOMING' | 'PAST'>('ALL')

  // Timetable view: 'WEEK' | 'DAY'
  const [scheduleView, setScheduleView] = useState<'WEEK' | 'DAY'>('WEEK')
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date())

  // Toggles for schedule legend (matching STUVIN Image 1 & 2)
  const [legendToggles, setLegendToggles] = useState({
    staff: true,
    venues: true,
    paymentStatus: true,
    serviceColor: true,
    customerConfirmation: true,
  })

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [selectedAppointmentForDetail, setSelectedAppointmentForDetail] = useState<AppointmentItem | null>(null)
  const [approvingAppointment, setApprovingAppointment] = useState<AppointmentItem | null>(null)
  const [decliningAppointment, setDecliningAppointment] = useState<AppointmentItem | null>(null)
  const [declineReason, setDeclineReason] = useState('')
  const [isSubmittingDecline, setIsSubmittingDecline] = useState(false)

  // Feedback Notification
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!actionSuccessMessage) return
    const timer = setTimeout(() => setActionSuccessMessage(null), 5000)
    return () => clearTimeout(timer)
  }, [actionSuccessMessage])

  // ── 1. Fetch Dynamic Data: Appointments, Boards, Services, Teachers, Rooms ──
  const { data: appointmentsData, isLoading: isLoadingAppointments } = useQuery<{ data: AppointmentItem[]; timezone?: string }>({
    queryKey: ['appointments', bookingScopeKey],
    enabled: bookingScopeKey !== null,
    queryFn: async () => {
      const res = await fetch('/api/appointments')
      if (!res.ok) throw new Error('Failed to fetch appointments')
      return res.json()
    },
    staleTime: 10_000,
  })
  const rawAppointments = useMemo(() => appointmentsData?.data ?? [], [appointmentsData?.data])

  // Local optimistic overrides
  const [localOverrides, setLocalOverrides] = useState<Record<string, AppointmentItem['status']>>({})

  const appointments: AppointmentItem[] = useMemo(() => {
    return rawAppointments.map((a) =>
      localOverrides[a.id] ? { ...a, status: localOverrides[a.id]! } : a
    )
  }, [rawAppointments, localOverrides])
  const requestedReceiptId = searchParams.get('appointmentId')
  const openedReceipt = useRef<string | null>(null)
  useEffect(() => {
    if (!bookingScopeKey || !requestedReceiptId) return
    const receiptScope = JSON.stringify([bookingScopeKey, requestedReceiptId])
    if (openedReceipt.current === receiptScope) return
    const appointment = appointments.find(item => item.id === requestedReceiptId)
    if (appointment) { openedReceipt.current = receiptScope; setSelectedAppointmentForDetail(appointment) }
  }, [appointments, bookingScopeKey, requestedReceiptId])

  const boardScope: BoardScope | null = studioIdentity && bookingSession && bookingScopeKey
    ? {organizationId:studioIdentity.organizationId,viewerUserId:studioIdentity.viewerUserId,viewerSessionId:bookingSession.session.id,origin:bookingOrigin} : null
  const canReadBoards = permissions.some(grant => matchesScopedPermission(grant, 'appointment.read'))
  const boardQueryEnabled = boardScope !== null && canReadBoards
  const {data:boardsData,error:boardsError,isPending:boardsPending} = useQuery({...appointmentBoardsQuery(boardScope),enabled:boardQueryEnabled})
  const boardsList = useMemo(() => !boardQueryEnabled || boardsError ? [] : boardsData ?? [], [boardQueryEnabled,boardsData,boardsError])
  const selectedBoard = boardSelection.scopeKey === bookingScopeKey
    ? boardsList.find(board => board.id === boardSelection.id) ?? null : null
  const boardFilter = selectedBoard?.id ?? 'ALL'
  const boardsAvailable = canReadBoards && !boardsPending && !boardsError && boardsData !== undefined

  const {data:servicesData,error:catalogError,refetch:reloadBookingCatalog}=useQuery<{data:AppointmentBookingOptions}>({
    queryKey:['appointments-services',bookingScopeKey],enabled:bookingScopeKey!==null,retry:false,
    queryFn:async({signal})=>{const response=await fetch('/api/appointments/services',{signal,headers:studioIdentity?studioScopeHeaders(studioIdentity):{},cache:'no-store'});const body=await response.json();if(!response.ok)throw new Error(body.error??'Không tải được danh mục lịch hẹn.');return body},staleTime:30_000
  })
  const servicesList=useMemo(()=>servicesData?.data.services??[],[servicesData?.data.services])
  const locationsList=useMemo(()=>servicesData?.data.locations??[],[servicesData?.data.locations])
  const venueOptions=useMemo(()=>appointmentVenueOptions(studioIdentity?.organizationId??null,locationsList,appointments),[studioIdentity?.organizationId,locationsList,appointments])
  const venueFilter=appointmentVenueFilter(bookingScopeKey,venueSelection,venueOptions)
  const venueNames=useMemo(()=>new Map(venueOptions.map(venue=>[venue.id,venue.name])),[venueOptions])
  const getVenueNameForAppointment=useCallback((appointment:AppointmentItem)=>(appointment.locationId===null||appointment.locationId===undefined?undefined:venueNames.get(appointment.locationId))??(isEn?'Venue unavailable':'Chưa có thông tin cơ sở'),[venueNames,isEn])

  // Teachers
  const { data: teachersData } = useQuery<{ data: Array<{ id: string; fullName: string; specialties?: string[] }> }>({
    queryKey: ['teachers-list', bookingScopeKey],
    enabled: bookingScopeKey !== null,
    queryFn: async () => {
      const res = await fetch('/api/teachers')
      if (!res.ok) return { data: [] }
      return res.json()
    },
    staleTime: 60_000,
  })
  const teachersList = teachersData?.data || []

  const roomsList=servicesData?.data.rooms??[]

  const getBoardForAppointment = useCallback((apt: AppointmentItem): AppointmentBoard | null =>
    boardsList.find(board=>board.id===apt.boardId)??null, [boardsList])

  // ── KPI Summary ──
  const kpis = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0]
    return {
      total: appointments.length,
      requested: appointments.filter((a) => a.status === 'REQUESTED').length,
      held: appointments.filter((a) => a.status === 'HELD').length,
      confirmed: appointments.filter((a) => a.status === 'CONFIRMED').length,
      completedToday: appointments.filter((a) => a.status === 'COMPLETED' && a.date === todayStr).length,
      allCompleted: appointments.filter((a) => a.status === 'COMPLETED').length,
    }
  }, [appointments])

  // ── Status mutation (Optimistic) ──
  const statusMutation = useMutation({
    mutationFn: async ({ id, status, reason }: { id: string; status: AppointmentItem['status']; reason?: string | undefined }) => {
      const res = await fetch(`/api/appointments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, cancellationReason: reason }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Status update failed')
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
    },
    onError: (err: Error, variables) => {
      setLocalOverrides((prev) => {
        const next = { ...prev }
        delete next[variables.id]
        return next
      })
      alert(`Không thể cập nhật trạng thái: ${err.message}`)
    },
  })

  const handleUpdateStatus = (id: string, newStatus: AppointmentItem['status'], reason?: string) => {
    setLocalOverrides((prev) => ({ ...prev, [id]: newStatus }))
    statusMutation.mutate({ id, status: newStatus, reason })
  }

  // ── Filtered Appointments (Search & Filters) ──
  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      // Tab requests filter
      if (activeTab === 'requests' && a.status !== 'REQUESTED') return false

      // Search match
      if (search.trim()) {
        const q = search.toLowerCase()
        const match =
          a.customerName.toLowerCase().includes(q) ||
          a.customerPhone.includes(q) ||
          a.serviceName.toLowerCase().includes(q) ||
          a.teacherName.toLowerCase().includes(q) ||
          a.roomName.toLowerCase().includes(q) ||
          getVenueNameForAppointment(a).toLowerCase().includes(q)
        if (!match) return false
      }

      // Status filter
      if (statusFilter && a.status !== statusFilter) return false

      // Teacher filter
      if (teacherFilter && a.teacherName !== teacherFilter) return false

      if (!appointmentMatchesVenue(a,venueFilter,activeTab)) return false

      // Board filter
      if (selectedBoard && a.boardId !== selectedBoard.id) return false

      // Reservations Scope
      if (activeTab === 'reservations') {
        const todayStr = new Date().toISOString().split('T')[0] ?? ''
        if (reservationsScope === 'UPCOMING' && (a.date < todayStr || a.status === 'COMPLETED' || a.status === 'CANCELLED')) {
          return false
        }
        if (reservationsScope === 'PAST' && a.date >= todayStr && a.status !== 'COMPLETED') {
          return false
        }
      }

      return true
    })
  }, [appointments, activeTab, search, statusFilter, teacherFilter, selectedBoard, reservationsScope, venueFilter, getVenueNameForAppointment])

  // ── Date and Week calculations for Schedule ──
  const getWeekDays = useCallback((baseDate: Date) => {
    const current = new Date(baseDate)
    const dayOfWeek = current.getDay() // 0 = Sun
    const startOfWeek = new Date(current)
    startOfWeek.setDate(current.getDate() - dayOfWeek)
    startOfWeek.setHours(0, 0, 0, 0)

    const days = []
    const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const dayNamesVn = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

    const todayStr = new Date().toISOString().split('T')[0]

    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek)
      d.setDate(startOfWeek.getDate() + i)
      const pad = (n: number) => String(n).padStart(2, '0')
      const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      days.push({
        dateObj: d,
        dateStr,
        dayName: isEn ? dayNamesEn[i] : dayNamesVn[i],
        dayNum: d.getDate(),
        isToday: dateStr === todayStr,
      })
    }
    return days
  }, [isEn])

  const weekDays = useMemo(() => getWeekDays(currentDate), [currentDate, getWeekDays])

  const selectedDayStr = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${currentDate.getFullYear()}-${pad(currentDate.getMonth() + 1)}-${pad(currentDate.getDate())}`
  }, [currentDate])

  const handlePrevDate = () => {
    const d = new Date(currentDate)
    if (scheduleView === 'WEEK') {
      d.setDate(d.getDate() - 7)
    } else {
      d.setDate(d.getDate() - 1)
    }
    setCurrentDate(d)
  }

  const handleNextDate = () => {
    const d = new Date(currentDate)
    if (scheduleView === 'WEEK') {
      d.setDate(d.getDate() + 7)
    } else {
      d.setDate(d.getDate() + 1)
    }
    setCurrentDate(d)
  }

  const handleToday = () => {
    setCurrentDate(new Date())
  }

  const timetableHours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

  // Form State for + New Appointment Modal
  const [formCustomer, setFormCustomer] = useState('')
  const [formPhone, setFormPhone] = useState('')
  const [formBoardId,setFormBoardId]=useState('')
  const [formServiceId, setFormServiceId] = useState('')
  const [formTeacherId, setFormTeacherId] = useState('')
  const [formRoomId, setFormRoomId] = useState('')
  const [formLocationId,setFormLocationId]=useState('')
  const [formAddons,setFormAddons]=useState<Record<string,number>>({})
  const [quoted,setQuoted]=useState<{intent:string;quote:AppointmentQuoteView}|null>(null)
  const [quoteBusy,setQuoteBusy]=useState(false)
  const quoteBusyRef=useRef(false)
  const bookingBoards=servicesData?.data.boards??[]
  const selectedBookingBoard=bookingBoards.find(row=>row.id===formBoardId)
  const bookingServices=servicesList.filter(row=>selectedBookingBoard?.serviceIds.includes(row.id))
  const bookingTeachers=(servicesData?.data.instructors??[]).filter(row=>selectedBookingBoard?.instructorIds.includes(row.id))
  const bookingLocations=locationsList.filter(row=>selectedBookingBoard?.locationIds.includes(row.id))
  const selectedBookingService=bookingServices.find(row=>row.id===formServiceId)
  const [formDate, setFormDate] = useState(() => new Date().toISOString().split('T')[0] ?? '')
  const [formTime, setFormTime] = useState('09:00')
  const quoteSelection=JSON.stringify([bookingScopeKey,formBoardId,formServiceId,formTeacherId,formLocationId,formRoomId,formDate,formTime,Object.entries(formAddons).sort()])
  const currentQuoteSelection=useRef(quoteSelection);currentQuoteSelection.current=quoteSelection
  const quoteIntent=JSON.stringify([quoteSelection,selectedBookingBoard?.version,selectedBookingBoard?.configurationVersion])
  const quoteCurrent=quoted?.intent===quoteIntent?quoted.quote:null
  const [formNotes, setFormNotes] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [selectedCustomer, setSelectedCustomer] = useState<AppointmentCustomerChoice | null>(null)
  const [customerSearch, setCustomerSearch] = useState('')
  const [createAttemptLocked, setCreateAttemptLocked] = useState(false)
  const [recoveryReview, setRecoveryReview] = useState(false)
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const [attemptExpiresAt, setAttemptExpiresAt] = useState<number | null>(null)
  const [recoveredAttempt, setRecoveredAttempt] = useState(false)
  const [reviewCommandKey, setReviewCommandKey] = useState<string | null>(null)
  const [usingVerifiedKey, setUsingVerifiedKey] = useState(false)
  const [scopeRefreshRequired, setScopeRefreshRequired] = useState(false)
  const [isCheckingBooking, setIsCheckingBooking] = useState(false)
  const checkingBooking = useRef(false)
  const [recordedBooking, setRecordedBooking] = useState<{ id: string; removed: boolean } | null>(null)
  const [recoveredScope, setRecoveredScope] = useState<string | null>(null)
  const recoveryReady = bookingScopeKey !== null && recoveredScope === bookingScopeKey
  const previousBookingScope = useRef<{ scopeKey: string; storageKey: string } | null>(null)
  const createCommandsRef = useRef<StaffAppointmentAttemptTracker | null>(null)
  if (createCommandsRef.current === null) createCommandsRef.current = new StaffAppointmentAttemptTracker()
  const createCommands = createCommandsRef.current
  const createController = useRef<AbortController | null>(null)
  const createDialog = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!showCreateModal || !recoveryReady) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = requestAnimationFrame(() => {
      const first = createDialog.current?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)')
      ;(first ?? createDialog.current)?.focus()
    })
    return () => { cancelAnimationFrame(frame); if (previous?.isConnected) previous.focus() }
  }, [showCreateModal, recoveryReady])

  useEffect(() => {
    const previous = previousBookingScope.current
    const redactionFailed = previous && previous.scopeKey !== bookingScopeKey
      ? !redactStoredStaffAppointment(bookingStorage(), previous.storageKey, previous.scopeKey) : false
    previousBookingScope.current = bookingScopeKey && bookingStorageKey ? { scopeKey: bookingScopeKey, storageKey: bookingStorageKey } : null
    createCommands.setScope(bookingScopeKey)
    currentBookingScope.current = bookingScopeKey
    setCreateAttemptLocked(false)
    setRecoveryReview(false)
    setStorageUnavailable(redactionFailed)
    setAttemptExpiresAt(null)
    setRecoveredAttempt(false)
    setReviewCommandKey(null)
    setUsingVerifiedKey(false)
    setScopeRefreshRequired(false)
    setIsCheckingBooking(false)
    checkingBooking.current = false
    setRecordedBooking(null)
    setSelectedAppointmentForDetail(null)
    setIsCreating(false)
    setShowCreateModal(false)
    setSelectedCustomer(null)
    setCustomerSearch('')
    setFormCustomer('')
    setFormPhone('')
    setFormBoardId('');setFormServiceId('')
    setFormTeacherId('')
    setFormRoomId('')
    setFormLocationId('');setFormAddons({});setQuoted(null);setQuoteBusy(false);quoteBusyRef.current=false
    setFormDate(new Date().toISOString().split('T')[0] ?? '')
    setFormTime('09:00')
    setFormNotes('')
    setCreateError(null)
    if (bookingScopeKey && bookingStorageKey) {
      const recovery = restoreStaffAppointment(bookingStorage(), bookingStorageKey, bookingScopeKey)
      if (recovery.status === 'RESTORED') {
        createCommands.restore(recovery.attempt)
        const draft = JSON.parse(recovery.attempt.body) as StaffAppointmentDraft
        setCreateAttemptLocked(true)
        setAttemptExpiresAt(recovery.attempt.expiresAt)
        setRecoveredAttempt(true)
        setReviewCommandKey(recovery.attempt.key)
        setUsingVerifiedKey(recovery.attempt.retainKeyOnRejection)
        setFormCustomer(recovery.attempt.customerName)
        setFormPhone(draft.customerPhone ?? '')
        setFormServiceId(draft.offeringId)
        setFormTeacherId(draft.teacherId)
        setFormRoomId(draft.roomId ?? '')
        setFormLocationId(draft.locationId??'')
        setFormDate(draft.startAt.split('T')[0] ?? '')
        setFormTime(draft.startAt.split('T')[1]?.slice(0, 5) ?? '09:00')
        setFormNotes(draft.notes ?? '')
        if (draft.customerProfileId) setSelectedCustomer({ id: draft.customerProfileId, fullName: recovery.attempt.customerName, phone: null })
        setShowCreateModal(true)
      } else if (recovery.status === 'REVIEW') {
        createCommands.requireReview()
        setRecoveryReview(true)
        setCreateAttemptLocked(true)
        setStorageUnavailable(!recovery.storageAvailable)
        setReviewCommandKey(recovery.key)
        setShowCreateModal(true)
      } else if (recovery.status === 'RETRY_KEY') {
        createCommands.allowNewDraftWithKey(recovery.key)
        setReviewCommandKey(recovery.key)
        setUsingVerifiedKey(true)
        setShowCreateModal(true)
      } else if (recovery.status === 'UNAVAILABLE') setStorageUnavailable(true)
    }
    setRecoveredScope(bookingScopeKey)
    return () => {
      createController.current?.abort()
      createController.current = null
      createCommands.setScope(null)
      checkingBooking.current = false
      if (currentBookingScope.current === bookingScopeKey) currentBookingScope.current = null
      void queryClient.cancelQueries({ queryKey: ['appointment-customer-search', bookingScopeKey] })
      queryClient.removeQueries({ queryKey: ['appointment-customer-search', bookingScopeKey] })
    }
  }, [bookingScopeKey, bookingStorageKey, createCommands, queryClient])

  const requireBookingReview = useCallback(() => {
    const pending = createCommands.pendingFor(bookingScopeKey)
    if (!pending || pending.expiresAt > Date.now()) return
    createController.current?.abort()
    createController.current = null
    if (bookingScopeKey && bookingStorageKey && !markStoredStaffAppointmentForReview(bookingStorage(), bookingStorageKey, bookingScopeKey, pending?.key ?? null, 'EXPIRED')) setStorageUnavailable(true)
    createCommands.requireReview()
    setReviewCommandKey(pending.key)
    setRecoveryReview(true)
    setCreateAttemptLocked(true)
    setAttemptExpiresAt(null)
    setIsCreating(false)
    setIsCheckingBooking(false)
    checkingBooking.current = false
    setSelectedCustomer(null)
    setFormCustomer('')
    setFormPhone('')
    setFormNotes('')
    setCreateError(null)
  }, [bookingScopeKey, bookingStorageKey, createCommands])

  useEffect(() => {
    if (attemptExpiresAt === null) return
    const remaining = attemptExpiresAt - Date.now()
    if (remaining <= 0) { requireBookingReview(); return }
    const timer = setTimeout(requireBookingReview, remaining)
    return () => clearTimeout(timer)
  }, [attemptExpiresAt, requireBookingReview])

  useEffect(() => {
    const timer = setTimeout(() => setCustomerSearch(formCustomer.trim()), 250)
    return () => clearTimeout(timer)
  }, [formCustomer])

  const customerSearchQuery = useQuery<AppointmentCustomerChoice[]>({
    queryKey: ['appointment-customer-search', bookingScopeKey, customerSearch],
    enabled: showCreateModal && recoveryReady && bookingScopeKey !== null && canSearchCustomers
      && !selectedCustomer && !createAttemptLocked && customerSearch.length >= 2,
    queryFn: async ({ signal }) => {
      if (!studioIdentity || !bookingScopeKey) throw new Error(isEn ? 'Your session is not ready.' : 'Phiên đăng nhập chưa sẵn sàng.')
      const response = await fetch(`/api/customers?${new URLSearchParams({ search: customerSearch, status: 'ACTIVE', pageSize: '20' })}`, {
        signal, headers: studioScopeHeaders(studioIdentity),
      })
      const value: unknown = await response.json().catch(() => null)
      if (signal.aborted || currentBookingScope.current !== bookingScopeKey) throw new DOMException('Scope changed', 'AbortError')
      if (!response.ok) {
        if (response.status === 401) throw new Error(isEn ? 'Please sign in again to search customers.' : 'Vui lòng đăng nhập lại để tìm khách hàng.')
        if (response.status === 403) throw new Error(isEn ? 'You do not have permission to search customers.' : 'Bạn chưa có quyền tìm khách hàng.')
        throw new Error(isEn ? 'Could not search customers. Try again.' : 'Chưa tìm được khách hàng. Vui lòng thử lại.')
      }
      try { return readAppointmentCustomerChoices(value, studioIdentity.organizationId) }
      catch { throw new Error(isEn ? 'Could not verify the customer results. Try again.' : 'Chưa xác minh được kết quả khách hàng. Vui lòng thử lại.') }
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const customerChoices = customerSearch === formCustomer.trim() && !selectedCustomer && !createAttemptLocked
    ? customerSearchQuery.data ?? [] : []

  useEffect(() => {
    if (!showCreateModal || selectedCustomer || createAttemptLocked || !canSearchCustomers) {
      void queryClient.cancelQueries({ queryKey: ['appointment-customer-search', bookingScopeKey] })
    }
  }, [showCreateModal, selectedCustomer, createAttemptLocked, canSearchCustomers, bookingScopeKey, queryClient])

  const handleOpenQuickBooking = (dateStr?: string, timeStr?: string, teacherId?: string) => {
    if (!bookingScopeKey || !recoveryReady || !canCreateAppointment) return
    if (createAttemptLocked || recoveryReview || createCommands.pendingFor(bookingScopeKey)) {
      setShowCreateModal(true)
      return
    }
    if (dateStr) setFormDate(dateStr)
    if (timeStr) setFormTime(timeStr)
    if (teacherId) setFormTeacherId(teacherId)
    if (servicesList.length > 0 && !formServiceId) setFormServiceId(servicesList[0]?.id ?? '')
    if (teachersList.length > 0 && !formTeacherId && !teacherId) setFormTeacherId(teachersList[0]?.id ?? '')
    setShowCreateModal(true)
  }

  const handleGetQuote=async()=>{
    if(quoteBusyRef.current||!studioIdentity||!bookingScopeKey||!bookingSession||!selectedBookingService?.profileId||!selectedBookingBoard||!bookingTeachers.some(row=>row.id===formTeacherId)||!bookingLocations.some(row=>row.id===formLocationId)||createAttemptLocked)return
    const captured=quoteIntent,capturedSelection=quoteSelection,capturedScope=bookingScopeKey;quoteBusyRef.current=true;setQuoteBusy(true);setCreateError(null);setQuoted(null)
    try{
      const fresh=await authClient.getSession({query:{disableCookieCache:true}})
      if(currentBookingScope.current!==capturedScope||currentQuoteSelection.current!==capturedSelection)return
      if(fresh.error||fresh.data?.user.id!==studioIdentity.viewerUserId||fresh.data.session.id!==bookingSession.session.id)throw new Error(isEn?'Your session changed. Reload before booking.':'Phiên đăng nhập đã thay đổi. Vui lòng tải lại.')
      const response=await fetch('/api/appointments/quotes',{method:'POST',headers:{'Content-Type':'application/json',...studioScopeHeaders(studioIdentity)},body:JSON.stringify({boardId:selectedBookingBoard.id,serviceId:selectedBookingService.profileId,instructorId:formTeacherId,locationId:formLocationId,roomId:formRoomId||null,resourceIds:[],startAt:studioLocalDateTimeToISO(`${formDate}T${formTime}`,selectedBookingBoard.timezone),addons:Object.entries(formAddons).filter(([,quantity])=>quantity>0).map(([addonId,quantity])=>({addonId,quantity}))})})
      const body=await response.json();if(currentBookingScope.current!==capturedScope||currentQuoteSelection.current!==capturedSelection)return
      if(!response.ok)throw new Error(body.error??(isEn?'Could not create quote.':'Chưa lấy được báo giá.'))
      const value=body.data as AppointmentQuoteView
      if(!value?.id||!value.hash||!value.terms||value.board?.boardId!==selectedBookingBoard.id||value.terms.organizationId!==studioIdentity.organizationId||value.terms.actorUserId!==studioIdentity.viewerUserId)throw new Error(isEn?'Quote response needs review.':'Phản hồi báo giá cần kiểm tra lại.')
      if(value.board?.boardVersion!==selectedBookingBoard.version||value.board.configurationVersion!==selectedBookingBoard.configurationVersion){
        await reloadBookingCatalog()
        if(currentBookingScope.current!==capturedScope||currentQuoteSelection.current!==capturedSelection)return
        setFormTime('')
        throw new Error(isEn?'The board configuration changed. Review the refreshed board and choose the time again.':'Cấu hình bảng lịch đã thay đổi. Kiểm tra bảng vừa tải lại và chọn lại giờ.')
      }
      setQuoted({intent:captured,quote:value})
    }catch(error){if(currentBookingScope.current===capturedScope&&currentQuoteSelection.current===capturedSelection)setCreateError(error instanceof Error?error.message:'Chưa lấy được báo giá.')}
    finally{if(currentBookingScope.current===capturedScope){quoteBusyRef.current=false;setQuoteBusy(false)}}
  }

  const handleCreateAppointmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (checkingBooking.current) return
    if (!studioIdentity || !bookingScopeKey || !bookingSession || !canCreateAppointment || !recoveryReady || recoveryReview || scopeRefreshRequired) {
      setCreateError(isEn ? 'Your session or booking recovery is unavailable. Reload or review the pending booking.' : 'Phiên đăng nhập hoặc khôi phục yêu cầu chưa sẵn sàng. Vui lòng tải lại hoặc đối chiếu lịch đang chờ.')
      return
    }
    if (!formCustomer.trim()) return
    const effServiceId = formServiceId || servicesList[0]?.id
    const effTeacherId = formTeacherId || teachersList[0]?.id
    const prior=createCommands.pendingFor(bookingScopeKey)
    if(!effServiceId||!effTeacherId||(!prior&&(!quoteCurrent||!quoteCurrent.available||Date.parse(quoteCurrent.expiresAt)<=Date.now()))){
      setCreateError(isEn?'Review a current available quote before booking.':'Vui lòng xem báo giá còn hiệu lực và khung giờ trống trước khi đặt lịch.');return
    }
    const payload:StaffAppointmentDraft=prior?JSON.parse(prior.body) as StaffAppointmentDraft:{
      ...(selectedCustomer?{customerProfileId:selectedCustomer.id}:{customerName:formCustomer.trim(),customerPhone:formPhone.trim()||undefined}),
      offeringId:effServiceId,teacherId:effTeacherId,locationId:quoteCurrent!.terms.locationId,roomId:quoteCurrent!.terms.roomId??undefined,
      startAt:quoteCurrent!.terms.startAt,durationMinutes:quoteCurrent!.terms.durationMinutes,
      catalogQuoteId:quoteCurrent!.id,catalogQuoteHash:quoteCurrent!.hash,notes:formNotes.trim()||undefined,autoConfirm:true
    }
    // The ref-backed lease is acquired before any await; a second click cannot send another command.
    let lease: ReturnType<StaffAppointmentAttemptTracker['begin']>
    try { lease = createCommands.begin(bookingScopeKey, payload, formCustomer.trim(), () => `staff_appointment_${crypto.randomUUID()}`) }
    catch {
      requireBookingReview()
      setCreateError(isEn ? 'Could not start or recover this booking. Review the pending request before retrying.' : 'Chưa khởi tạo hoặc khôi phục được yêu cầu. Vui lòng đối chiếu yêu cầu đang chờ trước khi thử lại.')
      return
    }
    if (!lease) return
    const activeLease = lease
    const controller = new AbortController()
    createController.current = controller
    const isCurrent = () => !controller.signal.aborted && currentBookingScope.current === bookingScopeKey
      && window.location.origin === bookingOrigin && createCommands.isCurrent(activeLease)
    const unknownMessage = isEn
      ? 'The booking outcome is not confirmed. Retry the same booking to check it safely.'
      : 'Chưa xác nhận được kết quả đặt lịch. Hãy thử lại cùng yêu cầu để đối chiếu an toàn.'
    setIsCreating(true)
    setRecordedBooking(null)
    setCreateAttemptLocked(true)
    setAttemptExpiresAt(activeLease.attempt.expiresAt)
    setReviewCommandKey(activeLease.attempt.key)
    if(!bookingStorageKey||!storeStaffAppointment(bookingStorage(),bookingStorageKey,activeLease.attempt)){
      setStorageUnavailable(true);createCommands.finish(activeLease,'UNKNOWN');createController.current=null;setIsCreating(false);
      setCreateError(isEn?'The request cannot be saved for recovery. Enable browser storage before sending this booking.':'Chưa lưu được yêu cầu để khôi phục. Hãy bật lưu trữ trình duyệt trước khi gửi lịch hẹn.');return
    }
    setCreateError(null)
    try {
      // Read the live cookie session before writing; the server also checks the expected studio and actor headers.
      const freshSession = await authClient.getSession({ query: { disableCookieCache: true } })
      if (!isCurrent()) return
      if (freshSession.error) throw new Error('SESSION_CHECK_UNAVAILABLE')
      const freshIdentity = freshSession.data
      if (!freshIdentity || freshIdentity.user.id !== studioIdentity.viewerUserId || freshIdentity.session.id !== bookingSession.session.id) {
        createCommands.requireReview()
        if (bookingStorageKey && !markStoredStaffAppointmentForReview(bookingStorage(), bookingStorageKey, bookingScopeKey, activeLease.attempt.key, 'SCOPE_CHANGED')) setStorageUnavailable(true)
        setScopeRefreshRequired(true)
        setRecoveryReview(true)
        setCreateAttemptLocked(true)
        setAttemptExpiresAt(null)
        setRecoveredAttempt(false)
        setSelectedCustomer(null)
        setFormCustomer('')
        setFormPhone('')
        setFormNotes('')
        setCreateError(isEn ? 'Your account or session changed. Reload before booking.' : 'Tài khoản hoặc phiên đăng nhập đã thay đổi. Vui lòng tải lại trước khi đặt lịch.')
        return
      }
      const response = await fetch('/api/appointments', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...studioScopeHeaders(studioIdentity) },
        body: activeLease.attempt.body,
      })
      const value: unknown = await response.json().catch(() => null)
      if (!isCurrent()) return
      if (!response.ok) {
        const details = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
        if (isAppointmentReviewConflict(response.status, details.code)) {
          createCommands.requireReview()
          setRecoveryReview(true)
          setCreateAttemptLocked(true)
          setAttemptExpiresAt(null)
          setScopeRefreshRequired(details.code === 'STUDIO_CONTEXT_CHANGED')
          if (bookingStorageKey && !markStoredStaffAppointmentForReview(bookingStorage(), bookingStorageKey, bookingScopeKey, activeLease.attempt.key, details.code === 'STUDIO_CONTEXT_CHANGED' ? 'SCOPE_CHANGED' : 'CONFLICT')) setStorageUnavailable(true)
          setCreateError(details.code === 'STUDIO_CONTEXT_CHANGED'
            ? (isEn ? 'The current account or studio changed. Reload this page before continuing.' : 'Tài khoản hoặc studio hiện tại đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.')
            : (isEn ? 'This request has different details from a recorded command. Check the request before booking again.' : 'Yêu cầu này khác với thông tin đã được ghi nhận. Hãy kiểm tra yêu cầu trước khi đặt lịch tiếp.'))
          return
        }
        const definitive = isDefinitiveAppointmentRejection(response.status)
        createCommands.finish(activeLease, definitive ? 'REJECTED' : 'UNKNOWN')
        setCreateAttemptLocked(!definitive)
        if (definitive) {
          setQuoted(null)
          const retainedKey = createCommands.retainedKeyFor(bookingScopeKey)
          if (bookingStorageKey && !(retainedKey
            ? storeStaffAppointmentRetryKey(bookingStorage(), bookingStorageKey, bookingScopeKey, retainedKey)
            : clearStoredStaffAppointment(bookingStorage(), bookingStorageKey))) setStorageUnavailable(true)
          if (!retainedKey) setReviewCommandKey(null)
          setAttemptExpiresAt(null)
          setRecoveredAttempt(false)
        }
        setCreateError(definitive
          ? details.code === 'CUSTOMER_IDENTITY_AMBIGUOUS'
            ? (isEn ? 'More than one customer matches. Choose the correct customer from the search results.' : 'Có nhiều khách hàng trùng thông tin. Hãy chọn đúng khách hàng trong kết quả tìm kiếm.')
            : typeof details.error === 'string' ? details.error : (isEn ? 'Booking failed. Check the form and try again.' : 'Chưa đặt được lịch. Vui lòng kiểm tra thông tin và thử lại.')
          : unknownMessage)
        return
      }
      const createdAppointmentId = readStaffAppointmentReceipt(value, studioIdentity.organizationId, activeLease.attempt)
      setRecordedBooking({ id: createdAppointmentId, removed: false })
      setQuoted(null)
      createCommands.finish(activeLease, 'SUCCESS')
      if (bookingStorageKey && !clearStoredStaffAppointment(bookingStorage(), bookingStorageKey)) setStorageUnavailable(true)
      setCreateAttemptLocked(false)
      setAttemptExpiresAt(null)
      setRecoveredAttempt(false)
      setReviewCommandKey(null)
      setUsingVerifiedKey(false)
      setActionSuccessMessage(isEn
        ? `Successfully scheduled appointment for ${activeLease.attempt.customerName}!`
        : `Đã đặt lịch hẹn thành công cho ${activeLease.attempt.customerName}!`)
      setShowCreateModal(false)
      setSelectedCustomer(null)
      setFormCustomer('')
      setFormPhone('')
      setFormNotes('')
      // A refresh failure must not turn an acknowledged booking into an unknown write.
      void queryClient.invalidateQueries({ queryKey: ['appointments', bookingScopeKey] }).catch(() => {})
    } catch {
      if (!isCurrent()) return
      createCommands.finish(activeLease, 'UNKNOWN')
      setCreateError(unknownMessage)
    } finally {
      if (createController.current === controller) {
        createController.current = null
        if (currentBookingScope.current === bookingScopeKey) setIsCreating(false)
      }
    }
  }

  const handleCheckBookingRequest = async () => {
    if (!studioIdentity || !bookingScopeKey || !bookingSession || !recoveryReady || scopeRefreshRequired || checkingBooking.current || createController.current) return
    const commandKey = createCommands.pendingFor(bookingScopeKey)?.key ?? reviewCommandKey
    if (!commandKey) {
      setCreateError(isEn ? 'The saved request key could not be recovered. Ask your studio administrator to review the schedule before starting another request.' : 'Không khôi phục được mã yêu cầu đã lưu. Hãy nhờ quản trị viên studio đối chiếu lịch trước khi tạo yêu cầu khác.')
      return
    }
    const controller = new AbortController()
    createController.current = controller
    checkingBooking.current = true
    setIsCheckingBooking(true)
    setCreateError(null)
    const isCurrent = () => !controller.signal.aborted && currentBookingScope.current === bookingScopeKey
      && window.location.origin === bookingOrigin && createController.current === controller
    try {
      const fresh = await authClient.getSession({ query: { disableCookieCache: true } })
      if (!isCurrent()) return
      if (fresh.error) throw new Error('SESSION_CHECK_UNAVAILABLE')
      if (!fresh.data || fresh.data.user.id !== studioIdentity.viewerUserId || fresh.data.session.id !== bookingSession.session.id) {
        createCommands.requireReview()
        if (bookingStorageKey && !markStoredStaffAppointmentForReview(bookingStorage(), bookingStorageKey, bookingScopeKey, commandKey, 'SCOPE_CHANGED')) setStorageUnavailable(true)
        setRecoveryReview(true)
        setCreateAttemptLocked(true)
        setAttemptExpiresAt(null)
        setScopeRefreshRequired(true)
        setSelectedCustomer(null)
        setFormCustomer('')
        setFormPhone('')
        setFormNotes('')
        setCreateError(isEn ? 'Your account or session changed. Reload before checking this request.' : 'Tài khoản hoặc phiên đăng nhập đã thay đổi. Vui lòng tải lại trước khi kiểm tra yêu cầu.')
        return
      }
      const response = await fetch(`/api/appointments?${new URLSearchParams({ requestKey: commandKey })}`, {
        signal: controller.signal, headers: studioScopeHeaders(studioIdentity),
      })
      const value: unknown = await response.json().catch(() => null)
      if (!isCurrent()) return
      if (!response.ok) {
        const details = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
        if (details.code === 'STUDIO_CONTEXT_CHANGED') setScopeRefreshRequired(true)
        setCreateError(typeof details.error === 'string' ? details.error
          : (isEn ? 'The request could not be verified. Keep it for review and try checking again.' : 'Chưa xác minh được yêu cầu. Hãy giữ lại để đối chiếu và thử kiểm tra lại.'))
        return
      }
      const result = readStaffAppointmentLookup(value)
      if (result.state === 'RECORDED') {
        createCommands.acknowledgeRecorded()
        if (bookingStorageKey && !clearStoredStaffAppointment(bookingStorage(), bookingStorageKey)) setStorageUnavailable(true)
        setRecoveryReview(false)
        setCreateAttemptLocked(false)
        setAttemptExpiresAt(null)
        setRecoveredAttempt(false)
        setReviewCommandKey(null)
        setUsingVerifiedKey(false)
        setRecordedBooking({ id: result.appointmentId, removed: result.removed })
        setShowCreateModal(false)
        setSelectedCustomer(null)
        setFormCustomer('')
        setFormPhone('')
        setFormNotes('')
        setActionSuccessMessage(result.removed
          ? (isEn ? 'The original request was recorded. Its appointment has since been removed; another booking was not created.' : 'Yêu cầu ban đầu đã được ghi nhận. Lịch hẹn đó đã bị xóa; không tạo thêm lịch hẹn khác.')
          : (isEn ? 'The original booking was found. Another booking was not created.' : 'Đã tìm thấy lịch hẹn của yêu cầu ban đầu. Không tạo thêm lịch hẹn khác.'))
        void queryClient.invalidateQueries({ queryKey: ['appointments', bookingScopeKey] }).catch(() => {})
      } else {
        // A delayed first request could still arrive: the next edited draft keeps the same key.
        createCommands.allowNewDraftWithKey(commandKey)
        if (bookingStorageKey && !storeStaffAppointmentRetryKey(bookingStorage(), bookingStorageKey, bookingScopeKey, commandKey)) setStorageUnavailable(true)
        setRecoveryReview(false)
        setCreateAttemptLocked(false)
        setAttemptExpiresAt(null)
        setRecoveredAttempt(false)
        setUsingVerifiedKey(true)
        setReviewCommandKey(commandKey)
        setCreateError(isEn ? 'No appointment is recorded for this request. You may edit the form; the next submission will continue the same request to prevent duplicates.' : 'Chưa có lịch hẹn được ghi nhận cho yêu cầu này. Bạn có thể sửa biểu mẫu; lần gửi tiếp theo sẽ tiếp tục cùng yêu cầu để tránh trùng lịch.')
      }
    } catch {
      if (isCurrent()) setCreateError(isEn ? 'Could not verify the booking outcome. Keep this request and try checking again.' : 'Chưa kiểm tra được kết quả đặt lịch. Hãy giữ nguyên yêu cầu và thử kiểm tra lại.')
    } finally {
      if (createController.current === controller) {
        createController.current = null
        checkingBooking.current = false
        if (currentBookingScope.current === bookingScopeKey) setIsCheckingBooking(false)
      }
    }
  }

  // ── Room Approval Flow (Modal) ──
  const [availableRooms, setAvailableRooms] = useState<Array<{ id: string; name: string; capacity: number; isAvailable: boolean; conflictReason?: string }>>([])
  const [selectedRoomId, setSelectedRoomId] = useState<string>('')
  const [isLoadingRooms, setIsLoadingRooms] = useState(false)
  const [approveError, setApproveError] = useState<string | null>(null)
  const [isSubmittingApprove, setIsSubmittingApprove] = useState(false)

  const handleOpenApproveModal = async (apt: AppointmentItem) => {
    setApprovingAppointment(apt)
    setIsLoadingRooms(true)
    setApproveError(null)
    setSelectedRoomId('')

    try {
      const res = await fetch(`/api/appointments/${apt.id}/available-rooms`)
      if (!res.ok) throw new Error(isEn ? 'Error checking available rooms' : 'Lỗi kiểm tra phòng khả dụng')
      const json = await res.json()
      const rooms = json.data?.availableRooms || []
      setAvailableRooms(rooms)
      const freeRooms = rooms.filter((r: { isAvailable: boolean }) => r.isAvailable)
      if (json.data?.suggestedRoomId) {
        setSelectedRoomId(json.data.suggestedRoomId)
      } else if (freeRooms.length === 1) {
        setSelectedRoomId(freeRooms[0].id)
      }
    } catch (err: unknown) {
      setApproveError(err instanceof Error ? err.message : (isEn ? 'Cannot load rooms list' : 'Không thể tải danh sách phòng'))
    } finally {
      setIsLoadingRooms(false)
    }
  }

  const handleConfirmApproval = async () => {
    if (!approvingAppointment) return
    setIsSubmittingApprove(true)
    setApproveError(null)

    try {
      const res = await fetch(`/api/appointments/${approvingAppointment.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: selectedRoomId || undefined }),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || (isEn ? 'Error confirming appointment' : 'Lỗi xác nhận lịch hẹn'))
      }

      setLocalOverrides((prev) => ({ ...prev, [approvingAppointment.id]: 'CONFIRMED' }))
      await queryClient.invalidateQueries({ queryKey: ['appointments'] })
      setActionSuccessMessage(
        isEn
          ? `Successfully confirmed appointment for ${approvingAppointment.customerName}!`
          : `Đã phê duyệt và xếp phòng thành công cho ${approvingAppointment.customerName}!`
      )
      setApprovingAppointment(null)
    } catch (err: unknown) {
      setApproveError(err instanceof Error ? err.message : (isEn ? 'Error confirming appointment' : 'Lỗi xác nhận lịch hẹn'))
    } finally {
      setIsSubmittingApprove(false)
    }
  }

  const handleConfirmDecline = async () => {
    if (!decliningAppointment) return
    setIsSubmittingDecline(true)

    try {
      const res = await fetch(`/api/appointments/${decliningAppointment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'DECLINED',
          cancellationReason: declineReason.trim() || undefined,
        }),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || (isEn ? 'Decline request failed' : 'Từ chối yêu cầu thất bại'))
      }

      setLocalOverrides((prev) => ({ ...prev, [decliningAppointment.id]: 'DECLINED' }))
      await queryClient.invalidateQueries({ queryKey: ['appointments'] })
      setActionSuccessMessage(
        isEn
          ? `Declined appointment request from ${decliningAppointment.customerName}.`
          : `Đã từ chối yêu cầu đặt lịch của ${decliningAppointment.customerName}.`
      )
      setDecliningAppointment(null)
      setDeclineReason('')
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error')
    } finally {
      setIsSubmittingDecline(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', fontFamily: 'var(--font-inter)' }}>
      {catalogError&&<p role="alert">{catalogError.message}</p>}
      {boardsError&&activeTab!=='boards'&&<p role="alert">{boardsError.message}</p>}
      {/* ── Feedback Notification ── */}
      {actionSuccessMessage && (
        <div
          style={{
            padding: '12px 16px',
            backgroundColor: 'var(--state-success-bg)',
            border: '1px solid var(--state-success-border)',
            borderRadius: '10px',
            color: 'var(--state-success-text)',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle size={18} weight="bold" />
            <span>{actionSuccessMessage}</span>
          </div>
          <button
            onClick={() => setActionSuccessMessage(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--state-success-text)', padding: '2px' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {recordedBooking && <div role="status" style={{ padding: '8px 12px', marginBottom: '12px', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
        {recordedBooking.removed ? (isEn ? 'The recorded appointment has been removed.' : 'Lịch hẹn đã ghi nhận đã bị xóa.') : <Link href={`/appointments?tab=reservations&appointmentId=${encodeURIComponent(recordedBooking.id)}`} style={{ color: 'var(--color-text-primary)', textDecoration: 'underline' }}>{isEn ? 'View Recorded Appointment' : 'Xem lịch hẹn đã ghi nhận'}</Link>}
      </div>}

      {/* ═════════════════════════════════════════════════════════════════════════
          TAB 1: SCHEDULE (Timetable Hourly Grid in Day & Week Views)
         ═════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'schedule' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Controls Bar: Boards, Staff, Venues, Date navigation, View switchers */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-card)',
              boxShadow: 'var(--shadow-card)',
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {/* Row 1: Selectors & Date Navigation */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
                {/* Board dropdown */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <GridFour size={15} style={{ color: 'var(--color-text-muted)' }} />
                  <select
                    value={boardFilter}
                    onChange={(e) => setBoardSelection({scopeKey:bookingScopeKey,id:e.target.value})}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      borderRadius: '8px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value="ALL">{isEn ? 'All boards' : 'Tất cả các bảng (All boards)'}</option>
                    {boardsList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.slotInterval}m)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Staff dropdown */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <User size={15} style={{ color: 'var(--color-text-muted)' }} />
                  <select
                    value={teacherFilter}
                    onChange={(e) => setTeacherFilter(e.target.value)}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value="">{isEn ? 'All staff' : 'Tất cả nhân sự (All staff)'}</option>
                    {teachersList.map((t) => (
                      <option key={t.id} value={t.fullName}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Venue dropdown */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%' }}>
                  <MapPin size={15} style={{ color: 'var(--color-text-muted)' }} />
                  <select
                    aria-label={isEn?'Filter appointments by venue':'Lọc lịch hẹn theo cơ sở'}
                    value={appointmentVenueValue(venueFilter)}
                    onChange={(e) => setVenueSelection({scopeKey:bookingScopeKey,id:readAppointmentVenueValue(e.target.value)})}
                    style={{
                      minHeight: 44,
                      minWidth: 0,
                      maxWidth: '100%',
                      padding: '6px 12px',
                      fontSize: '13px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value={appointmentVenueValue(null)}>{isEn ? 'All venues' : 'Tất cả cơ sở'}</option>
                    {venueOptions.map(venue=><option key={venue.id} value={appointmentVenueValue(venue.id)}>{venue.label}</option>)}
                  </select>
                </div>
              </div>

              {/* Date navigation & Day/Week View */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Button variant="secondary" size="sm" onClick={handleToday}>
                  {isEn ? 'Today' : 'Hôm nay'}
                </Button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    onClick={handlePrevDate}
                    style={{
                      padding: '6px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    title={isEn ? 'Previous' : 'Trước'}
                  >
                    <CaretLeft size={16} />
                  </button>
                  <span style={{ fontSize: '13px', fontWeight: 700, padding: '0 8px', minWidth: '150px', textAlign: 'center', color: 'var(--text-primary)' }}>
                    {scheduleView === 'WEEK'
                      ? `${weekDays[0]?.dayNum ?? ''} - ${weekDays[6]?.dayNum ?? ''} Tháng ${(weekDays[0]?.dateObj ? weekDays[0].dateObj.getMonth() + 1 : 1)}, ${weekDays[0]?.dateObj ? weekDays[0].dateObj.getFullYear() : ''}`
                      : `${currentDate.getDate()} Tháng ${currentDate.getMonth() + 1}, ${currentDate.getFullYear()}`}
                  </span>
                  <button
                    onClick={handleNextDate}
                    style={{
                      padding: '6px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    title={isEn ? 'Next' : 'Tiếp'}
                  >
                    <CaretRight size={16} />
                  </button>
                </div>

                {/* Day / Week View Switcher */}
                <div style={{ display: 'flex', backgroundColor: 'var(--color-bg)', padding: '2px', borderRadius: '8px', border: '1px solid var(--color-border)' }}>
                  <button
                    onClick={() => setScheduleView('DAY')}
                    style={{
                      padding: '4px 10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: scheduleView === 'DAY' ? 'var(--color-surface)' : 'transparent',
                      color: scheduleView === 'DAY' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                      cursor: 'pointer',
                      boxShadow: scheduleView === 'DAY' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                    }}
                  >
                    {isEn ? 'Day' : 'Ngày'}
                  </button>
                  <button
                    onClick={() => setScheduleView('WEEK')}
                    style={{
                      padding: '4px 10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: scheduleView === 'WEEK' ? 'var(--color-surface)' : 'transparent',
                      color: scheduleView === 'WEEK' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                      cursor: 'pointer',
                      boxShadow: scheduleView === 'WEEK' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                    }}
                  >
                    {isEn ? 'Week' : 'Tuần'}
                  </button>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={15} weight="bold" />}
                  onClick={() => handleOpenQuickBooking()}
                  disabled={!recoveryReady || !canCreateAppointment}
                >
                  {isEn ? 'New Appointment' : 'Đặt lịch mới'}
                </Button>
              </div>
            </div>

            {/* Row 2: Status Legend & Display Toggles (STUVIN Parity) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                borderTop: '1px solid var(--color-border)',
                paddingTop: '10px',
                fontSize: '12px',
                color: 'var(--color-text-secondary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600, color: 'var(--color-text-muted)' }}>{isEn ? 'Legend:' : 'Chú thích hiển thị:'}</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={legendToggles.staff}
                    onChange={(e) => setLegendToggles({ ...legendToggles, staff: e.target.checked })}
                  />
                  <span>{isEn ? 'Staff' : 'HLV phụ trách'}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={legendToggles.venues}
                    onChange={(e) => setLegendToggles({ ...legendToggles, venues: e.target.checked })}
                  />
                  <span>{isEn ? 'Venues' : 'Phòng / Cơ sở'}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={legendToggles.paymentStatus}
                    onChange={(e) => setLegendToggles({ ...legendToggles, paymentStatus: e.target.checked })}
                  />
                  <span>{isEn ? 'Payment status' : 'Thanh toán'}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={legendToggles.serviceColor}
                    onChange={(e) => setLegendToggles({ ...legendToggles, serviceColor: e.target.checked })}
                  />
                  <span>{isEn ? 'Service color' : 'Màu phân loại dịch vụ'}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={legendToggles.customerConfirmation}
                    onChange={(e) => setLegendToggles({ ...legendToggles, customerConfirmation: e.target.checked })}
                  />
                  <span>{isEn ? 'Customer confirmation' : 'Xác nhận khách hàng'}</span>
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--brand-primary)' }} />
                  {isEn ? 'Confirmed' : 'Đã xác nhận'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--state-success-text)' }} />
                  {isEn ? 'Completed' : 'Hoàn thành'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--state-warning-text)' }} />
                  {isEn ? 'Temp Lock' : 'Giữ chỗ'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--state-info-text)' }} />
                  {isEn ? 'Request' : 'Yêu cầu'}
                </span>
              </div>
            </div>
          </div>

          {/* ── Timetable Grid (Week View) ── */}
          {scheduleView === 'WEEK' ? (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                overflowX: 'auto',
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: '900px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)' }}>
                    <th style={{ width: '80px', padding: '12px 8px', fontSize: '11px', fontWeight: 700, color: 'var(--color-text-muted)', textAlign: 'center', borderRight: '1px solid var(--color-border)' }}>
                      GMT+7
                    </th>
                    {weekDays.map((day) => (
                      <th
                        key={day.dateStr}
                        style={{
                          padding: '10px 8px',
                          textAlign: 'center',
                          borderRight: '1px solid var(--color-border)',
                          backgroundColor: day.isToday ? 'var(--brand-surface)' : 'transparent',
                        }}
                      >
                        <div style={{ fontSize: '11px', fontWeight: 600, color: day.isToday ? 'var(--brand-text)' : 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                          {day.dayName}
                        </div>
                        <div
                          style={{
                            fontFamily: 'var(--font-manrope)',
                            fontSize: '16px',
                            fontWeight: 800,
                            color: day.isToday ? 'var(--brand-text)' : 'var(--color-text-primary)',
                            marginTop: '2px',
                          }}
                        >
                          {day.dayNum}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {timetableHours.map((hour) => {
                    const hourStr = String(hour).padStart(2, '0') + ':00'
                    return (
                      <tr key={hour} style={{ borderBottom: '1px solid var(--color-border)', height: '80px' }}>
                        {/* Time Column */}
                        <td
                          style={{
                            padding: '8px',
                            textAlign: 'center',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            color: 'var(--color-text-muted)',
                            borderRight: '1px solid var(--color-border)',
                            backgroundColor: 'var(--color-bg)',
                            verticalAlign: 'top',
                          }}
                        >
                          {hourStr}
                        </td>

                        {/* 7 Days Columns */}
                        {weekDays.map((day) => {
                          const slotAppointments = filteredAppointments.filter((a) => {
                            if (a.date !== day.dateStr) return false
                            const aHour = Number(a.startTime.split(':')[0])
                            return aHour === hour
                          })

                          return (
                            <td
                              key={day.dateStr}
                              onClick={() => {
                                if (slotAppointments.length === 0) {
                                  handleOpenQuickBooking(day.dateStr, `${hourStr}`)
                                }
                              }}
                              style={{
                                padding: '4px',
                                borderRight: '1px solid var(--color-border)',
                                verticalAlign: 'top',
                                backgroundColor: day.isToday ? 'rgba(99,102,241,0.06)' : 'transparent',
                                cursor: slotAppointments.length === 0 ? 'pointer' : 'default',
                                transition: 'background-color 150ms ease',
                                position: 'relative',
                              }}
                              className={slotAppointments.length === 0 ? 'hover:bg-[var(--brand-surface)]' : ''}
                            >
                              {slotAppointments.map((apt) => {
                                const board = getBoardForAppointment(apt)
                                const isCompleted = apt.status === 'COMPLETED'
                                const isHeld = apt.status === 'HELD'
                                const isRequested = apt.status === 'REQUESTED'

                                const bgColor = isCompleted
                                  ? 'var(--bg-surface-muted)'
                                  : isHeld
                                  ? 'var(--state-warning-bg)'
                                  : isRequested
                                  ? 'var(--state-info-bg)'
                                  : 'var(--brand-surface)'

                                const accentColor = isCompleted
                                  ? 'var(--text-muted)'
                                  : isHeld
                                  ? 'var(--state-warning-text)'
                                  : isRequested
                                  ? 'var(--state-info-text)'
                                  : board?.color || 'var(--brand-text)'

                                return (
                                  <div
                                    key={apt.id}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedAppointmentForDetail(apt)
                                    }}
                                    style={{
                                      backgroundColor: bgColor,
                                      borderLeft: `3px solid ${accentColor}`,
                                      borderRadius: '6px',
                                      padding: '6px 8px',
                                      marginBottom: '4px',
                                      cursor: 'pointer',
                                      boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                                      fontSize: '11px',
                                      overflow: 'hidden',
                                    }}
                                    className="hover:scale-[1.02] transition-transform"
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                                      <span style={{ fontWeight: 700, color: accentColor }}>
                                        {apt.startTime} - {apt.endTime}
                                      </span>
                                      <span
                                        style={{
                                          fontSize: '9.5px',
                                          fontWeight: 700,
                                          padding: '1px 4px',
                                          borderRadius: '4px',
                                          backgroundColor: 'var(--bg-surface)',
                                          color: accentColor,
                                        }}
                                      >
                                        {apt.status === 'CONFIRMED' ? 'OK' : apt.status}
                                      </span>
                                    </div>

                                    <div style={{ fontWeight: 700, color: 'var(--color-text-primary)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {apt.serviceName}
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', color: 'var(--color-text-secondary)' }}>
                                      <AvatarInitials name={apt.customerName} size={14} />
                                      <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {apt.customerName}
                                      </span>
                                    </div>

                                    {legendToggles.staff && (
                                      <div style={{ color: 'var(--color-text-muted)', fontSize: '10px', marginTop: '2px' }}>
                                        👤 {apt.teacherName}
                                      </div>
                                    )}

                                    {legendToggles.venues && (
                                      <div style={{ color: 'var(--color-text-muted)', fontSize: '10px' }}>
                                        📍 {apt.roomName}
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* ── Timetable Grid (Day View by Staff) ── */
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                overflowX: 'auto',
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: '800px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)' }}>
                    <th style={{ width: '80px', padding: '12px 8px', fontSize: '11px', fontWeight: 700, color: 'var(--color-text-muted)', textAlign: 'center', borderRight: '1px solid var(--color-border)' }}>
                      GMT+7
                    </th>
                    {teachersList.map((teacher) => (
                      <th
                        key={teacher.id}
                        style={{
                          padding: '12px 10px',
                          textAlign: 'center',
                          borderRight: '1px solid var(--color-border)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          <AvatarInitials name={teacher.fullName} size={24} />
                          <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            {teacher.fullName}
                          </span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {timetableHours.map((hour) => {
                    const hourStr = String(hour).padStart(2, '0') + ':00'
                    return (
                      <tr key={hour} style={{ borderBottom: '1px solid var(--color-border)', height: '75px' }}>
                        <td
                          style={{
                            padding: '8px',
                            textAlign: 'center',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            color: 'var(--color-text-muted)',
                            borderRight: '1px solid var(--color-border)',
                            backgroundColor: 'var(--color-bg)',
                            verticalAlign: 'top',
                          }}
                        >
                          {hourStr}
                        </td>

                        {teachersList.map((teacher) => {
                          const slotAppointments = filteredAppointments.filter((a) => {
                            if (a.date !== selectedDayStr) return false
                            if (a.teacherName !== teacher.fullName) return false
                            const aHour = Number(a.startTime.split(':')[0])
                            return aHour === hour
                          })

                          return (
                            <td
                              key={teacher.id}
                              onClick={() => {
                                if (slotAppointments.length === 0) {
                                  handleOpenQuickBooking(selectedDayStr, `${hourStr}`, teacher.id)
                                }
                              }}
                              style={{
                                padding: '4px',
                                borderRight: '1px solid var(--color-border)',
                                verticalAlign: 'top',
                                cursor: slotAppointments.length === 0 ? 'pointer' : 'default',
                              }}
                              className={slotAppointments.length === 0 ? 'hover:bg-[var(--brand-surface)]' : ''}
                            >
                              {slotAppointments.map((apt) => {
                                const board = getBoardForAppointment(apt)
                                const isCompleted = apt.status === 'COMPLETED'
                                const isHeld = apt.status === 'HELD'
                                const isRequested = apt.status === 'REQUESTED'

                                const bgColor = isCompleted
                                  ? 'var(--bg-surface-muted)'
                                  : isHeld
                                  ? 'var(--state-warning-bg)'
                                  : isRequested
                                  ? 'var(--state-info-bg)'
                                  : 'var(--brand-surface)'

                                const accentColor = isCompleted
                                  ? 'var(--text-muted)'
                                  : isHeld
                                  ? 'var(--state-warning-text)'
                                  : isRequested
                                  ? 'var(--state-info-text)'
                                  : board?.color || 'var(--brand-text)'

                                return (
                                  <div
                                    key={apt.id}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedAppointmentForDetail(apt)
                                    }}
                                    style={{
                                      backgroundColor: bgColor,
                                      borderLeft: `3px solid ${accentColor}`,
                                      borderRadius: '6px',
                                      padding: '6px 8px',
                                      cursor: 'pointer',
                                      fontSize: '11px',
                                    }}
                                  >
                                    <div style={{ fontWeight: 700, color: accentColor }}>
                                      {apt.startTime} - {apt.endTime}
                                    </div>
                                    <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{apt.serviceName}</div>
                                    <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                                      {apt.customerName} ({apt.roomName})
                                    </div>
                                  </div>
                                )
                              })}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          TAB 2: RESERVATIONS (STUVIN Image 3 Parity Table View)
         ═════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'reservations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Scope Pills: All | Upcoming | Past */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {[
              { key: 'ALL', label: isEn ? `All (${appointments.length})` : `Tất cả (${appointments.length})` },
              { key: 'UPCOMING', label: isEn ? `Upcoming (${kpis.confirmed + kpis.held})` : `Sắp tới (${kpis.confirmed + kpis.held})` },
              { key: 'PAST', label: isEn ? `Past (${kpis.allCompleted})` : `Đã hoàn thành (${kpis.allCompleted})` },
            ].map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setReservationsScope(pill.key as typeof reservationsScope)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '20px',
                  fontSize: '12px',
                  fontWeight: 700,
                  border: reservationsScope === pill.key ? '1px solid var(--brand-primary)' : '1px solid var(--border-default)',
                  backgroundColor: reservationsScope === pill.key ? 'var(--brand-surface)' : 'var(--bg-surface)',
                  color: reservationsScope === pill.key ? 'var(--brand-text)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Search & Filters Bar */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-card)',
              boxShadow: 'var(--shadow-card)',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
              {/* Search input */}
              <div style={{ position: 'relative', width: '260px' }}>
                <MagnifyingGlass
                  size={14}
                  style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }}
                />
                <input
                  type="text"
                  placeholder={isEn ? 'Search customer, staff, service...' : 'Tìm khách hàng, HLV, dịch vụ...'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px 7px 30px',
                    fontSize: '13px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Status filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{
                  padding: '7px 10px',
                  fontSize: '13px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-default)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  outline: 'none',
                }}
              >
                <option value="">{isEn ? 'All Statuses' : 'Tất cả trạng thái'}</option>
                <option value="CONFIRMED">{isEn ? 'Confirmed' : 'Đã xác nhận'}</option>
                <option value="COMPLETED">{isEn ? 'Completed' : 'Đã hoàn thành'}</option>
                <option value="HELD">{isEn ? 'Temp Lock' : 'Đang giữ chỗ'}</option>
                <option value="REQUESTED">{isEn ? 'Requested' : 'Yêu cầu mới'}</option>
                <option value="CANCELLED">{isEn ? 'Cancelled' : 'Đã hủy'}</option>
              </select>

              {/* Staff filter */}
              <select
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                style={{
                  padding: '7px 10px',
                  fontSize: '13px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-default)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  outline: 'none',
                }}
              >
                <option value="">{isEn ? 'All Staff' : 'Tất cả HLV'}</option>
                {teachersList.map((t) => (
                  <option key={t.id} value={t.fullName}>
                    {t.fullName}
                  </option>
                ))}
              </select>

              {/* Board filter */}
              <select
                value={boardFilter}
                onChange={(e) => setBoardSelection({scopeKey:bookingScopeKey,id:e.target.value})}
                style={{
                  padding: '7px 10px',
                  fontSize: '13px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-default)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  outline: 'none',
                }}
              >
                <option value="ALL">{isEn ? 'All Boards' : 'Tất cả Bảng'}</option>
                {boardsList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <Button
              variant="primary"
              size="md"
              icon={<Plus size={16} weight="bold" />}
              onClick={() => handleOpenQuickBooking()}
                  disabled={!recoveryReady || !canCreateAppointment}
            >
              {isEn ? 'New Appointment' : 'Đặt lịch mới'}
            </Button>
          </div>

          {/* Reservations Table (Image 3 Parity Columns) */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-card)',
              boxShadow: 'var(--shadow-card)',
              overflowX: 'auto',
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Appointment' : 'Dịch vụ hẹn'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Scheduled at' : 'Thời gian'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Board' : 'Bảng'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Venue' : 'Địa điểm / Phòng'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Staff' : 'HLV phụ trách'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)', textAlign: 'right' }}>{isEn ? 'Price' : 'Giá'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>{isEn ? 'Attendees' : 'Học viên'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)', textAlign: 'center' }}>{isEn ? 'Status' : 'Trạng thái'}</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--color-text-secondary)', textAlign: 'right' }}>{isEn ? 'Actions' : 'Thao tác'}</th>
                </tr>
              </thead>
              <tbody>
                {isLoadingAppointments ? (
                  <tr>
                    <td colSpan={9} style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                      <SpinnerGap size={32} className="animate-spin" style={{ margin: '0 auto 8px', color: 'var(--brand-primary)' }} />
                      <p style={{ margin: 0, fontWeight: 500, color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                        {isEn ? 'Loading reservations...' : 'Đang tải danh sách đặt hẹn...'}
                      </p>
                    </td>
                  </tr>
                ) : filteredAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                      <CalendarBlank size={36} weight="duotone" style={{ opacity: 0.4, margin: '0 auto 8px' }} />
                      <p style={{ margin: 0, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                        {isEn ? 'No reservations found' : 'Không tìm thấy lượt đặt chỗ phù hợp'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredAppointments.map((apt) => {
                    const board = getBoardForAppointment(apt)
                    return (
                      <tr key={apt.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        {/* Appointment Name & Color Tag */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span
                              style={{
                                width: '10px',
                                height: '10px',
                                borderRadius: '50%',
                                backgroundColor: board?.color || '#64748B',
                                flexShrink: 0,
                              }}
                            />
                            <div>
                              <div style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}>{apt.serviceName}</div>
                              {apt.notes && (
                                <div style={{ fontSize: '11px', color: 'var(--state-warning-text)', marginTop: '2px' }} title={apt.notes}>
                                  📝 {apt.notes}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Scheduled at */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ padding: '3px 6px', borderRadius: '4px', backgroundColor: 'var(--color-bg)', color: 'var(--color-primary)', fontWeight: 700, fontSize: '12px' }}>
                              {apt.startTime} - {apt.endTime}
                            </span>
                            <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>{apt.date}</span>
                          </div>
                        </td>

                        {/* Board */}
                        <td style={{ padding: '12px 16px' }}>
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: `${board?.color ?? '#64748B'}15`,
                              color: board?.color ?? '#64748B',
                              fontWeight: 700,
                              fontSize: '11.5px',
                            }}
                          >
                            {!boardsAvailable
                              ? (boardsPending && canReadBoards ? (isEn ? 'Loading boards…' : 'Đang tải bảng…') : (isEn ? 'Board data unavailable' : 'Chưa đọc được dữ liệu bảng'))
                              : board?.name ?? (apt.boardId ? (isEn?'Board no longer available':'Bảng không còn khả dụng') : (isEn?'No recorded board':'Chưa ghi nhận bảng'))}
                          </span>
                        </td>

                        {/* Venue */}
                        <td style={{ padding: '12px 16px', color: 'var(--color-text-secondary)' }}>
                          {getVenueNameForAppointment(apt)}
                        </td>

                        {/* Staff */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <AvatarInitials name={apt.teacherName} size={22} />
                            <span style={{ fontWeight: 600 }}>{apt.teacherName}</span>
                          </div>
                        </td>

                        {/* Price */}
                        <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700, fontFamily: 'var(--font-manrope)', color: 'var(--color-primary)' }}>
                          {apt.currency?formatMoney(apt.price,apt.currency,locale):'—'}
                        </td>

                        {/* Attendees (👥 1 + Name linking to CRM) */}
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>👥 1</span>
                            {apt.customerProfileId ? (
                              <Link
                                href={`/customers/${apt.customerProfileId}`}
                                style={{ fontWeight: 600, color: 'var(--color-primary)', textDecoration: 'none' }}
                                className="hover:underline"
                                title={isEn ? 'View CRM profile' : 'Xem hồ sơ học viên'}
                              >
                                {apt.customerName}
                              </Link>
                            ) : (
                              <span style={{ fontWeight: 600 }}>{apt.customerName}</span>
                            )}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginLeft: '22px' }}>
                            {apt.customerPhone}
                          </div>
                        </td>

                        {/* Status */}
                        <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                          <StatusBadge
                            status={
                              apt.status === 'CONFIRMED' || apt.status === 'COMPLETED'
                                ? 'active'
                                : apt.status === 'HELD'
                                ? 'paused'
                                : apt.status === 'DECLINED' || apt.status === 'CANCELLED'
                                ? 'failed'
                                : 'draft'
                            }
                            label={
                              apt.status === 'CONFIRMED'
                                ? (isEn ? 'Confirmed' : 'Đã xác nhận')
                                : apt.status === 'HELD'
                                ? (isEn ? 'Temp Lock' : 'Đang giữ chỗ')
                                : apt.status === 'REQUESTED'
                                ? (isEn ? 'Requested' : 'Đã yêu cầu')
                                : apt.status === 'COMPLETED'
                                ? (isEn ? 'Completed' : 'Hoàn thành')
                                : apt.status === 'DECLINED'
                                ? (isEn ? 'Declined' : 'Đã từ chối')
                                : (isEn ? 'Cancelled' : 'Đã hủy')
                            }
                          />
                        </td>

                        {/* Actions */}
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '4px' }}>
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Eye size={13} />}
                              onClick={() => setSelectedAppointmentForDetail(apt)}
                              title={isEn ? 'View appointment details' : 'Xem chi tiết'}
                            >
                              {isEn ? 'View' : 'Chi tiết'}
                            </Button>
                            {apt.status === 'CONFIRMED' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleUpdateStatus(apt.id, 'COMPLETED')}
                                title={isEn ? 'Mark as completed' : 'Điểm danh hoàn thành'}
                              >
                                {isEn ? 'Check-in' : 'Điểm danh'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          TAB 3: REQUESTS (Client Pending Requests)
         ═════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'requests' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Informational banner */}
          <div
            style={{
              padding: '16px 20px',
              borderRadius: '12px',
              backgroundColor: 'var(--state-warning-bg)',
              border: '1px solid var(--state-warning-border)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '12px',
              color: 'var(--state-warning-text)',
            }}
          >
            <Clock size={24} weight="bold" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <h4 style={{ margin: '0 0 4px', fontSize: '14px', fontWeight: 700 }}>
                {isEn ? 'Client Appointment Requests Waiting for Confirmation' : 'Yêu cầu đặt lịch dịch vụ từ khách hàng chờ duyệt'}
              </h4>
              <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5 }}>
                {isEn
                  ? 'Clients have submitted appointment requests from your public studio page. Review available rooms and instructor availability before approving or declining.'
                  : 'Học viên và khách hàng đã gửi yêu cầu đặt lịch dịch vụ qua trang public của studio. Vui lòng kiểm tra tình trạng phòng tập và huấn luyện viên để duyệt hoặc từ chối yêu cầu.'}
              </p>
            </div>
          </div>

          {filteredAppointments.length === 0 ? (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                padding: '48px 24px',
                textAlign: 'center',
                color: 'var(--color-text-muted)',
              }}
            >
              <div style={{ width: '48px', height: '48px', borderRadius: '50%', backgroundColor: 'var(--state-success-bg)', color: 'var(--state-success-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                <CheckCircle size={28} weight="bold" />
              </div>
              <p style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 4px' }}>
                {isEn ? 'No pending requests' : 'Không có yêu cầu chờ duyệt nào'}
              </p>
              <p style={{ fontSize: '13px', margin: 0 }}>
                {isEn ? 'All appointment requests have been processed.' : 'Tất cả các yêu cầu đặt lịch dịch vụ từ khách hàng đã được xử lý và phân bổ xong.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '16px' }}>
              {filteredAppointments.map((req) => (
                <div
                  key={req.id}
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '14px',
                    padding: '20px',
                    boxShadow: 'var(--shadow-card)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <AvatarInitials name={req.customerName} size={40} />
                      <div>
                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                          {req.customerName}
                        </h4>
                        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>{req.customerPhone}</span>
                      </div>
                    </div>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        backgroundColor: 'var(--state-info-bg)',
                        color: 'var(--state-info-text)',
                        fontSize: '11px',
                        fontWeight: 700,
                      }}
                    >
                      {isEn ? 'New Request' : 'Yêu cầu mới'}
                    </span>
                  </div>

                  <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'var(--color-bg)', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Service:' : 'Dịch vụ:'}</span>
                      <span style={{ fontWeight: 700, color: 'var(--color-text-primary)' }}>{req.serviceName}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Instructor:' : 'HLV mong muốn:'}</span>
                      <span style={{ fontWeight: 600 }}>{req.teacherName}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Time Slot:' : 'Thời gian đề xuất:'}</span>
                      <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>{req.date} ({req.startTime} - {req.endTime})</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Price:' : 'Học phí:'}</span>
                      <span style={{ fontWeight: 700, fontFamily: 'var(--font-manrope)', color: 'var(--color-text-primary)' }}>{req.currency?formatMoney(req.price,req.currency,locale):'—'}</span>
                    </div>
                  </div>

                  {req.notes && (
                    <div style={{ padding: '8px 10px', borderRadius: '8px', backgroundColor: 'var(--state-warning-bg)', border: '1px solid var(--state-warning-border)', fontSize: '12px', color: 'var(--state-warning-text)' }}>
                      <strong>{isEn ? 'Client Note:' : 'Ghi chú:'}</strong> {req.notes}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleOpenApproveModal(req)}
                      style={{ flex: 1 }}
                    >
                      {isEn ? 'Approve & Assign Room' : 'Xác nhận & Xếp phòng'}
                    </Button>
                    <Button
                      variant="danger-outlined"
                      size="sm"
                      onClick={() => setDecliningAppointment(req)}
                    >
                      {isEn ? 'Decline' : 'Từ chối'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          TAB 4: SERVICES & ADD-ONS (STUVIN Image 4 Parity)
         ═════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'services' && <AppointmentCatalogManager />}

      {/* ═════════════════════════════════════════════════════════════════════════
          TAB 5: BOARDS (STUVIN Image 5 Parity)
         ═════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'boards' && <AppointmentBoardsManager scope={boardScope} canRead={canReadBoards} canManage={canCreateAppointment} />}

      {/* ═════════════════════════════════════════════════════════════════════════
          SHARED MODAL: APPOINTMENT DETAIL
         ═════════════════════════════════════════════════════════════════════════ */}
      {selectedAppointmentForDetail && recoveryReady && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: '480px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              padding: '24px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700 }}>
                  {selectedAppointmentForDetail.serviceName}
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  {selectedAppointmentForDetail.date} | {selectedAppointmentForDetail.startTime} - {selectedAppointmentForDetail.endTime}
                </span>
              </div>
              <button
                onClick={() => setSelectedAppointmentForDetail(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
              <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'var(--color-bg)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Customer:' : 'Khách hàng:'}</span>
                  <div style={{ textAlign: 'right' }}>
                    {selectedAppointmentForDetail.customerProfileId ? (
                      <Link
                        href={`/customers/${selectedAppointmentForDetail.customerProfileId}`}
                        style={{ fontWeight: 700, color: 'var(--color-primary)', textDecoration: 'none' }}
                        className="hover:underline"
                      >
                        {selectedAppointmentForDetail.customerName}
                      </Link>
                    ) : (
                      <span style={{ fontWeight: 700 }}>{selectedAppointmentForDetail.customerName}</span>
                    )}
                    <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{selectedAppointmentForDetail.customerPhone}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Instructor / Specialist:' : 'HLV phụ trách:'}</span>
                  <span style={{ fontWeight: 600 }}>{selectedAppointmentForDetail.teacherName}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Venue:' : 'Cơ sở:'}</span>
                  <span style={{ fontWeight: 600 }}>{getVenueNameForAppointment(selectedAppointmentForDetail)}</span>
                </div>
                {selectedAppointmentForDetail.room && <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Room:' : 'Phòng:'}</span>
                  <span style={{ fontWeight: 600 }}>{selectedAppointmentForDetail.room.name}</span>
                </div>}

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Price:' : 'Học phí:'}</span>
                  <span style={{ fontWeight: 800, color: 'var(--color-primary)', fontFamily: 'var(--font-manrope)' }}>
                    {selectedAppointmentForDetail.currency?formatMoney(selectedAppointmentForDetail.price,selectedAppointmentForDetail.currency,locale):'—'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--color-text-muted)' }}>{isEn ? 'Status:' : 'Trạng thái:'}</span>
                  <StatusBadge
                    status={
                      selectedAppointmentForDetail.status === 'CONFIRMED' || selectedAppointmentForDetail.status === 'COMPLETED'
                        ? 'active'
                        : selectedAppointmentForDetail.status === 'HELD'
                        ? 'paused'
                        : 'draft'
                    }
                    label={selectedAppointmentForDetail.status}
                  />
                </div>
              </div>

              {selectedAppointmentForDetail.notes && (
                <div style={{ padding: '8px 10px', borderRadius: '8px', backgroundColor: 'var(--state-warning-bg)', border: '1px solid var(--state-warning-border)', color: 'var(--state-warning-text)', fontSize: '12px' }}>
                  <strong>📝 {isEn ? 'Note:' : 'Ghi chú:'}</strong> {selectedAppointmentForDetail.notes}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
              {selectedAppointmentForDetail.status === 'CONFIRMED' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    handleUpdateStatus(selectedAppointmentForDetail.id, 'COMPLETED')
                    setSelectedAppointmentForDetail(null)
                  }}
                >
                  {isEn ? 'Check-in & Complete' : 'Điểm danh hoàn thành'}
                </Button>
              )}
              {selectedAppointmentForDetail.status !== 'CANCELLED' && selectedAppointmentForDetail.status !== 'COMPLETED' && (
                <Button
                  variant="danger-outlined"
                  onClick={() => {
                    handleUpdateStatus(selectedAppointmentForDetail.id, 'CANCELLED')
                    setSelectedAppointmentForDetail(null)
                  }}
                >
                  {isEn ? 'Cancel Appointment' : 'Hủy lịch hẹn'}
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSelectedAppointmentForDetail(null)}>
                {isEn ? 'Close' : 'Đóng'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          SHARED MODAL: BOOK NEW APPOINTMENT
         ═════════════════════════════════════════════════════════════════════════ */}
      {showCreateModal && recoveryReady && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            ref={createDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="appointment-create-title"
            tabIndex={-1}
            onKeyDown={event => {
              if (event.key === 'Escape' && !isCreating && !isCheckingBooking) { event.preventDefault(); setShowCreateModal(false) }
              if (event.key !== 'Tab') return
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter(element => element.getClientRects().length > 0)
              const first = controls[0], last = controls[controls.length - 1]
              if (!first || !last) { event.preventDefault(); event.currentTarget.focus(); return }
              if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
              else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
            }}
            style={{
              width: '460px',
              maxWidth: 'calc(100vw - 32px)',
              maxHeight: 'calc(100dvh - 32px)',
              overflowY: 'auto',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '14px',
              border: '1px solid var(--color-border)',
              padding: '24px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 id="appointment-create-title" style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '18px', fontWeight: 700 }}>
                {isEn ? 'Book New Appointment' : 'Đặt lịch hẹn dịch vụ mới'}
              </h3>
              <button
                onClick={() => setShowCreateModal(false)}
                disabled={isCreating || isCheckingBooking}
                aria-label={isEn ? 'Close appointment form' : 'Đóng biểu mẫu đặt lịch'}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateAppointmentSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {recoveryReview ? (
                <div role="alert" style={{ fontSize: '12px', color: 'var(--color-text-primary)' }}>
                  {isEn ? 'A previous booking needs review. Check the request below before booking again. If its key could not be recovered, ask your studio administrator to review the appointment schedule. The previous request has not been submitted again.' : 'Một yêu cầu đặt lịch trước đó cần đối chiếu. Hãy kiểm tra yêu cầu bên dưới trước khi đặt tiếp. Nếu không khôi phục được mã yêu cầu, hãy nhờ quản trị viên studio kiểm tra lịch. Yêu cầu cũ chưa được gửi lại.'}
                </div>
              ) : createAttemptLocked ? (
                <div role="status" style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  {recoveredAttempt ? (isEn ? 'The pending booking was restored. ' : 'Đã khôi phục yêu cầu đặt lịch đang chờ. ') : null}
                  {storageUnavailable
                    ? (isEn ? 'Retry keeps the original booking details while this page stays open.' : 'Thử lại sẽ giữ nguyên thông tin yêu cầu khi trang này còn mở.')
                    : (isEn ? 'The original booking details are saved privately in this tab for up to two hours. Retry keeps the same request, including after reloading this tab.' : 'Thông tin yêu cầu ban đầu được giữ riêng trong tab này tối đa hai giờ. Thử lại sẽ dùng cùng yêu cầu, kể cả sau khi tải lại tab.') }
                </div>
              ) : null}
              {usingVerifiedKey && !createAttemptLocked && !recoveryReview && <div role="status" style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>{isEn ? 'No appointment was found for the previous request. You may edit the form; the next booking continues that request to prevent duplicates.' : 'Chưa tìm thấy lịch hẹn cho yêu cầu trước. Bạn có thể sửa biểu mẫu; lần đặt tiếp theo sẽ tiếp tục cùng yêu cầu để tránh trùng lịch.'}</div>}
              {storageUnavailable && (
                <div role="alert" style={{ fontSize: '12px', color: 'var(--color-text-primary)' }}>
                  {isEn ? 'This browser cannot save booking recovery in the tab. Retry is preserved while this page stays open; recovery after reloading cannot be guaranteed. Keep this page open until the result is confirmed.' : 'Trình duyệt chưa lưu được dữ liệu khôi phục trong tab. Có thể thử lại khi trang này còn mở; không thể bảo đảm khôi phục sau khi tải lại. Hãy giữ trang mở đến khi xác nhận được kết quả.'}
                </div>
              )}
              {!bookingScopeKey && <div role="status" style={{ fontSize: '12px' }}>{isEn ? 'Waiting for the current account and studio session.' : 'Đang xác minh tài khoản và phiên studio hiện tại.'}</div>}
              {bookingScopeKey && !canCreateAppointment && <div role="alert" style={{ fontSize: '12px' }}>{isEn ? 'You do not have permission to create appointments.' : 'Bạn chưa có quyền tạo lịch hẹn.'}</div>}
              <fieldset aria-label={isEn ? 'Booking details' : 'Thông tin lịch hẹn'} disabled={createAttemptLocked || isCheckingBooking || !recoveryReady || !canCreateAppointment || scopeRefreshRequired} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>

              <div>
                <label htmlFor="appointment-customer-name" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Customer Name *' : 'Họ tên khách hàng *'}
                </label>
                <input id="appointment-customer-name"
                  type="text"
                  required
                  placeholder={isEn ? 'e.g. Jane Nguyen' : 'VD: Nguyễn Thu Hà'}
                  value={formCustomer}
                  maxLength={200}
                  autoComplete="off"
                  onChange={(e) => { setFormCustomer(e.target.value); setSelectedCustomer(null); setCreateError(null) }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                />
                {selectedCustomer && <div role="status" style={{ marginTop: '6px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>{isEn ? 'Selected customer: ' : 'Khách hàng đã chọn: '}{selectedCustomer.fullName}{selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}</div>}
                {!canSearchCustomers && <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>{isEn ? 'You do not have customer search permission. If details match several profiles, ask someone with customer access to help select the correct person.' : 'Bạn chưa có quyền tìm khách hàng. Nếu thông tin trùng nhiều hồ sơ, hãy nhờ người có quyền khách hàng hỗ trợ chọn đúng người.'}</div>}
                {canSearchCustomers && !selectedCustomer && !createAttemptLocked && (
                  <div aria-live="polite" style={{ marginTop: '6px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                    {customerSearchQuery.isFetching && customerSearch === formCustomer.trim() ? (isEn ? 'Searching customers…' : 'Đang tìm khách hàng…') : null}
                    {customerSearchQuery.isError && customerSearch === formCustomer.trim() ? <div role="alert">{customerSearchQuery.error instanceof Error ? customerSearchQuery.error.message : (isEn ? 'Could not search customers.' : 'Chưa tìm được khách hàng.')} <button type="button" onClick={() => void customerSearchQuery.refetch()} style={{ color: 'var(--color-text-primary)', background: 'none', border: 0, textDecoration: 'underline', cursor: 'pointer' }}>{isEn ? 'Try again' : 'Thử lại'}</button></div> : null}
                    {customerChoices.length > 0 && (
                      <ul aria-label={isEn ? 'Matching customers' : 'Khách hàng phù hợp'} style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, maxHeight: '160px', overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: '6px' }}>
                        {customerChoices.map(customer => <li key={customer.id}><button type="button" onClick={() => { setSelectedCustomer(customer); setFormCustomer(customer.fullName); setFormPhone(customer.phone ?? ''); setCreateError(null) }} style={{ width: '100%', textAlign: 'left', background: 'var(--color-bg)', color: 'var(--color-text-primary)', border: 0, borderBottom: '1px solid var(--color-border)', padding: '8px 10px', cursor: 'pointer' }}><strong>{customer.fullName}</strong><span style={{ display: 'block', color: 'var(--color-text-secondary)' }}>{customer.phone || (isEn ? 'No phone number' : 'Chưa có số điện thoại')}</span></button></li>)}
                      </ul>
                    )}
                    {customerSearch.length >= 2 && customerSearch === formCustomer.trim() && customerSearchQuery.isSuccess && customerChoices.length === 0 ? <span>{isEn ? 'No active customer matches. You can enter a new customer’s name and phone.' : 'Chưa có khách hàng đang hoạt động phù hợp. Bạn có thể nhập tên và số điện thoại của khách mới.'}</span> : null}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="appointment-customer-phone" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Phone Number' : 'Số điện thoại'}
                </label>
                <input id="appointment-customer-phone"
                  type="text"
                  placeholder="09xx xxx xxx"
                  value={formPhone}
                  maxLength={50}
                  onChange={(e) => { setFormPhone(e.target.value); setSelectedCustomer(null); setCreateError(null) }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                />
              </div>

              <label className="grid gap-1 text-xs font-semibold text-[var(--text-secondary)]">{isEn?'Appointment board *':'Bảng lịch *'}<select id="appointment-booking-board" required value={formBoardId} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-3 font-normal" onChange={event=>{setFormBoardId(event.target.value);setFormServiceId('');setFormTeacherId('');setFormLocationId('');setFormRoomId('');setFormAddons({});setQuoted(null)}}><option value="">{isEn?'Choose a board':'Chọn bảng lịch'}</option>{bookingBoards.map(board=><option key={board.id} value={board.id}>{board.name}</option>)}</select></label>
              {bookingBoards.length===0&&<p role="status">{isEn?'Configure board staff, locations and service availability before booking.':'Cần cấu hình phân công và giờ sẵn sàng của bảng trước khi đặt lịch.'}</p>}
              <div>
                <label htmlFor="appointment-service" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Appointment Service' : 'Dịch vụ hẹn riêng'}
                </label>
                <select id="appointment-service"
                  value={formServiceId}
                  onChange={(e) => {setFormServiceId(e.target.value);setFormAddons({});setQuoted(null)}}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                >
                  <option value="">{isEn?'Choose service':'Chọn dịch vụ'}</option>
                  {bookingServices.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.configurationRequired||!s.profileId}>
                      {s.name}{s.durationMinutes?` · ${s.durationMinutes} ${isEn?'min':'phút'}`:''}{s.configurationRequired?(isEn?' · Configuration required':' · Cần cấu hình'):''}
                    </option>
                  ))}
                </select>
              </div>

              <div><label htmlFor="appointment-location" className="block mb-1 text-xs font-semibold text-[var(--text-secondary)]">{isEn?'Location *':'Chi nhánh *'}</label><select id="appointment-location" value={formLocationId} required onChange={event=>{setFormLocationId(event.target.value);setFormRoomId('')}} className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-[13px]"><option value="">{isEn?'Choose location':'Chọn chi nhánh'}</option>{bookingLocations.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label htmlFor="appointment-teacher" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Trainer / Specialist' : 'HLV / Chuyên gia'}
                  </label>
                  <select id="appointment-teacher"
                    value={formTeacherId}
                    onChange={(e) => setFormTeacherId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  >
                    <option value="">{isEn?'Choose instructor':'Chọn giáo viên'}</option>
                    {bookingTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="appointment-room" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Room / Space' : 'Phòng tập'}
                  </label>
                  <select id="appointment-room"
                    value={formRoomId}
                    onChange={(e) => setFormRoomId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  >
                    <option value="">{isEn ? '-- No room required --' : '-- Không yêu cầu phòng --'}</option>
                    {roomsList.filter(row=>row.locationId===formLocationId).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({isEn ? `Cap: ${r.capacity}` : `Sức chứa: ${r.capacity}`})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label htmlFor="appointment-date" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Date' : 'Ngày hẹn'}{selectedBookingBoard ? ` (${selectedBookingBoard.timezone})` : ''}
                  </label>
                  <input id="appointment-date"
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>

                <div>
                  <label htmlFor="appointment-time" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                    {isEn ? 'Start Time' : 'Giờ bắt đầu'}{selectedBookingBoard ? ` (${selectedBookingBoard.timezone})` : ''}
                  </label>
                  <input id="appointment-time"
                    type="time"
                    step={(selectedBookingBoard?.slotInterval??1)*60}
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>
              </div>

              {selectedBookingService&&<fieldset className="grid gap-2"><legend className="text-xs font-semibold text-[var(--text-secondary)]">{isEn?'Add-ons':'Dịch vụ bổ sung'}</legend>{selectedBookingService.addons.map(addon=><label key={addon.id} className="grid gap-1 text-xs text-[var(--text-secondary)]">{addon.name} · {formatMoney(addon.amount,addon.currency,locale)} · +{addon.durationMinutes} {isEn?'min':'phút'}<input type="number" min={0} max={addon.maxQuantity} value={formAddons[addon.id]??0} className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] px-2.5 py-1.5 text-[13px]" onChange={event=>setFormAddons(previous=>({...previous,[addon.id]:Number(event.target.value)}))}/></label>)}</fieldset>}
              <Button type="button" variant="secondary" disabled={quoteBusy||!selectedBookingBoard||!selectedBookingService?.profileId||!formTeacherId||!formLocationId||!formDate||!formTime} onClick={()=>void handleGetQuote()}>{quoteBusy?(isEn?'Loading quote…':'Đang lấy báo giá…'):(isEn?'Review price and availability':'Xem giá và kiểm tra khung giờ')}</Button>
              {quoteCurrent&&<div role="status" className="grid gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] p-3 text-xs"><strong>{formatMoney(quoteCurrent.terms.amount,quoteCurrent.terms.currency,locale)} · {quoteCurrent.terms.durationMinutes} {isEn?'minutes':'phút'}</strong><p>{quoteCurrent.terms.priceSource.levelName??(isEn?'Base or instructor service price':'Giá cơ bản hoặc giá riêng huấn luyện viên')}</p>{quoteCurrent.terms.addons.map(row=><p key={row.addonId}>{row.name} × {row.quantity}</p>)}<p>{quoteCurrent.available?(isEn?'Available at quote time. Booking checks availability again.':'Khung giờ đang trống. Hệ thống kiểm tra lại khi đặt lịch.'):(quoteCurrent.conflictReason??(isEn?'This time is unavailable.':'Khung giờ không khả dụng.'))}</p><p>{isEn?'Quote expires: ':'Báo giá hết hạn: '}{new Date(quoteCurrent.expiresAt).toLocaleTimeString(locale)}</p></div>}
              <div>
                <label htmlFor="appointment-notes" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '4px' }}>
                  {isEn ? 'Appointment Notes' : 'Ghi chú lịch hẹn'}
                </label>
                <textarea id="appointment-notes"
                  rows={2}
                  maxLength={1000}
                  placeholder={isEn ? 'Notes on physical condition, specific requests...' : 'Ghi chú về thể trạng học viên, yêu cầu đặc biệt...'}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    resize: 'none',
                  }}
                />
              </div>

              </fieldset>

              {(createAttemptLocked || recoveryReview || usingVerifiedKey) && reviewCommandKey && (
                <Button variant="secondary" type="button" onClick={() => void handleCheckBookingRequest()} disabled={isCreating || isCheckingBooking || !recoveryReady || scopeRefreshRequired}>
                  {isCheckingBooking ? (isEn ? 'Checking Request…' : 'Đang kiểm tra yêu cầu…') : (isEn ? 'Check Request' : 'Kiểm tra yêu cầu')}
                </Button>
              )}
              {recoveryReview && !reviewCommandKey && <div role="alert" style={{ fontSize: '12px' }}>{isEn ? 'The saved request key is not valid. Manual schedule review is required; a new request will not be sent automatically.' : 'Mã yêu cầu đã lưu không hợp lệ. Cần đối chiếu lịch thủ công; hệ thống không tự gửi yêu cầu mới.'}</div>}

              {createError && (
                <div style={{ padding: '8px 10px', backgroundColor: 'var(--state-danger-bg)', border: '1px solid var(--state-danger-border)', color: 'var(--state-danger-text)', borderRadius: '6px', fontSize: '12px' }}>
                  {createError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <Button variant="secondary" type="button" onClick={() => setShowCreateModal(false)} disabled={isCreating || isCheckingBooking}>
                  {isEn ? 'Cancel' : 'Hủy'}
                </Button>
                <Button variant="primary" type="submit" disabled={isCreating || isCheckingBooking || quoteBusy || !bookingScopeKey || !recoveryReady || recoveryReview || scopeRefreshRequired || !canCreateAppointment || (!createAttemptLocked&&!quoteCurrent?.available)}>
                  {isCreating ? (isEn ? 'Saving...' : 'Đang lưu...') : createAttemptLocked ? (isEn ? 'Retry Same Booking' : 'Thử lại cùng yêu cầu') : (isEn ? 'Confirm Booking' : 'Xác nhận đặt lịch')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          SHARED MODAL: APPROVE APPOINTMENT & ASSIGN ROOM
         ═════════════════════════════════════════════════════════════════════════ */}
      {approvingAppointment && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: '480px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              padding: '24px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700 }}>
                  {isEn ? 'Approve Appointment & Assign Room' : 'Phê duyệt yêu cầu & Phân bổ phòng'}
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  {isEn ? 'Check room availability and confirm booking' : 'Kiểm tra phòng khả dụng tại cơ sở và hoàn tất'}
                </span>
              </div>
              <button
                onClick={() => setApprovingAppointment(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
              <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'var(--color-bg)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}>{isEn ? 'Customer:' : 'Khách hàng:'}</span>
                  <span style={{ fontWeight: 600 }}>{approvingAppointment.customerName} ({approvingAppointment.customerPhone})</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}>{isEn ? 'Service:' : 'Dịch vụ:'}</span>
                  <span style={{ fontWeight: 600 }}>{approvingAppointment.serviceName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}>{isEn ? 'Trainer:' : 'HLV:'}</span>
                  <span style={{ fontWeight: 600 }}>{approvingAppointment.teacherName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: '12px' }}>{isEn ? 'Time Slot:' : 'Thời gian:'}</span>
                  <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>{approvingAppointment.date} | {approvingAppointment.startTime} - {approvingAppointment.endTime}</span>
                </div>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '6px' }}>
                  {isEn ? 'Room Allocation' : 'Chỉ định phòng tập (Room Allocation)'}
                </label>

                {isLoadingRooms ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '12.5px' }}>
                    {isEn ? 'Checking room availability...' : 'Đang kiểm tra phòng khả dụng tại cơ sở...'}
                  </div>
                ) : (
                  <select
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-default)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                      fontWeight: 500,
                    }}
                  >
                    <option value="">{isEn ? '-- Select Room --' : '-- Chọn phòng tập --'}</option>
                    {availableRooms.map((r) => (
                      <option key={r.id} value={r.id} disabled={!r.isAvailable}>
                        {r.name} ({isEn ? `Capacity: ${r.capacity}` : `Sức chứa: ${r.capacity}`}) {!r.isAvailable ? `[${isEn ? 'Occupied' : 'Bận'}]` : '— Khả dụng'}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {approveError && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--state-danger-bg)', border: '1px solid var(--state-danger-border)', color: 'var(--state-danger-text)', fontSize: '12px' }}>
                  {approveError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
              <Button variant="secondary" onClick={() => setApprovingAppointment(null)} disabled={isSubmittingApprove}>
                {isEn ? 'Cancel' : 'Hủy'}
              </Button>
              <Button variant="primary" onClick={handleConfirmApproval} disabled={isSubmittingApprove || isLoadingRooms}>
                {isSubmittingApprove ? (isEn ? 'Confirming...' : 'Đang duyệt...') : (isEn ? 'Confirm Approval' : 'Xác nhận duyệt')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          SHARED MODAL: DECLINE REQUEST
         ═════════════════════════════════════════════════════════════════════════ */}
      {decliningAppointment && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              width: '460px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '16px',
              border: '1px solid var(--color-border)',
              padding: '24px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border)', paddingBottom: '12px' }}>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-manrope)', fontSize: '17px', fontWeight: 700, color: 'var(--state-danger-text)' }}>
                {isEn ? 'Decline Appointment Request' : 'Từ chối yêu cầu đặt lịch'}
              </h3>
              <button
                onClick={() => setDecliningAppointment(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
              <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
                {isEn
                  ? `Are you sure you want to decline the appointment request from ${decliningAppointment.customerName}?`
                  : `Bạn có chắc chắn muốn từ chối yêu cầu đặt lịch hẹn của ${decliningAppointment.customerName}?`}
              </p>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: '6px' }}>
                  {isEn ? 'Reason for Declining (Optional)' : 'Lý do từ chối (Tùy chọn)'}
                </label>
                <textarea
                  rows={2}
                  placeholder={isEn ? 'e.g. Instructor is unavailable during this time...' : 'VD: Huấn luyện viên bận vào khung giờ này...'}
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-default)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    resize: 'none',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '12px' }}>
              <Button variant="secondary" onClick={() => setDecliningAppointment(null)} disabled={isSubmittingDecline}>
                {isEn ? 'Back' : 'Quay lại'}
              </Button>
              <Button variant="danger" onClick={handleConfirmDecline} disabled={isSubmittingDecline}>
                {isSubmittingDecline ? (isEn ? 'Declining...' : 'Đang từ chối...') : (isEn ? 'Confirm Decline' : 'Xác nhận từ chối')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          SHARED MODAL: ADD / EDIT BOARD
         ═════════════════════════════════════════════════════════════════════════ */}
      {/* ═════════════════════════════════════════════════════════════════════════
          MODAL: ADD CATEGORY
         ═════════════════════════════════════════════════════════════════════════ */}
    </div>
  )
}

export function AppointmentsClient(props: AppointmentsClientProps = {}) {
  const locale = useLocale()
  const isEn = locale === 'en'
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[var(--text-muted)]">{isEn ? 'Loading appointments...' : 'Đang tải lịch hẹn...'}</div>}>
      <AppointmentsClientContent {...props} />
    </Suspense>
  )
}
