'use client'

/**
 * apps/web/app/(dashboard)/team/roles/new/page.tsx
 *
 * Create new role form — STUVIN parity
 * Role name, Starter role dropdown, permission groups toggles.
 */

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import {
  ArrowLeft,
  SpinnerGap,
  Check,
} from '@phosphor-icons/react'
import { PERMISSION_GROUPS, ROLE_DISPLAY, DEFAULT_STAFF_ROLES, type StaffRoleKey } from '@/lib/config/roles'

const STARTER_ROLE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Start from scratch' },
  ...DEFAULT_STAFF_ROLES.map((key: StaffRoleKey) => ({
    value: key,
    label: ROLE_DISPLAY[key].label,
  })),
]

// Default permission groups per starter role (ADMIN and RECEPTIONIST restricted from settings)
const STARTER_PERMISSIONS: Record<string, string[]> = {
  OWNER: PERMISSION_GROUPS.map((g) => g.key),
  ADMIN: PERMISSION_GROUPS.filter((g) => !['org.settings', 'org.members'].includes(g.key)).map((g) => g.key),
  TEACHER: ['class', 'appointment', 'customer', 'analytics'],
  RECEPTIONIST: ['home', 'inbox', 'pos', 'class', 'appointment', 'customer'],
  '': [],
}

export default function CreateRolePage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const router = useRouter()
  const queryClient = useQueryClient()

  const [roleName, setRoleName] = useState('')
  const [starterRole, setStarterRole] = useState('')
  const [grantedGroups, setGrantedGroups] = useState<Set<string>>(new Set())
  const [nameError, setNameError] = useState('')

  // Apply starter role defaults
  function handleStarterRoleChange(value: string) {
    setStarterRole(value)
    const defaults = STARTER_PERMISSIONS[value] ?? []
    setGrantedGroups(new Set(defaults))
  }

  function toggleGroup(key: string) {
    setGrantedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!roleName.trim()) {
        throw new Error(isVi ? 'Tên vai trò không được để trống' : 'Role name is required')
      }
      const res = await fetch('/api/staff-roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roleName.trim(),
          starterRole: starterRole || undefined,
          grantedGroups: Array.from(grantedGroups),
          color: 'purple',
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || (isVi ? 'Tạo vai trò thất bại' : 'Failed to create role'))
      }
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-roles'] })
      router.push('/team/roles')
    },
    onError: (err) => {
      setNameError(err instanceof Error ? err.message : (isVi ? 'Tạo vai trò thất bại' : 'Failed to create role'))
    },
  })

  function handleSubmit() {
    if (!roleName.trim()) {
      setNameError(isVi ? 'Tên vai trò không được để trống' : 'Role name is required')
      return
    }
    setNameError('')
    createMutation.mutate()
  }

  const grantedCount = grantedGroups.size

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/team/roles"
          className="p-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shadow-xs"
        >
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="text-xl font-bold font-manrope text-[var(--text-primary)]">
            {isVi ? 'Tạo vai trò mới' : 'Create new role'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isVi
              ? 'Cấu hình quyền hạn và mức độ truy cập tùy chỉnh cho tài khoản nhân sự'
              : 'Configure custom permissions and access levels for staff accounts'}
          </p>
        </div>
      </div>

      {/* Form card */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
        {/* Role name */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--text-primary)]">
            {isVi ? 'Tên vai trò' : 'Role name'} <span className="text-[var(--state-danger-text)]">*</span>
          </label>
          <input
            type="text"
            value={roleName}
            onChange={(e) => {
              setRoleName(e.target.value)
              setNameError('')
            }}
            placeholder={isVi ? 'VD: Giáo viên trưởng, Giám sát sàn tập' : 'e.g. Senior Instructor, Floor Supervisor'}
            className={`w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border rounded-xl text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all ${
              nameError ? 'border-[var(--state-danger-border)]' : 'border-[var(--border-default)]'
            }`}
          />
          {nameError && <p className="text-xs text-[var(--state-danger-text)] font-medium">{nameError}</p>}
        </div>

        {/* Starter role */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--text-primary)]">
            {isVi ? 'Mẫu vai trò khởi tạo' : 'Starter template'}
          </label>
          <select
            value={starterRole}
            onChange={(e) => handleStarterRoleChange(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all cursor-pointer"
          >
            {STARTER_ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === '' ? (isVi ? 'Bắt đầu từ đầu' : 'Start from scratch') : opt.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-[var(--text-muted)]">
            {isVi
              ? 'Chọn một vai trò cơ sở để tự động chọn sẵn nhóm quyền tương ứng.'
              : 'Choose a baseline role to pre-fill permission checkboxes.'}
          </p>
        </div>
      </div>

      {/* Permissions */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden shadow-[var(--shadow-card)]">
        <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider font-manrope">
              {isVi ? 'Nhóm quyền truy cập' : 'Permission Areas'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {isVi
                ? 'Chọn các khu vực mà vai trò tùy chỉnh này được phép truy cập'
                : 'Select which areas this custom role has access to'}
            </p>
          </div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-strong)]">
            {grantedCount} {isVi ? 'đang bật' : 'active'}
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {PERMISSION_GROUPS.map((group) => {
            const isGranted = grantedGroups.has(group.key)
            return (
              <label
                key={group.key}
                className="flex items-center gap-3 px-5 py-3.5 cursor-pointer hover:bg-[var(--bg-surface-muted)]/50 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={isGranted}
                  onChange={() => toggleGroup(group.key)}
                  className="w-4 h-4 rounded border-[var(--border-strong)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] cursor-pointer accent-[var(--brand-primary)]"
                />
                <div className="flex-1 flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">{group.label}</span>
                  {group.requiresMFA && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                      MFA
                    </span>
                  )}
                </div>
                {isGranted && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)]">
                    <Check size={14} weight="bold" />
                    {isVi ? 'Đã cấp' : 'Granted'}
                  </span>
                )}
              </label>
            )
          })}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between pt-2 pb-8">
        <Link
          href="/team/roles"
          className="px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-muted)] transition-colors"
        >
          {isVi ? 'Hủy' : 'Cancel'}
        </Link>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={createMutation.isPending}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] !text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
        >
          {createMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
          {isVi ? 'Tạo vai trò' : 'Create Role'}
        </button>
      </div>
    </div>
  )
}
