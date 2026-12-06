'use client'

/**
 * apps/web/app/(dashboard)/analytics/reports/page.tsx
 *
 * Business reports from recorded tenant cash movements and observed session starts.
 * Live sync with real database via /api/analytics/reports?days=${rangeDays}.
 * Real CSV exports for revenue, teachers, and class attendance.
 * No mock data.
 */

import React, { useState, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { DownloadSimple, ArrowsClockwise } from '@phosphor-icons/react'
import { PageHeader } from '@/components/ui/shared'
import { formatMoney } from '@/lib/money'
import { AnalyticsNav } from '../components/analytics-nav'

interface RevenueCategoryBreakdown {
  category: string
  categoryEn: string
  amount: string | null
  percentage: number | null
  txCount: number
}

interface TeacherPerformanceRow {
  id: string
  name: string
  role: string
  sessionsTaught: number
  uniqueStudents: number
  revenueGenerated: number | null
  utilizationRate: number | null
}

interface ClassAttendanceRow {
  id: string
  name: string
  capacity: number | null
  booked: number
  attended: number
  fillRatePct: number | null
}

interface ReportsApiResponse {
  data: {
    totalRevenue: string | null
    cashReportReviewCount: number
    excludedCurrencyPaymentCount: number
    excludedNonCashPaymentCount: number
    currency: string
    periodDays: number
    generatedAt: string
    revenueBreakdown: RevenueCategoryBreakdown[]
    teacherPerformance: TeacherPerformanceRow[]
    classAttendance: ClassAttendanceRow[]
  }
}

function BusinessReportsContent() {
  const locale = useLocale()
  const isEn = locale === 'en'

  const [rangeDays, setRangeDays] = useState<number>(30)

  // Fetch live Business Reports data from real DB
  const { data: reportsResponse, isLoading, isRefetching, isError, refetch } = useQuery<ReportsApiResponse>({
    queryKey: ['analytics-reports', rangeDays],
    queryFn: async () => {
      const res = await fetch(`/api/analytics/reports?days=${rangeDays}`)
      if (!res.ok) throw new Error(isEn ? 'Failed to fetch reports data' : 'Không thể tải dữ liệu báo cáo')
      return res.json()
    },
  })

  const reportsData = reportsResponse?.data
  const revenueExportAvailable = !isLoading && !isError && reportsData?.totalRevenue != null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', fontFamily: 'var(--font-inter)' }}>
      {/* ── Page Header ── */}
      <PageHeader
        title={isEn ? 'Business Reports & Export' : 'Báo cáo Kinh doanh & Xuất dữ liệu (Reports)'}
        subtitle={
          isEn
            ? 'Comprehensive financial breakdown, instructor performance, class fill rates, and CSV exports'
            : 'Báo cáo phân bổ doanh thu chi tiết, hiệu suất giảng dạy của HLV, tỷ lệ lấp đầy lớp học và xuất file CSV'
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
                  onClick={() => setRangeDays(option.value)}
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

            <button
              onClick={() => refetch()}
              disabled={isRefetching}
              className="p-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              title={isEn ? 'Refresh' : 'Làm mới'}
            >
              <ArrowsClockwise size={15} className={isRefetching ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      {/* ── Sub-navigation ── */}
      <AnalyticsNav />

      {/* ── Reports Content ── */}
      <div className="space-y-6 animate-in fade-in">
        {/* Action bar for Reports */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs">
          <div>
            <h3 className="font-bold text-base text-[var(--color-text-primary)] font-manrope">
              {isEn ? 'Business Intelligence & Operations Reports' : 'Báo cáo Vận hành & Doanh thu Studio'}
            </h3>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {isEn
                ? `Actual payments and sessions starting in the last ${rangeDays} days`
                : `Giao dịch và lớp bắt đầu trong ${rangeDays} ngày gần đây`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <a
              id="btn-export-revenue-csv"
              href={revenueExportAvailable ? `/api/analytics/reports?format=csv&type=revenue&days=${rangeDays}` : undefined}
              aria-disabled={!revenueExportAvailable}
              title={revenueExportAvailable ? undefined : (isEn ? 'Revenue data must be available and reconciled before export.' : 'Cần tải và đối soát dữ liệu doanh thu trước khi xuất.')}
              download
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--bg-surface)] text-xs font-bold text-[var(--color-text-primary)] no-underline ${revenueExportAvailable ? 'hover:bg-[var(--bg-surface-muted)] cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}
            >
              <DownloadSimple size={14} weight="bold" />
              <span>{isEn ? 'Export Revenue CSV' : 'Xuất Doanh thu CSV'}</span>
            </a>

            <a
              id="btn-export-teachers-csv"
              href={`/api/analytics/reports?format=csv&type=teachers&days=${rangeDays}`}
              download
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)] text-xs font-bold text-[var(--color-text-primary)] cursor-pointer no-underline"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>{isEn ? 'Export Teachers CSV' : 'Xuất HLV CSV'}</span>
            </a>

            <a
              id="btn-export-classes-csv"
              href={`/api/analytics/reports?format=csv&type=classes&days=${rangeDays}`}
              download
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-95 text-xs font-bold shadow-xs cursor-pointer no-underline"
            >
              <DownloadSimple size={14} weight="bold" />
              <span>{isEn ? 'Export Attendance CSV' : 'Xuất Điểm danh CSV'}</span>
            </a>
          </div>
        </div>

        {isError && <p role="alert">{isEn ? 'Could not load reports. Please try again.' : 'Chưa thể tải báo cáo. Vui lòng thử lại.'}</p>}
        {(reportsData?.cashReportReviewCount ?? 0) > 0 && (
          <p role="status" className="text-sm text-[var(--state-warning-text)]">
            {isEn ? `${reportsData!.cashReportReviewCount} receipts or refunds need reconciliation. Net totals and revenue CSV are unavailable.` : `${reportsData!.cashReportReviewCount} bản ghi thu hoặc hoàn cần đối soát. Chưa thể xác nhận thu ròng hoặc xuất CSV doanh thu.`}
          </p>
        )}
        {((reportsData?.excludedCurrencyPaymentCount ?? 0) > 0 || (reportsData?.excludedNonCashPaymentCount ?? 0) > 0) && (
          <p className="text-xs text-[var(--color-text-secondary)]">
            {isEn ? 'Cash totals exclude other or unknown currencies and gift card spending.' : 'Số thu ròng không cộng giao dịch khác/thiếu đơn vị tiền và lượt chi từ thẻ quà tặng.'}
          </p>
        )}

        {isLoading ? (
          <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
            {isEn ? 'Generating reports...' : 'Đang tổng hợp báo cáo...'}
          </div>
        ) : (
          <>
            {/* 1. Revenue Breakdown Table */}
            <div className="p-6 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-[var(--color-text-primary)] font-manrope">
                  {isEn ? '1. Revenue Breakdown by Category' : '1. Doanh thu Chi tiết theo Hạng mục Sản phẩm'}
                </h4>
                <span className="font-extrabold text-sm text-[var(--brand-primary)] font-manrope">
                  {reportsData?.totalRevenue == null ? '—' : formatMoney(reportsData.totalRevenue, reportsData.currency, locale)}
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-muted)] text-[var(--color-text-secondary)] font-bold border-b border-[var(--color-border)]">
                      <th className="p-3">{isEn ? 'Category' : 'Hạng mục'}</th>
                      <th className="p-3">{isEn ? 'Total Volume' : 'Doanh thu'}</th>
                      <th className="p-3">{isEn ? 'Share (%)' : 'Tỷ trọng (%)'}</th>
                      <th className="p-3 text-right">{isEn ? 'Transactions' : 'Số giao dịch'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {reportsData?.revenueBreakdown && reportsData.revenueBreakdown.length > 0 ? (
                      reportsData.revenueBreakdown.map((r, i) => (
                        <tr key={i} className="hover:bg-[var(--bg-surface-muted)]/50">
                          <td className="p-3 font-bold text-[var(--color-text-primary)]">
                            {isEn ? r.categoryEn : r.category}
                          </td>
                          <td className="p-3 font-extrabold font-manrope">
                            {r.amount == null ? '—' : formatMoney(r.amount, reportsData.currency, locale)}
                          </td>
                          <td className="p-3 font-semibold text-[var(--state-success-text)]">{r.percentage == null ? '—' : `${r.percentage}%`}</td>
                          <td className="p-3 text-right font-mono">
                            {r.txCount} {isEn ? 'transactions' : 'giao dịch'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-xs text-[var(--color-text-muted)]">
                          {isEn ? 'No revenue transactions recorded in this period' : 'Chưa có giao dịch doanh thu trong kỳ này'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. Instructor Utilization Report */}
            <div className="p-6 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs space-y-4">
              <h4 className="font-bold text-sm text-[var(--color-text-primary)] font-manrope">
                {isEn ? '2. Instructor Performance & Utilization Sheet' : '2. Hiệu suất & Tỷ lệ Tận dụng Giáo viên (Instructor Utilization)'}
              </h4>

              <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-muted)] text-[var(--color-text-secondary)] font-bold border-b border-[var(--color-border)]">
                      <th className="p-3">{isEn ? 'Instructor' : 'Giáo viên / HLV'}</th>
                      <th className="p-3">{isEn ? 'Role' : 'Chuyên môn'}</th>
                      <th className="p-3">{isEn ? 'Sessions Coached' : 'Số ca dạy'}</th>
                      <th className="p-3">{isEn ? 'Unique Students' : 'Số học viên'}</th>
                      <th className="p-3">{isEn ? 'Revenue Generated' : 'Doanh thu đem lại'}</th>
                      <th className="p-3 text-right">{isEn ? 'Utilization Rate' : 'Tỷ lệ tận dụng'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {reportsData?.teacherPerformance && reportsData.teacherPerformance.length > 0 ? (
                      reportsData.teacherPerformance.map((t) => (
                        <tr key={t.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                          <td className="p-3 font-bold text-[var(--color-text-primary)] font-manrope">{t.name}</td>
                          <td className="p-3 text-[var(--color-text-secondary)]">{t.role}</td>
                          <td className="p-3 font-mono font-bold text-[var(--brand-primary)]">
                            {t.sessionsTaught} {isEn ? 'sessions' : 'buổi'}
                          </td>
                          <td className="p-3 font-mono">
                            {t.uniqueStudents} {isEn ? 'members' : 'học viên'}
                          </td>
                          <td className="p-3 font-extrabold font-manrope">
                            {t.revenueGenerated == null || !reportsData?.currency ? '—' : formatMoney(t.revenueGenerated, reportsData.currency, locale)}
                          </td>
                          <td className="p-3 text-right">
                            <span className="px-2 py-0.5 rounded-full font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)]">
                              {t.utilizationRate == null ? '—' : `${t.utilizationRate}%`}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-xs text-[var(--color-text-muted)]">
                          {isEn ? 'No instructor sessions recorded in this period' : 'Chưa có ca dạy của giáo viên trong kỳ này'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 3. Class Attendance & Fill Rate */}
            <div className="p-6 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs space-y-4">
              <h4 className="font-bold text-sm text-[var(--color-text-primary)] font-manrope">
                {isEn ? '3. Class Attendance & Fill Rate Sheet' : '3. Tỷ lệ Lấp đầy Lớp học & Điểm danh (Class Fill Rate)'}
              </h4>

              <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-muted)] text-[var(--color-text-secondary)] font-bold border-b border-[var(--color-border)]">
                      <th className="p-3">{isEn ? 'Class Name' : 'Tên lớp học'}</th>
                      <th className="p-3">{isEn ? 'Capacity' : 'Sức chứa'}</th>
                      <th className="p-3">{isEn ? 'Booked' : 'Đã đặt'}</th>
                      <th className="p-3">{isEn ? 'Attended' : 'Thực tế tham gia'}</th>
                      <th className="p-3 text-right">{isEn ? 'Fill Rate %' : 'Tỷ lệ lấp đầy'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {reportsData?.classAttendance && reportsData.classAttendance.length > 0 ? (
                      reportsData.classAttendance.map((c) => (
                        <tr key={c.id} className="hover:bg-[var(--bg-surface-muted)]/50">
                          <td className="p-3 font-bold text-[var(--color-text-primary)] font-manrope">{c.name}</td>
                          <td className="p-3 font-mono">{c.capacity ?? '—'}</td>
                          <td className="p-3 font-mono font-bold">{c.booked}</td>
                          <td className="p-3 font-mono text-[var(--state-success-text)] font-bold">{c.attended}</td>
                          <td className="p-3 text-right">
                            <span className="px-2 py-0.5 rounded-full font-bold bg-[var(--brand-surface)] text-[var(--brand-text)]">
                              {c.fillRatePct === null ? '—' : `${c.fillRatePct}%`}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-xs text-[var(--color-text-muted)]">
                          {isEn ? 'No class schedules recorded in this period' : 'Chưa có lịch lớp trong kỳ này'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default function BusinessReportsPage() {
  const locale = useLocale()
  const isEn = locale === 'en'

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
          {isEn ? 'Loading reports...' : 'Đang tải báo cáo...'}
        </div>
      }
    >
      <BusinessReportsContent />
    </Suspense>
  )
}
