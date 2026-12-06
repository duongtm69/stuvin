'use client'

import { createPortal } from 'react-dom'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  DotsThreeVertical,
  PencilSimple,
  Tag,
  Prohibit,
  CalendarBlank,
  Clock,
  Info,
  MagnifyingGlass,
  Faders,
  Plus,
  Repeat,
  MapPin,
  ChatCircleDots,
  Users,
  Check,
  X,
  SpinnerGap,
} from '@phosphor-icons/react'
import { AvatarInitials } from '@/components/ui/shared'
import { TeacherDrawer } from '../components/teacher-drawer'
import Link from 'next/link'
import { TeacherPasswordResetButton, useTeacherPasswordReset } from '../components/teacher-password-reset-button'
import {authClient} from '@/lib/auth-client'
import {useStudioIdentity,useStudioPermissions} from '@/components/studio-permissions'
import {matchesScopedPermission} from '@stuvin/auth/permission-match'
import {studioScopeHeaders} from '@/lib/studio-scope-contract'
import {TeacherBoardAssignments, type TeacherAppointmentAssignmentData} from './teacher-board-assignments'

interface DetailResponse {
  instructor: {
    id: string
    organizationId: string
    fullName: string
    email: string | null
    phone: string | null
    status: 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE'
    bio: string | null
    specialties: string[]
    notes: string | null
    staffProfileId: string | null
    defaultPayRate: string
    payRates: Array<{ id: string; amount: number; type: string; effectiveFrom: string }>
  }
  statistics: {
    totalProfit: number | null
    totalRevenue: number | null
    totalPayout: number | null
    totalCustomers: number | null
    uniqueCustomers: number | null
    avgCustomersPerClass: number | null
    avgCapacityFilled: number | null
    reliability: number | null
    classesCount: number
    appointmentsCount: number | null
  }
  classTemplatePayRates: Array<{
    id: string
    name: string
    classType: string
    payRate: string
    maxCapacity: number | null
    locationName: string | null
  }>
  substitutionEligibleClasses: Array<{
    id: string
    name: string
    instructorName: string
    locationName: string
    tags: string[]
    scheduleType: string
    classType: string
    startAt: string
    endAt: string
    isRecurring: boolean
  }>
  instructorClasses: {
    upcoming: Array<{
      id: string
      scheduleId: string
      name: string
      startsAt: string
      endsAt: string
      locationName: string | null
      capacity: number | null
      enrolledCount: number
      isRecurring: boolean
      classType: string
    }>
    past: Array<{
      id: string
      scheduleId: string
      name: string
      startsAt: string
      endsAt: string
      locationName: string | null
      capacity: number | null
      enrolledCount: number
      isRecurring: boolean
      classType: string
    }>
  }
  appointmentAssignments: TeacherAppointmentAssignmentData
  appointmentReservations: {
    upcoming: Array<{
      id: string
      title: string | null
      startAt: string
      endAt: string
      boardName: string | null
      boardColor: string
      venueName: string | null
      priceAmount: number | null
      currency: string | null
      status: string
      customerName: string | null
      customerCount: number
    }>
    past: Array<{
      id: string
      title: string | null
      startAt: string
      endAt: string
      boardName: string | null
      boardColor: string
      venueName: string | null
      priceAmount: number | null
      currency: string | null
      status: string
      customerName: string | null
      customerCount: number
    }>
  }
}

