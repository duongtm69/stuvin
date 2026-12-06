import { Prisma } from '@stuvin/db'

/** Shared eligibility for tenant scans and the global ID-only Worker scan. */
export function marketingAutomationOutboxDueWhere(now: Date): Prisma.OutboxEventWhereInput {
  return {
    eventType: 'marketing.automation.send_email',
    processedAt: null,
    status: { in: ['PENDING', 'RETRY', 'PROCESSING'] },
    OR: [
      { AND: [
        { payload: { path: ['deliveryState'], equals: 'PENDING' } },
        { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
      ] },
      { AND: [
        { payload: { path: ['deliveryState'], equals: 'PROCESSING' } },
        { OR: [
          { payload: { path: ['lockedUntil'], lte: now.toISOString() } },
          { payload: { path: ['lockedUntil'], equals: Prisma.AnyNull } },
        ] },
      ] },
    ],
  }
}
