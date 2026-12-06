/**
 * services/worker/src/inbox-delivery-poller.worker.ts — Inbox Outbound Delivery Sweeper Daemon
 *
 * Implements MSG-R1-002:
 * 1. Sweeps stuck PENDING and expired PROCESSING deliveries from `inbox_message_deliveries`.
 * 2. Scans across active organizations with pending outbound messages.
 * 3. Dispatches via InboxDeliveryService with atomic leasing and exponential backoff.
 * 4. Schedules canonical recurring cron (every 30 seconds).
 */

import { Queue, Worker, Job, type ConnectionOptions } from 'bullmq'
import { PrismaClient, platformPrisma } from '@stuvin/db'
import { InboxDeliveryService } from '@stuvin/inbox'
import {
  QUEUE_NAMES,
  CRON_JOB_IDS,
  CRON_PATTERNS,
  QUEUE_SPECIFICATIONS,
} from './queue-registry'

export const INBOX_DELIVERY_POLLER_QUEUE_NAME = QUEUE_NAMES.INBOX_DELIVERY_POLLER
export const INBOX_DELIVERY_POLLER_CRON_JOB_ID = CRON_JOB_IDS.INBOX_DELIVERY_POLLER
export const INBOX_DELIVERY_POLLER_CRON_PATTERN = CRON_PATTERNS.INBOX_DELIVERY_POLLER

export interface InboxDeliveryPollerStats {
  scannedOrgs: number
  processedDeliveries: number
}

/**
 * Sweeps pending and expired deliveries across organizations.
 */
export async function processInboxDeliveryPollerJob(
  job: Job,
  prisma: PrismaClient = platformPrisma,
  deliveryService?: InboxDeliveryService,
): Promise<InboxDeliveryPollerStats> {
  const service = deliveryService || new InboxDeliveryService()
  const workerId = `worker-poller-${job.id || Date.now()}`
  const now = new Date()

  // 1. Identify all tenant organizations with pending or expired deliveries
  const pendingOrgs = await prisma.inboxMessageDelivery.findMany({
    where: {
      OR: [
        { state: 'PENDING' },
        { state: 'PROCESSING', lockedUntil: { lt: now } },
      ],
    },
    select: { organizationId: true },
    distinct: ['organizationId'],
    take: 50,
  })

  let totalProcessed = 0

  // 2. Process pending deliveries per organization
  for (const org of pendingOrgs) {
    try {
      const results = await service.processPendingDeliveries(
        {
          organizationId: org.organizationId,
          userId: 'system-inbox-delivery-poller',
        },
        workerId,
      )
      totalProcessed += results.length
    } catch (err) {
      console.error(
        `[inbox-delivery-poller] Error processing deliveries for org ${org.organizationId}:`,
        err,
      )
    }
  }

  return {
    scannedOrgs: pendingOrgs.length,
    processedDeliveries: totalProcessed,
  }
}

/**
 * Schedules the recurring BullMQ cron for the inbox delivery sweeper.
 */
export async function scheduleInboxDeliveryPollerCron(queue: Queue): Promise<void> {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.INBOX_DELIVERY_POLLER]

  await queue.add(
    spec.jobName,
    {},
    {
      jobId: INBOX_DELIVERY_POLLER_CRON_JOB_ID,
      repeat: {
        pattern: INBOX_DELIVERY_POLLER_CRON_PATTERN,
      },
      attempts: spec.maxAttempts,
      backoff: {
        type: spec.backoffType,
        delay: spec.backoffDelayMs,
      },
      removeOnComplete: true,
      removeOnFail: false,
    },
  )
}

/**
 * Factory creating the BullMQ Worker for inbox delivery sweeping.
 */
export function createInboxDeliveryPollerWorker(
  prisma: PrismaClient = platformPrisma,
  redisOptions: ConnectionOptions,
): Worker {
  const spec = QUEUE_SPECIFICATIONS[QUEUE_NAMES.INBOX_DELIVERY_POLLER]

  return new Worker(
    INBOX_DELIVERY_POLLER_QUEUE_NAME,
    async (job: Job) => {
      return processInboxDeliveryPollerJob(job, prisma)
    },
    {
      connection: redisOptions,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
    },
  )
}
