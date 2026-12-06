'use client'

import React, { useState, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Sparkle,
  SpinnerGap,
  Lightning,
  Percent,
  Clock,
  ChartLineUp,
  Play,
  CheckCircle,
  Users,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'

interface UpcomingSessionItem {
  id: string
  classScheduleId: string
  className: string
  instructorName: string
  startsAt: string
  endsAt: string
  hoursUntilStart: number
  capacity: number
  bookedCount: number
  occupancyPercent: number
  availableSlots: number
  dropInPrice: number | null
  feeCurrency: string | null
  status: string
}

interface ScanResult {
  scannedSessionsCount: number
  underCapacitySessionsCount: number
  triggeredCount: number
  totalNotified: number
  evaluations: Array<{
    triggered: boolean
    classSessionId: string
    className?: string
    occupancyPercent?: number
    availableSlots?: number
    reason?: string
    recipientsCount?: number
  }>
}

export function SpotfillerClient() {
  const locale = useLocale()
  const isEn = locale === 'en'
  const queryClient = useQueryClient()

  const [spotfillerThreshold, setSpotfillerThreshold] = useState(40) // Under 40% occupancy
  const [spotfillerHoursBefore, setSpotfillerHoursBefore] = useState(3) // 3 hours before start
  const [spotfillerDiscount, setSpotfillerDiscount] = useState(25) // 25% discount
  const [spotfillerDiscountCode, setSpotfillerDiscountCode] = useState('')
  const [spotfillerSaved, setSpotfillerSaved] = useState(false)
  const [lastScanResult, setLastScanResult] = useState<ScanResult | null>(null)

  // Query Settings
  const { data: spotfillerRes } = useQuery<{
    data: { threshold: number; hoursBefore: number; discountPercent: number; discountCode: string }
  }>({
    queryKey: ['marketing-spotfiller'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/spotfiller')
      if (!res.ok) return null
      return res.json()
    },
  })

  // Query Live Upcoming Sessions
  const { data: sessionsRes, isLoading: loadingSessions } = useQuery<{
    data: UpcomingSessionItem[]
  }>({
    queryKey: ['spotfiller-sessions'],
    queryFn: async () => {
      const res = await fetch('/api/marketing/spotfiller/sessions')
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })
  const upcomingSessions = sessionsRes?.data || []

  useEffect(() => {
    if (spotfillerRes?.data) {
      if (spotfillerRes.data.threshold) setSpotfillerThreshold(spotfillerRes.data.threshold)
      if (spotfillerRes.data.hoursBefore) setSpotfillerHoursBefore(spotfillerRes.data.hoursBefore)
      if (spotfillerRes.data.discountPercent) setSpotfillerDiscount(spotfillerRes.data.discountPercent)
      setSpotfillerDiscountCode(spotfillerRes.data.discountCode || '')
    }
  }, [spotfillerRes])

  // Save Settings Mutation
  const saveSpotfillerMutation = useMutation({
    mutationFn: async (payload: { threshold: number; hoursBefore: number; discountPercent: number; discountCode: string }) => {
      const res = await fetch('/api/marketing/spotfiller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to save spotfiller')
      return json
    },
    onSuccess: () => {
      setSpotfillerSaved(true)
      void queryClient.invalidateQueries({ queryKey: ['marketing-spotfiller'] })
      setTimeout(() => setSpotfillerSaved(false), 3000)
    },
    onError: (err: Error) => alert(err.message),
  })

  // Trigger Scan Mutation
  const scanMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/marketing/spotfiller/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed to scan sessions')
      return json.data as ScanResult
    },
    onSuccess: (data) => {
      setLastScanResult(data)
      queryClient.invalidateQueries({ queryKey: ['spotfiller-sessions'] })
    },
    onError: (err: Error) => alert(err.message),
  })

  return (
    <div className="space-y-6 font-inter max-w-full pb-16">
      <PageHeader
        title={isEn ? 'Spotfiller' : 'Lấp chỗ trống thông minh (Spotfiller)'}
        subtitle={
          isEn
            ? 'Scan under-occupied sessions and send a verified discount code to eligible waitlisted customers in-app'
            : 'Quét ca học còn chỗ và gửi mã giảm giá đã xác thực qua In-app cho học viên đủ điều kiện trong hàng chờ'
        }
      />

      {/* Top Action & Scan Execution Banner */}
      {lastScanResult && (
        <div className="p-4 sm:p-5 rounded-2xl bg-[var(--brand-surface)] border border-[var(--brand-primary)]/30 text-xs text-[var(--text-primary)] space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm text-[var(--brand-text)]">
            <CheckCircle size={18} weight="fill" />
            <span>{isEn ? 'Spotfiller Scan Execution Report' : 'Báo cáo kết quả quét và lấp chỗ trống'}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
              <span className="text-[var(--text-muted)] block text-[11px]">{isEn ? 'Sessions Scanned' : 'Ca học đã quét'}</span>
              <span className="text-base font-bold text-[var(--text-primary)]">{lastScanResult.scannedSessionsCount}</span>
            </div>
            <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
              <span className="text-[var(--text-muted)] block text-[11px]">{isEn ? 'Under Capacity' : 'Dưới ngưỡng sĩ số'}</span>
              <span className="text-base font-bold text-[var(--state-warning-text)]">{lastScanResult.underCapacitySessionsCount}</span>
            </div>
            <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
              <span className="text-[var(--text-muted)] block text-[11px]">{isEn ? 'Campaigns Triggered' : 'Chiến dịch kích hoạt'}</span>
              <span className="text-base font-bold text-[var(--state-success-text)]">{lastScanResult.triggeredCount}</span>
            </div>
            <div className="p-3 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)]">
              <span className="text-[var(--text-muted)] block text-[11px]">{isEn ? 'In-app Offers Created' : 'Thông báo In-app đã tạo'}</span>
              <span className="text-base font-bold text-[var(--brand-text)]">{lastScanResult.totalNotified}</span>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Rules Config Card */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
                <Sparkle size={18} weight="fill" className="text-amber-500" />
                <span>{isEn ? 'Spotfiller Scan Rules' : 'Cấu hình quét Spotfiller'}</span>
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                {isEn
                  ? 'A manual scan sends in-app offers to eligible waitlisted customers when a class is below its occupancy threshold.'
                  : 'Khi quét thủ công, hệ thống gửi ưu đãi In-app cho học viên đủ điều kiện trong hàng chờ của lớp dưới ngưỡng sĩ số.'}
              </p>
            </div>
          </div>

          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Trigger Occupancy Threshold *' : 'Ngưỡng công suất kích hoạt *'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="10"
                    max="90"
                    value={spotfillerThreshold}
                    onChange={(e) => setSpotfillerThreshold(Number(e.target.value))}
                    className="w-24 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                  />
                  <span className="text-[var(--text-secondary)] font-medium">
                    {isEn ? '% capacity' : '% sức chứa'}
                  </span>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                  {isEn ? 'Time Before Class Starts *' : 'Thời gian trước giờ học *'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="48"
                    value={spotfillerHoursBefore}
                    onChange={(e) => setSpotfillerHoursBefore(Number(e.target.value))}
                    className="w-24 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                  />
                  <span className="text-[var(--text-secondary)] font-medium">
                    {isEn ? 'hours' : 'tiếng'}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                {isEn ? 'Last-Minute Discount Percentage' : 'Mức giảm giá giờ chót (Discount %)'}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="5"
                  max="80"
                  value={spotfillerDiscount}
                  onChange={(e) => setSpotfillerDiscount(Number(e.target.value))}
                  className="w-24 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
                <span className="text-[var(--text-secondary)] font-medium">
                  {isEn ? '% off single drop-in pass' : '% giá vé tập lẻ'}
                </span>
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1 text-[var(--text-secondary)]">
                {isEn ? 'Active Discount Code *' : 'Mã giảm giá đang hiệu lực *'}
              </label>
              <input
                type="text"
                maxLength={50}
                value={spotfillerDiscountCode}
                onChange={(event) => setSpotfillerDiscountCode(event.target.value)}
                placeholder={isEn ? 'Existing code in Discounts' : 'Mã đã tạo trong mục Giảm giá'}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                {isEn ? 'The code and percentage must match an active discount in this studio.' : 'Mã và mức giảm phải khớp ưu đãi đang hiệu lực của studio.'}
              </p>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={saveSpotfillerMutation.isPending}
                onClick={() =>
                  saveSpotfillerMutation.mutate({
                    threshold: spotfillerThreshold,
                    hoursBefore: spotfillerHoursBefore,
                    discountPercent: spotfillerDiscount,
                    discountCode: spotfillerDiscountCode,
                  })
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--text-primary)] hover:opacity-90 text-[var(--text-inverse)] font-bold transition-opacity cursor-pointer disabled:opacity-50"
              >
                {saveSpotfillerMutation.isPending && <SpinnerGap size={15} className="animate-spin" />}
                <span>
                  {saveSpotfillerMutation.isPending
                    ? isEn
                      ? 'Saving...'
                      : 'Đang lưu...'
                    : spotfillerSaved
                    ? isEn
                      ? '✓ Config Saved'
                      : '✓ Đã lưu cấu hình'
                    : isEn
                    ? 'Save Config'
                    : 'Lưu cấu hình'}
                </span>
              </button>

              <button
                type="button"
                disabled={scanMutation.isPending || !spotfillerRes?.data.discountCode}
                onClick={() => scanMutation.mutate()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-bold transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {scanMutation.isPending ? (
                  <SpinnerGap size={15} className="animate-spin" />
                ) : (
                  <Play size={14} weight="fill" />
                )}
                <span>
                  {scanMutation.isPending
                    ? isEn
                      ? 'Scanning & Triggering...'
                      : 'Đang quét & kích hoạt...'
                    : isEn
                    ? 'Scan & Send In-app Offers'
                    : 'Quét & gửi ưu đãi In-app'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Impact & Mechanics Card */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
              {isEn ? 'How Spotfiller Works' : 'Cách thức Spotfiller hoạt động'}
            </h4>
            <span className="text-[11px] text-[var(--state-success-text)] bg-[var(--state-success-bg)] px-2 py-0.5 rounded-md border border-[var(--state-success-border)] font-semibold flex items-center gap-1">
              <Lightning size={13} weight="fill" />
              <span>{isEn ? 'Manual Scan' : 'Quét thủ công'}</span>
            </span>
          </div>

          <div className="space-y-3 text-xs text-[var(--text-secondary)]">
            <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] space-y-1.5 shadow-2xs">
              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Clock size={15} className="text-[var(--brand-text)]" />
                <span>
                  {isEn
                    ? `1. Scan sessions starting within ${spotfillerHoursBefore}h`
                    : `1. Quét ca học bắt đầu trong ${spotfillerHoursBefore} tiếng`}
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                {isEn
                  ? `Any upcoming class with occupancy lower than ${spotfillerThreshold}% is flagged for spot filling.`
                  : `Ca học có tỷ lệ đăng ký dưới ${spotfillerThreshold}% sẽ được xét khi bạn chạy quét.`}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] space-y-1.5 shadow-2xs">
              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Percent size={15} className="text-[var(--state-warning-text)]" />
                <span>
                  {isEn
                    ? `2. Use Saved ${spotfillerDiscount}% Discount Code`
                    : `2. Dùng mã giảm ${spotfillerDiscount}% đã lưu`}
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                {isEn
                  ? 'Eligible waitlisted customers receive the saved discount code through an in-app notification.'
                  : 'Học viên đủ điều kiện trong hàng chờ nhận mã giảm giá đã lưu qua thông báo In-app.'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] space-y-1.5 shadow-2xs">
              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <ChartLineUp size={15} className="text-[var(--state-success-text)]" />
                <span>
                  {isEn ? '3. Track Available Seats' : '3. Theo dõi chỗ còn trống'}
                </span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                {isEn
                  ? 'The session list shows current occupancy and any available seats before you run a scan.'
                  : 'Danh sách ca học hiển thị sĩ số hiện tại và chỗ còn trống trước khi bạn chạy quét.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Upcoming Sessions & Real Occupancy Monitor ── */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl shadow-xs overflow-hidden space-y-0">
        <div className="p-5 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope flex items-center gap-2">
              <Users size={18} className="text-[var(--brand-text)]" />
              <span>{isEn ? 'Live Upcoming Sessions & Capacity Monitor' : 'Theo dõi ca học sắp tới & Tỷ lệ lấp đầy trực tiếp'}</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isEn
                ? 'Real-time database status of scheduled classes within the next 72 hours.'
                : 'Dữ liệu ca học trong 72 giờ tới, gồm sĩ số, tỷ lệ đăng ký và giá lớp đã cấu hình.'}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>{isEn ? 'Healthy (>= 40%)' : 'Sĩ số tốt (≥ 40%)'}</span>
            </span>
            <span className="flex items-center gap-1.5 text-[var(--text-secondary)] ml-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              <span>{isEn ? 'Low Occupancy (< 40%)' : 'Cần lấp chỗ (< 40%)'}</span>
            </span>
          </div>
        </div>

        {loadingSessions ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            {isEn ? 'Loading upcoming class sessions...' : 'Đang tải danh sách ca học sắp tới...'}
          </div>
        ) : upcomingSessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)] space-y-1">
            <p className="font-semibold text-[var(--text-secondary)]">
              {isEn ? 'No scheduled sessions found in the next 72 hours.' : 'Không có ca học nào được lên lịch trong 72 giờ tới.'}
            </p>
            <p className="text-[var(--text-muted)]">
              {isEn ? 'Schedule classes in Classes & Scheduling to view live Spotfiller monitoring.' : 'Tạo lịch lớp học trong mục Lịch tập để kích hoạt theo dõi Spotfiller.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-semibold bg-[var(--bg-surface-muted)]">
                  <th className="py-3 px-5">{isEn ? 'Class & Teacher' : 'Tên lớp & Giáo viên'}</th>
                  <th className="py-3 px-5">{isEn ? 'Schedule & Start' : 'Thời gian diễn ra'}</th>
                  <th className="py-3 px-5">{isEn ? 'Capacity & Occupancy' : 'Sĩ số & Tỷ lệ lấp đầy'}</th>
                  <th className="py-3 px-5">{isEn ? 'Class Price' : 'Giá lớp đã cấu hình'}</th>
                  <th className="py-3 px-5">{isEn ? 'Configured Code' : 'Mã ưu đãi đã lưu'}</th>
                  <th className="py-3 px-5 text-right">{isEn ? 'Action' : 'Hành động'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {upcomingSessions.map((session) => {
                  const isUnderCapacity = session.occupancyPercent < spotfillerThreshold
                  return (
                    <tr key={session.id} className="hover:bg-[var(--bg-surface-hover)] transition-colors">
                      <td className="py-3.5 px-5 font-medium text-[var(--text-primary)] whitespace-nowrap">
                        <div className="font-bold text-[var(--text-primary)]">{session.className}</div>
                        <div className="text-[var(--text-muted)] text-[11px]">{session.instructorName}</div>
                      </td>

                      <td className="py-3.5 px-5 text-[var(--text-secondary)] whitespace-nowrap">
                        <div className="font-medium">
                          {new Date(session.startsAt).toLocaleString(isEn ? 'en-US' : 'vi-VN', {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {isEn ? `in ${session.hoursUntilStart}h` : `còn ${session.hoursUntilStart} tiếng`}
                        </div>
                      </td>

                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[var(--text-primary)]">
                            {session.bookedCount}/{session.capacity}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isUnderCapacity
                                ? 'bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]'
                                : 'bg-[var(--state-success-bg)] text-[var(--state-success-text)]'
                            }`}
                          >
                            {session.occupancyPercent}%
                          </span>
                        </div>
                        <div className="w-28 bg-[var(--bg-surface-muted)] rounded-full h-1.5 mt-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isUnderCapacity ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${session.occupancyPercent}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-3.5 px-5 text-[var(--text-secondary)] whitespace-nowrap font-medium">
                        {session.dropInPrice === null
                          ? (isEn ? 'Not configured' : 'Chưa cấu hình')
                          : `${session.dropInPrice.toLocaleString('vi-VN')} ${session.feeCurrency ?? ''}`}
                      </td>

                      <td className="py-3.5 px-5 whitespace-nowrap">
                        {isUnderCapacity && spotfillerRes?.data.discountCode ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[var(--state-success-text)] font-bold">
                              {spotfillerRes.data.discountCode}
                            </span>
                            <span className="text-[10px] text-[var(--state-danger-text)] font-bold bg-[var(--state-danger-bg)] px-1.5 py-0.5 rounded">
                              -{spotfillerDiscount}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)] text-[11px]">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {isUnderCapacity ? (
                          <button
                            type="button"
                            disabled={scanMutation.isPending}
                            onClick={() => scanMutation.mutate()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--brand-surface)] hover:opacity-90 text-[var(--brand-text)] font-bold text-xs transition-opacity cursor-pointer"
                          >
                            <Lightning size={13} weight="fill" />
                            <span>{isEn ? 'Run Scan' : 'Chạy quét'}</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] font-medium">
                            <CheckCircle size={13} className="text-[var(--state-success-text)]" />
                            <span>{isEn ? 'Optimal' : 'Đã tối ưu'}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
