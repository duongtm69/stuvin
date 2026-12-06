'use client'

/**
 * apps/web/app/(dashboard)/team/staff-accounts/new/page.tsx
 *
 * Create New Staff — 100% STUVIN Parity Specification.
 * Real DB persistence, zero mock data.
 */

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  ArrowLeft,
  Gear,
  UserPlus,
  SpinnerGap,
  CaretDown,
} from '@phosphor-icons/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DEFAULT_STAFF_ROLES, ROLE_DISPLAY, type StaffRoleKey } from '@/lib/config/roles'

export default function CreateNewStaffPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isVi = locale !== 'en'

  const getRoleLabel = (roleKey: StaffRoleKey) => {
    if (!isVi) return ROLE_DISPLAY[roleKey].label
    const viLabels: Record<StaffRoleKey, string> = {
      ADMIN: 'Quản trị viên',
      OPERATOR: 'Vận hành',
      FRONT_DESK: 'Lễ tân',
      INSTRUCTOR: 'Huấn luyện viên',
    }
    return viLabels[roleKey] ?? ROLE_DISPLAY[roleKey].label
  }

  // Form states
  const [selectedRole, setSelectedRole] = useState<StaffRoleKey>('FRONT_DESK')
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [hourlyRate, setHourlyRate] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Creation mutation
  const createMutation = useMutation({
    mutationFn: async () => {
      setErrorMsg(null)
      if (!email.trim() || !email.includes('@')) {
        throw new Error(isVi ? 'Vui lòng nhập địa chỉ email hợp lệ.' : 'Please enter a valid email address.')
      }

      const payload = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        name: `${firstName.trim()} ${lastName.trim()}`.trim() || undefined,
        email: email.trim().toLowerCase(),
        role: selectedRole,
        hourlyRate: hourlyRate ? Number(hourlyRate) : null,
      }

      const res = await fetch('/api/staff-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.message || json.error || (isVi ? 'Không thể tạo tài khoản nhân viên' : 'Failed to create staff account'))
      }
      return json
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      router.push('/team/staff-accounts')
    },
    onError: (err: Error) => {
      setErrorMsg(err.message || (isVi ? 'Lỗi khi tạo nhân viên' : 'Error creating staff'))
    },
  })

  const roleDisplayText = getRoleLabel(selectedRole)

  return (
    <div className="w-full space-y-6 pb-16">
      {/* Top Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/team/staff-accounts"
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
        >
          <ArrowLeft size={22} weight="bold" />
        </Link>
        <h1 className="text-2xl font-bold font-manrope text-[var(--text-primary)] tracking-tight">
          {isVi ? 'Tạo nhân viên mới' : 'Create new staff'}
        </h1>
      </div>

      {errorMsg && (
        <div className="max-w-4xl p-3.5 rounded-xl bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] text-[var(--state-danger-text)] text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-5xl items-start">
        {/* Left Card: Form */}
        <div className="lg:col-span-6 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4.5">
          {/* Role Selector */}
          <div className="space-y-1.5 relative">
            <label className="text-xs font-medium text-[var(--text-secondary)]">{isVi ? 'Vai trò' : 'Role'}</label>
            <div className="flex items-center gap-2">
              <div
                onClick={() => setIsRoleDropdownOpen(!isRoleDropdownOpen)}
                className="flex-1 flex items-center justify-between px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs sm:text-sm text-[var(--text-primary)] cursor-pointer hover:border-[var(--border-strong)] transition-colors"
              >
                <span className="truncate">{roleDisplayText}</span>
                <CaretDown size={14} className="text-[var(--text-muted)] shrink-0 ml-2" />
              </div>
              <Link
                href="/team/roles"
                title={isVi ? 'Quản lý vai trò' : 'Manage roles'}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border border-[var(--border-default)] transition-colors shrink-0"
              >
                <Gear size={16} />
              </Link>
            </div>

            {/* Roles Dropdown */}
            {isRoleDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setIsRoleDropdownOpen(false)}
                />
                <div className="absolute left-0 top-[68px] z-30 w-full max-w-[340px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl shadow-lg p-2 space-y-1 text-xs">
                  {DEFAULT_STAFF_ROLES.map((roleKey) => {
                    const isChecked = selectedRole === roleKey
                    return (
                      <label
                        key={roleKey}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                          isChecked ? 'bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold' : 'hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <span>{getRoleLabel(roleKey)}</span>
                        <input
                          type="radio"
                          name="staffRole"
                          checked={isChecked}
                          onChange={() => {
                            setSelectedRole(roleKey)
                            setIsRoleDropdownOpen(false)
                          }}
                          className="w-4 h-4 rounded bg-[var(--bg-surface)] text-[#554FE6] focus:ring-[#554FE6]"
                        />
                      </label>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          {/* First Name */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">{isVi ? 'Tên' : 'First name'}</label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder=""
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
            />
          </div>

          {/* Last Name */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">{isVi ? 'Họ' : 'Last name'}</label>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder=""
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
            />
          </div>

          {/* E-mail */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">{isVi ? 'Email' : 'E-mail'}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder=""
              className="w-full px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
            />
          </div>

          {/* Hourly Rate */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">{isVi ? 'Lương theo giờ' : 'Hourly rate'}</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                step="5000"
                placeholder={isVi ? 'Nhập mức lương...' : 'Select...'}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                className="flex-1 px-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#554FE6] focus:ring-1 focus:ring-[#554FE6] transition-all"
              />
              <Link
                href="/payroll?tab=hourly-rates"
                title={isVi ? 'Quản lý mức lương theo giờ' : 'Manage hourly rates'}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border border-[var(--border-default)] transition-colors shrink-0"
              >
                <Gear size={16} />
              </Link>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4">
            <Link
              href="/team/staff-accounts"
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {isVi ? 'Hủy' : 'Cancel'}
            </Link>
            <button
              type="button"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#554FE6] hover:bg-[#4640D1] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {createMutation.isPending ? (
                <SpinnerGap size={16} className="animate-spin" />
              ) : (
                <UserPlus size={16} weight="bold" />
              )}
              {isVi ? 'Tạo mới' : 'Create'}
            </button>
          </div>
        </div>

        {/* Right Card: Default roles description */}
        <div className="lg:col-span-6 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-xs space-y-4">
          <h2 className="text-base font-bold font-manrope text-[var(--text-primary)]">
            {isVi ? 'Mô tả vai trò mặc định' : 'Default roles description'}
          </h2>

          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
            <div>
              <h3 className="font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Quản trị viên (Admin)' : 'Admin'}</h3>
              <p className="mt-0.5">
                {isVi
                  ? 'Toàn quyền truy cập bảng điều khiển studio bao gồm quản lý người dùng và thanh toán.'
                  : 'Full access to the host dashboard including user and billing management.'}
              </p>
            </div>

            <div>
              <h3 className="font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Vận hành (Operator)' : 'Operator'}</h3>
              <p className="mt-0.5">
                {isVi
                  ? 'Truy cập tất cả các trang quản lý studio ngoại trừ Cài đặt, Phân tích, Báo cáo, Thanh toán, API và Tài khoản nhân viên.'
                  : 'Has access to all host dashboard pages except Settings, Analytics, Reports, Billing, API and Staff accounts.'}
              </p>
            </div>

            <div>
              <h3 className="font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Lễ tân (Front desk)' : 'Front desk'}</h3>
              <p className="mt-0.5">
                {isVi
                  ? 'Có quyền truy cập POS. Xem được Lớp học, Lịch hẹn, Danh sách khách hàng, Mã giảm giá và Sản phẩm.'
                  : 'Has access to Point of sale. Can see Classes, Appointments, Customer list, Discount codes, and Products.'}
              </p>
            </div>

            <div>
              <h3 className="font-bold text-[var(--text-primary)] font-manrope">{isVi ? 'Huấn luyện viên (Instructor)' : 'Instructor'}</h3>
              <p className="mt-0.5">
                {isVi
                  ? 'Chỉ có thể xem các lớp học và lịch hẹn của riêng mình.'
                  : 'Can only see their own classes and appointments.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
