'use client'

/**
 * apps/web/app/(dashboard)/analytics/page.tsx
 *
 * Dashboard backed by tenant cash and engagement reports.
 * Live sync with real database via /api/analytics/live, /api/analytics/snapshot,
 * and /api/ai/report-insights.
 * Sub-pages for Conversion Funnels and Business Reports & Export are separated
 * into dedicated routes:
 *   - /analytics/funnels
 *   - /analytics/reports
 */

import React, { useState, useEffect, useRef, Suspense } from 'react'
import type { LiveAnalyticsReport } from '@stuvin/analytics'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import {
  TrendUp,
  TrendDown,
  CurrencyCircleDollar,
  Users,
  CheckCircle,
  IdentificationCard,
  ArrowsClockwise,
  Sparkle,
  Lightbulb,
  Fire,
  UserCircleCheck,
  ChalkboardTeacher,
  Trophy,
  ChartBar,
  ChartLineUp,
} from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'
import { AnalyticsNav } from './components/analytics-nav'

interface AiInsightsResponse {
  summary: string
  highlights: string[]
  warnings: string[]
  recommendations: Array<{
    title: string
    description: string
    priority: 'HIGH' | 'MEDIUM' | 'LOW'
  }>
}

function AnalyticsOverviewContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const locale = useLocale()
  const isEn = locale === 'en'

  // Auto-redirect legacy ?tab= queries to their dedicated sub-pages
  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab === 'funnels') {
      router.replace('/analytics/funnels')
    } else if (tab === 'reports') {
      router.replace('/analytics/reports')
    }
  }, [searchParams, router])

  const [rangeDays, setRangeDays] = useState<number>(30)
  const [aiInsights, setAiInsights] = useState<AiInsightsResponse | null>(null)
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'heatmap' | 'performers' | 'cohort'>('overview')

  const rangeRef = useRef(rangeDays)
  const requestVersion = useRef(0)

  // 1. Fetch Analytics Metrics from real DB
  const { data, isLoading, isError } = useQuery<LiveAnalyticsReport>({
    queryKey: ['analytics-live', rangeDays],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/live?days=${rangeDays}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch analytics metrics' : 'Không thể tải chỉ số phân tích')
      const json = await res.json()
      return json.data
    },
  })

  // 2. Fetch real teacher & class reports to power Top Performers
  const { data: reportsResponse, isLoading: reportsLoading, isError: reportsError } = useQuery<{
    data: {
      currency: string
      teacherPerformance: Array<{
        id: string
        name: string
        role: string
        sessionsTaught: number
        uniqueStudents: number
        revenueGenerated: number | null
        utilizationRate: number | null
      }>
      classAttendance: Array<{
        id: string
        name: string
        capacity: number | null
        booked: number
        attended: number
        fillRatePct: number | null
      }>
    }
  }>({
    queryKey: ['analytics-reports-performers', rangeDays],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/reports?days=${rangeDays}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to load instructor and class reports' : 'Không thể tải báo cáo giáo viên và lớp học')
      return res.json()
    },
  })

  const summary = data?.summary
  const trends = data?.trends || []

  // Snapshot Mutation
  const snapshotMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/analytics/snapshot', { method: 'POST' })
      if (!res.ok) throw new Error(isEn ? 'Failed to generate snapshot' : 'Không thể tổng hợp snapshot')
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['analytics-live'] })
      queryClient.invalidateQueries({ queryKey: ['analytics-reports-performers'] })
    },
  })

  // AI Insights Mutation
  const aiMutation = useMutation<AiInsightsResponse, Error, { days: number; version: number }>({
    mutationFn: async ({ days }) => {
      const res = await fetch('/api/ai/report-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.code === 'CASH_REPORT_RECONCILIATION_REQUIRED'
        ? (isEn ? 'Reconcile receipts and refunds before requesting AI insights.' : 'Cần đối soát thu/hoàn trước khi tạo phân tích AI.')
        : (isEn ? 'Failed to generate AI insights' : 'Không thể tạo phân tích AI'))
      if (!json?.data) throw new Error(isEn ? 'AI insights are unavailable' : 'Chưa có kết quả phân tích AI')
      return json.data as AiInsightsResponse
    },
    onMutate: () => setAiInsights(null),
    onSuccess: (resData, variables) => {
      if (variables.days === rangeRef.current && variables.version === requestVersion.current) setAiInsights(resData)
    },
  })

  const renderGrowthBadge = (pct: number | null | undefined) => {
    if (pct == null || !Number.isFinite(pct)) return <span className="text-xs text-[var(--color-text-muted)]">—</span>
    const isPositive = pct >= 0
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '11px',
          fontWeight: 700,
          padding: '2px 8px',
          borderRadius: '9999px',
          backgroundColor: isPositive ? '#ECFDF5' : '#FEF2F2',
          color: isPositive ? '#059669' : '#DC2626',
          border: isPositive ? '1px solid #A7F3D0' : '1px solid #FECACA',
        }}
      >
        {isPositive ? <TrendUp size={12} weight="bold" /> : <TrendDown size={12} weight="bold" />}
        {Math.abs(pct)}% {isEn ? 'vs previous period' : 'so với kỳ trước'}
      </span>
    )
  }

  const reportCurrency = reportsResponse?.data?.currency
  const displayTeachers = [...(reportsResponse?.data?.teacherPerformance ?? [])]
    .sort((a, b) => b.sessionsTaught - a.sessionsTaught || b.uniqueStudents - a.uniqueStudents || a.id.localeCompare(b.id))
    .slice(0, 5).map(t => ({ id: t.id, name: t.name, subject: t.role, sessions: t.sessionsTaught, revenue: t.revenueGenerated }))
  const displayClasses = [...(reportsResponse?.data?.classAttendance ?? [])]
    .sort((a, b) => (b.fillRatePct ?? -1) - (a.fillRatePct ?? -1) || b.booked - a.booked || a.id.localeCompare(b.id))
    .slice(0, 5)
  const daysOfWeek = isEn
    ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    : ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật']
  const timeSlots = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0') + ':00')
  const heatmap = data?.engagement?.heatmap ?? []
  const heatmapBySlot = new Map(heatmap.map(cell => [cell.weekday + '-' + cell.hour, cell]))
  const cohortData = data?.engagement?.cohorts ?? []
  const chartMaximum = Math.max(0, ...trends.map(day => Math.abs(Number(day.revenue ?? 0))))

  const getHeatmapColor = (val: number | null) => {
    if (val === null) return { bg: '#F1F5F9', text: '#64748B', label: isEn ? 'No observations' : 'Chưa có dữ liệu' }
    if (val >= 90) return { bg: '#4338CA', text: '#FFFFFF', label: isEn ? 'Peak' : 'Rất đông' }
    if (val >= 75) return { bg: '#6366F1', text: '#FFFFFF', label: isEn ? 'High' : 'Đông' }
    if (val >= 50) return { bg: '#A5B4FC', text: '#1E1B4B', label: isEn ? 'Medium' : 'Trung bình' }
    if (val >= 30) return { bg: '#E0E7FF', text: '#312E81', label: isEn ? 'Low' : 'Thấp' }
    return { bg: '#F1F5F9', text: '#64748B', label: isEn ? 'Empty' : 'Vắng' }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', fontFamily: 'var(--font-inter)' }}>
      {/* ── Page Header ── */}
      <PageHeader
        title={isEn ? 'Reports & Analytics (Intelligence)' : 'Báo cáo & Phân tích Studio (Analytics)'}
        subtitle={
          isEn
            ? 'Track revenue trends, customer acquisition, attendance rates, peak booking heatmaps and teacher performance'
            : 'Theo dõi doanh thu, tăng trưởng học viên, tỷ lệ điểm danh, khung giờ cao điểm và hiệu suất giáo viên'
        }
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {/* Time Range Selector */}
            <div
              style={{
                display: 'flex',
                backgroundColor: 'var(--color-surface)',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                gap: '2px',
              }}
            >
              {[
                { label: isEn ? '7 days' : '7 ngày', value: 7 },
                { label: isEn ? '30 days' : '30 ngày', value: 30 },
                { label: isEn ? '90 days' : '90 ngày', value: 90 },
              ].map((option) => (
                <button
                  key={option.value}
                  onClick={() => {
                    rangeRef.current = option.value
                    requestVersion.current++
                    setRangeDays(option.value)
                    setAiInsights(null)
                    aiMutation.reset()
                  }}
                  style={{
                    padding: '5px 10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: rangeDays === option.value ? 'var(--color-primary-light)' : 'transparent',
                    color: rangeDays === option.value ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                    cursor: 'pointer',
                    transition: 'all 120ms ease',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <Button
              id="btn-compile-snapshot"
              variant="secondary"
              size="md"
              icon={<ArrowsClockwise size={15} className={snapshotMutation.isPending ? 'animate-spin' : ''} />}
              onClick={() => snapshotMutation.mutate()}
              disabled={snapshotMutation.isPending}
            >
              {snapshotMutation.isPending
                ? isEn
                  ? 'Compiling...'
                  : 'Đang tổng hợp...'
                : isEn
                ? 'Compile Snapshot'
                : 'Tổng hợp số liệu'}
            </Button>
          </div>
        }
      />

      {/* ── Sub-navigation ── */}
      <AnalyticsNav />
      {snapshotMutation.error && <p role="alert">{snapshotMutation.error.message}</p>}

      {/* ── OVERVIEW CONTENT ── */}
      {isLoading ? (
        <div style={{ padding: '60px 0', textAlign: 'center', fontSize: '13px', color: 'var(--color-text-muted)' }}>
          {isEn ? 'Loading analytics reports...' : 'Đang tải dữ liệu báo cáo phân tích...'}
        </div>
      ) : isError ? (
        <p role="alert">{isEn ? 'Could not load analytics data. Please try again.' : 'Không thể tải dữ liệu phân tích. Vui lòng thử lại.'}</p>
      ) : (
        <>
          {(data?.cashReportReviewCount ?? 0) > 0 && <p role="status">{isEn ? 'Receipts or refunds need reconciliation. Unverified totals are unavailable.' : 'Có bản ghi thu/hoàn cần đối soát. Chưa thể xác nhận các tổng tiền liên quan.'}</p>}
          {/* ── 1. Top 4 KPI Cards ── */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
            {/* Revenue */}
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                  {isEn ? `Recorded net receipts (${rangeDays} days)` : `Thu ròng đã ghi nhận (${rangeDays} ngày)`}
                </span>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--state-success-bg)',
                    color: 'var(--state-success-text)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CurrencyCircleDollar size={22} weight="duotone" />
                </div>
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '24px',
                  fontWeight: 800,
                  color: 'var(--color-text-primary)',
                }}
              >
                {summary?.totalRevenue == null || !data?.currency ? '—' : formatMoney(summary.totalRevenue, data.currency, locale)}
              </div>
              <div>{renderGrowthBadge(summary?.revenueGrowthPct)}</div>
            </div>

            {/* Attendance */}
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                  {isEn ? `Attendance (${rangeDays} days)` : `Lượt điểm danh (${rangeDays} ngày)`}
                </span>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-primary-light)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CheckCircle size={22} weight="duotone" />
                </div>
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '24px',
                  fontWeight: 800,
                  color: 'var(--color-text-primary)',
                }}
              >
                {summary?.totalAttendance == null ? '—' : summary.totalAttendance.toLocaleString(isEn ? 'en-US' : 'vi-VN')} {isEn ? 'visits' : 'lượt'}
              </div>
              <div>{renderGrowthBadge(summary?.attendanceGrowthPct)}</div>
            </div>

            {/* New Customers */}
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                  {isEn ? `New customers (${rangeDays} days)` : `Khách hàng mới (${rangeDays} ngày)`}
                </span>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--state-warning-bg)',
                    color: 'var(--state-warning-text)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Users size={22} weight="duotone" />
                </div>
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '24px',
                  fontWeight: 800,
                  color: 'var(--color-text-primary)',
                }}
              >
                {summary?.newCustomers == null ? '—' : summary.newCustomers.toLocaleString(isEn ? 'en-US' : 'vi-VN')} {isEn ? 'customers' : 'khách hàng'}
              </div>
              <div>{renderGrowthBadge(summary?.newCustomerGrowthPct)}</div>
            </div>

            {/* Retention Rate */}
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                  {isEn ? 'Returning class visitors' : 'Khách quay lại lớp học'}
                </span>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(147, 51, 234, 0.14)',
                    color: '#A855F7',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <UserCircleCheck size={22} weight="duotone" />
                </div>
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: '24px',
                  fontWeight: 800,
                  color: 'var(--color-text-primary)',
                }}
              >
                {summary?.retentionRatePct == null ? '—' : `${summary.retentionRatePct}%`}
              </div>
              <div className="text-xs text-[var(--color-text-muted)]">{isEn ? 'Visitors from the previous period who attended again' : 'Khách kỳ trước có điểm danh lại trong kỳ này'}</div>
            </div>
          </div>

          {/* ── Sub Navigation Tabs ── */}
          <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
            {[
              { id: 'overview', label: isEn ? 'Revenue & Growth Trends' : 'Xu hướng Doanh thu & Tăng trưởng', icon: ChartLineUp },
              { id: 'heatmap', label: isEn ? 'Peak Hours Heatmap' : 'Heatmap Khung Giờ Cao Điểm', icon: Fire },
              { id: 'performers', label: isEn ? 'Top Teachers & Classes' : 'Top Giáo Viên & Lớp Học', icon: Trophy },
              { id: 'cohort', label: isEn ? 'Cohort Retention Matrix' : 'Bảng Duy Trì Cohort', icon: IdentificationCard },
            ].map((tab) => {
              const Icon = tab.icon
              const isActive = activeSubTab === tab.id
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveSubTab(tab.id as 'overview' | 'heatmap' | 'performers' | 'cohort')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: isActive ? 'var(--color-primary-light)' : 'transparent',
                    color: isActive ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                    fontWeight: isActive ? 700 : 500,
                    fontSize: '13px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <Icon size={16} weight={isActive ? 'bold' : 'regular'} />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          {/* ── SECTION 1: Overview & Revenue Trends ── */}
          {activeSubTab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-card)',
                  boxShadow: 'var(--shadow-card)',
                  padding: '24px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
                  <div>
                    <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                      {isEn ? `Revenue & Attendance Trends (Last ${rangeDays} Days)` : `Biểu Đồ Doanh Thu & Điểm Danh (${rangeDays} ngày qua)`}
                    </h3>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                      {isEn ? 'Recorded receipts less refunds, grouped by studio day' : 'Thu trừ hoàn đã ghi nhận, phân theo ngày của studio'} · {data?.timezone}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12.5px' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-primary)' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'var(--color-primary)' }} />
                      {isEn ? 'Current Period' : 'Kỳ hiện tại'}
                    </span>
                  </div>
                </div>

                {trends.length === 0 ? (
                  <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '13px' }}>
                    {isEn ? 'No time series data available for this range' : 'Chưa có đủ dữ liệu chuỗi thời gian cho khoảng thời gian này'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', height: '220px', paddingTop: '20px', borderBottom: '1px solid var(--color-border)', paddingBottom: '10px' }}>
                    {trends.map((item, idx) => {
                      // Approximation is only for pixel height; labels retain the exact money string.
                      const chartAmount = Number(item.revenue)
                      const heightPct = item.revenue === null || chartMaximum === 0 ? 0 : Math.abs(chartAmount) / chartMaximum * 50
                      const label = `${item.date}: ${item.revenue === null || !data?.currency ? (isEn ? 'Needs reconciliation' : 'Cần đối soát') : formatMoney(item.revenue, data.currency, locale)} (${item.attendance} ${isEn ? 'visits' : 'lượt điểm danh'})`

                      return (
                        <div key={item.date} title={label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', height: '100%', justifyContent: 'flex-end' }}>
                          <div style={{ position: 'relative', flex: 1, width: '100%' }}>
                          <div style={{ position: 'absolute', top: '50%', width: '100%', borderTop: '1px solid var(--color-border)' }} />
                          {item.revenue === null ? <span style={{ position: 'absolute', top: '50%' }}>—</span> :
                          <div
                            role="img" aria-label={label}
                            style={{
                              position: 'absolute', left: '50%', transform: 'translateX(-50%)',
                              top: chartAmount >= 0 ? `${50 - heightPct}%` : '50%',
                              width: '100%',
                              maxWidth: '24px',
                              height: `${heightPct}%`,
                              backgroundColor: chartAmount < 0 ? '#DC2626' : idx === trends.length - 1 ? 'var(--color-primary)' : 'rgba(79, 70, 229, 0.75)',
                              borderRadius: '4px 4px 0 0',
                              transition: 'height 0.3s ease',
                              cursor: 'pointer',
                            }}
                          />}
                          </div>
                          <span style={{ fontSize: '10px', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', transform: 'rotate(-45deg)', transformOrigin: 'top left', marginTop: '8px' }}>
                            {item.date.slice(5)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── SECTION 2: Booking Heatmap ── */}
          {activeSubTab === 'heatmap' && (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '24px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
                <div>
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Peak Hours Matrix (Booking & Attendance Heatmap)' : 'Ma Trận Giờ Cao Điểm (Booking & Attendance Heatmap)'}
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {isEn
                      ? 'Capacity utilization across weekly time slots to help optimize schedules and instructor roster'
                      : 'Mức độ lấp đầy các khung giờ trong tuần để Studio tối ưu lịch dạy và sắp xếp giáo viên'}
                  </p>
                </div>
                {/* Heatmap Legend */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  <span>{isEn ? 'Empty' : 'Vắng'}</span>
                  <span style={{ width: '14px', height: '14px', borderRadius: '3px', backgroundColor: '#F1F5F9', border: '1px solid #CBD5E1' }} />
                  <span style={{ width: '14px', height: '14px', borderRadius: '3px', backgroundColor: '#E0E7FF' }} />
                  <span style={{ width: '14px', height: '14px', borderRadius: '3px', backgroundColor: '#A5B4FC' }} />
                  <span style={{ width: '14px', height: '14px', borderRadius: '3px', backgroundColor: '#6366F1' }} />
                  <span style={{ width: '14px', height: '14px', borderRadius: '3px', backgroundColor: '#4338CA' }} />
                  <span>{isEn ? 'Peak' : 'Rất đông'}</span>
                </div>
              </div>

              {/* Heatmap Table */}
              <p className="text-xs text-[var(--color-text-muted)]">{data?.timezone}</p>
              {heatmap.length === 0 && <p>{isEn ? 'No observed time-slot data.' : 'Chưa có dữ liệu khung giờ.'}</p>}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'center' }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '12.5px', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                        {isEn ? 'Time Slot' : 'Khung giờ'}
                      </th>
                      {daysOfWeek.map((day, dIdx) => (
                        <th key={dIdx} style={{ padding: '10px', fontSize: '12.5px', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {timeSlots.map((slot, tIdx) => (
                      <tr key={tIdx}>
                        <td style={{ padding: '8px 14px', textAlign: 'left', fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', borderBottom: '1px solid var(--color-border)' }}>
                          {slot}
                        </td>
                        {daysOfWeek.map((_, dIdx) => {
                          const cell = heatmapBySlot.get(`${dIdx + 1}-${tIdx}`)
                          const val = cell?.fillRatePct ?? null
                          const style = getHeatmapColor(val)
                          return (
                            <td key={dIdx} style={{ padding: '6px', borderBottom: '1px solid var(--color-border)' }}>
                              <div
                                style={{
                                  backgroundColor: style.bg,
                                  color: style.text,
                                  padding: '8px 6px',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  transition: 'transform 0.15s ease',
                                }}
                                title={cell ? `${daysOfWeek[dIdx]} @ ${slot}: ${cell.booked}/${cell.capacity ?? '—'} ${isEn ? 'booked' : 'đã đặt'}, ${cell.attended} ${isEn ? 'attended' : 'điểm danh'}` : style.label}
                              >
                                {val === null ? '—' : `${val}%`}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── SECTION 3: Top Performers Table ── */}
          {activeSubTab === 'performers' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: '20px' }}>
              {reportsError && <p role="alert">{isEn ? 'Could not load instructor and class reports.' : 'Không thể tải báo cáo giáo viên và lớp học.'}</p>}
              {reportsLoading && <p role="status">{isEn ? 'Loading performance data...' : 'Đang tải hiệu suất...'}</p>}
              {/* Top Teachers */}
              <div
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-card)',
                  boxShadow: 'var(--shadow-card)',
                  padding: '20px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                  <ChalkboardTeacher size={20} weight="bold" style={{ color: 'var(--color-primary)' }} />
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Instructors by completed sessions' : 'Giáo viên theo số ca đã dạy'}
                  </h3>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {!reportsLoading && !reportsError && displayTeachers.length === 0 && <p>{isEn ? 'No instructor data.' : 'Chưa có dữ liệu giáo viên.'}</p>}
                  {displayTeachers.map((t, idx) => (
                    <div
                      key={t.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-surface-muted)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: idx === 0 ? 'var(--state-warning-bg)' : 'var(--bg-surface-elevated)', color: idx === 0 ? 'var(--state-warning-text)' : 'var(--text-primary)', fontSize: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {idx + 1}
                        </span>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>{t.name}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)' }}>{t.subject}</div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-primary)' }}>
                          {t.revenue == null || !reportCurrency ? '—' : formatMoney(t.revenue, reportCurrency, locale)}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                          {t.sessions} {isEn ? 'sessions' : 'ca dạy'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Top Classes */}
              <div
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-card)',
                  boxShadow: 'var(--shadow-card)',
                  padding: '20px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                  <ChartBar size={20} weight="bold" style={{ color: 'var(--state-success-text)' }} />
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'Top 5 Most Popular Classes' : 'Top 5 Lớp Học Đắt Khách Nhất'}
                  </h3>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {!reportsLoading && !reportsError && displayClasses.length === 0 && <p>{isEn ? 'No class data.' : 'Chưa có dữ liệu lớp học.'}</p>}
                  {displayClasses.map((c, idx) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-surface-muted)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: idx === 0 ? 'var(--state-success-bg)' : 'var(--bg-surface-elevated)', color: idx === 0 ? 'var(--state-success-text)' : 'var(--text-primary)', fontSize: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {idx + 1}
                        </span>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-primary)' }}>{c.name}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--color-text-secondary)' }}>{c.booked}/{c.capacity ?? '—'} {isEn ? 'booked' : 'đã đặt'}</div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--state-success-text)' }}>
                          {c.attended} {isEn ? 'attended' : 'điểm danh'}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--color-text-muted)' }}>
                          {c.fillRatePct === null ? '—' : (isEn ? `Fill rate ${c.fillRatePct}%` : `Lấp đầy ${c.fillRatePct}%`)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── SECTION 4: Cohort Retention Table ── */}
          {activeSubTab === 'cohort' && (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-card)',
                boxShadow: 'var(--shadow-card)',
                padding: '24px',
              }}
            >
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                  {isEn ? 'Cohort Retention Matrix' : 'Bảng Phân Tích Giữ Chân Khách Hàng Theo Nhóm (Cohort Retention)'}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                  {isEn
                      ? 'Monthly class attendance of registered-customer cohorts over the latest six studio months. An asterisk marks an incomplete month.'
                      : 'Điểm danh lớp học theo tháng của nhóm khách đăng ký trong sáu tháng gần nhất của studio. Dấu * chỉ tháng chưa kết thúc.'}
                </p>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'center' }}>
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '12.5px', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                        {isEn ? 'Cohort Month' : 'Nhóm tháng (Cohort)'}
                      </th>
                      <th style={{ padding: '10px', fontSize: '12.5px', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                        {isEn ? 'Initial Size' : 'Quy mô ban đầu'}
                      </th>
                      {[0, 1, 2, 3, 4].map((_, idx) => (
                        <th key={idx} style={{ padding: '10px', fontSize: '12.5px', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                          {isEn ? `Month +${idx}` : `Tháng +${idx}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {cohortData.length === 0 && <tr><td colSpan={7}>{isEn ? 'No customer cohorts in this period.' : 'Chưa có nhóm khách trong kỳ này.'}</td></tr>}
                    {cohortData.map((row, rIdx) => (
                      <tr key={rIdx}>
                        <td style={{ padding: '10px 14px', textAlign: 'left', fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)', borderBottom: '1px solid var(--color-border)' }}>
                          {row.month}
                        </td>
                        <td style={{ padding: '10px', fontSize: '13px', color: 'var(--color-text-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                          {row.newUsers} {isEn ? 'customers' : 'khách hàng'}
                        </td>
                        {row.months.map((cell) => {
                          const val = cell.ratePct
                          return <td key={cell.offset} title={cell.attendees === null ? (isEn ? 'Not yet observable' : 'Chưa đến kỳ quan sát') : `${cell.attendees}/${row.newUsers}${cell.complete ? '' : (isEn ? ' (incomplete month)' : ' (tháng chưa kết thúc)')}`} style={{ padding: '8px', borderBottom: '1px solid var(--color-border)' }}>
                            {val !== null ? (
                              <div
                                style={{
                                  backgroundColor: val >= 80 ? 'var(--state-success-bg)' : val >= 65 ? 'var(--state-warning-bg)' : 'var(--bg-surface-muted)',
                                  color: val >= 80 ? 'var(--state-success-text)' : val >= 65 ? 'var(--state-warning-text)' : 'var(--text-secondary)',
                                  padding: '6px 8px',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                }}
                              >
                                {val}%{!cell.complete && '*'}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>-</span>
                            )}
                          </td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── AI Insights Assistant Card ── */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-card)',
              boxShadow: 'var(--shadow-card)',
              padding: '24px',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-primary-light)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Sparkle size={20} weight="fill" />
                </div>
                <div>
                  <h3 style={{ fontFamily: 'var(--font-manrope)', fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
                    {isEn ? 'AI Smart Insights Assistant' : 'Trợ lý Phân tích AI Thông minh (Smart Insights)'}
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                    {isEn
                      ? 'Automatically detect trends, revenue opportunities, and customer retention risks'
                      : 'Tự động nhận diện xu hướng, cơ hội gia tăng doanh thu và cảnh báo rủi ro học viên'}
                  </p>
                </div>
              </div>

              <Button
                id="btn-ai-insights"
                variant="primary"
                size="md"
                icon={<Sparkle size={15} weight="fill" className={aiMutation.isPending ? 'animate-spin' : ''} />}
                onClick={() => aiMutation.mutate({ days: rangeDays, version: ++requestVersion.current })}
                disabled={aiMutation.isPending}
              >
                {aiMutation.isPending
                  ? isEn
                    ? 'Analyzing...'
                    : 'Đang phân tích...'
                  : isEn
                  ? 'Analyze with AI'
                  : 'Phân tích AI'}
              </Button>
            </div>

            {aiMutation.error && <p role="alert">{aiMutation.error.message}</p>}

            {aiInsights && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '14px', borderTop: '1px solid var(--border-default)' }}>
                <div style={{ fontSize: '13.5px', color: 'var(--color-text-primary)', lineHeight: 1.6, padding: '12px 16px', borderRadius: '8px', backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--color-border)' }}>
                  {aiInsights.summary}
                </div>

                {aiInsights.recommendations?.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
                    {aiInsights.recommendations.map((rec, i) => (
                      <div key={i} style={{ padding: '14px', borderRadius: '8px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                          <Lightbulb size={16} weight="fill" style={{ color: '#F59E0B' }} />
                          <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-primary)' }}>{rec.title}</span>
                        </div>
                        <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                          {rec.description}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default function AnalyticsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
          {isEn ? 'Loading analytics...' : 'Đang tải phân tích...'}
        </div>
      }
    >
      <AnalyticsOverviewContent />
    </Suspense>
  )
}
