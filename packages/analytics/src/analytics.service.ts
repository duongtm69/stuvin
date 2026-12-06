/**
 * packages/analytics/src/analytics.service.ts
 *
 * Service cung cấp các chỉ số vận hành (KPIs), snapshot hàng ngày, doanh thu và Dunning Operations cho Studio Dashboard.
 */

import { type Prisma, withTenantContext } from '@stuvin/db'
import { readLiveAnalyticsReport } from './live-report'
import { computeVerifiedDailySnapshot } from './snapshot-report'
import { readDashboardKpis } from './dashboard-kpis'

export class AnalyticsService {
  /**
   * Tính toán và lưu trữ snapshot chỉ số vận hành hàng ngày (DailyMetricSnapshot).
   */
  async computeDailySnapshot(organizationId: string, date: Date | string = new Date(), dayOffset = 0) {
    return computeVerifiedDailySnapshot(organizationId, date, dayOffset)
  }

  /** Read current journal and observed events; legacy Float snapshot money is never a report source. */
  async getDashboardMetrics(organizationId: string, query: { from: Date; to: Date }) {
    return withTenantContext(organizationId, tx => readLiveAnalyticsReport(tx, { organizationId, ...query }),
      undefined, { isolationLevel: 'RepeatableRead' })
  }

  /** Reads operational counters and recorded cash in one tenant snapshot. */
  async getDashboardKpis(organizationId: string, authorize?: (tx: Prisma.TransactionClient) => Promise<void>) {
    return withTenantContext(organizationId, async tx => {
      if (authorize) await authorize(tx)
      return readDashboardKpis(tx, organizationId)
    }, undefined, { isolationLevel: 'RepeatableRead' })
  }
}
