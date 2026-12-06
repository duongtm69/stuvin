'use client'

/**
 * apps/web/app/(dashboard)/team/staff-accounts/page.tsx
 *
 * Staff Accounts Management — 100% STUVIN Parity Specification.
 * Real DB persistence, zero mock data.
 */

import React, { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  MagnifyingGlass,
  DotsThreeVertical,
  SpinnerGap,
  WarningCircle,
  Users,
  UserPlus,
  PencilSimple,
  Clock,
  MapPin,
  EnvelopeSimple,
  ChatCircleDots,
  Trash,
} from '@phosphor-icons/react'
import {
  EditStaffRolesModal,
  EditHourlyRateModal,
  EditLocationsModal,
  EditEmailModal,
  DeleteStaffModal,
  type StaffAccountItem,
} from './components/staff-modals'

interface StaffAccountsResponse {
  success: boolean
  staff: StaffAccountItem[]
  totalStaff: number
}

function formatDate(dateStr: string | null | undefined, isVi: boolean): string {
  if (!dateStr) return '-'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return '-'
    return d.toLocaleDateString(isVi ? 'vi-VN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return '-'
  }
}

export default function StaffAccountsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  // Active modal targets
  const [rolesMember, setRolesMember] = useState<StaffAccountItem | null>(null)
  const [rateMember, setRateMember] = useState<StaffAccountItem | null>(null)
  const [locMember, setLocMember] = useState<StaffAccountItem | null>(null)
  const [emailMember, setEmailMember] = useState<StaffAccountItem | null>(null)
  const [deleteMember, setDeleteMember] = useState<StaffAccountItem | null>(null)

  // Toast / alert banner
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const { data, isLoading, isError, refetch } = useQuery<StaffAccountsResponse>({
    queryKey: ['staff-accounts'],
    queryFn: async () => {
      const res = await fetch('/api/staff-accounts')
      if (!res.ok) throw new Error(isVi ? 'Không thể tải danh sách tài khoản nhân viên' : 'Failed to load staff accounts')
      return res.json()
    },
    staleTime: 30 * 1000,
  })

  // Password reset mutation
  const resetPasswordMutation = useMutation({
    mutationFn: async (member: StaffAccountItem) => {
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset-password' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể gửi yêu cầu đặt lại mật khẩu' : 'Failed to request password reset'))
      return json
    },
    onSuccess: (_, member) => {
      setNotification({
        type: 'success',
        message: isVi
          ? `Đã gửi hướng dẫn đặt lại mật khẩu tới ${member.email}.`
          : `Password reset instructions sent to ${member.email}.`,
      })
      setOpenMenuId(null)
    },
    onError: (err: any) => {
      setNotification({
        type: 'error',
        message: err.message || (isVi ? 'Lỗi khi gửi yêu cầu đặt lại mật khẩu' : 'Error sending password reset request'),
      })
      setOpenMenuId(null)
    },
  })

  const staffList = data?.staff ?? []
  const filteredStaff = staffList.filter(
    (m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.email.toLowerCase().includes(search.toLowerCase()) ||
      (m.roleDisplay || m.role).toLowerCase().includes(search.toLowerCase()),
  )

  const isAllSelected = filteredStaff.length > 0 && filteredStaff.every((m) => selectedIds.has(m.id))

  function toggleSelectAll() {
    if (isAllSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredStaff.map((m) => m.id)))
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="w-full space-y-5 pb-12">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/team"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <ArrowLeft size={22} weight="bold" />
          </Link>
          <h1 className="text-2xl font-bold font-manrope text-[var(--text-primary)] tracking-tight">
            {isVi ? 'Tài khoản nhân viên' : 'Staff accounts'}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/team/roles"
            className="px-4 py-2 rounded-lg bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-sm font-semibold transition-colors"
          >
            {isVi ? 'Quản lý vai trò' : 'Manage roles'}
          </Link>
          <Link
            href="/team/staff-accounts/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#554FE6] hover:bg-[#4640D1] text-white text-sm font-semibold transition-colors shadow-xs"
          >
            <UserPlus size={16} weight="bold" />
            {isVi ? 'Tạo nhân viên mới' : 'Create new staff'}
          </Link>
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

      {/* Main Table Container Card */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] shadow-xs overflow-hidden">
        {/* Search Input bar */}
        <div className="p-4 border-b border-[var(--border-subtle)]">
          <div className="relative max-w-xs">
            <MagnifyingGlass
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              placeholder={isVi ? 'Tìm trong bảng...' : 'Search table...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-full text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto min-h-[300px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-xs font-medium">
                <th className="w-10 px-4 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded border-[var(--border-strong)] bg-[var(--bg-surface)] text-[#554FE6] focus:ring-[#554FE6]"
                  />
                </th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Nhân viên' : 'Staff'}</th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Email' : 'E-mail'}</th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Vai trò' : 'Roles'}</th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Lương theo giờ' : 'Hourly rate'}</th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Cơ sở lọc sẵn' : 'Prefiltered locations'}</th>
                <th className="px-4 py-3 font-medium">{isVi ? 'Đăng nhập gần nhất' : 'Last login'}</th>
                <th className="w-12 px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <SpinnerGap size={26} className="animate-spin text-[var(--text-muted)] mx-auto" />
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-2 text-[var(--state-danger-text)]">
                      <WarningCircle size={24} />
                      <p className="text-xs font-semibold">{isVi ? 'Không thể tải tài khoản nhân viên' : 'Cannot load staff accounts'}</p>
                      <button
                        type="button"
                        onClick={() => refetch()}
                        className="text-xs text-[var(--brand-text)] underline cursor-pointer"
                      >
                        {isVi ? 'Thử lại' : 'Retry'}
                      </button>
                    </div>
                  </td>
                </tr>
              ) : filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-[var(--text-muted)]">
                    <div className="flex flex-col items-center gap-2">
                      <Users size={26} />
                      <p className="text-xs">
                        {search
                          ? (isVi ? 'Không tìm thấy nhân viên phù hợp' : 'No staff matching search')
                          : (isVi ? 'Chưa có tài khoản nhân viên nào' : 'No staff accounts yet')}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredStaff.map((member) => {
                  const isChecked = selectedIds.has(member.id)
                  const rateDisplay =
                    member.hourlyRate && member.hourlyRate > 0
                      ? `${member.hourlyRate.toLocaleString()} đ/h`
                      : '-'
                  const locDisplay =
                    member.prefilteredLocations && member.prefilteredLocations.length > 0
                      ? member.prefilteredLocations.join(', ')
                      : '-'

                  return (
                    <tr
                      key={member.id}
                      className="hover:bg-[var(--bg-surface-hover)] transition-colors text-[var(--text-primary)]"
                    >
                      {/* Checkbox */}
                      <td className="w-10 px-4 py-3.5 text-center">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(member.id)}
                          className="w-4 h-4 rounded border-[var(--border-strong)] bg-[var(--bg-surface)] text-[#554FE6] focus:ring-[#554FE6]"
                        />
                      </td>

                      {/* Staff Name (links to detail view) */}
                      <td className="px-4 py-3.5 font-medium">
                        <Link
                          href={`/team/staff-accounts/${member.id}`}
                          className="hover:text-[var(--brand-text)] transition-colors cursor-pointer"
                        >
                          {member.name}
                        </Link>
                      </td>

                      {/* E-mail */}
                      <td className="px-4 py-3.5 text-[var(--text-secondary)] text-xs sm:text-sm">
                        {member.email}
                      </td>

                      {/* Roles */}
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => setRolesMember(member)}
                          className="text-[var(--text-primary)] hover:text-[var(--brand-text)] underline underline-offset-2 text-xs sm:text-sm font-normal text-left cursor-pointer"
                        >
                          {member.roleDisplay || member.role}
                        </button>
                      </td>

                      {/* Hourly rate */}
                      <td className="px-4 py-3.5 text-[var(--text-secondary)] text-xs sm:text-sm">
                        {rateDisplay}
                      </td>

                      {/* Prefiltered locations */}
                      <td className="px-4 py-3.5 text-[var(--text-secondary)] text-xs sm:text-sm">
                        {locDisplay}
                      </td>

                      {/* Last login */}
                      <td className="px-4 py-3.5 text-[var(--text-secondary)] text-xs sm:text-sm">
                        {formatDate(member.lastLogin, isVi)}
                      </td>

                      {/* Action Menu ⋮ */}
                      <td className="px-3 py-3.5 text-right relative">
                        <div className="relative inline-block">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId(openMenuId === member.id ? null : member.id)
                            }
                            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          >
                            <DotsThreeVertical size={18} weight="bold" />
                          </button>

                          {openMenuId === member.id && (
                            <>
                              <div
                                className="fixed inset-0 z-30"
                                onClick={() => setOpenMenuId(null)}
                              />
                              <div className="absolute right-0 top-8 z-40 w-56 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1.5 text-left text-xs font-normal">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRolesMember(member)
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                                >
                                  <PencilSimple size={15} />
                                  {isVi ? 'Chỉnh sửa vai trò' : 'Edit staff roles'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRateMember(member)
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                                >
                                  <Clock size={15} />
                                  {isVi ? 'Chỉnh sửa lương theo giờ' : 'Edit hourly rate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLocMember(member)
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                                >
                                  <MapPin size={15} />
                                  {isVi ? 'Chỉnh sửa cơ sở lọc sẵn' : 'Edit prefiltered locations'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEmailMember(member)
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                                >
                                  <EnvelopeSimple size={15} />
                                  {isVi ? 'Chỉnh sửa email' : 'Edit e-mail'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    resetPasswordMutation.mutate(member)
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--state-warning-text)] hover:bg-[var(--state-warning-bg)] transition-colors cursor-pointer font-medium"
                                >
                                  <ChatCircleDots size={15} />
                                  {isVi ? 'Yêu cầu đặt lại mật khẩu' : 'Request password reset'}
                                </button>
                                <div className="border-t border-[var(--border-subtle)] my-1" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteMember(member)
                                    setOpenMenuId(null)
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
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      {rolesMember && (
        <EditStaffRolesModal
          member={rolesMember}
          onClose={() => setRolesMember(null)}
          onSuccess={() => {
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật vai trò nhân viên.' : 'Staff roles updated successfully.' })
          }}
        />
      )}

      {rateMember && (
        <EditHourlyRateModal
          member={rateMember}
          onClose={() => setRateMember(null)}
          onSuccess={() => {
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật lương theo giờ.' : 'Hourly rate updated successfully.' })
          }}
        />
      )}

      {locMember && (
        <EditLocationsModal
          member={locMember}
          onClose={() => setLocMember(null)}
          onSuccess={() => {
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật bộ lọc cơ sở.' : 'Locations filter updated successfully.' })
          }}
        />
      )}

      {emailMember && (
        <EditEmailModal
          member={emailMember}
          onClose={() => setEmailMember(null)}
          onSuccess={() => {
            setNotification({ type: 'success', message: isVi ? 'Đã cập nhật thông tin liên hệ.' : 'Contact details updated successfully.' })
          }}
        />
      )}

      {deleteMember && (
        <DeleteStaffModal
          member={deleteMember}
          onClose={() => setDeleteMember(null)}
          onSuccess={() => {
            setNotification({ type: 'success', message: isVi ? 'Đã xóa tài khoản nhân viên.' : 'Staff account removed successfully.' })
          }}
        />
      )}
    </div>
  )
}
