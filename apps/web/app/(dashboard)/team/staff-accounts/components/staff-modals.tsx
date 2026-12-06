'use client'

/**
 * apps/web/app/(dashboard)/team/staff-accounts/components/staff-modals.tsx
 *
 * Dedicated modals for Staff Accounts management (STUVIN Parity):
 * - EditStaffRolesModal
 * - EditHourlyRateModal
 * - EditLocationsModal
 * - EditEmailModal
 * - DeleteStaffModal
 */

import React, { useState } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  X,
  SpinnerGap,
  ShieldCheck,
  Clock,
  MapPin,
  EnvelopeSimple,
  Trash,
} from '@phosphor-icons/react'
import { DEFAULT_STAFF_ROLES, ROLE_DISPLAY, type StaffRoleKey } from '@/lib/config/roles'

export interface StaffAccountItem {
  id: string
  userId: string
  name: string
  email: string
  avatarUrl: string | null
  role: string
  roles?: string[]
  customRoleId?: string | null
  customRoleName?: string | null
  roleDisplay?: string
  hourlyRate?: number | null
  prefilteredLocations?: string[] | null
  lastLogin?: string | null
  joinedAt?: string
  twoFactorEnabled?: boolean
}

// ── 1. Edit Staff Roles Modal ──────────────────────────────────────────────

