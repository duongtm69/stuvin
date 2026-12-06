'use client'

/**
 * apps/web/app/(dashboard)/team/page.tsx
 *
 * Team Hub — unified staff and instructor management page.
 * Navigation tabs: Instructors | Staff | Tasks
 * Routes: /team, /team?tab=staff, /team?tab=tasks, /team?action=invite
 */

import React, { useState, useEffect, Suspense } from 'react'
import { useLocale } from 'next-intl'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ChalkboardTeacher,
  Users,
  ArrowRight,
  Clock,
  Coins,
  Receipt,
  ShieldCheck,
  UserPlus,
  X,
  SpinnerGap,
  Check,
  EnvelopeSimple,
} from '@phosphor-icons/react'
import { PageHeader, AvatarInitials } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { DEFAULT_STAFF_ROLES, ROLE_DISPLAY, type StaffRoleKey } from '@/lib/config/roles'
import Link from 'next/link'
// ── Invite Staff Modal ─────────────────────────────────────────────────────

function InviteStaffModal({ onClose }: { onClose: () => void }) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRoleKey>('FRONT_DESK')
  const [copiedLink, setCopiedLink] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const inviteMutation = useMutation({
    mutationFn: async () => {
      if (!email.trim() || !email.includes('@')) {
        throw new Error(isVi ? 'Vui lòng nhập địa chỉ email hợp lệ' : 'Please enter a valid email address')
      }
      const res = await fetch('/api/organization/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), role }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || (isVi ? 'Gửi lời mời thất bại' : 'Failed to send invitation'))
      }
      return data
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['teachers'] })
      if (data.inviteLink) {
        setCopiedLink(data.inviteLink)
      } else {
        onClose()
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : (isVi ? 'Gửi lời mời thất bại' : 'Failed to send invitation'))
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center border border-[var(--border-strong)]">
              <UserPlus size={18} weight="bold" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                {isVi ? 'Mời thành viên mới' : 'Invite a team member'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {isVi ? 'Cấp quyền nhân sự truy cập vào studio của bạn.' : 'Grant staff access to your studio.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {copiedLink ? (
          <div className="space-y-4 py-2">
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
              <Check size={16} weight="bold" />
              <span>
                {isVi ? <>Đã tạo lời mời thành công cho <b>{email}</b>!</> : <>Invitation created successfully for <b>{email}</b>!</>}
              </span>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {isVi ? 'Liên kết lời mời' : 'Invitation Link'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={copiedLink}
                  className="flex-1 px-3 py-2 bg-[var(--bg-surface-muted)] border border-[var(--border-default)] rounded-xl text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(copiedLink)
                    alert(isVi ? 'Đã sao chép liên kết lời mời!' : 'Copied invitation link to clipboard!')
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] !text-white text-xs font-bold hover:bg-[var(--brand-primary-hover)] transition-colors cursor-pointer shrink-0"
                >
                  {isVi ? 'Sao chép' : 'Copy'}
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
            >
              {isVi ? 'Hoàn tất' : 'Done'}
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setErrorMsg('')
              inviteMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-primary)]">
                {isVi ? 'Địa chỉ Email' : 'Email address'} <span className="text-[var(--state-danger-text)]">*</span>
              </label>
              <div className="relative">
                <EnvelopeSimple size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@studio.com"
                  className="w-full pl-9 pr-3.5 py-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-xl text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-surface)] transition-all"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text-primary)]">
                {isVi ? 'Vai trò được gán' : 'Assigned role'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {DEFAULT_STAFF_ROLES.map((roleKey) => {
                  const display = ROLE_DISPLAY[roleKey]
                  const isSelected = role === roleKey
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => setRole(roleKey)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-medium'
                      }`}
                    >
                      <div className="text-xs">{display.label}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5 font-normal truncate">{display.description}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs text-[var(--state-danger-text)] font-medium">{errorMsg}</p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={inviteMutation.isPending}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[var(--brand-primary)] !text-white text-xs font-bold hover:bg-[var(--brand-primary-hover)] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {inviteMutation.isPending && <SpinnerGap size={14} className="animate-spin" />}
                {isVi ? 'Gửi lời mời' : 'Send Invitation'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

// ── Staff tab ────────────────────────────────────────────────────────────

function StaffTab({ onOpenInvite }: { onOpenInvite: () => void }) {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const { data: staffData, isLoading } = useQuery<{
    success: boolean
    staff: Array<{
      id: string
      name: string
      email: string
      role: string
      roleDisplay: { label: string; color: string; requiresMFA: boolean }
      joinedAt: string
    }>
    totalStaff: number
  }>({
    queryKey: ['staff-accounts'],
    queryFn: async () => {
      const res = await fetch('/api/staff-accounts')
      if (!res.ok) return { success: false, staff: [], totalStaff: 0 }
      return res.json()
    },
  })

  const staffActionCards = [
    {
      href: '/payroll/hours',
      Icon: Clock,
      iconColor: 'text-blue-600 dark:text-blue-400',
      iconBg: 'bg-blue-500/10 border-blue-500/20',
      label: isVi ? 'Giờ công nhân sự' : 'Staff Hours',
      desc: isVi ? 'Lịch sử chấm công vào/ra và thời lượng ca làm việc' : 'Clock-in/out records and shift durations',
    },
    {
      href: '/payroll/pay-rates',
      Icon: Coins,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
      iconBg: 'bg-emerald-500/10 border-emerald-500/20',
      label: isVi ? 'Mức thù lao' : 'Pay Rates',
      desc: isVi ? 'Cấu hình thù lao theo buổi dạy và mức cố định' : 'Per-session and flat rate configuration',
    },
    {
      href: '/payroll/hourly-rates',
      Icon: Receipt,
      iconColor: 'text-purple-600 dark:text-purple-400',
      iconBg: 'bg-purple-500/10 border-purple-500/20',
      label: isVi ? 'Lương theo giờ' : 'Hourly Rates',
      desc: isVi ? 'Bảng mức lương theo giờ của nhân viên' : 'Staff hourly compensation matrix',
    },
    {
      href: '/team/roles',
      Icon: ShieldCheck,
      iconColor: 'text-amber-600 dark:text-amber-400',
      iconBg: 'bg-amber-500/10 border-amber-500/20',
      label: isVi ? 'Vai trò & Phân quyền' : 'Access & Roles',
      desc: isVi ? 'Quản lý vai trò RBAC và quyền truy cập hệ thống' : 'RBAC roles and permission management',
    },
  ]

  return (
    <div className="flex flex-col gap-5">
      {/* Quick links with Phosphor Icons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        {staffActionCards.map((item) => {
          const CardIcon = item.Icon
          return (
            <Link
              key={item.href}
              href={item.href}
              className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-4.5 no-underline flex flex-col gap-2.5 shadow-[var(--shadow-card)] hover:border-[var(--brand-primary)] hover:shadow-md transition-all group"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${item.iconBg}`}>
                <CardIcon size={20} weight="duotone" className={item.iconColor} />
              </div>
              <div>
                <div className="font-manrope text-sm font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] transition-colors">
                  {item.label}
                </div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2 leading-relaxed">
                  {item.desc}
                </div>
              </div>
              <div className="text-xs text-[var(--brand-primary)] font-semibold mt-auto flex items-center gap-1">
                {isVi ? 'Mở' : 'Open'} <ArrowRight size={12} weight="bold" className="group-hover:translate-x-0.5 transition-transform" />
              </div>
            </Link>
          )
        })}
      </div>

      {/* Active Staff List */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-5 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <div className="font-manrope text-sm sm:text-base font-bold text-[var(--text-primary)]">
              {isVi ? `Nhân sự Studio (${staffData?.staff?.length || 0})` : `Studio Staff Members (${staffData?.staff?.length || 0})`}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isVi
                ? 'Quản trị viên, lễ tân và đội ngũ quản lý đang hoạt động.'
                : 'Active administrators, front-desk, and management personnel.'}
            </div>
          </div>
          <Link
            href="/team/staff-accounts"
            className="text-xs font-semibold text-[var(--brand-primary)] hover:underline flex items-center gap-1"
          >
            {isVi ? 'Quản lý tài khoản →' : 'Manage Accounts →'}
          </Link>
        </div>

        {isLoading ? (
          <div className="py-6 text-center text-xs text-[var(--text-muted)] animate-pulse">
            {isVi ? 'Đang tải danh sách nhân sự...' : 'Loading staff members...'}
          </div>
        ) : !staffData?.staff?.length ? (
          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
            {isVi ? 'Chưa có tài khoản nhân sự nào được đăng ký.' : 'No staff accounts registered.'}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {staffData.staff.map((m) => (
              <div key={m.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <AvatarInitials name={m.name} size={36} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{m.name}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate">{m.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold border bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30">
                    {m.roleDisplay?.label || m.role}
                  </span>
                  <Link
                    href="/team/staff-accounts"
                    className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap px-2.5 py-1 rounded-lg border border-[var(--border-default)]"
                  >
                    {isVi ? 'Chỉnh sửa' : 'Edit'}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Invite staff quick action */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl p-5 sm:p-6 flex items-center justify-between gap-4 flex-wrap shadow-[var(--shadow-card)]">
        <div>
          <div className="font-manrope text-sm sm:text-base font-bold text-[var(--text-primary)]">
            {isVi ? 'Mời nhân sự mới' : 'Invite a staff member'}
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isVi
              ? 'Gửi lời mời qua email để cấp quyền nhân viên vào studio của bạn.'
              : 'Send an email invitation to grant staff access to your studio.'}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenInvite}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-[var(--text-inverse)] text-xs sm:text-sm font-bold hover:bg-[var(--brand-primary-hover)] transition-colors shadow-xs cursor-pointer"
        >
          <UserPlus size={16} weight="bold" />
          {isVi ? 'Mời nhân sự' : 'Invite Staff'}
        </button>
      </div>
    </div>
  )
}

function TeamPageContent() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()

  const actionParam = searchParams.get('action')
  const [showInviteModal, setShowInviteModal] = useState(actionParam === 'invite')

  useEffect(() => {
    // If user accesses /team?tab=instructors, redirect to dedicated /teachers page
    if (searchParams.get('tab') === 'instructors') {
      router.replace('/teachers')
      return
    }
    // If user accesses /team?tab=tasks, redirect to dedicated /tasks page
    if (searchParams.get('tab') === 'tasks') {
      router.replace('/tasks')
      return
    }
  }, [searchParams, router])

  useEffect(() => {
    if (actionParam === 'invite') {
      setShowInviteModal(true)
    }
  }, [actionParam])

  const handleCloseInvite = () => {
    setShowInviteModal(false)
    const params = new URLSearchParams(searchParams.toString())
    params.delete('action')
    router.replace(`${pathname}?${params.toString()}`)
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={isVi ? 'Đội ngũ & Nhân sự' : 'Staff'}
        subtitle={
          isVi
            ? 'Quản lý nhân viên studio, vai trò quản trị và phân công ca làm việc.'
            : 'Manage studio staff members, administrative roles, and shift assignments.'
        }
      />

      {/* STUVIN-style quick links: Staff Accounts + Roles + Tasks + Instructors */}
      <div className="flex gap-2 flex-wrap items-center">
        <Link href="/team/staff-accounts">
          <Button variant="secondary">
            <Users size={14} className="mr-1.5" />
            {isVi ? 'Tài khoản nhân sự' : 'Staff Accounts'}
          </Button>
        </Link>
        <Link href="/team/roles">
          <Button variant="secondary">
            <ShieldCheck size={14} className="mr-1.5" />
            {isVi ? 'Quản lý vai trò' : 'Manage Roles'}
          </Button>
        </Link>
        <Link href="/tasks">
          <Button variant="secondary">
            <Check size={14} className="mr-1.5" />
            {isVi ? 'Nhiệm vụ nhân sự' : 'Staff Tasks'}
          </Button>
        </Link>
        <Link href="/teachers">
          <Button variant="secondary">
            <ChalkboardTeacher size={14} className="mr-1.5" />
            {isVi ? 'Trang Giáo viên →' : 'Instructors Page →'}
          </Button>
        </Link>
      </div>

      {/* Staff Tab Content */}
      <StaffTab onOpenInvite={() => setShowInviteModal(true)} />

      {/* Invite Staff Modal */}
      {showInviteModal && <InviteStaffModal onClose={handleCloseInvite} />}
    </div>
  )
}

export default function TeamPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  return (
    <Suspense fallback={<div className="p-6 text-center text-xs text-[var(--text-muted)] animate-pulse">{isVi ? 'Đang tải đội ngũ...' : 'Loading team...'}</div>}>
      <TeamPageContent />
    </Suspense>
  )
}
