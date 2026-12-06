/**
 * reconciliation-worker.ts — BullMQ Worker and Cron Scheduler for Finance Reconciliation
 *
 * Cadence: every 5 minutes (cron: every 5 min)
 * Stable Job ID: "finance-reconciliation-cron" (prevents duplicate scheduling across worker restarts)
 * Retry policy: 3 attempts with exponential backoff
 */

import { Queue, Worker, Job } from 'bullmq'
import { PrismaClient } from '@prisma/client'
import { ReconciliationJob, InvoiceRepository } from '@stuvin/finance'
import { createTenantDb } from '@stuvin/db'
import { enqueuePaidClassCheckoutRecovery } from './class-payment-fulfillment'
import { expireDueClassCheckouts } from './checkout-expiry'
import { expireDuePosOrders, settlePaidPosOrders } from './pos-settlement'

export const RECONCILIATION_QUEUE_NAME = 'finance-reconciliation'
export const RECONCILIATION_CRON_JOB_ID = 'finance-reconciliation-cron'
export const RECONCILIATION_CRON_PATTERN = '*/5 * * * *' // Every 5 minutes

export interface ReconciliationJobPayload {
  organizationId?: string
  batchSize?: number
}

/**
 * scheduleReconciliationCron — enqueues the 5-minute recurring job into BullMQ.
 * Uses a stable jobId to prevent duplicate registration when multiple instances restart.
 */
export async function scheduleReconciliationCron(queue: Queue<ReconciliationJobPayload>) {
  console.log(`[reconcile-scheduler] Registering cron job "${RECONCILIATION_CRON_JOB_ID}" (${RECONCILIATION_CRON_PATTERN})...`)
  
  await queue.add(
    'reconcile-unmatched-enrollments',
    {},
    {
      jobId: RECONCILIATION_CRON_JOB_ID,
      repeat: {
        pattern: RECONCILIATION_CRON_PATTERN,
      },
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 5000,
      },
    },
  )
}

/**
 * processReconciliationJob — core execution handler.
 * Called by BullMQ worker processor or unit test harness.
 */
export async function processReconciliationJob(
  job: Job<ReconciliationJobPayload>,
  prisma: PrismaClient,
  customInvoiceRepo?: InvoiceRepository,
): Promise<{ scanned: number; created: number; skipped: number; errors: number }> {
  const { organizationId, batchSize = 100 } = job.data
  console.log(`[reconcile-worker] Starting job ${job.id} (org: ${organizationId ?? 'ALL'})`)

  const runner = new ReconciliationJob(prisma)
  let stats: { scanned: number; created: number; skipped: number; errors: number }

  if (organizationId) {
    const invoiceRepo = customInvoiceRepo ?? new InvoiceRepository(createTenantDb(organizationId) as never)
    stats = await runner.runForOrganization(organizationId, invoiceRepo, batchSize)
  } else {
    stats = await runner.runSystemWide(
      (orgId) => customInvoiceRepo ?? new InvoiceRepository(createTenantDb(orgId) as never),
      batchSize,
    )
  }

  console.log(
    `[reconcile-worker] Finished job ${job.id}: Scanned=${stats.scanned}, Created=${stats.created}, Skipped=${stats.skipped}, Errors=${stats.errors}`,
  )

  const classRecovery = await enqueuePaidClassCheckoutRecovery(prisma, { organizationId, batchSize })
  console.log(`[reconcile-worker] Paid class recovery: scanned=${classRecovery.scanned}, enqueued=${classRecovery.enqueued}, skipped=${classRecovery.skipped}, errors=${classRecovery.errors}`)
  const checkoutExpiry = await expireDueClassCheckouts(prisma, { organizationId, batchSize })
  console.log(`[reconcile-worker] Due class checkouts: scanned=${checkoutExpiry.scanned}, expired=${checkoutExpiry.expired}, skipped=${checkoutExpiry.skipped}, errors=${checkoutExpiry.errors}`)
  const posSettlement = await settlePaidPosOrders(prisma, { organizationId, batchSize })
  console.log(`[reconcile-worker] Paid POS orders: scanned=${posSettlement.scanned}, completed=${posSettlement.completed}, skipped=${posSettlement.skipped}, errors=${posSettlement.errors}`)
  const posExpiry = await expireDuePosOrders(prisma, { organizationId, batchSize })
  console.log(`[reconcile-worker] Due POS orders: scanned=${posExpiry.scanned}, expired=${posExpiry.expired}, skipped=${posExpiry.skipped}, errors=${posExpiry.errors}`)
  if (stats.errors > 0 || classRecovery.errors > 0 || checkoutExpiry.errors > 0 || posSettlement.errors > 0 || posExpiry.errors > 0) {
    throw new Error(`Reconciliation completed with ${stats.errors} invoice errors, ${classRecovery.errors} class recovery errors, ${checkoutExpiry.errors} checkout expiry errors, ${posSettlement.errors} POS settlement errors, and ${posExpiry.errors} POS expiry errors`)
  }

  return stats
}

/**
 * createReconciliationWorker — initializes BullMQ Worker process
 */
export function createReconciliationWorker(
  prisma: PrismaClient,
  redisConnectionOptions: unknown,
) {
  return new Worker<ReconciliationJobPayload>(
    RECONCILIATION_QUEUE_NAME,
    async (job) => {
      return processReconciliationJob(job, prisma)
    },
    {
      connection: redisConnectionOptions as never,
      concurrency: 1, // Single worker thread to avoid lock contention
    },
  )
}
