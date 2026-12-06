'use client'

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  Plus,
  DotsThreeVertical,
  PaperPlaneTilt,
  SlidersHorizontal,
  Faders,
  Eye,
  Info,
  PencilSimple,
  MagnifyingGlass,
  Check,
  X,
  SpinnerGap,
  Receipt,
  User,
} from '@phosphor-icons/react'
import { AvatarInitials } from '@/components/ui/shared'
import { CreateTeacherModal, useTeacherCreate } from './components/create-teacher-modal'
import { TeacherDrawer } from './components/teacher-drawer'
import Link from 'next/link'
import { TeacherPasswordResetButton, useTeacherPasswordReset } from './components/teacher-password-reset-button'
import { authClient } from '@/lib/auth-client'
import { useStudioIdentity, useStudioPermissions } from '@/components/studio-permissions'
import { matchesScopedPermission } from '@stuvin/auth/permission-match'
import { resolveTeacherListScope, teacherListQueryOptions, teacherListQueryKey, teacherListScopeKey, visibleTeacherListRows, type TeacherListScope } from '@/lib/teacher-list-scope'

export interface TeacherItem {
  id: string
  organizationId: string
  fullName: string
  email: string | null
  phone: string | null
  status: 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE'
  bio: string | null
  specialties: string[]
  notes: string | null
  staffProfileId?: string | null
  defaultPayRate: string
  appointmentPriceLevel: string
  classCount: number
  appointmentCount: number
  createdAt: string
  updatedAt: string
}

export function TeachersClient() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const identity = useStudioIdentity(), permissions = useStudioPermissions(), { data: session } = authClient.useSession()
  const [origin, setOrigin] = useState<string | null>(null)
  useEffect(() => { setOrigin(window.location.origin) }, [])
  const canRead = permissions.some(grant => matchesScopedPermission(grant, 'team.read'))
  const scope = resolveTeacherListScope(identity, session ? { userId: session.user.id, sessionId: session.session.id } : null, origin, canRead)
  if (!scope) {
    return (
      <div role="status" className="p-8 text-center text-sm text-[var(--text-muted)]">
        {!canRead
          ? isVi
            ? 'Bạn không có quyền xem danh sách giáo viên.'
            : 'You do not have permission to view the instructors list.'
          : isVi
            ? 'Phiên studio chưa sẵn sàng. Vui lòng tải lại hoặc đăng nhập lại.'
            : 'Studio session is not ready. Please reload or sign in again.'}
      </div>
    )
  }
  return <ScopedTeachersClient key={teacherListScopeKey(scope)} scope={scope} />
}

