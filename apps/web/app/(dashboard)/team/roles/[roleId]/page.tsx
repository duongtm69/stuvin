'use client'

/**
 * apps/web/app/(dashboard)/team/roles/[roleId]/page.tsx
 *
 * Edit Role permissions — STUVIN parity
 * Shows permission groups with toggle checkboxes and real database persistence.
 */

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useParams, useRouter } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import {
  ArrowLeft,
  SpinnerGap,
  WarningCircle,
  ShieldCheck,
  CaretRight,
  CaretDown,
  FloppyDisk,
  Check,
  Trash,
  CheckSquare,
  Square,
} from '@phosphor-icons/react'
import { PERMISSION_GROUPS, resolveRoleKey, getRoleSlug } from '@/lib/config/roles'

// ── Types ─────────────────────────────────────────────────────────────────

interface PermGroupSummary {
  key: string
  label: string
  requiresMFA: boolean
  granted: boolean
  permissionCount: number
}

interface RoleDetail {
  key: string
  slug?: string
  label: string
  description: string
  color: string
  isDefault: boolean
  requiresMFA: boolean
  staffCount: number
  totalPermissions: number
  permissionGroups: PermGroupSummary[]
  isCustom?: boolean
}

const ROLE_COLOR_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  purple: {
    bg: 'bg-purple-500/10 dark:bg-purple-500/20',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-200 dark:border-purple-500/30',
  },
  blue: {
    bg: 'bg-blue-500/10 dark:bg-blue-500/20',
    text: 'text-blue-700 dark:text-blue-300',
    border: 'border-blue-200 dark:border-blue-500/30',
  },
  green: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/20',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-200 dark:border-emerald-500/30',
  },
  amber: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/20',
    text: 'text-amber-800 dark:text-amber-300',
    border: 'border-amber-200 dark:border-amber-500/30',
  },
  slate: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/20',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-200 dark:border-slate-500/30',
  },
}

// ── Main Page ─────────────────────────────────────────────────────────────

