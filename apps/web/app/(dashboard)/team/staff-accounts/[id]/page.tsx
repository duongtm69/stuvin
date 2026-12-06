'use client'

/**
 * apps/web/app/(dashboard)/team/staff-accounts/[id]/page.tsx
 *
 * Staff Account Detail & Permissions — 100% STUVIN Parity Specification.
 * Real DB persistence, zero mock data.
 */

import React, { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  DotsThreeVertical,
  EnvelopeSimple,
  ShieldCheck,
  Clock,
  MapPin,
  MagnifyingGlass,
  CaretRight,
  SpinnerGap,
  WarningCircle,
  PencilSimple,
  ChatCircleDots,
  Trash,
  CheckCircle,
  XCircle,
} from '@phosphor-icons/react'
import {
  EditStaffRolesModal,
  EditHourlyRateModal,
  EditLocationsModal,
  EditEmailModal,
  DeleteStaffModal,
  type StaffAccountItem,
} from '../components/staff-modals'

interface PermissionItem {
  key: string
  label: string
  granted: boolean
}

interface PermissionCategory {
  key: string
  label: string
  requiresMFA: boolean
  totalCount: number
  grantedCount: number
  permissions: PermissionItem[]
}

interface StaffDetailResponse {
  success: boolean
  staff: StaffAccountItem & {
    permissionCategories: PermissionCategory[]
  }
}