export function EditStaffRolesModal({
  member,
  onClose,
  onSuccess,
}: {
  member: StaffAccountItem
  onClose: () => void
  onSuccess?: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [selectedRole, setSelectedRole] = useState(member.role)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const roleLabels: Record<StaffRoleKey, { label: string; description: string }> = {
    ADMIN: {
      label: isVi ? 'Quản trị viên' : 'Admin',
      description: isVi
        ? 'Toàn quyền quản trị Studio (tương đương Chủ sở hữu, toàn quyền cài đặt)'
        : 'Full Studio administrative access (Owner-equivalent, full settings access)',
    },
    OPERATOR: {
      label: isVi ? 'Vận hành' : 'Operator',
      description: isVi
        ? 'Quản lý vận hành toàn diện (trừ cài đặt hệ thống và tài khoản nhân viên)'
        : 'Comprehensive operations management (excludes Studio settings & staff accounts)',
    },
    FRONT_DESK: {
      label: isVi ? 'Lễ tân' : 'Front Desk',
      description: isVi
        ? 'Lễ tân / Tiếp đón (check-in, đặt chỗ, POS, tiếp đón khách hàng)'
        : 'Front desk & reception (check-in, bookings, POS, customer care)',
    },
    INSTRUCTOR: {
      label: isVi ? 'Huấn luyện viên' : 'Instructor',
      description: isVi
        ? 'Huấn luyện viên (lịch dạy, điểm danh và học viên của mình)'
        : 'Instructor (teaching schedule, attendance, and assigned students)',
    },
  }

  const updateMutation = useMutation({
    mutationFn: async (role: string) => {
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể cập nhật vai trò' : 'Failed to update roles'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['staff-detail', member.id] })
      onSuccess?.()
      onClose()
    },
    onError: (err: any) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi lưu vai trò' : 'Error saving roles'))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Chỉnh sửa vai trò nhân viên' : 'Edit staff roles'}</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate max-w-[280px]">
              {member.name} · {member.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
          {DEFAULT_STAFF_ROLES.map((roleKey: StaffRoleKey) => {
            const display = roleLabels[roleKey] ?? ROLE_DISPLAY[roleKey]
            const isSelected = selectedRole === roleKey
            return (
              <button
                key={roleKey}
                type="button"
                onClick={() => setSelectedRole(roleKey)}
                className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl border transition-all text-left cursor-pointer ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)] border-2 shadow-xs'
                    : 'border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                <div>
                  <p className="text-xs font-bold font-manrope">
                    {display.label}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{display.description}</p>
                </div>
                {isSelected && <ShieldCheck size={18} weight="fill" className="text-[var(--brand-text)] shrink-0" />}
              </button>
            )
          })}
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate(selectedRole)}
            disabled={updateMutation.isPending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            {updateMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
            {isVi ? 'Lưu vai trò' : 'Save Role'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 2. Edit Hourly Rate Modal ──────────────────────────────────────────────

export function EditHourlyRateModal({
  member,
  onClose,
  onSuccess,
}: {
  member: StaffAccountItem
  onClose: () => void
  onSuccess?: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [rate, setRate] = useState<string>(member.hourlyRate ? String(member.hourlyRate) : '')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const updateMutation = useMutation({
    mutationFn: async () => {
      const num = rate.trim() ? Number(rate) : null
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hourlyRate: num }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể cập nhật lương theo giờ' : 'Failed to update hourly rate'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['staff-detail', member.id] })
      onSuccess?.()
      onClose()
    },
    onError: (err: any) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi lưu mức lương' : 'Error saving rate'))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
              <Clock size={18} weight="bold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Chỉnh sửa lương theo giờ' : 'Edit hourly rate'}</h3>
              <p className="text-xs text-[var(--text-secondary)]">{member.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--text-secondary)]">
            {isVi ? 'Lương theo giờ (VND hoặc tiền tệ mặc định)' : 'Hourly rate (VND or default currency)'}
          </label>
          <input
            type="number"
            min="0"
            step="1000"
            placeholder={isVi ? 'VD: 150000' : 'e.g. 150000'}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)]"
          />
          <p className="text-[11px] text-[var(--text-muted)]">
            {isVi ? 'Để trống hoặc nhập 0 để xóa mức lương.' : 'Leave blank or 0 to clear rate.'}
          </p>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            {updateMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
            {isVi ? 'Lưu mức lương' : 'Save Rate'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 3. Edit Prefiltered Locations Modal ─────────────────────────────────────

export function EditLocationsModal({
  member,
  onClose,
  onSuccess,
}: {
  member: StaffAccountItem
  onClose: () => void
  onSuccess?: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [selectedLocations, setSelectedLocations] = useState<string[]>(
    member.prefilteredLocations || [],
  )
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Load locations from studio
  const { data: locData } = useQuery<{ locations: Array<{ id: string; name: string }> }>({
    queryKey: ['locations'],
    queryFn: async () => {
      const res = await fetch('/api/locations')
      if (!res.ok) return { locations: [] }
      return res.json()
    },
  })

  const locations = locData?.locations || []

  const updateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefilteredLocations: selectedLocations.length > 0 ? selectedLocations : null,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể cập nhật cơ sở' : 'Failed to update locations'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['staff-detail', member.id] })
      onSuccess?.()
      onClose()
    },
    onError: (err: any) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi lưu danh sách cơ sở' : 'Error saving locations'))
    },
  })

  function toggleLocation(name: string) {
    setSelectedLocations((prev) =>
      prev.includes(name) ? prev.filter((l) => l !== name) : [...prev, name],
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
              <MapPin size={18} weight="bold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isVi ? 'Chỉnh sửa cơ sở lọc sẵn' : 'Edit prefiltered locations'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">{member.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <p className="text-xs text-[var(--text-secondary)]">
          {isVi
            ? 'Chọn các chi nhánh hoặc cơ sở mà nhân viên này được giới hạn hoặc lọc sẵn:'
            : 'Select which branches or locations this staff member is restricted to or prefiltered by:'}
        </p>

        <div className="space-y-2 max-h-[260px] overflow-y-auto">
          {locations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4 text-center">
              {isVi ? 'Chưa có cơ sở nào được cấu hình trong studio này.' : 'No locations configured in this studio.'}
            </p>
          ) : (
            locations.map((loc) => {
              const isChecked = selectedLocations.includes(loc.name)
              return (
                <label
                  key={loc.id}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                    isChecked
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)]'
                      : 'border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleLocation(loc.name)}
                    className="w-4 h-4 rounded bg-[var(--bg-surface)] text-[#6366F1] focus:ring-[#6366F1]"
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">{loc.name}</span>
                </label>
              )
            })
          )}
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            {updateMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
            {isVi ? 'Lưu cơ sở' : 'Save Locations'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 4. Edit Email & Name Modal ─────────────────────────────────────────────

export function EditEmailModal({
  member,
  onClose,
  onSuccess,
}: {
  member: StaffAccountItem
  onClose: () => void
  onSuccess?: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [name, setName] = useState(member.name || '')
  const [email, setEmail] = useState(member.email || '')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!email.trim() || !email.includes('@')) {
        throw new Error(isVi ? 'Vui lòng nhập địa chỉ email hợp lệ' : 'Please enter a valid email address')
      }
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase() }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể cập nhật email' : 'Failed to update email'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['staff-detail', member.id] })
      onSuccess?.()
      onClose()
    },
    onError: (err: any) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi cập nhật email' : 'Error updating email'))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] flex items-center justify-center">
              <EnvelopeSimple size={18} weight="bold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Chỉnh sửa liên hệ nhân viên' : 'Edit staff contact'}</h3>
              <p className="text-xs text-[var(--text-secondary)]">{member.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">{isVi ? 'Họ và tên' : 'Full Name'}</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">{isVi ? 'Email' : 'E-mail'}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)]"
            />
          </div>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            {updateMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
            {isVi ? 'Lưu thay đổi' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 5. Delete Staff Confirmation Modal ─────────────────────────────────────

export function DeleteStaffModal({
  member,
  onClose,
  onSuccess,
}: {
  member: StaffAccountItem
  onClose: () => void
  onSuccess?: () => void
}) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/staff-accounts/${member.id}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || json.error || (isVi ? 'Không thể xóa nhân viên' : 'Failed to remove staff member'))
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      onSuccess?.()
      onClose()
    },
    onError: (err: any) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi xóa nhân viên' : 'Error deleting staff'))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] flex items-center justify-center shrink-0">
            <Trash size={20} weight="bold" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Xóa tài khoản nhân viên' : 'Delete staff account'}</h3>
            <p className="text-xs text-[var(--text-secondary)]">{isVi ? 'Thu hồi quyền truy cập nhân viên studio' : 'Revoke studio staff access'}</p>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {isVi ? (
            <>Bạn có chắc muốn xóa <b className="text-[var(--text-primary)]">{member.name}</b> ({member.email}) khỏi danh sách nhân viên? Họ sẽ mất toàn bộ quyền quản trị studio này ngay lập tức.</>
          ) : (
            <>Are you sure you want to remove <b className="text-[var(--text-primary)]">{member.name}</b> ({member.email}) from staff? They will lose all administrative privileges to this studio immediately.</>
          )}
        </p>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            {deleteMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
            {isVi ? 'Xác nhận xóa' : 'Confirm Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
