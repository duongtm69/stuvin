/** Real React server rendering with declared query/mutation fixtures; no database or browser-flow certification. */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  tab: 'overview', locale: 'vi', failed: false, aiError: null as Error | null, snapshotError: null as Error | null, mutations: 0,
  report: {} as Record<string, unknown>, performers: {} as Record<string, unknown>, business: {} as Record<string, unknown>,
}))
vi.mock('react', async original => ({
  ...(await original<typeof import('react')>()),
  useState: (value: unknown) => [value === 'overview' ? state.tab : value, () => undefined],
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: () => undefined }), usePathname: () => '/analytics', useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', () => ({ useLocale: () => state.locale }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: async () => undefined }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ isLoading: false, isError: state.failed,
    data: state.failed ? undefined : queryKey[0] === 'analytics-reports-performers' ? { data: state.performers } : queryKey[0] === 'analytics-reports' ? { data: state.business } : state.report }),
  useMutation: () => ({ isPending: false, error: state.mutations++ % 2 === 0 ? state.snapshotError : state.aiError, mutate: () => undefined, reset: () => undefined }),
}))
import AnalyticsPage from '../app/(dashboard)/analytics/page'
import BusinessReportsPage from '../app/(dashboard)/analytics/reports/page'

describe('Analytics page never invents business records or unknown metrics', () => {
  beforeEach(() => {
    Object.assign(state, { tab: 'overview', locale: 'vi', failed: false, aiError: null, snapshotError: null, mutations: 0,
      performers: { currency: 'USD', teacherPerformance: [], classAttendance: [] },
      business: { currency: 'USD', totalRevenue: '60', cashReportReviewCount: 0, excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 0, periodDays: 30, generatedAt: '2026-10-25T00:00:00Z', revenueBreakdown: [], teacherPerformance: [], classAttendance: [] },
      report: { currency: 'USD', timezone: 'America/New_York', cashReportReviewCount: 0,
        summary: { totalRevenue: '60', totalAttendance: 2, newCustomers: 1, activeMemberships: 1, revenueGrowthPct: null, attendanceGrowthPct: null, newCustomerGrowthPct: null, retentionRatePct: null, retentionGrowthPct: null },
        trends: [], engagement: { timezone: 'America/New_York', heatmap: [], cohorts: [], retention: { previousCustomers: 0, currentCustomers: 0, returningCustomers: 0, ratePct: null } } },
    })
  })
  const render = () => { state.mutations = 0; return renderToStaticMarkup(React.createElement(AnalyticsPage)) }
  it('renders an empty instructor/class report without named fallback people or revenue', () => {
    state.tab = 'performers'; const html = render()
    expect(html).not.toContain('Nguyễn Thu Trang'); expect(html).not.toContain('Pilates Reformer All-Levels')
    expect(html).toContain('Chưa có dữ liệu giáo viên'); expect(html).toContain('Chưa có dữ liệu lớp học')
  })
  it('keeps instructor money unknown and class attendance separate from invented per-visit revenue', () => {
    state.tab = 'performers'; state.performers = { currency: 'USD',
      teacherPerformance: [{ id: 'real_instructor', name: 'STUVIN instructor fixture', role: 'Teacher', sessionsTaught: 3, uniqueStudents: 2, revenueGenerated: null, utilizationRate: null }],
      classAttendance: [{ id: 'real_class', name: 'STUVIN class fixture', capacity: 5, booked: 2, attended: 2, fillRatePct: 40 }],
    }
    const html = render(); expect(html).toContain('STUVIN instructor fixture'); expect(html).toContain('STUVIN class fixture')
    expect(html).not.toContain('500.000'); expect(html).not.toContain('₫'); expect(html).not.toContain('★')
    expect(html).toContain('Lấp đầy 40%')
  })
  it('does not render a fixed retention percentage when the denominator is unavailable', () => {
    const html = render(); expect(html).not.toContain('86.4%'); expect(html).not.toContain('86,4%'); expect(html).not.toContain('4.2%')
  })
  it('shows missing heatmap observations instead of a synthetic matrix', () => {
    state.tab = 'heatmap'; const html = render()
    expect(html).not.toContain('98%'); expect(html).not.toContain('95%')
    expect(html).toContain('Chưa có dữ liệu khung giờ')
  })
  it('renders cohort observations from the response rather than fixed calendar months', () => {
    state.tab = 'cohort'
    const engagement = state.report.engagement as Record<string, unknown>
    engagement.cohorts = [{ month: '2026-09', newUsers: 2, months: [{ offset: 0, attendees: 1, ratePct: 50, complete: true },
      ...[1, 2, 3, 4].map(offset => ({ offset, attendees: null, ratePct: null, complete: false }))] }]
    const html = render(); expect(html).toContain('2026-09'); expect(html).toContain('50%'); expect(html).not.toContain('Tháng 1/2026')
  })
  it('shows a fetch failure without pretending unavailable metrics are recorded zero', () => {
    state.failed = true; const html = render()
    expect(html).toContain('role="alert"'); expect(html).toContain('Không thể tải dữ liệu phân tích')
    expect(html).not.toContain('0 ₫'); expect(html).not.toContain('Nguyễn Thu Trang')
  })
  it('surfaces an AI reconciliation error and snapshot failure', () => {
    state.aiError = new Error('Cần đối soát thu/hoàn trước khi tạo phân tích AI.'); state.snapshotError = new Error('Không thể tổng hợp số liệu.')
    const html = render(); expect(html).toContain('Cần đối soát thu/hoàn'); expect(html).toContain('Không thể tổng hợp số liệu.')
  })
  it('renders only the observed heatmap buckets and keeps unknown capacity unknown', () => {
    state.tab = 'heatmap'
    const engagement = state.report.engagement as Record<string, unknown>
    engagement.heatmap = [
      { weekday: 1, hour: 6, sessions: 1, capacity: 5, booked: 2, attended: 1, fillRatePct: 40 },
      { weekday: 2, hour: 6, sessions: 1, capacity: null, booked: 1, attended: 1, fillRatePct: null },
    ]
    const html = render(); expect(html).toContain('40%'); expect(html).toContain('2/5'); expect(html).toContain('1/—'); expect(html).not.toContain('98%')
  })
  it('keeps a negative refund day signed and does not draw zero as positive revenue', () => {
    state.locale = 'en'
    state.report.trends = [
      { date: '2026-10-01', revenue: '-40', gross: '0', refunded: '40', attendance: 0, cashReportReviewCount: 0 },
      { date: '2026-10-02', revenue: '0', gross: '0', refunded: '0', attendance: 0, cashReportReviewCount: 0 },
    ]
    const html = render(); expect(html).toContain('-$40.00'); expect(html).toContain('height:0%'); expect(html).not.toContain('height:8%')
  })
  it('renders English empty-state copy with the response currency', () => {
    state.locale = 'en'; state.tab = 'performers'
    const html = render(); expect(html).toContain('No instructor data.'); expect(html).toContain('No class data.'); expect(html).toContain('$60.00'); expect(html).not.toContain('₫')
  })
  it('performer classes keep unknown capacity and fill visible without a false zero percentage', () => {
    state.tab = 'performers'
    state.performers.classAttendance = [{ id: 'unknown_capacity', name: 'STUVIN capacity fixture', capacity: null, booked: 1, attended: 1, fillRatePct: null }]
    const html = render()
    expect(html).toContain('1/—'); expect(html).not.toContain('null%'); expect(html).not.toContain('Lấp đầy 0%')
  })
  it('business report class cells show unknown capacity and fill as unavailable', () => {
    state.business.classAttendance = [{ id: 'unknown_capacity', name: 'STUVIN capacity fixture', capacity: null, booked: 1, attended: 1, fillRatePct: null }]
    const html = renderToStaticMarkup(React.createElement(BusinessReportsPage))
    expect(html).toContain('font-mono">—</td>'); expect(html).not.toContain('null%'); expect(html).not.toContain('>0%<')
    expect(html).toContain('text-indigo-800">—</span>')
  })
  it('business report formats exact decimal totals and category amounts in the selected English locale', () => {
    state.locale = 'en'; state.business.totalRevenue = '1000000000000059.99'
    state.business.revenueBreakdown = [{ category: 'Hóa đơn thủ công', categoryEn: 'Manual invoices', amount: '1000000000000059.99', percentage: 100, txCount: 2 }]
    const html = renderToStaticMarkup(React.createElement(BusinessReportsPage))
    expect(html).toContain('$1,000,000,000,000,059.99'); expect(html).not.toContain('$1,000,000,000,000,060.00')
    expect(html).toContain('Manual invoices')
  })

})