function ScopedTeachersClient({ scope }: { scope: TeacherListScope }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isVi = locale !== 'en'

  // State
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE'>('ALL')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  
  // Modals & Popovers
  const [showAddModal, setShowAddModal] = useState(false)
  const [showPayRateModal, setShowPayRateModal] = useState(false)
  const [showContactModal, setShowContactModal] = useState(false)
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null)
  
  // Header dots menu & Row dots menu state
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false)
  const [activeRowMenuId, setActiveRowMenuId] = useState<string | null>(null)
  const [rowMenuPosition,setRowMenuPosition]=useState<{top:number;left:number;width:number;maxHeight:number}|null>(null)
  const rowMenuTrigger=useRef<HTMLButtonElement|null>(null)
  const closeRowMenu=useCallback(()=>{setActiveRowMenuId(null);rowMenuTrigger.current?.focus({preventScroll:true})},[])
  function toggleRowMenu(event:React.MouseEvent<HTMLButtonElement>,teacherId:string){
    if(activeRowMenuId===teacherId){closeRowMenu();return}
    rowMenuTrigger.current=event.currentTarget
    const rect=event.currentTarget.getBoundingClientRect(),width=Math.min(256,window.innerWidth-32)
    const top=Math.max(72,Math.min(rect.bottom+8,window.innerHeight-276))
    setRowMenuPosition({top,left:Math.max(16,Math.min(rect.right-width,window.innerWidth-width-16)),width,maxHeight:Math.max(44,window.innerHeight-top-16)})
    setActiveRowMenuId(teacherId)
  }
  useEffect(()=>{
    if(!activeRowMenuId)return
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();closeRowMenu()}}
    const scroll=(event:Event)=>{if(event.target instanceof Element&&event.target.closest('[data-teacher-actions-menu]'))return;closeRowMenu()}
    window.addEventListener('resize',closeRowMenu);document.addEventListener('keydown',key);document.addEventListener('scroll',scroll,true)
    return()=>{window.removeEventListener('resize',closeRowMenu);document.removeEventListener('keydown',key);document.removeEventListener('scroll',scroll,true)}
  },[activeRowMenuId,closeRowMenu])
  const [filterMenuOpen, setFilterMenuOpen] = useState(false)
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false)
  
  // Visible columns state
  const [visibleColumns, setVisibleColumns] = useState({
    email: true,
    payRate: true,
    priceLevel: true,
  })

  // Toast / feedback message
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'success' | 'info' } | null>(null)

  const showToast = (text: string, type: 'success' | 'info' = 'success') => {
    setToastMsg({ text, type })
    setTimeout(() => setToastMsg(null), 4000)
  }

  const passwordReset = useTeacherPasswordReset((message, success) => showToast(message, success?'success':'info'), activeRowMenuId)
  const createTeacher = useTeacherCreate(scope, () => {
    setShowAddModal(false)
    showToast(isVi ? 'Đã thêm giáo viên thành công!' : 'Instructor added successfully!')
    void queryClient.invalidateQueries({ queryKey: teacherListQueryKey(scope) }).catch(() => {})
  })

  // Fresh authority controls presentation, while exact-scope children remain mounted.
  const listQuery = useQuery(teacherListQueryOptions<TeacherItem>(scope))
  const { isLoading, isError, refetch } = listQuery
  const ready = listQuery.status === 'success' && listQuery.fetchStatus === 'idle' && !listQuery.isPlaceholderData
  const instructors = visibleTeacherListRows(scope, listQuery)
  const retainedModalInstructors = useRef<TeacherItem[]>([])
  if (ready) retainedModalInstructors.current = instructors

  // Filtered instructors
  const filteredInstructors = useMemo(() => {
    return instructors.filter((item) => {
      // Status filter
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false
      
      // Search filter
      if (search.trim()) {
        const q = search.toLowerCase().trim()
        const matchName = item.fullName.toLowerCase().includes(q)
        const matchEmail = (item.email || '').toLowerCase().includes(q)
        const matchPhone = (item.phone || '').includes(q)
        const matchSpecialty = item.specialties.some(s => s.toLowerCase().includes(q))
        return matchName || matchEmail || matchPhone || matchSpecialty
      }
      return true
    })
  }, [instructors, statusFilter, search])

  // Select all toggle
  const allSelected = filteredInstructors.length > 0 && selectedIds.length === filteredInstructors.length
  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(filteredInstructors.map((i) => i.id))
    }
  }

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  return <>
    {!ready && <div className="p-8 text-center text-sm text-[var(--text-muted)]" role={isError ? 'alert' : 'status'}>
      {isError ? (
        <>
          {isVi ? 'Không tải được danh sách giáo viên.' : 'Failed to load instructors.'}{' '}
          <button type="button" onClick={() => refetch()} className="underline">
            {isVi ? 'Thử lại' : 'Retry'}
          </button>
        </>
      ) : (
        <>
          <SpinnerGap size={18} className="inline animate-spin" />{' '}
          {isVi ? 'Đang tải danh sách giáo viên…' : 'Loading instructors…'}
        </>
      )}
    </div>}
    <div hidden={!ready} inert={!ready} style={ready ? undefined : { display: 'none' }} className="flex flex-col gap-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 font-inter">
      {/* Toast Notification */}
      {ready && toastMsg && createPortal(
        <div role="status" aria-live="polite" className="fixed top-20 right-4 z-[100] max-w-[calc(100vw-2rem)] flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--brand-neutral-900)] border border-white/10 text-white text-sm shadow-xl animate-in fade-in slide-in-from-top-2">
          {toastMsg.type==='success'?<Check size={16} className="text-emerald-400 font-bold" />:<Info size={16} className="text-amber-400" />}
          <span>{toastMsg.text}</span>
          <button aria-label={isVi ? 'Đóng thông báo' : 'Dismiss notification'} onClick={() => setToastMsg(null)} className="ml-2 min-h-11 min-w-11 shrink-0 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-white">
            <X size={14} />
          </button>
        </div>,document.body
      )}

      {/* ── Top Header (STUVIN Exact) ── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          {isVi ? 'Giáo viên & Huấn luyện viên' : 'Instructors'}
        </h1>

        <div className="flex items-center gap-2.5 relative">
          {/* Primary: + Add new instructor */}
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            disabled={!createTeacher.canWrite}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#4F46E5] text-white text-sm font-semibold transition-colors shadow-xs cursor-pointer"
          >
            <Plus size={16} weight="bold" />
            <span>{isVi ? 'Thêm giáo viên mới' : 'Add new instructor'}</span>
          </button>

          {/* Secondary: Run payroll */}
          <Link
            href="/payroll"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-sm font-semibold transition-colors border border-[var(--brand-primary)]/30 cursor-pointer"
          >
            <span>{isVi ? 'Chạy bảng lương' : 'Run payroll'}</span>
          </Link>

          {/* Header 3-Dots Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setHeaderMenuOpen(!headerMenuOpen)}
              className="p-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
              aria-label={isVi ? 'Tùy chọn khác' : 'More options'}
            >
              <DotsThreeVertical size={18} weight="bold" />
            </button>

            {headerMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setHeaderMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl z-30 py-1.5 animate-in fade-in zoom-in-95">
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false)
                      setShowPayRateModal(true)
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                  >
                    <Receipt size={16} />
                    <span>{isVi ? 'Thêm định mức lương' : 'Add pay rate'}</span>
                  </button>
                  <Link
                    href="/payroll?tab=pay-rates"
                    onClick={() => setHeaderMenuOpen(false)}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left"
                  >
                    <SlidersHorizontal size={16} />
                    <span>{isVi ? 'Quản lý định mức lương' : 'Manage pay rates'}</span>
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Main Instructors Container Card ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden">
        {/* Total & Contact Instructors bar */}
        <div className="px-5 py-4 border-b border-[var(--border-default)] flex items-center justify-between gap-4 flex-wrap bg-[var(--bg-surface)]">
          <div>
            <div className="text-xs text-[var(--text-muted)] font-medium">{isVi ? 'Tổng số' : 'Total'}</div>
            <div className="text-sm font-bold text-[var(--text-primary)]">
              {isVi
                ? `${instructors.length} giáo viên`
                : `${instructors.length} ${instructors.length === 1 ? 'instructor' : 'instructors'}`}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowContactModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs sm:text-sm font-semibold transition-colors border border-[var(--brand-primary)]/30 cursor-pointer"
          >
            <PaperPlaneTilt size={16} weight="bold" />
            <span>{isVi ? 'Liên hệ giáo viên' : 'Contact instructors'}</span>
          </button>
        </div>

        {/* Search & Action Controls bar */}
        <div className="p-4 border-b border-[var(--border-default)] flex items-center justify-between gap-3 flex-wrap bg-[var(--bg-surface)]">
          {/* Search box */}
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <MagnifyingGlass
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isVi ? 'Tìm kiếm giáo viên...' : 'Search instructors...'}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1] transition-all"
            />
          </div>

          {/* Right Action buttons: Options & Filters */}
          <div className="flex items-center gap-2 relative">
            {/* Options button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOptionsMenuOpen(!optionsMenuOpen)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs sm:text-sm font-medium text-[var(--text-secondary)] transition-colors cursor-pointer"
              >
                <SlidersHorizontal size={15} />
                <span>{isVi ? 'Tùy chọn' : 'Options'}</span>
              </button>

              {optionsMenuOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setOptionsMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl z-30 p-2.5 animate-in fade-in zoom-in-95 space-y-2">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider px-1">
                      {isVi ? 'Hiển thị cột' : 'Toggle Columns'}
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] p-1 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visibleColumns.email}
                        onChange={(e) => setVisibleColumns(v => ({ ...v, email: e.target.checked }))}
                        className="rounded bg-[var(--bg-surface)] text-[var(--text-primary)] accent-[#6366F1]"
                      />
                      <span>{isVi ? 'Email' : 'E-mail'}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] p-1 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visibleColumns.payRate}
                        onChange={(e) => setVisibleColumns(v => ({ ...v, payRate: e.target.checked }))}
                        className="rounded bg-[var(--bg-surface)] text-[var(--text-primary)] accent-[#6366F1]"
                      />
                      <span>{isVi ? 'Mức lương mặc định' : 'Default pay rate'}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] p-1 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visibleColumns.priceLevel}
                        onChange={(e) => setVisibleColumns(v => ({ ...v, priceLevel: e.target.checked }))}
                        className="rounded bg-[var(--bg-surface)] text-[var(--text-primary)] accent-[#6366F1]"
                      />
                      <span>{isVi ? 'Mức giá lịch hẹn' : 'Appointment price level'}</span>
                    </label>
                  </div>
                </>
              )}
            </div>

            {/* Filters button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setFilterMenuOpen(!filterMenuOpen)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  statusFilter !== 'ALL'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                }`}
              >
                <Faders size={15} />
                <span>{isVi ? 'Bộ lọc' : 'Filters'}</span>
                {statusFilter !== 'ALL' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)]" />
                )}
              </button>

              {filterMenuOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setFilterMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1.5 w-44 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl z-30 py-1.5 animate-in fade-in zoom-in-95">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider px-3.5 py-1">
                      {isVi ? 'Trạng thái' : 'Status'}
                    </div>
                    {(['ALL', 'ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setStatusFilter(s)
                          setFilterMenuOpen(false)
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2 text-xs text-left cursor-pointer ${
                          statusFilter === s
                            ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <span>
                          {s === 'ALL'
                            ? isVi ? 'Tất cả trạng thái' : 'All statuses'
                            : s === 'ACTIVE'
                              ? isVi ? 'Đang hoạt động' : 'Active'
                              : s === 'ON_LEAVE'
                                ? isVi ? 'Nghỉ phép' : 'On leave'
                                : isVi ? 'Ngừng hoạt động' : 'Inactive'}
                        </span>
                        {statusFilter === s && <Check size={14} className="text-[var(--brand-text)]" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Selected rows batch bar (if any selected) */}
        {selectedIds.length > 0 && (
          <div className="px-5 py-2.5 bg-[var(--brand-surface)] border-b border-[var(--brand-primary)]/30 flex items-center justify-between gap-3 text-xs text-[var(--brand-text)] font-medium animate-in fade-in">
            <div className="flex items-center gap-2">
              <span className="font-bold">{selectedIds.length}</span>{' '}
              {isVi ? 'giáo viên đã chọn' : 'instructor(s) selected'}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowContactModal(true)}
                className="hover:underline font-semibold cursor-pointer"
              >
                {isVi ? 'Gửi tin nhắn' : 'Send message'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isVi ? 'Bỏ chọn tất cả' : 'Deselect all'}
              </button>
            </div>
          </div>
        )}

        {/* ── Instructors Table (STUVIN Exact) ── */}
        <div className="overflow-x-auto min-h-[300px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                <th className="py-3.5 pl-5 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    aria-label={isVi ? 'Chọn tất cả giáo viên' : 'Select all instructors'}
                    className="w-4 h-4 rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1] focus:ring-[#6366F1] cursor-pointer"
                  />
                </th>
                <th className="py-3.5 px-3">{isVi ? 'Tên giáo viên' : 'Instructor name'}</th>
                {visibleColumns.email && <th className="py-3.5 px-3">{isVi ? 'Email' : 'E-mail'}</th>}
                {visibleColumns.payRate && <th className="py-3.5 px-3">{isVi ? 'Mức lương mặc định' : 'Default pay rate'}</th>}
                {visibleColumns.priceLevel && <th className="py-3.5 px-3">{isVi ? 'Mức giá lịch hẹn' : 'Appointment price level'}</th>}
                <th className="py-3.5 pr-5 pl-2 w-12 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)] text-sm text-[var(--text-primary)]">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-[var(--text-muted)]">
                    <div className="inline-flex items-center gap-2">
                      <SpinnerGap size={18} className="animate-spin text-[#6366F1]" />
                      <span>{isVi ? 'Đang tải danh sách giáo viên...' : 'Loading instructors...'}</span>
                    </div>
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-[var(--state-danger-text)]">
                    {isVi ? 'Không thể tải danh sách giáo viên.' : 'Failed to load instructors.'}{' '}
                    <button onClick={() => refetch()} className="underline font-semibold ml-1 cursor-pointer">
                      {isVi ? 'Thử lại' : 'Retry'}
                    </button>
                  </td>
                </tr>
              ) : filteredInstructors.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-[var(--text-muted)]">
                    <User size={36} className="mx-auto mb-2 opacity-30" />
                    <div className="font-semibold text-sm">
                      {isVi ? 'Không tìm thấy giáo viên nào' : 'No instructors found'}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      {search
                        ? isVi
                          ? 'Thử xóa từ khóa tìm kiếm.'
                          : 'Try clearing your search query.'
                        : isVi
                          ? 'Thêm giáo viên đầu tiên để bắt đầu.'
                          : 'Add your first instructor to get started.'}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredInstructors.map((teacher) => {
                  const isSelected = selectedIds.includes(teacher.id)
                  const isMenuOpen = activeRowMenuId === teacher.id

                  return (
                    <tr
                      key={teacher.id}
                      className={`hover:bg-[var(--bg-surface-hover)] transition-colors group ${
                        isSelected ? 'bg-[var(--brand-surface)]/50' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3.5 pl-5 pr-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(teacher.id)}
                          aria-label={isVi ? `Chọn ${teacher.fullName}` : `Select ${teacher.fullName}`}
                          className="w-4 h-4 rounded border-[var(--border-default)] bg-[var(--bg-surface)] text-[#6366F1] focus:ring-[#6366F1] cursor-pointer"
                        />
                      </td>

                      {/* Instructor name with Avatar */}
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          <AvatarInitials name={teacher.fullName} size={32} />
                          <div className="min-w-0">
                            <Link
                              href={`/teachers/${teacher.id}`}
                              className="font-medium text-[var(--text-primary)] hover:text-[var(--brand-text)] transition-colors truncate block"
                            >
                              {teacher.fullName}
                            </Link>
                            {teacher.status === 'ON_LEAVE' && (
                              <span className="inline-block px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                                {isVi ? 'Nghỉ phép' : 'On leave'}
                              </span>
                            )}
                            {teacher.status === 'INACTIVE' && (
                              <span className="inline-block px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border border-[var(--border-default)]">
                                {isVi ? 'Ngừng hoạt động' : 'Inactive'}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* E-mail */}
                      {visibleColumns.email && (
                        <td className="py-3.5 px-3 text-xs sm:text-sm text-[var(--text-secondary)]">
                          {teacher.email || '—'}
                        </td>
                      )}

                      {/* Default pay rate */}
                      {visibleColumns.payRate && (
                        <td className="py-3.5 px-3 text-xs sm:text-sm text-[var(--text-secondary)]">
                          {teacher.defaultPayRate}
                        </td>
                      )}

                      {/* Appointment price level */}
                      {visibleColumns.priceLevel && (
                        <td className="py-3.5 px-3 text-xs sm:text-sm text-[var(--text-secondary)]">
                          {teacher.appointmentPriceLevel}
                        </td>
                      )}

                      {/* Row Action Menu (⋮) */}
                      <td className="py-3.5 pr-5 pl-2 text-right relative">
                        <button
                          type="button"
                          onClick={event => toggleRowMenu(event,teacher.id)}
                          className="min-h-11 min-w-11 inline-flex items-center justify-center p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          aria-label={isVi ? 'Thao tác' : 'Actions'}
                        >
                          <DotsThreeVertical size={18} weight="bold" />
                        </button>

                        {/* Row Popover Menu (Screenshot 2 exact) */}
                        {ready && isMenuOpen && rowMenuPosition && createPortal(
                          <>
                            <div
                              className="fixed inset-0 z-[60]"
                              onClick={closeRowMenu}
                            />
                            <div data-teacher-actions-menu style={rowMenuPosition} className="fixed overflow-y-auto overscroll-contain rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl z-[70] py-1.5 animate-in fade-in zoom-in-95 text-left">
                              {/* Detail */}
                              <button
                                type="button"
                                onClick={() => {
                                  closeRowMenu()
                                  router.push(`/teachers/${teacher.id}`)
                                }}
                                className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                              >
                                <Eye size={16} />
                                <span>{isVi ? 'Chi tiết' : 'Detail'}</span>
                              </button>

                              {/* Edit */}
                              <button
                                type="button"
                                onClick={() => {
                                  closeRowMenu()
                                  setEditingTeacherId(teacher.id)
                                }}
                                className="min-h-11 w-full flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                              >
                                <PencilSimple size={16} />
                                <span>{isVi ? 'Chỉnh sửa' : 'Edit'}</span>
                              </button>

                              {/* Request password reset */}
                              <TeacherPasswordResetButton teacherId={teacher.id} organizationId={teacher.organizationId} requests={passwordReset} />
                            </div>
                          </>,document.body
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Page-owned CREATE request survives presentation close/reopen and same-scope refetch. */}
      <CreateTeacherModal open={showAddModal && ready} requests={createTeacher} onClose={() => setShowAddModal(false)} />

      {/* ── Edit Instructor Drawer ── */}
      {editingTeacherId && (
        <TeacherDrawer
          key={editingTeacherId}
          teacherId={editingTeacherId}
          readScope={scope}
          onClose={() => setEditingTeacherId(null)}
        />
      )}

      {/* ── Contact Instructors Modal ── */}
      {showContactModal && (
        <ContactInstructorsModal
          selectedCount={selectedIds.length > 0 ? selectedIds.length : instructors.length}
          onClose={() => setShowContactModal(false)}
          onSend={() => {
            const count = selectedIds.length > 0 ? selectedIds.length : instructors.length
            setShowContactModal(false)
            showToast(
              isVi
                ? `Đã gửi thông báo tới ${count} giáo viên`
                : `Notification sent to ${count} instructor(s)`
            )
          }}
        />
      )}

      {/* ── Add Pay Rate Modal ── */}
      {showPayRateModal && (
        <AddPayRateModal
          instructors={ready ? instructors : retainedModalInstructors.current}
          onClose={() => setShowPayRateModal(false)}
          onSuccess={async () => {
            setShowPayRateModal(false)
            showToast(isVi ? 'Đã lưu mức lương giáo viên!' : 'Instructor pay rate saved!')
            await queryClient.invalidateQueries({ queryKey: ['teachers'] })
          }}
        />
      )}
    </div>
  </>
}

function ContactInstructorsModal({
  selectedCount,
  onClose,
  onSend,
}: {
  selectedCount: number
  onClose: () => void
  onSend: (message: string) => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2">
            <PaperPlaneTilt size={18} className="text-[#6366F1]" weight="bold" />
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isVi ? 'Liên hệ giáo viên' : 'Contact Instructors'}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label={isVi ? 'Đóng' : 'Close'}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          {isVi ? (
            <>
              Gửi email/tin nhắn tới <span className="font-bold text-[var(--text-primary)]">{selectedCount}</span> giáo viên.
            </>
          ) : (
            <>
              Sending email/message to <span className="font-bold text-[var(--text-primary)]">{selectedCount}</span> instructor(s).
            </>
          )}
        </p>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-[var(--text-primary)] mb-1 block">
              {isVi ? 'Tiêu đề' : 'Subject'}
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={isVi ? 'Ví dụ: Lịch dạy tuần tới / Thông báo Studio' : 'e.g. Next Week Schedule / Studio Announcement'}
              className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#6366F1]"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-primary)] mb-1 block">
              {isVi ? 'Nội dung tin nhắn' : 'Message'}
            </label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={isVi ? 'Nhập nội dung tin nhắn gửi tới giáo viên...' : 'Enter your message to instructors...'}
              className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#6366F1]"
            />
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
            disabled={!message.trim()}
            onClick={() => onSend(message)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-bold hover:bg-[#4F46E5] disabled:opacity-50"
          >
            <PaperPlaneTilt size={14} weight="bold" />
            <span>{isVi ? 'Gửi tin nhắn' : 'Send Message'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

function AddPayRateModal({
  instructors,
  onClose,
  onSuccess,
}: {
  instructors: TeacherItem[]
  onClose: () => void
  onSuccess: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [selectedInstructorId, setSelectedInstructorId] = useState<string>(instructors[0]?.id || '')
  const [amount, setAmount] = useState<string>('300000')
  const [type, setType] = useState<'PER_CLASS' | 'HOURLY'>('PER_CLASS')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedInstructorId || !amount) return
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/teachers/${selectedInstructorId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payRateAmount: Number(amount),
          payRateType: type,
        }),
      })
      if (!res.ok) throw new Error(isVi ? 'Không thể lưu mức lương' : 'Failed to save pay rate')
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
          <div className="flex items-center gap-2">
            <Receipt size={18} className="text-[#6366F1]" weight="bold" />
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isVi ? 'Thêm định mức lương' : 'Add Pay Rate'}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label={isVi ? 'Đóng' : 'Close'}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--text-primary)] mb-1 block">
              {isVi ? 'Giáo viên' : 'Instructor'}
            </label>
            <select
              value={selectedInstructorId}
              onChange={(e) => setSelectedInstructorId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#6366F1]"
            >
              {instructors.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.fullName} ({i.email || (isVi ? 'Chưa có email' : 'No email')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-primary)] mb-1 block">
              {isVi ? 'Hình thức tính lương' : 'Pay Rate Type'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setType('PER_CLASS')}
                className={`py-2 px-3 text-xs rounded-xl border font-semibold ${
                  type === 'PER_CLASS'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                    : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                {isVi ? 'Theo buổi dạy' : 'Per Class'}
              </button>
              <button
                type="button"
                onClick={() => setType('HOURLY')}
                className={`py-2 px-3 text-xs rounded-xl border font-semibold ${
                  type === 'HOURLY'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)]'
                    : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                {isVi ? 'Theo giờ' : 'Hourly'}
              </button>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-primary)] mb-1 block">
              {isVi ? 'Mức thù lao (VND)' : 'Rate Amount (VND)'}
            </label>
            <input
              type="number"
              step="10000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="300000"
              className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[#6366F1]"
            />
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
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-bold hover:bg-[#4F46E5] disabled:opacity-50"
            >
              {isSubmitting && <SpinnerGap size={14} className="animate-spin" />}
              <span>{isVi ? 'Lưu mức lương' : 'Save Pay Rate'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