export default function StaffDetailPage() {
  const params = useParams()
  const router = useRouter()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isVi = locale !== 'en'
  const memberId = params.id as string

  // UI state
  const [isActionsOpen, setIsActionsOpen] = useState(false)
  const [searchPerms, setSearchPerms] = useState('')
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())

  // Modal states
  const [isEditRolesOpen, setIsEditRolesOpen] = useState(false)
  const [isEditRateOpen, setIsEditRateOpen] = useState(false)
  const [isEditLocOpen, setIsEditLocOpen] = useState(false)
  const [isEditEmailOpen, setIsEditEmailOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)

  // Notification
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const { data, isLoading, isError } = useQuery<StaffDetailResponse>({
    queryKey: ['staff-detail', memberId],
    queryFn: async () => {
      const res = await fetch(`/api/staff-accounts/${memberId}`)
      if (!res.ok) throw new Error(isVi ? 'Không thể tải thông tin nhân viên' : 'Failed to load staff details')
      return res.json()
    },
    staleTime: 30 * 1000,
  })

  // Password reset mutation
  const resetPasswordMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/staff-accounts/${memberId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset-password' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể gửi yêu cầu đặt lại mật khẩu' : 'Failed to request password reset'))
      return json
    },
    onSuccess: () => {
      setNotification({
        type: 'success',
        message: isVi
          ? `Đã gửi hướng dẫn đặt lại mật khẩu tới ${data?.staff.email}.`
          : `Password reset instructions sent to ${data?.staff.email}.`,
      })
      setIsActionsOpen(false)
    },
    onError: (err: any) => {
      setNotification({
        type: 'error',
        message: err.message || (isVi ? 'Lỗi khi yêu cầu đặt lại mật khẩu' : 'Error requesting password reset'),
      })
      setIsActionsOpen(false)
    },
  })

  function toggleCategory(key: string) {
    setExpandedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (isLoading) {
    return (
      <div className="w-full py-24 text-center">
        <SpinnerGap size={28} className="animate-spin text-[var(--text-muted)] mx-auto" />
      </div>
    )
  }

  if (isError || !data?.staff) {
    return (
      <div className="w-full py-20 text-center space-y-3">
        <WarningCircle size={28} className="text-[var(--state-danger-text)] mx-auto" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">{isVi ? 'Không thể tải chi tiết tài khoản nhân viên' : 'Cannot load staff account details'}</p>
        <Link
          href="/team/staff-accounts"
          className="inline-block text-xs text-[var(--brand-text)] underline cursor-pointer"
        >
          {isVi ? 'Quay lại Tài khoản nhân viên' : 'Return to Staff accounts'}
        </Link>
      </div>
    )
  }

  const staff = data.staff
  const hourlyRateText = staff.hourlyRate && staff.hourlyRate > 0 ? `${staff.hourlyRate.toLocaleString()} đ/h` : '-'
  const locText = staff.prefilteredLocations && staff.prefilteredLocations.length > 0 ? staff.prefilteredLocations.join(', ') : '-'

  const categories = staff.permissionCategories || []
  const filteredCategories = categories
    .map((cat) => {
      if (!searchPerms.trim()) return cat
      const matchingItems = cat.permissions.filter(
        (p) =>
          p.label.toLowerCase().includes(searchPerms.toLowerCase()) ||
          p.key.toLowerCase().includes(searchPerms.toLowerCase()) ||
          cat.label.toLowerCase().includes(searchPerms.toLowerCase()),
      )
      return {
        ...cat,
        permissions: matchingItems,
      }
    })
    .filter((cat) => cat.permissions.length > 0 || cat.label.toLowerCase().includes(searchPerms.toLowerCase()))

  return (
    <div className="w-full space-y-6 pb-16">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/team/staff-accounts"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <ArrowLeft size={22} weight="bold" />
          </Link>
          <h1 className="text-2xl font-bold font-manrope text-[var(--text-primary)] tracking-tight">
            {staff.name}
          </h1>
        </div>

        {/* Actions Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsActionsOpen(!isActionsOpen)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>{isVi ? 'Thao tác' : 'Actions'}</span>
            <DotsThreeVertical size={16} weight="bold" />
          </button>

          {isActionsOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setIsActionsOpen(false)}
              />
              <div className="absolute right-0 top-9 z-40 w-56 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1.5 text-left text-xs font-normal">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditRolesOpen(true)
                    setIsActionsOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <PencilSimple size={15} />
                  {isVi ? 'Chỉnh sửa vai trò' : 'Edit staff roles'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditRateOpen(true)
                    setIsActionsOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <Clock size={15} />
                  {isVi ? 'Chỉnh sửa lương theo giờ' : 'Edit hourly rate'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditEmailOpen(true)
                    setIsActionsOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <EnvelopeSimple size={15} />
                  {isVi ? 'Chỉnh sửa email' : 'Edit e-mail'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditLocOpen(true)
                    setIsActionsOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <MapPin size={15} />
                  {isVi ? 'Chỉnh sửa cơ sở lọc sẵn' : 'Edit prefiltered locations'}
                </button>
                <button
                  type="button"
                  onClick={() => resetPasswordMutation.mutate()}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--state-warning-text)] hover:bg-[var(--state-warning-bg)] transition-colors cursor-pointer font-medium"
                >
                  <ChatCircleDots size={15} />
                  {isVi ? 'Yêu cầu đặt lại mật khẩu' : 'Request password reset'}
                </button>
                <div className="border-t border-[var(--border-subtle)] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteOpen(true)
                    setIsActionsOpen(false)
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer font-medium"
                >
                  <Trash size={15} />
                  {isVi ? 'Xóa nhân viên' : 'Delete staff'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {notification && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between animate-in fade-in ${
            notification.type === 'success'
              ? 'bg-[var(--state-success-bg)] border-[var(--state-success-border)] text-[var(--state-success-text)]'
              : 'bg-[var(--state-danger-bg)] border-[var(--state-danger-border)] text-[var(--state-danger-text)]'
          }`}
        >
          <span>{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="underline ml-4 cursor-pointer text-xs"
          >
            {isVi ? 'Đóng' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Summary Row Card (4 columns) */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          {/* E-mail */}
          <div className="flex items-center gap-3 pt-2 sm:pt-0 sm:px-3 first:pl-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <EnvelopeSimple size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--text-muted)] font-medium">{isVi ? 'Email' : 'E-mail'}</p>
              <p className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate" title={staff.email}>
                {staff.email}
              </p>
            </div>
          </div>

          {/* Roles */}
          <div className="flex items-center gap-3 pt-2 sm:pt-0 sm:px-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <ShieldCheck size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--text-muted)] font-medium">{isVi ? 'Vai trò' : 'Roles'}</p>
              <button
                type="button"
                onClick={() => setIsEditRolesOpen(true)}
                className="text-xs sm:text-sm font-medium text-[var(--brand-text)] hover:underline truncate text-left cursor-pointer"
              >
                {staff.roleDisplay || staff.role}
              </button>
            </div>
          </div>

          {/* Hourly Rate */}
          <div className="flex items-center gap-3 pt-2 sm:pt-0 sm:px-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Clock size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--text-muted)] font-medium">{isVi ? 'Lương theo giờ' : 'Hourly rate'}</p>
              <p className="text-xs sm:text-sm font-medium text-[var(--text-primary)]">
                {hourlyRateText}
              </p>
            </div>
          </div>

          {/* Prefiltered Locations */}
          <div className="flex items-center gap-3 pt-2 sm:pt-0 sm:px-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <MapPin size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--text-muted)] font-medium">{isVi ? 'Cơ sở lọc sẵn' : 'Prefiltered locations'}</p>
              <p className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate">
                {locText}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Staff Permissions Card */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4">
        <h2 className="text-base font-bold font-manrope text-[var(--text-primary)]">
          {isVi ? 'Quyền của nhân viên' : 'Staff permissions'}
        </h2>

        {/* Search bar */}
        <div className="relative">
          <MagnifyingGlass
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            placeholder={isVi ? 'Tìm quyền...' : 'Search permissions...'}
            value={searchPerms}
            onChange={(e) => setSearchPerms(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-full text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
          />
        </div>

        {/* Accordion Categories */}
        <div className="border border-[var(--border-subtle)] rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {filteredCategories.map((category) => {
            const isExpanded = expandedCategories.has(category.key) || !!searchPerms.trim()

            return (
              <div key={category.key} className="bg-[var(--bg-surface)]">
                {/* Accordion Header */}
                <button
                  type="button"
                  onClick={() => toggleCategory(category.key)}
                  className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-[var(--bg-surface-hover)] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {category.label}
                    </span>
                    {category.requiresMFA && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                        MFA
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="min-w-6 px-1.5 py-0.5 text-center rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-semibold">
                      {category.grantedCount}
                    </span>
                    <CaretRight
                      size={14}
                      className={`text-[var(--text-muted)] transition-transform ${
                        isExpanded ? 'rotate-90' : ''
                      }`}
                    />
                  </div>
                </button>

                {/* Accordion Content (Permissions List) */}
                {isExpanded && (
                  <div className="px-4 py-2 bg-[var(--bg-surface-muted)]/60 border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                    {category.permissions.map((perm) => (
                      <div
                        key={perm.key}
                        className="py-2.5 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2">
                          {perm.granted ? (
                            <CheckCircle size={16} weight="fill" className="text-[var(--state-success-text)] shrink-0" />
                          ) : (
                            <XCircle size={16} weight="fill" className="text-[var(--text-muted)]/50 shrink-0" />
                          )}
                          <span
                            className={
                              perm.granted ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                            }
                          >
                            {perm.label}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                          {perm.key}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Modals */}
      {isEditRolesOpen && (
        <EditStaffRolesModal
          member={staff}
          onClose={() => setIsEditRolesOpen(false)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['staff-detail', memberId] })
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật vai trò nhân viên.' : 'Staff roles updated.' })
          }}
        />
      )}

      {isEditRateOpen && (
        <EditHourlyRateModal
          member={staff}
          onClose={() => setIsEditRateOpen(false)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['staff-detail', memberId] })
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật lương theo giờ.' : 'Hourly rate updated.' })
          }}
        />
      )}

      {isEditLocOpen && (
        <EditLocationsModal
          member={staff}
          onClose={() => setIsEditLocOpen(false)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['staff-detail', memberId] })
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật cơ sở lọc sẵn.' : 'Prefiltered locations updated.' })
          }}
        />
      )}

      {isEditEmailOpen && (
        <EditEmailModal
          member={staff}
          onClose={() => setIsEditEmailOpen(false)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['staff-detail', memberId] })
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật thông tin liên hệ.' : 'Contact details updated.' })
          }}
        />
      )}

      {isDeleteOpen && (
        <DeleteStaffModal
          member={staff}
          onClose={() => setIsDeleteOpen(false)}
          onSuccess={() => {
            router.push('/team/staff-accounts')
          }}
        />
      )}
    </div>
  )
}
