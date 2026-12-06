import type { LiveAnalyticsReport } from './live-report'

export type MetricSummary = LiveAnalyticsReport['summary']
export type TrendDataPoint = LiveAnalyticsReport['trends'][number]
export type DashboardMetricsResult = LiveAnalyticsReport

export interface ComputeSnapshotData {
  totalRevenue: string | number
  newCustomers: number
  attendanceCount: number
  activeMemberships: number
  churnedCustomers: number
  conversionRate: number
  extraMetrics?: Record<string, unknown> | undefined
}
