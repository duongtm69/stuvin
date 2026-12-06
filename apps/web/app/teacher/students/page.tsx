'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { FirstAidKit, SpinnerGap, WarningCircle } from '@phosphor-icons/react'

interface CustomerProfile {
  id: string
  fullName: string
  phone?: string | null
  phoneNumber?: string | null
  status?: string | null
  notes?: Array<{ content: string }> | null
  student?: { id: string } | null
}

const STATUS_LABELS_VI: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Tạm ngừng',
  LEAD: 'Tiềm năng',
  PROSPECT: 'Chưa mua',
}

const STATUS_LABELS_EN: Record<string, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  LEAD: 'Lead',
  PROSPECT: 'Prospect',
}

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  INACTIVE: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
  LEAD: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PROSPECT: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
}

export default function TeacherStudentsPage() {
  const locale = useLocale()
  const isVi = locale !== 'en'
  const statusLabels = isVi ? STATUS_LABELS_VI : STATUS_LABELS_EN
  const { data, isLoading, isError } = useQuery<{
    items: CustomerProfile[]
    total: number
  }>({
    queryKey: ['teacher-customers'],
    queryFn: async () => {
      const res = await fetch('/api/customers?pageSize=20')
      if (!res.ok) throw new Error(isVi ? 'Không thể tải danh sách khách hàng' : 'Unable to load customer list')
      return res.json()
    },
    staleTime: 1000 * 60,
  })

  const customers = data?.items ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white tracking-tight">{isVi ? 'Khách Hàng & Lưu Ý Sức Khỏe' : 'Students & Health Notes'}</h1>
        <p className="text-sm text-slate-400 mt-1">
          {isVi
            ? 'Hồ sơ thể lực, tiến độ tập luyện và các lưu ý an toàn của khách hàng do bạn giảng dạy.'
            : 'Fitness profiles, training progress, and safety notes for students you teach.'}
        </p>
      </div>

      {/* Loading state */}
      {isLoading && (
        <div className="flex items-center justify-center py-16 text-slate-400 gap-2">
          <SpinnerGap size={20} className="animate-spin" />
          <span className="text-sm">{isVi ? 'Đang tải danh sách khách hàng...' : 'Loading students...'}</span>
        </div>
      )}

      {/* Error state */}
      {isError && (
        <div className="flex items-center gap-2 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm">
          <WarningCircle size={18} className="shrink-0" />
          <span>{isVi ? 'Không thể tải danh sách khách hàng. Vui lòng thử lại.' : 'Unable to load students. Please try again.'}</span>
        </div>
      )}

      {/* Customer cards */}
      {!isLoading && !isError && customers.length === 0 && (
        <div className="text-center py-16 text-slate-500 text-sm">
          {isVi ? 'Chưa có khách hàng nào trong hệ thống.' : 'No students in the system yet.'}
        </div>
      )}

      {!isLoading && customers.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {customers.map((c) => {
            const phone = c.phone ?? c.phoneNumber
            const statusKey = c.status ?? 'ACTIVE'
            const statusLabel = statusLabels[statusKey] ?? statusKey
            const statusColor = STATUS_COLORS[statusKey] ?? STATUS_COLORS.ACTIVE
            const latestNote = c.notes?.[0]?.content

            return (
              <div
                key={c.id}
                className="p-5 rounded-xl border border-slate-800 bg-slate-900/50 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-white text-base">{c.fullName}</h3>
                  <span
                    className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${statusColor}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                <p className="text-xs text-slate-400">
                  {isVi ? 'SĐT:' : 'Phone:'}{' '}
                  <strong className="text-teal-300">{phone ?? '—'}</strong>
                </p>

                {latestNote && (
                  <div className="p-3 rounded-lg bg-slate-800/60 border border-slate-700/50 text-xs text-slate-300 flex items-start gap-2">
                    <FirstAidKit size={16} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>{latestNote}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
