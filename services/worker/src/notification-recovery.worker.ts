/** Rebuild notification dispatch jobs from committed PostgreSQL delivery records. */
import { createHash } from 'node:crypto'
import { Queue, Worker, type ConnectionOptions } from 'bullmq'
import { platformPrisma, type PrismaClient } from '@stuvin/db'
import { NotificationRecoveryJob } from '@stuvin/notification'
import type { NotificationDeliveryJobPayload } from './notification-worker'
import { QUEUE_NAMES, QUEUE_SPECIFICATIONS, CRON_JOB_IDS, CRON_PATTERNS } from './queue-registry'

export async function enqueueNotificationDelivery(
  queue: Queue<NotificationDeliveryJobPayload>, organizationId: string, deliveryId: string, updatedAt: Date,
): Promise<void> {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.NOTIFICATION_DELIVERY]
  const version = updatedAt.toISOString()
  const jobId = createHash('sha256').update(`${organizationId}\0${deliveryId}\0${version}`).digest('hex')
  await queue.add(spec.jobName, { organizationId, deliveryId, expectedUpdatedAt: version }, {
    jobId, attempts: spec.maxAttempts, backoff: { type: spec.backoffType, delay: spec.backoffDelayMs },
    removeOnComplete: true, removeOnFail: { age: 7 * 24 * 60 * 60, count: 1000 },
  })
}

export async function processNotificationRecoveryJob(
  queue: Queue<NotificationDeliveryJobPayload>, db: Pick<PrismaClient, 'notificationDelivery'> = platformPrisma,
  options: { organizationId?: string } = {},
) {
  const result = await new NotificationRecoveryJob(db).runSystemWide(
    (organizationId, deliveryId, updatedAt) => enqueueNotificationDelivery(queue, organizationId, deliveryId, updatedAt),
    { pendingAgeMinutes: 0, limitPerBatch: 100, ...options },
  )
  if (result.errors) throw new Error(`Failed to enqueue ${result.errors} of ${result.scanned} notification recovery jobs`)
  return result
}

export function createNotificationRecoveryWorker(
  db: PrismaClient, connection: ConnectionOptions, deliveryQueue: Queue<NotificationDeliveryJobPayload>,
) {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.NOTIFICATION_RECOVERY]
  const recordRun = async (startedAt: number, status: 'OK' | 'FAILED', enqueued: number) => {
    const now = new Date()
    const observation = {
      lastRunAt: now, nextExpectedRunAt: new Date(now.getTime() + 30_000),
      durationMs: Date.now() - startedAt, status,
      lastError: status === 'FAILED' ? 'Notification recovery execution failed' : null,
      ...(status === 'OK' ? { lastSuccessAt: now } : {}),
      metadata: { processedMetric: 'deliveries_enqueued', source: 'notification-recovery-worker' },
    }
    await db.platformScheduledJob.upsert({
      where: { key: CRON_JOB_IDS.NOTIFICATION_RECOVERY },
      create: {
        key: CRON_JOB_IDS.NOTIFICATION_RECOVERY, name: 'Khôi phục hàng đợi thông báo',
        schedule: CRON_PATTERNS.NOTIFICATION_RECOVERY, subsystem: 'MESSAGING', ...observation,
        processedCount: enqueued, failureCount: status === 'FAILED' ? 1 : 0,
      },
      update: {
        ...observation, processedCount: { increment: enqueued }, failureCount: { increment: status === 'FAILED' ? 1 : 0 },
      },
    })
  }
  return new Worker(QUEUE_NAMES.NOTIFICATION_RECOVERY, async () => {
    const startedAt = Date.now()
    try {
      const result = await processNotificationRecoveryJob(deliveryQueue, db)
      await recordRun(startedAt, 'OK', result.reEnqueued)
      return result
    } catch (error) {
      await recordRun(startedAt, 'FAILED', 0)
      throw error
    }
  }, {
    connection, concurrency: spec.concurrency, lockDuration: spec.lockDurationMs, prefix: deliveryQueue.opts.prefix,
  })
}

export async function scheduleNotificationRecoveryCron(queue: Queue): Promise<void> {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.NOTIFICATION_RECOVERY]
  await queue.add(spec.jobName, {}, {
    jobId: CRON_JOB_IDS.NOTIFICATION_RECOVERY, repeat: { pattern: CRON_PATTERNS.NOTIFICATION_RECOVERY },
    attempts: spec.maxAttempts, backoff: { type: spec.backoffType, delay: spec.backoffDelayMs },
    removeOnComplete: true, removeOnFail: { age: 7 * 24 * 60 * 60, count: 1000 },
  })
}
