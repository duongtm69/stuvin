'use client'

/**
 * apps/web/app/(dashboard)/team/roles/page.tsx
 *
 * Staff Account Roles — 100% STUVIN Parity Specification.
 * Real DB persistence, zero mock data.
 */

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import {
  ArrowLeft,
  Plus,
  MagnifyingGlass,
  DotsThreeVertical,
  SpinnerGap,
  WarningCircle,
  ShieldCheck,
  Users,
  PencilSimple,
  UserPlus,
  Trash,
} from '@phosphor-icons/react'

interface RoleData {
  key: string
  slug?: string
  label: string
  description: string
  color: string
  isDefault: boolean
  requiresMFA: boolean
  staffCount: number
  totalPermissions: number
  isCustom?: boolean
}

interface StaffRolesData {
  success: boolean
  roles: RoleData[]
}

export default function StaffRolesPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [roleToDelete, setRoleToDelete] = useState<RoleData | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const { data, isLoading, isError, refetch } = useQuery<StaffRolesData>({
    queryKey: ['staff-roles'],
    queryFn: async () => {
      const res = await fetch('/api/staff-roles')
      if (!res.ok) throw new Error('Failed to load roles')
      return res.json()
    },
    staleTime: 60 * 1000,
  })

  const deleteMutation = useMutation({
    mutationFn: async (roleKey: string) => {
      const res = await fetch(`/api/staff-roles?roleKey=${encodeURIComponent(roleKey)}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to delete role')
      return json
    },
    onSuccess: () => {
      setRoleToDelete(null)
      setActionError(null)
      queryClient.invalidateQueries({ queryKey: ['staff-roles'] })
    },
    onError: (err: any) => {
      setActionError(err.message || 'Error deleting role')
    },
  })

  const roles = data?.roles ?? []
  const filteredRoles = roles.filter(
    (r) =>
      r.label.toLowerCase().includes(search.toLowerCase()) ||
      r.description.toLowerCase().includes(search.toLowerCase()),
  )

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
            {isVi ? 'Vai trò tài khoản nhân sự' : 'Staff account roles'}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/team/staff-accounts"
            className="px-4 py-2 rounded-lg bg-[var(--brand-surface)] hover:bg-[var(--brand-primary)]/20 text-[var(--brand-text)] text-sm font-semibold transition-colors"
          >
            {isVi ? 'Quản lý nhân sự' : 'Manage staff'}
          </Link>
          <Link
            href="/team/roles/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#554FE6] hover:bg-[#4640D1] text-white text-sm font-semibold transition-colors shadow-xs"
          >
            <Plus size={16} weight="bold" />
            {isVi ? 'Tạo vai trò mới' : 'Create new role'}
          </Link>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] text-xs font-semibold flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="underline ml-2 cursor-pointer"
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
              placeholder={isVi ? 'Tìm kiếm vai trò...' : 'Search table...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3.5 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-full text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
            />
          </div>
        </div>

        {/* Roles Table */}
        <div className="overflow-x-auto min-h-[250px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-xs font-medium">
                <th className="px-5 py-3 font-medium">{isVi ? 'Tên vai trò' : 'Role name'}</th>
                <th className="px-5 py-3 font-medium">{isVi ? 'Loại vai trò' : 'Starter role'}</th>
                <th className="px-5 py-3 font-medium text-center">
                  <Users size={16} className="inline-block text-[var(--text-muted)]" />
                </th>
                <th className="w-12 px-3 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-16 text-center">
                    <SpinnerGap size={26} className="animate-spin text-[var(--text-muted)] mx-auto" />
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={4} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-2 text-[var(--state-danger-text)]">
                      <WarningCircle size={24} />
                      <p className="text-xs font-semibold">
                        {isVi ? 'Không thể tải danh sách vai trò' : 'Cannot load roles'}
                      </p>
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
              ) : filteredRoles.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-16 text-center text-[var(--text-muted)]">
                    <p className="text-xs">
                      {search
                        ? (isVi ? 'Không tìm thấy vai trò phù hợp' : 'No roles matching search')
                        : (isVi ? 'Chưa cấu hình vai trò nào' : 'No roles configured')}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRoles.map((role) => {
                  return (
                    <tr
                      key={role.key}
                      className="hover:bg-[var(--bg-surface-hover)] transition-colors text-[var(--text-primary)]"
                    >
                      {/* Role Name */}
                      <td className="px-5 py-3.5 font-medium">
                        <Link
                          href={`/team/roles/${role.slug || role.key.toLowerCase()}`}
                          className="hover:text-[var(--brand-text)] transition-colors"
                        >
                          {role.label}
                        </Link>
                      </td>

                      {/* Starter role (Default role badge + MFA badge) */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {role.isDefault ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--state-info-bg)] text-[var(--state-info-text)]">
                              <ShieldCheck size={13} weight="fill" />
                              {isVi ? 'Vai trò mặc định' : 'Default role'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                              {isVi ? 'Vai trò tùy chỉnh' : 'Custom role'}
                            </span>
                          )}

                          {role.requiresMFA && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]">
                              MFA
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Staff Count Pill */}
                      <td className="px-5 py-3.5 text-center">
                        <Link
                          href={`/team/staff-accounts?role=${role.key}`}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-semibold hover:bg-[var(--brand-primary)]/20 transition-colors"
                        >
                          <Users size={12} weight="bold" />
                          <span>{role.staffCount}</span>
                        </Link>
                      </td>

                      {/* Actions ⋮ */}
                      <td className="px-3 py-3.5 text-right relative">
                        <div className="relative inline-block">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId(openMenuId === role.key ? null : role.key)
                            }
                            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          >
                            <DotsThreeVertical size={18} weight="bold" />
                          </button>

                          {openMenuId === role.key && (
                            <>
                              <div
                                className="fixed inset-0 z-30"
                                onClick={() => setOpenMenuId(null)}
                              />
                              <div className="absolute right-0 top-8 z-40 w-48 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg py-1.5 text-left text-xs font-normal">
                                <Link
                                  href={`/team/roles/${role.slug || role.key.toLowerCase()}`}
                                  onClick={() => setOpenMenuId(null)}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
                                >
                                  <PencilSimple size={15} />
                                  {isVi ? 'Chỉnh sửa vai trò' : 'Edit role'}
                                </Link>
                                <Link
                                  href={`/team/staff-accounts/new?role=${role.key}`}
                                  onClick={() => setOpenMenuId(null)}
                                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
                                >
                                  <UserPlus size={15} />
                                  {isVi ? 'Gán cho nhân sự' : 'Assign staff'}
                                </Link>
                                {!role.isDefault && (
                                  <>
                                    <div className="border-t border-[var(--border-subtle)] my-1" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRoleToDelete(role)
                                        setOpenMenuId(null)
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] transition-colors cursor-pointer font-medium"
                                    >
                                      <Trash size={15} />
                                      {isVi ? 'Xóa vai trò' : 'Delete role'}
                                    </button>
                                  </>
                                )}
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

      {/* Delete Custom Role Confirmation Modal */}
      {roleToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
              {isVi ? 'Xóa vai trò tùy chỉnh' : 'Delete custom role'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isVi ? (
                <>Bạn có chắc muốn xóa vai trò <b className="text-[var(--text-primary)]">{roleToDelete.label}</b>? Nhân sự đang giữ vai trò này sẽ được chuyển về vai trò Vận hành mặc định.</>
              ) : (
                <>Are you sure you want to delete role <b className="text-[var(--text-primary)]">{roleToDelete.label}</b>? Staff members with this role will be reassigned to the default Operator role.</>
              )}
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRoleToDelete(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(roleToDelete.key)}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                {deleteMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
                {isVi ? 'Xóa vai trò' : 'Delete Role'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