export default function EditRolePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const params = useParams()
  const router = useRouter()
  const queryClient = useQueryClient()

  const rawRoleId = (params.roleId as string) || ''
  const resolvedKey = (resolveRoleKey(rawRoleId) as string).toUpperCase()

  // Load role data from staff-roles API
  const { data: rolesData, isLoading, isError } = useQuery<{ success: boolean; roles: RoleDetail[] }>({
    queryKey: ['staff-roles'],
    queryFn: async () => {
      const res = await fetch('/api/staff-roles')
      if (!res.ok) throw new Error('Failed to load roles')
      return res.json()
    },
    staleTime: 30 * 1000,
  })

  const roleData = rolesData?.roles.find(
    (r) =>
      r.key.toUpperCase() === resolvedKey ||
      r.key.toUpperCase() === rawRoleId.toUpperCase() ||
      r.key.toLowerCase() === rawRoleId.toLowerCase() ||
      r.slug?.toLowerCase() === rawRoleId.toLowerCase() ||
      getRoleSlug(r.key).toLowerCase() === rawRoleId.toLowerCase(),
  )

  // Local state
  const [roleName, setRoleName] = useState('')
  const [roleDesc, setRoleDesc] = useState('')
  const [grantedGroups, setGrantedGroups] = useState<Set<string>>(new Set())
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [isDirty, setIsDirty] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)

  useEffect(() => {
    if (roleData) {
      setRoleName(roleData.label)
      setRoleDesc(roleData.description)
      const initial = new Set(
        roleData.permissionGroups.filter((g) => g.granted).map((g) => g.key),
      )
      setGrantedGroups(initial)
      setIsDirty(false)
    }
  }, [roleData])

  function toggleGroup(key: string) {
    setGrantedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    setIsDirty(true)
    setSaveSuccess(false)
  }

  function selectAll() {
    setGrantedGroups(new Set(PERMISSION_GROUPS.map((g) => g.key)))
    setIsDirty(true)
    setSaveSuccess(false)
  }

  function deselectAll() {
    setGrantedGroups(new Set())
    setIsDirty(true)
    setSaveSuccess(false)
  }

  function toggleExpand(key: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // Real Save Mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!roleData) return
      setErrorMessage(null)

      const payload: Record<string, any> = {
        roleKey: roleData.key,
        grantedGroups: Array.from(grantedGroups),
      }

      if (!roleData.isDefault) {
        payload.name = roleName.trim() || roleData.label
        payload.description = roleDesc.trim()
      }

      const res = await fetch('/api/staff-roles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Failed to save changes')
      }
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-roles'] })
      setIsDirty(false)
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 4000)
    },
    onError: (err) => {
      setErrorMessage(err instanceof Error ? err.message : 'Error saving permissions')
    },
  })

  // Real Delete Mutation
  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!roleData) return
      const res = await fetch(`/api/staff-roles?roleKey=${encodeURIComponent(roleData.key)}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Failed to delete role')
      }
      return json
    },
    onSuccess: () => {
      setShowDeleteModal(false)
      queryClient.invalidateQueries({ queryKey: ['staff-roles'] })
      router.push('/team/roles')
    },
    onError: (err) => {
      setErrorMessage(err instanceof Error ? err.message : 'Error deleting role')
      setShowDeleteModal(false)
    },
  })

  if (isLoading) {
    return (
      <div className="max-w-2xl mx-auto pt-20 text-center">
        <SpinnerGap size={32} className="animate-spin text-[var(--text-muted)] mx-auto mb-3" />
        <p className="text-xs text-[var(--text-secondary)] font-medium">
          {isVi ? 'Đang tải chi tiết vai trò...' : 'Loading role details...'}
        </p>
      </div>
    )
  }

  if (isError || !roleData) {
    return (
      <div className="max-w-2xl mx-auto pt-20 text-center">
        <WarningCircle size={32} className="text-[var(--state-danger-text)] mx-auto mb-3" />
        <p className="text-[var(--text-primary)] font-semibold text-sm">
          {isVi ? `Không tìm thấy vai trò: ${rawRoleId}` : `Role not found: ${rawRoleId}`}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          {isVi ? 'Vai trò này không tồn tại hoặc đã bị xóa.' : 'This role does not exist or was deleted.'}
        </p>
        <Link
          href="/team/roles"
          className="text-[var(--brand-primary)] hover:underline text-xs mt-4 inline-flex items-center gap-1 font-semibold"
        >
          <ArrowLeft size={14} /> {isVi ? 'Quay lại danh sách vai trò' : 'Back to roles'}
        </Link>
      </div>
    )
  }

  const isOwner = roleData.key === 'OWNER'
  const isDefault = roleData.isDefault
  const colors = ROLE_COLOR_STYLES[roleData.color] ?? ROLE_COLOR_STYLES.slate!
  const grantedCount = isOwner ? PERMISSION_GROUPS.length : grantedGroups.size

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/team/roles"
            className="p-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shadow-xs"
          >
            <ArrowLeft size={16} />
          </Link>
          <div>
            <h1 className="text-xl font-bold font-manrope text-[var(--text-primary)] flex items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-bold border ${colors.bg} ${colors.text} ${colors.border}`}>
                <ShieldCheck size={14} weight="fill" />
                {roleData.label}
              </span>
              {isDefault ? (
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {isVi ? 'Vai trò Studio mặc định' : 'Default Studio Role'}
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {isVi ? 'Vai trò tùy chỉnh' : 'Custom Role'}
                </span>
              )}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{roleData.description}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isDefault && (
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="p-2.5 rounded-xl border border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shadow-xs"
              title={isVi ? 'Xóa vai trò' : 'Delete role'}
            >
              <Trash size={16} />
            </button>
          )}

          {!isOwner && (
            <button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={!isDirty || saveMutation.isPending}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] !text-white text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer"
            >
              {saveMutation.isPending ? (
                <SpinnerGap size={14} className="animate-spin" />
              ) : (
                <FloppyDisk size={14} weight="bold" />
              )}
              {saveMutation.isPending ? (isVi ? 'Đang lưu...' : 'Saving...') : (isVi ? 'Lưu thay đổi' : 'Save changes')}
            </button>
          )}
        </div>
      </div>

      {/* Error notification */}
      {errorMessage && (
        <div className="p-3.5 rounded-xl border border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300 text-xs font-medium flex items-center justify-between">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-xs underline font-semibold ml-2 cursor-pointer"
          >
            {isVi ? 'Đóng' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Owner read-only banner */}
      {isOwner && (
        <div className="px-5 py-4 rounded-2xl border border-purple-500/20 bg-purple-500/10 text-purple-900 dark:text-purple-200 space-y-1">
          <p className="text-xs font-bold font-manrope">
            {isVi ? 'Quyền quản trị cao nhất' : 'Root Administrative Access'}
          </p>
          <p className="text-xs leading-relaxed opacity-90">
            {isVi
              ? 'Vai trò Chủ sở hữu / Quản trị viên có toàn quyền truy cập không giới hạn trên toàn studio. Vai trò mặc định này không thể bị giới hạn.'
              : 'The Admin role possesses unrestricted root access to all permissions across the studio. This default role cannot be restricted.'}
          </p>
        </div>
      )}

      {/* Custom role metadata editing */}
      {!isDefault && (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
          <h2 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider font-manrope">
            {isVi ? 'Thông tin vai trò' : 'Role Details'}
          </h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isVi ? 'Tên vai trò' : 'Role Name'}
              </label>
              <input
                type="text"
                value={roleName}
                onChange={(e) => {
                  setRoleName(e.target.value)
                  setIsDirty(true)
                  setSaveSuccess(false)
                }}
                className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isVi ? 'Mô tả' : 'Description'}
              </label>
              <input
                type="text"
                value={roleDesc}
                onChange={(e) => {
                  setRoleDesc(e.target.value)
                  setIsDirty(true)
                  setSaveSuccess(false)
                }}
                placeholder={isVi ? 'Mô tả ngắn về trách nhiệm của vai trò này' : "Brief description of this role's responsibilities"}
                className="w-full px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] transition-colors"
              />
            </div>
          </div>
        </div>
      )}

      {/* Permissions List */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden shadow-[var(--shadow-card)]">
        <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider font-manrope">
              {isVi ? 'Quyền truy cập cấu hình được' : 'Configurable Permissions'}
            </h2>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${colors.bg} ${colors.text} ${colors.border} border`}>
              {grantedCount}/{PERMISSION_GROUPS.length} {isVi ? 'đang bật' : 'active'}
            </span>
          </div>

          {!isOwner && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--brand-primary)] transition-colors cursor-pointer"
              >
                <CheckSquare size={13} />
                {isVi ? 'Chọn tất cả' : 'Select all'}
              </button>
              <span className="text-[var(--text-muted)] text-xs">•</span>
              <button
                type="button"
                onClick={deselectAll}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-red-500 transition-colors cursor-pointer"
              >
                <Square size={13} />
                {isVi ? 'Bỏ chọn' : 'Clear'}
              </button>
            </div>
          )}
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {PERMISSION_GROUPS.map((group) => {
            const isGranted = isOwner ? true : grantedGroups.has(group.key)
            const isExpanded = expandedGroups.has(group.key)

            return (
              <div key={group.key} className="transition-colors hover:bg-[var(--bg-surface-muted)]/50">
                <div className="flex items-center gap-3 px-5 py-3.5">
                  {/* Checkbox */}
                  <input
                    type="checkbox"
                    checked={isGranted}
                    onChange={() => !isOwner && toggleGroup(group.key)}
                    disabled={isOwner}
                    className="w-4 h-4 rounded border-[var(--border-strong)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer accent-[var(--brand-primary)] disabled:cursor-default"
                  />

                  {/* Label */}
                  <div
                    className="flex-1 flex items-center gap-2 cursor-pointer select-none"
                    onClick={() => !isOwner && toggleGroup(group.key)}
                  >
                    <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">{group.label}</span>
                    {group.requiresMFA && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                        MFA
                      </span>
                    )}
                  </div>

                  {/* Status badge */}
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      isGranted ? `${colors.bg} ${colors.text}` : 'text-[var(--text-muted)] bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {isOwner ? (isVi ? 'Toàn quyền' : 'Full') : isGranted ? (isVi ? 'Đang bật' : 'Active') : (isVi ? 'Tắt' : 'Disabled')}
                  </span>

                  {/* Expand toggle */}
                  <button
                    type="button"
                    onClick={() => toggleExpand(group.key)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer p-1"
                  >
                    {isExpanded ? <CaretDown size={14} /> : <CaretRight size={14} />}
                  </button>
                </div>

                {/* Expanded detail */}
                {isExpanded && (
                  <div className="px-12 pb-3.5 pt-1">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {isGranted
                        ? (isVi ? `Vai trò này hiện có toàn quyền thao tác trên phân hệ ${group.label}.` : `This role currently has full functional access to the ${group.label} module.`)
                        : (isVi ? `Vai trò này hiện bị hạn chế truy cập vào phân hệ ${group.label}.` : `This role is currently restricted from accessing the ${group.label} module.`)}
                      {group.requiresMFA && (isVi ? ' Yêu cầu xác thực hai lớp (MFA) cho khu vực này.' : ' Multi-Factor Authentication (MFA) is enforced for this area.')}
                    </p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex items-center justify-between pt-2 pb-8">
        <Link
          href="/team/roles"
          className="px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-muted)] transition-colors"
        >
          {isVi ? 'Hủy' : 'Cancel'}
        </Link>

        {!isOwner && (
          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={!isDirty || saveMutation.isPending}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] !text-white text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-xs"
          >
            {saveMutation.isPending ? <SpinnerGap size={14} className="animate-spin" /> : null}
            {saveMutation.isPending ? (isVi ? 'Đang lưu...' : 'Saving...') : (isVi ? 'Lưu quyền truy cập' : 'Save Permissions')}
          </button>
        )}
      </div>

      {/* Success toast */}
      {saveSuccess && !isDirty && (
        <div className="fixed bottom-6 right-6 z-50 px-4.5 py-3 rounded-2xl bg-emerald-600 text-white text-xs font-bold shadow-xl flex items-center gap-2 animate-in slide-in-from-bottom-2">
          <Check size={16} weight="bold" />
          <span>{isVi ? 'Đã lưu quyền hạn vai trò thành công!' : 'Role permissions saved successfully!'}</span>
        </div>
      )}

      {/* Delete Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20">
                <Trash size={22} weight="bold" />
              </div>
              <div>
                <h3 className="text-base font-bold font-manrope text-[var(--text-primary)]">
                  {isVi ? 'Xóa vai trò tùy chỉnh' : 'Delete custom role'}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isVi ? 'Hành động này không thể hoàn tác' : 'This action cannot be undone'}
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--text-secondary)]">
              {isVi ? (
                <>Bạn có chắc muốn xóa <strong className="text-[var(--text-primary)]">&ldquo;{roleData.label}&rdquo;</strong>?</>
              ) : (
                <>Are you sure you want to delete <strong className="text-[var(--text-primary)]">&ldquo;{roleData.label}&rdquo;</strong>?</>
              )}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleteMutation.isPending}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 !text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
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
