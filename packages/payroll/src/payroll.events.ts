/**
 * packages/payroll/src/payroll.events.ts
 *
 * Domain events cho payroll — publish qua @stuvin/events EventBus.
 *
 * PayrollPeriodCalculatedEvent — kỳ lương đã tính xong, chờ admin duyệt.
 *   → Subscriber: audit/, notification/ (báo admin xem xét)
 *
 * PayrollPeriodLockedEvent — kỳ lương đã duyệt, bất biến.
 *   → Subscriber: audit/ (immutable financial record)
 */

import { EventBus } from '@stuvin/events'

export interface PayrollPeriodCalculatedPayload {
  organizationId: string
  periodId: string
  period: string          // "2026-08"
  recordCount: number     // số giáo viên đã tính
  totalAmount: number     // tổng lương toàn org trong kỳ
  processedBy: string     // userId hoặc 'system:payroll-worker'
  calculatedAt: string    // ISO string
}

export interface PayrollPeriodLockedPayload {
  organizationId: string
  periodId: string
  period: string
  approvedBy: string
  lockedAt: string
}

export class PayrollEvents {
  constructor(private readonly eventBus: EventBus) {}

  async publishPeriodCalculated(payload: PayrollPeriodCalculatedPayload): Promise<void> {
    await this.eventBus.publish({
      type: 'payroll.period.calculated',
      organizationId: payload.organizationId,
      actorId: payload.processedBy,
      timestamp: new Date(),
      payload,
    })
  }

  async publishPeriodLocked(payload: PayrollPeriodLockedPayload): Promise<void> {
    await this.eventBus.publish({
      type: 'payroll.period.locked',
      organizationId: payload.organizationId,
      actorId: payload.approvedBy,
      timestamp: new Date(),
      payload,
    })
  }
}