export function TeacherDetailClient({ teacherId }: { teacherId: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const dateLocale = isVi ? 'vi-VN' : 'en-US'
  const identity=useStudioIdentity(),permissions=useStudioPermissions(),{data:session}=authClient.useSession()
  const scope=identity&&session?.user.id===identity.viewerUserId?{...identity,viewerSessionId:session.session.id}:null
  const scopeKey=scope?JSON.stringify([scope.organizationId,scope.viewerUserId,scope.viewerSessionId]):null
  const canReadTeam=permissions.some(grant=>matchesScopedPermission(grant,'team.read'))
  const canReadAppointments=permissions.some(grant=>matchesScopedPermission(grant,'appointment.read'))
  const canManageAppointments=permissions.some(grant=>matchesScopedPermission(grant,'appointment.manage'))

  // Top level active tab: 'classes' | 'appointments'
  const [activeTab, setActiveTab] = useState<'classes' | 'appointments'>('classes')

  // Classes tab sub-states
  const [templateSearch, setTemplateSearch] = useState('')
  const [subType, setSubType] = useState<'ONE_OFF' | 'RECURRING'>('ONE_OFF')
  const [subCategory, setSubCategory] = useState<'ALL' | 'CLASS' | 'WORKSHOP' | 'COURSE' | 'PRIVATE' | 'SEMESTER'>('ALL')
  const [subSearch, setSubSearch] = useState('')
  const [templateSortAsc, setTemplateSortAsc] = useState(true)
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([])
  const [subSortAsc, setSubSortAsc] = useState(true)
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([])
  const [classesTabMode, setClassesTabMode] = useState<'upcoming' | 'past'>('upcoming')
  const [classesSearch, setClassesSearch] = useState('')

  // Appointments tab sub-states
  const [apptsTabMode, setApptsTabMode] = useState<'upcoming' | 'past'>('upcoming')
  const [apptsSearch, setApptsSearch] = useState('')

  // Modals & Popovers
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false)
  const [actionsPosition,setActionsPosition]=useState<{top:number;left:number;width:number;maxHeight:number}|null>(null)
  const actionsTrigger=useRef<HTMLButtonElement|null>(null)
  const closeActionsMenu=useCallback(()=>{setActionsMenuOpen(false);actionsTrigger.current?.focus({preventScroll:true})},[])
  function toggleActionsMenu(event:React.MouseEvent<HTMLButtonElement>){
    if(actionsMenuOpen){closeActionsMenu();return}
    actionsTrigger.current=event.currentTarget
    const rect=event.currentTarget.getBoundingClientRect(),width=Math.min(256,window.innerWidth-32)
    const top=Math.max(72,Math.min(rect.bottom+8,window.innerHeight-276))
    setActionsPosition({top,left:Math.max(16,Math.min(rect.right-width,window.innerWidth-width-16)),width,maxHeight:Math.max(44,window.innerHeight-top-16)})
    setActionsMenuOpen(true)
  }
  useEffect(()=>{
    if(!actionsMenuOpen)return
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();closeActionsMenu()}}
    const scroll=(event:Event)=>{if(event.target instanceof Element&&event.target.closest('[data-teacher-actions-menu]'))return;closeActionsMenu()}
    window.addEventListener('resize',closeActionsMenu);document.addEventListener('keydown',key);document.addEventListener('scroll',scroll,true)
    return()=>{window.removeEventListener('resize',closeActionsMenu);document.removeEventListener('keydown',key);document.removeEventListener('scroll',scroll,true)}
  },[actionsMenuOpen,closeActionsMenu])
  const [isEditing, setIsEditing] = useState(false)
  const [showTagsModal, setShowTagsModal] = useState(false)

  // Toast
  const [toastMsg, setToastMsg] = useState<{text:string;success:boolean} | null>(null)
  const showToast = (text: string, success = true) => {
    setToastMsg({text,success})
    setTimeout(() => setToastMsg(null), 4000)
  }

  const passwordReset = useTeacherPasswordReset(showToast, teacherId)

  // Fetch complete instructor detail
  const { data: resData, isLoading, isFetching, isError, refetch } = useQuery<{ data: DetailResponse }>({
    queryKey: ['teacher-detail', scopeKey, teacherId,canReadAppointments],enabled:scope!==null&&canReadTeam,retry:false,staleTime:0,
    queryFn: async ({signal}) => {
      if(!scope)throw new Error(isVi ? 'Phiên studio chưa sẵn sàng.' : 'Studio session is not ready.')
      const res = await fetch(`/api/teachers/${encodeURIComponent(teacherId)}`,{signal,cache:'no-store',headers:{...studioScopeHeaders(scope),'x-stuvin-expected-session-id':scope.viewerSessionId}})
      if (!res.ok) throw new Error(isVi ? 'Không thể tải hồ sơ giáo viên' : 'Failed to load instructor')
      return res.json()
    },
  })

  const detail = scope&&canReadTeam&&!isError&&!isFetching?resData?.data:undefined

  // Format helpers
  const formatDateTime = (isoStr: string) => {
    try {
      const d = new Date(isoStr)
      return d.toLocaleDateString(dateLocale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    } catch {
      return isoStr
    }
  }

  const formatCurrency = (amount: number | null, curr: string | null = 'VND') => {
    if (amount === null) return '—'
    if (!curr) return amount.toLocaleString(dateLocale)
    if (curr === 'VND') {
      return `${amount.toLocaleString(dateLocale)} ₫`
    }
    return `$${amount.toFixed(2)}`
  }

  // Handlers for top action menu
  const handleDeactivate = async () => {
    setActionsMenuOpen(false)
    if (!confirm(isVi ? 'Bạn có chắc chắn muốn ngừng kích hoạt giáo viên này?' : 'Are you sure you want to deactivate this instructor?')) return
    try {
      const res = await fetch(`/api/teachers/${teacherId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'INACTIVE' }),
      })
      if (!res.ok) throw new Error(isVi ? 'Ngừng kích hoạt thất bại' : 'Deactivation failed')
      showToast(isVi ? 'Đã ngừng kích hoạt giáo viên' : 'Instructor deactivated')
      refetch()
      queryClient.invalidateQueries({ queryKey: ['teachers'] })
    } catch (err) {
      alert(err instanceof Error ? err.message : isVi ? 'Có lỗi xảy ra' : 'Error')
    }
  }

  if (!scope || isLoading || isFetching) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-[var(--text-muted)] gap-3 font-inter">
        <SpinnerGap size={24} className="animate-spin text-[#6366F1]" />
        <span>{isVi ? 'Đang tải hồ sơ giáo viên...' : 'Loading instructor profile...'}</span>
      </div>
    )
  }

  if (isError || !detail) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center font-inter space-y-4">
        <div className="text-[var(--state-danger-text)] font-semibold">
          {isVi ? 'Không thể tải hồ sơ giáo viên.' : 'Failed to load instructor profile.'}
        </div>
        <button
          onClick={() => router.push('/teachers')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] text-sm font-medium text-[var(--text-primary)]"
        >
          <ArrowLeft size={16} />
          <span>{isVi ? 'Quay lại danh sách giáo viên' : 'Back to Instructors'}</span>
        </button>
      </div>
    )
  }

  const { instructor, statistics, classTemplatePayRates, substitutionEligibleClasses, instructorClasses, appointmentAssignments, appointmentReservations } = detail

  // Filtered Instructor Classes
  const displayedInstructorClasses = (
    classesTabMode === 'upcoming' ? instructorClasses.upcoming : instructorClasses.past
  ).filter((c) => {
    if (!classesSearch.trim()) return true
    return c.name.toLowerCase().includes(classesSearch.toLowerCase()) ||
           (c.locationName?.toLowerCase().includes(classesSearch.toLowerCase()) ?? false)
  })

  // Filtered Appointment Reservations
  const displayedReservations = (
    apptsTabMode === 'upcoming' ? appointmentReservations.upcoming : appointmentReservations.past
  ).filter((a) => {
    if (!apptsSearch.trim()) return true
    return (a.title?.toLowerCase().includes(apptsSearch.toLowerCase()) ?? false) ||
           (a.boardName?.toLowerCase().includes(apptsSearch.toLowerCase()) ?? false) ||
           (a.customerName?.toLowerCase().includes(apptsSearch.toLowerCase()) ?? false)
  })

  return (
    <div className="flex flex-col gap-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 font-inter">
      {/* Toast */}
      {toastMsg && createPortal(
        <div role="status" aria-live="polite" className="fixed top-20 right-4 z-[100] max-w-[calc(100vw-2rem)] flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--brand-neutral-900)] border border-white/10 text-white text-sm shadow-xl animate-in fade-in slide-in-from-top-2">
          <Check size={16} className={toastMsg.success?"text-emerald-400 font-bold":"hidden"} />
          {!toastMsg.success && <Info size={16} className="text-amber-400" />}
          <span>{toastMsg.text}</span>
          <button aria-label={isVi ? 'Đóng thông báo' : 'Dismiss notification'} onClick={() => setToastMsg(null)} className="ml-2 min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-white">
            <X size={14} />
          </button>
        </div>,document.body
      )}

      {/* ── Top Header (Screenshot 3 exact) ── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/teachers"
            aria-label={isVi ? 'Quay lại danh sách giáo viên' : 'Back to instructors'}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <ArrowLeft size={20} weight="bold" />
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {instructor.fullName}
          </h1>
        </div>

        {/* Actions Button with Popover (Screenshot 5 exact) */}
        <div className="relative">
          <button
            type="button"
            onClick={toggleActionsMenu}
            className="min-h-11 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-sm font-semibold transition-colors border border-[var(--brand-primary)]/30 cursor-pointer"
          >
            <span>{isVi ? 'Thao tác' : 'Actions'}</span>
            <DotsThreeVertical size={16} weight="bold" />
          </button>

          {actionsMenuOpen && actionsPosition && createPortal(
            <>
              <div className="fixed inset-0 z-[60]" onClick={closeActionsMenu} />
              <div data-teacher-actions-menu style={actionsPosition} className="fixed overflow-y-auto overscroll-contain rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl z-[70] py-1.5 animate-in fade-in zoom-in-95 text-left">
                {/* Edit */}
                <button
                  type="button"
                  onClick={() => {
                    closeActionsMenu()
                    setIsEditing(true)
                  }}
                  className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <PencilSimple size={16} />
                  <span>{isVi ? 'Chỉnh sửa' : 'Edit'}</span>
                </button>

                {/* Edit tags */}
                <button
                  type="button"
                  onClick={() => {
                    closeActionsMenu()
                    setShowTagsModal(true)
                  }}
                  className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <Tag size={16} />
                  <span>{isVi ? 'Chỉnh sửa nhãn' : 'Edit tags'}</span>
                </button>

                {/* Request password reset */}
                <TeacherPasswordResetButton teacherId={detail.instructor.id} organizationId={detail.instructor.organizationId} requests={passwordReset} />

                {/* Deactivate instructor */}
                <button
                  type="button"
                  onClick={handleDeactivate}
                  className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] cursor-pointer border-t border-[var(--border-default)] mt-1 pt-1.5"
                >
                  <Prohibit size={16} weight="bold" />
                  <span>{isVi ? 'Ngừng kích hoạt giáo viên' : 'Deactivate instructor'}</span>
                </button>
              </div>
            </>,document.body
          )}
        </div>
      </div>

      {/* ── 2-Column Main Layout (Screenshot 3 exact) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ── Left Sidebar Profile & Stats (lg:col-span-4 or 3) ── */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-[var(--shadow-card)] space-y-6">
            {/* Avatar & Email */}
            <div className="flex flex-col items-center text-center">
              <div className="relative group cursor-pointer" onClick={() => setIsEditing(true)}>
                <AvatarInitials name={instructor.fullName} size={84} />
                <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                  <PencilSimple size={20} />
                </div>
              </div>

              <div className="mt-3 text-xs sm:text-sm font-medium text-[var(--text-secondary)]">
                {instructor.email || '—'}
              </div>

              {instructor.status === 'ON_LEAVE' && (
                <span className="mt-2 inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                  {isVi ? 'Nghỉ phép' : 'On leave'}
                </span>
              )}
            </div>

            {/* Bio Section */}
            <div className="border-t border-[var(--border-default)] pt-4 space-y-1.5">
              <div className="text-sm font-bold text-[var(--text-primary)]">{isVi ? 'Giới thiệu' : 'Bio'}</div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                {instructor.bio || instructor.notes || (isVi ? 'Chưa có thông tin giới thiệu' : 'No bio provided')}
              </p>
              {instructor.specialties.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {instructor.specialties.map((s, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Statistics Section */}
            <div className="border-t border-[var(--border-default)] pt-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-[var(--text-primary)]">{isVi ? 'Thống kê' : 'Statistics'}</div>
              </div>

              <p className="text-xs text-[var(--text-muted)]">
                {isVi ? 'Tất cả buổi dạy và lịch hẹn đã ghi nhận' : 'All recorded sessions and appointments'}
              </p>

              {/* Stats Key-Value Rows */}
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Tổng lợi nhuận' : 'Total profit'}</span>
                  <span className="font-semibold text-[var(--state-success-text)]">
                    {formatCurrency(statistics.totalProfit)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Tổng doanh thu' : 'Total revenue'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {formatCurrency(statistics.totalRevenue)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Tổng thù lao chi trả' : 'Total payout'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {formatCurrency(statistics.totalPayout)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Tổng lượt đặt chỗ' : 'Total bookings'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {statistics.totalCustomers ?? '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Khách hàng duy nhất' : 'Unique customers'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {statistics.uniqueCustomers ?? '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Học viên TB mỗi lớp' : 'Average customers per class'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {statistics.avgCustomersPerClass ?? '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Tỷ lệ lấp đầy TB' : 'Average capacity filled'}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {statistics.avgCapacityFilled === null ? '—' : `${statistics.avgCapacityFilled}%`}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                    {isVi ? 'Độ tin cậy' : 'Reliability'} <Info size={12} className="text-[var(--text-muted)]" />
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {statistics.reliability === null ? '—' : `${statistics.reliability}%`}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Lớp học' : 'Classes'}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--text-primary)]">{statistics.classesCount}</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('classes')}
                      className="text-[var(--brand-text)] hover:underline font-medium text-[11px]"
                    >
                      {isVi ? 'Xem thêm' : 'Show more'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">{isVi ? 'Lịch hẹn' : 'Appointments'}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--text-primary)]">{statistics.appointmentsCount ?? '—'}</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('appointments')}
                      className="text-[var(--brand-text)] hover:underline font-medium text-[11px]"
                    >
                      {isVi ? 'Xem thêm' : 'Show more'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Right Content Area (lg:col-span-8) ── */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* Top Switcher Tabs (Classes | Appointments) */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-1.5 flex gap-1 shadow-[var(--shadow-card)]">
            <button
              type="button"
              onClick={() => setActiveTab('classes')}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'classes'
                  ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CalendarBlank size={16} weight={activeTab === 'classes' ? 'bold' : 'regular'} />
              <span>{isVi ? 'Lớp học' : 'Classes'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('appointments')}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'appointments'
                  ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Clock size={16} weight={activeTab === 'appointments' ? 'bold' : 'regular'} />
              <span>{isVi ? 'Lịch hẹn' : 'Appointments'}</span>
            </button>
          </div>

          {/* ═══════════════════════════════════════════════════ */}
          {/* TAB CONTENT: CLASSES (Screenshots 3 & 4 exact)       */}
          {/* ═══════════════════════════════════════════════════ */}
          {activeTab === 'classes' && (
            <div className="space-y-6">
              {/* Section 1: Class template default pay rates */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-default)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {isVi ? 'Mức lương mặc định theo mẫu lớp học' : 'Class template default pay rates'}
                    </h3>
                    <Info size={14} className="text-[var(--text-muted)]" />
                  </div>
                </div>

                {/* Filter / Search Bar */}
                <div className="p-3.5 border-b border-[var(--border-default)] flex items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={templateSearch}
                      onChange={(e) => setTemplateSearch(e.target.value)}
                      placeholder={isVi ? 'Tìm mẫu lớp học...' : 'Search templates...'}
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#6366F1]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTemplateSortAsc((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-default)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    <Faders size={14} />
                    <span>{templateSortAsc ? (isVi ? 'Sắp xếp: A-Z' : 'Filter') : (isVi ? 'Sắp xếp: Z-A' : 'Filter: Z-A')}</span>
                  </button>
                </div>

                {/* Templates Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)] bg-[var(--bg-surface)]">
                        <th className="py-2.5 pl-5 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={
                              classTemplatePayRates.length > 0 &&
                              selectedTemplateIds.length === classTemplatePayRates.length
                            }
                            onChange={(e) =>
                              setSelectedTemplateIds(
                                e.target.checked ? classTemplatePayRates.map((t) => t.id) : []
                              )
                            }
                            aria-label={isVi ? 'Chọn tất cả mẫu lớp' : 'Select all class templates'}
                            className="rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1]"
                          />
                        </th>
                        <th className="py-2.5 px-3">{isVi ? 'Mẫu lớp học' : 'Class template'}</th>
                        <th className="py-2.5 px-3">{isVi ? 'Mức lương' : 'Pay rate'}</th>
                        <th className="py-2.5 pr-5 pl-2 w-10 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {classTemplatePayRates.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-[var(--text-muted)]">
                            {isVi
                              ? 'Chưa có mẫu lớp học nào được phân công cho giáo viên này.'
                              : 'No class templates assigned to this instructor.'}
                          </td>
                        </tr>
                      ) : (
                        [...classTemplatePayRates]
                          .filter((t) => !templateSearch || t.name.toLowerCase().includes(templateSearch.toLowerCase()))
                          .sort((a, b) =>
                            templateSortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)
                          )
                          .map((t) => (
                            <tr key={t.id} className="hover:bg-[var(--bg-surface-hover)]">
                              <td className="py-3 pl-5 pr-2">
                                <input
                                  type="checkbox"
                                  checked={selectedTemplateIds.includes(t.id)}
                                  onChange={(e) =>
                                    setSelectedTemplateIds((prev) =>
                                      e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                                    )
                                  }
                                  className="rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1]"
                                />
                              </td>
                              <td className="py-3 px-3 font-medium text-[var(--text-primary)]">{t.name}</td>
                              <td className="py-3 px-3 text-[var(--text-secondary)]">{t.payRate}</td>
                              <td className="py-3 pr-5 pl-2 text-right">
                                <DotsThreeVertical size={16} className="text-[var(--text-muted)] inline cursor-pointer" />
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 2: Auto-substitution eligibility */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-default)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {isVi ? 'Điều kiện dạy thay tự động' : 'Auto-substitution eligibility'}
                    </h3>
                    <Info size={14} className="text-[var(--text-muted)]" />
                  </div>
                </div>

                {/* Sub-pills & Assign classes button */}
                <div className="px-5 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSubType('ONE_OFF')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        subType === 'ONE_OFF'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isVi ? 'Lớp đơn lẻ' : 'One-off classes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubType('RECURRING')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        subType === 'RECURRING'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isVi ? 'Lớp định kỳ' : 'Recurring classes'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      showToast(
                        isVi
                          ? 'Đang mở danh sách lớp phân quyền dạy thay...'
                          : 'Opening substitution-eligible class list...'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs font-semibold border border-[var(--brand-primary)]/30"
                  >
                    <Plus size={14} weight="bold" />
                    <span>{isVi ? 'Phân công lớp' : 'Assign classes'}</span>
                  </button>
                </div>

                {/* Category Pills & Search */}
                <div className="p-3.5 border-b border-[var(--border-default)] flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-1 overflow-x-auto text-xs">
                    {(['ALL', 'CLASS', 'WORKSHOP', 'COURSE', 'PRIVATE', 'SEMESTER'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSubCategory(cat)}
                        className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap ${
                          subCategory === cat
                            ? 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cat === 'ALL'
                          ? isVi ? 'Tất cả' : 'All'
                          : cat === 'CLASS'
                            ? isVi ? 'Lớp học' : 'Classes'
                            : cat === 'WORKSHOP'
                              ? isVi ? 'Workshop' : 'Workshops'
                              : cat === 'COURSE'
                                ? isVi ? 'Khóa học' : 'Courses'
                                : cat === 'PRIVATE'
                                  ? isVi ? 'Lớp riêng' : 'Private classes'
                                  : isVi ? 'Học kỳ' : 'Semesters'}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative w-44">
                      <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={subSearch}
                        onChange={(e) => setSubSearch(e.target.value)}
                        placeholder={isVi ? 'Tìm trong bảng...' : 'Search table...'}
                        className="w-full pl-7 pr-2.5 py-1 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubSortAsc((prev) => !prev)}
                      title={isVi ? 'Đổi thứ tự sắp xếp' : 'Toggle sort'}
                      aria-label={isVi ? 'Đổi thứ tự sắp xếp' : 'Toggle sort'}
                      className="p-1.5 rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                    >
                      <Faders size={14} />
                    </button>
                  </div>
                </div>

                {/* Table for Auto-substitution */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)]">
                        <th className="py-2.5 pl-5 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={
                              substitutionEligibleClasses.length > 0 &&
                              selectedSubIds.length === substitutionEligibleClasses.length
                            }
                            onChange={(e) =>
                              setSelectedSubIds(
                                e.target.checked ? substitutionEligibleClasses.map((c) => c.id) : []
                              )
                            }
                            aria-label={isVi ? 'Chọn tất cả' : 'Select all'}
                            className="rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1]"
                          />
                        </th>
                        <th className="py-2.5 px-3">{isVi ? 'Chọn tất cả' : 'Select all'}</th>
                        <th className="py-2.5 px-3 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {substitutionEligibleClasses.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 text-center text-[var(--text-muted)]">
                            {isVi
                              ? 'Chưa thiết lập điều kiện dạy thay tự động.'
                              : 'Auto-substitution eligibility has not been configured.'}
                          </td>
                        </tr>
                      ) : (
                        [...substitutionEligibleClasses]
                          .filter((c) => {
                            if (subType === 'RECURRING' && !c.isRecurring) return false
                            if (subType === 'ONE_OFF' && c.isRecurring) return false
                            if (subCategory !== 'ALL' && c.classType !== subCategory) return false
                            if (subSearch && !c.name.toLowerCase().includes(subSearch.toLowerCase())) return false
                            return true
                          })
                          .sort((a, b) =>
                            subSortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)
                          )
                          .slice(0, 10)
                          .map((c) => (
                            <tr key={c.id} className="hover:bg-[var(--bg-surface-hover)]">
                              <td className="py-3 pl-5 pr-2">
                                <input
                                  type="checkbox"
                                  checked={selectedSubIds.includes(c.id)}
                                  onChange={(e) =>
                                    setSelectedSubIds((prev) =>
                                      e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                                    )
                                  }
                                  className="rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1]"
                                />
                              </td>
                              <td className="py-3 px-3">
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-[var(--text-primary)]">{c.name}</div>
                                  <div className="text-[11px] text-[var(--text-secondary)]">
                                    {c.instructorName}, {c.locationName || '—'}
                                  </div>
                                  {c.tags.length > 0 && (
                                    <div className="flex gap-1 pt-0.5">
                                      {c.tags.map((tg, i) => (
                                        <span key={i} className="px-1.5 py-0.2 rounded text-[10px] bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30">
                                          {tg}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 pr-5 pl-3 text-right">
                                <div className="flex items-center justify-end gap-3 text-[var(--text-secondary)]">
                                  <span>{formatDateTime(c.startAt)}</span>
                                  <CalendarBlank size={16} className="text-[#6366F1]" />
                                  <DotsThreeVertical size={16} className="cursor-pointer" />
                                </div>
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 3: Instructor classes (Screenshot 4 exact) */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-default)]">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {isVi ? 'Lớp học của giáo viên' : 'Instructor classes'}
                  </h3>
                </div>

                {/* Sub-pills: Upcoming vs Past */}
                <div className="px-5 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setClassesTabMode('upcoming')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        classesTabMode === 'upcoming'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{isVi ? 'Sắp diễn ra' : 'Upcoming'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#6366F1] text-white">
                        {instructorClasses.upcoming.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClassesTabMode('past')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        classesTabMode === 'past'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{isVi ? 'Đã qua' : 'Past'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                        {instructorClasses.past.length}
                      </span>
                    </button>
                  </div>

                  <div className="relative w-48">
                    <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={classesSearch}
                      onChange={(e) => setClassesSearch(e.target.value)}
                      placeholder={isVi ? 'Tìm lớp học...' : 'Search classes...'}
                      className="w-full pl-7 pr-2.5 py-1 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                </div>

                {/* Classes Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)] bg-[var(--bg-surface)]">
                        <th className="py-3 pl-5 pr-3">{isVi ? 'Ngày giờ' : 'Date'}</th>
                        <th className="py-3 px-3">{isVi ? 'Tên lớp học' : 'Class name'}</th>
                        <th className="py-3 px-3">{isVi ? 'Địa điểm' : 'Location'}</th>
                        <th className="py-3 px-3">{isVi ? 'Đăng ký' : 'Signups'}</th>
                        <th className="py-3 pr-5 pl-2 w-10 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {displayedInstructorClasses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                            {isVi
                              ? classesTabMode === 'upcoming'
                                ? 'Không có lớp học sắp diễn ra cho giáo viên này.'
                                : 'Không có lớp học đã qua cho giáo viên này.'
                              : `No ${classesTabMode} classes for this instructor.`}
                          </td>
                        </tr>
                      ) : (
                        displayedInstructorClasses.map((cls) => (
                          <tr key={cls.id} className="hover:bg-[var(--bg-surface-hover)]">
                            <td className="py-3 pl-5 pr-3">
                              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                                <CalendarBlank size={16} className="text-[#6366F1]" />
                                <span>{formatDateTime(cls.startsAt)}</span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[var(--text-primary)]">{cls.name}</span>
                                {cls.isRecurring && <Repeat size={14} className="text-[var(--text-muted)]" />}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-[var(--text-secondary)]">
                              <div className="flex items-center gap-1.5">
                                <MapPin size={14} className="text-[#6366F1]" />
                                <span>{cls.locationName || '—'}</span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                                <Users size={14} />
                                <span>{cls.enrolledCount}/{cls.capacity ?? '∞'}</span>
                                <ChatCircleDots size={14} className="text-[#6366F1] cursor-pointer" />
                              </div>
                            </td>
                            <td className="py-3 pr-5 pl-2 text-right">
                              <DotsThreeVertical size={16} className="text-[var(--text-muted)] inline cursor-pointer" />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════ */}
          {/* TAB CONTENT: APPOINTMENTS (Screenshot 5 exact)       */}
          {/* ═══════════════════════════════════════════════════ */}
          {activeTab === 'appointments' && (!canReadAppointments || appointmentAssignments.access === 'RESTRICTED') && (
            <p role="alert" className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] p-5">
              {isVi
                ? 'Bạn chưa có quyền xem phân công và lịch hẹn. Thông tin giáo viên vẫn có thể xem trong các mục khác.'
                : 'You do not have permission to view appointment assignments and bookings. Instructor details remain available in other sections.'}
            </p>
          )}
          {activeTab === 'appointments' && canReadAppointments && appointmentAssignments.access === 'AVAILABLE' && (
            <div className="space-y-6">
              <TeacherBoardAssignments scope={{...scope,origin:typeof window === 'undefined' ? '' : window.location.origin}}
                instructorId={instructor.id} instructorName={instructor.fullName} assignments={appointmentAssignments}
                canManage={canManageAppointments} onUpdated={() => { void refetch() }} />

              {/* Section 2: Appointment reservations */}
              <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-default)]">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {isVi ? 'Lịch hẹn đã đặt' : 'Appointment reservations'}
                  </h3>
                </div>

                <div className="px-5 py-3 border-b border-[var(--border-default)] flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setApptsTabMode('upcoming')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        apptsTabMode === 'upcoming'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{isVi ? 'Sắp diễn ra' : 'Upcoming'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#6366F1] text-white">
                        {appointmentReservations.upcoming.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setApptsTabMode('past')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        apptsTabMode === 'past'
                          ? 'bg-[var(--brand-surface)] text-[var(--brand-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{isVi ? 'Đã qua' : 'Past'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                        {appointmentReservations.past.length}
                      </span>
                    </button>
                  </div>

                  <div className="relative w-48">
                    <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={apptsSearch}
                      onChange={(e) => setApptsSearch(e.target.value)}
                      placeholder={isVi ? 'Tìm lịch hẹn...' : 'Search reservations...'}
                      className="w-full pl-7 pr-2.5 py-1 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                </div>

                {/* Table for Appointment reservations */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)] bg-[var(--bg-surface)]">
                        <th className="py-3 pl-5 pr-3">{isVi ? 'Lịch hẹn' : 'Appointment'}</th>
                        <th className="py-3 px-3">{isVi ? 'Thời gian' : 'Scheduled at'}</th>
                        <th className="py-3 px-3">{isVi ? 'Bảng lịch' : 'Board'}</th>
                        <th className="py-3 px-3">{isVi ? 'Địa điểm' : 'Venue'}</th>
                        <th className="py-3 px-3">{isVi ? 'Giá' : 'Price'}</th>
                        <th className="py-3 px-3" aria-label={isVi ? 'Số khách' : 'Customers'}>👥</th>
                        <th className="py-3 pr-5 pl-2 w-10 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {displayedReservations.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                            {isVi
                              ? apptsTabMode === 'upcoming'
                                ? 'Không có lịch hẹn sắp diễn ra cho giáo viên này.'
                                : 'Không có lịch hẹn đã qua cho giáo viên này.'
                              : `No ${apptsTabMode} reservations for this instructor.`}
                          </td>
                        </tr>
                      ) : (
                        displayedReservations.map((res) => (
                          <tr key={res.id} className="hover:bg-[var(--bg-surface-hover)]">
                            <td className="py-3 pl-5 pr-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rounded-md shrink-0"
                                  style={{ backgroundColor: res.boardColor || '#4F46E5' }}
                                />
                                <span className="font-semibold text-[var(--text-primary)]">{res.title || '—'}</span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-[var(--text-secondary)]">
                              <div className="space-y-0.5">
                                <div>|→ {new Date(res.startAt).toLocaleString(dateLocale, { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
                                <div>→| {new Date(res.endAt).toLocaleString(dateLocale, { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <span className="underline decoration-[var(--border-strong)] text-[var(--text-primary)]">
                                {res.boardName || '—'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-[var(--text-secondary)]">
                              {res.venueName || '—'}
                            </td>
                            <td className="py-3 px-3 font-medium text-[var(--text-primary)]">
                              {formatCurrency(res.priceAmount, res.currency)}
                            </td>
                            <td className="py-3 px-3 text-[var(--text-secondary)]">
                              {res.customerCount}
                            </td>
                            <td className="py-3 pr-5 pl-2 text-right">
                              <DotsThreeVertical size={16} className="text-[var(--text-muted)] inline cursor-pointer" />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Edit Drawer ── */}
      {isEditing && (
        <TeacherDrawer
          teacherId={instructor.id}
          onClose={() => {
            setIsEditing(false)
            refetch()
            queryClient.invalidateQueries({ queryKey: ['teachers'] })
          }}
        />
      )}

      {/* ── Edit Tags Modal ── */}
      {showTagsModal && (
        <EditTagsModal
          teacherId={instructor.id}
          initialTags={instructor.specialties}
          onClose={() => setShowTagsModal(false)}
          onSuccess={() => {
            setShowTagsModal(false)
            showToast(isVi ? 'Đã cập nhật nhãn / chuyên môn giáo viên!' : 'Instructor tags / specialties updated!')
            refetch()
          }}
        />
      )}
    </div>
  )
}

function EditTagsModal({
  teacherId,
  initialTags,
  onClose,
  onSuccess,
}: {
  teacherId: string
  initialTags: string[]
  onClose: () => void
  onSuccess: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [tags, setTags] = useState<string[]>(initialTags)
  const [inputVal, setInputVal] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleAddTag = () => {
    if (!inputVal.trim()) return
    if (!tags.includes(inputVal.trim())) {
      setTags([...tags, inputVal.trim()])
    }
    setInputVal('')
  }

  const handleRemoveTag = (tag: string) => {
    setTags(tags.filter((t) => t !== tag))
  }

  const handleSave = async () => {
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/teachers/${teacherId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ specialties: tags }),
      })
      if (!res.ok) throw new Error(isVi ? 'Không thể cập nhật nhãn' : 'Failed to update tags')
      onSuccess()
    } catch (err) {
      alert(err instanceof Error ? err.message : isVi ? 'Có lỗi xảy ra' : 'Error')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
          <h3 className="text-base font-bold text-[var(--text-primary)]">
            {isVi ? 'Chỉnh sửa nhãn / Chuyên môn' : 'Edit Tags / Specialties'}
          </h3>
          <button
            onClick={onClose}
            aria-label={isVi ? 'Đóng' : 'Close'}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTag(); } }}
              placeholder={isVi ? 'Thêm nhãn, ví dụ: Yoga, Pilates...' : 'Add tag e.g. Yoga, Pilates...'}
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#6366F1]"
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="px-3.5 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-semibold hover:bg-[#4F46E5]"
            >
              {isVi ? 'Thêm' : 'Add'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 min-h-[40px] p-2 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)]">
            {tags.length === 0 ? (
              <span className="text-xs text-[var(--text-muted)]">
                {isVi ? 'Chưa có nhãn nào' : 'No tags added yet'}
              </span>
            ) : (
              tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--brand-primary)]/30"
                >
                  <span>{t}</span>
                  <button
                    onClick={() => handleRemoveTag(t)}
                    aria-label={isVi ? `Xóa ${t}` : `Remove ${t}`}
                    className="text-[var(--brand-text)] hover:text-[var(--state-danger-text)]"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-bold hover:bg-[#4F46E5] disabled:opacity-50"
          >
            {isSubmitting && <SpinnerGap size={14} className="animate-spin" />}
            <span>{isVi ? 'Lưu nhãn' : 'Save Tags'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
