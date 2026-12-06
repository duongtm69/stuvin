/**
 * notification-recovery.job.ts — Durable Recovery Job for Pending Deliveries (Option B)
 *
 * Scenarios:
 * 1. DB commit succeeds (Notification & NotificationDelivery PENDING created in DB).
 * 2. queue.add() fails, Redis is temporarily down, or worker process crashes before claiming.
 *
 * Recovery Action:
 * Periodically scans PENDING deliveries older than threshold (e.g., 2 minutes).
 * Re-enqueues by delivery revision so an operator retry is not blocked by a retained old job.
 * Expired external leases are dispatched for reconciliation, never blindly resent.
 * Discovery uses the privileged platform client; the consumer executes with tenant RLS.
 */

import type { PrismaClient } from '@stuvin/db'

export interface EnqueueDeliveryCallback {
  (organizationId: string, deliveryId: string, updatedAt: Date): Promise<void>
}

export interface RecoveryJobOptions {
  organizationId?: string
  pendingAgeMinutes?: number // Default: 2 minutes
  limitPerBatch?: number     // Default: 100
}

export class NotificationRecoveryJob {
  constructor(private readonly db: Pick<PrismaClient, 'notificationDelivery'>) {}

  /**
   * runSystemWide — scans all organizations with stale PENDING deliveries,
   * creates tenant-scoped DB client for each organization, and re-enqueues deliveries.
   */
  async runSystemWide(
    enqueueFn: EnqueueDeliveryCallback,
    options: RecoveryJobOptions = {},
  ): Promise<{ scanned: number; reEnqueued: number; errors: number }> {
    const ageMinutes = options.pendingAgeMinutes ?? 2
    const limit = options.limitPerBatch ?? 100
    if (!Number.isFinite(ageMinutes) || ageMinutes < 0 || ageMinutes > 1440
      || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid notification recovery batch options')
    const thresholdDate = new Date(Date.now() - ageMinutes * 60 * 1000)
    const now = new Date()

    let scanned = 0
    let reEnqueued = 0
    let errors = 0

    // Find all stale PENDING and PROCESSING deliveries across organizations
    // Using updatedAt for recent state activity check, and scheduledAt <= now for scheduled deliveries
    const staleDeliveries = await this.db.notificationDelivery.findMany({
      where: {
        ...(options.organizationId ? { organizationId: options.organizationId } : {}),
        scheduledAt: { lte: now },
        notification: { deletedAt: null, NOT: { type: { startsWith: 'WEBHOOK_' } } },
        channel: { not: 'WEBHOOK' },
        OR: [
          { status: 'PENDING', updatedAt: { lte: thresholdDate } },
          { status: 'PROCESSING', leaseExpiresAt: { lt: now } },
          { status: 'PROCESSING', leaseExpiresAt: null, updatedAt: { lte: new Date(now.getTime() - 30_000) } },
        ],
      },
      select: { id: true, organizationId: true, updatedAt: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    })

    scanned = staleDeliveries.length
    if (scanned === 0) {
      return { scanned: 0, reEnqueued: 0, errors: 0 }
    }

    console.log(`[notification-recovery] Found ${scanned} stale PENDING/PROCESSING deliveries (updated older than ${ageMinutes}m). Re-enqueueing...`)

    for (const delivery of staleDeliveries) {
      try {
        await enqueueFn(delivery.organizationId, delivery.id, delivery.updatedAt)
        reEnqueued++
      } catch (err) {
        errors++
        console.error(`[notification-recovery] Failed to re-enqueue delivery ${delivery.id} (org: ${delivery.organizationId}):`, err)
      }
    }

    return { scanned, reEnqueued, errors }
  }
}
