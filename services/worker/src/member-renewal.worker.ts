/**
 * services/worker/src/member-renewal.worker.ts — Canonical Recurring Billing Worker for Domain A
 *
 * Implements R4B-1 Invariants:
 * 1. Scheduled manual recurring execution: nextBillingAt <= asOf.
 * 2. Only Domain A Manual collections: BANK_TRANSFER, MANUAL_INVOICE.
 * 3. Absolute Safety Rule: Zero synthetic payments, zero card auto-charges (SCHEDULER_SYNTHETIC_PAYMENT_COUNT = 0).
 * 4. Concurrency & Idempotency: Single execution authority via MemberSubscriptionService.processManualRenewal.
 * 5. Deterministic obligations: Creates MemberSubscriptionPeriod, Invoice, and VietQR payment code.
 */

import { Queue, Worker, Job, type ConnectionOptions } from 'bullmq'
import { PrismaClient, prisma as defaultPrisma, platformPrisma } from '@stuvin/db'
import { MemberSubscriptionService } from '@stuvin/finance'
import {
  QUEUE_NAMES,
  CRON_JOB_IDS,
  CRON_PATTERNS,
  QUEUE_SPECIFICATIONS,
} from './queue-registry'

export const MEMBER_RENEWAL_QUEUE_NAME = QUEUE_NAMES.MEMBER_RENEWAL
export const MEMBER_RENEWAL_CRON_JOB_ID = CRON_JOB_IDS.MEMBER_RENEWAL
export const MEMBER_RENEWAL_CRON_PATTERN = CRON_PATTERNS.MEMBER_RENEWAL

export interface MemberRenewalPayload {
  organizationId?: string | undefined
  asOf?: string | undefined // ISO string
}

export interface MemberRenewalStats {
  scanned: number
  created: number
  alreadyExists: number
  skippedPaused: number
  skippedCanceled: number
  skippedNotDue: number
  zeroPriceActivated: number
  zeroPriceSettled: number
  activated: number
  errors: number
}

/**
 * Registers recurring manual renewal cron in BullMQ.
 * Stable jobId prevents duplicate scheduling across horizontal worker replicas.
 */
export async function scheduleMemberRenewalCron(queue: Queue<MemberRenewalPayload>): Promise<void> {
  console.log(
    `[member-renewal-scheduler] Registering cron job "${MEMBER_RENEWAL_CRON_JOB_ID}" (${MEMBER_RENEWAL_CRON_PATTERN})...`,
  )
  await queue.add(
    'process-due-member-renewals',
    {},
    {
      jobId: MEMBER_RENEWAL_CRON_JOB_ID,
      repeat: { pattern: MEMBER_RENEWAL_CRON_PATTERN },
      attempts: QUEUE_SPECIFICATIONS[MEMBER_RENEWAL_QUEUE_NAME]!.maxAttempts,
      backoff: {
        type: QUEUE_SPECIFICATIONS[MEMBER_RENEWAL_QUEUE_NAME]!.backoffType,
        delay: QUEUE_SPECIFICATIONS[MEMBER_RENEWAL_QUEUE_NAME]!.backoffDelayMs,
      },
    },
  )
}

/**
 * Processes due Domain A manual subscriptions.
 */
export async function processMemberRenewalJob(
  job: Job<MemberRenewalPayload>,
  prismaClient: PrismaClient = platformPrisma,
  runtimeClient: PrismaClient = defaultPrisma,
): Promise<MemberRenewalStats> {
  const { organizationId, asOf: asOfStr } = job.data || {}
  const asOf = asOfStr ? new Date(asOfStr) : new Date()

  console.log(`[member-renewal-worker] Starting job ${job.id} (org: ${organizationId ?? 'SYSTEM-WIDE'}, asOf: ${asOf.toISOString()})`)

  const stats: MemberRenewalStats = {
    scanned: 0,
    created: 0,
    alreadyExists: 0,
    skippedPaused: 0,
    skippedCanceled: 0,
    skippedNotDue: 0,
    zeroPriceActivated: 0,
    zeroPriceSettled: 0,
    activated: 0,
    errors: 0,
  }

  const subscriptionService = new MemberSubscriptionService(runtimeClient, prismaClient)

  // 1. Query all due Domain A manual subscriptions (with renewal lead time)
  const dueSubscriptions = await subscriptionService.queryDueManualSubscriptions({
    organizationId,
    asOf,
    limit: 100,
  })

  stats.scanned = dueSubscriptions.length
  console.log(`[member-renewal-worker] Found ${dueSubscriptions.length} due manual subscriptions to process`)

  // 2. Process each subscription through canonical authority (DOMAIN_A_RECURRING_EXECUTION_AUTHORITY_COUNT = 1)
  for (const sub of dueSubscriptions) {
    try {
      const result = await subscriptionService.processManualRenewal({
        organizationId: sub.organizationId,
        memberSubscriptionId: sub.id,
        asOf,
      })

      switch (result.outcome) {
        case 'CREATED':
          stats.created++
          console.log(
            `[member-renewal-worker] Created period & invoice for sub ${sub.id}: inv=${result.invoice?.id}, code=${result.invoice?.paymentCode}`,
          )
          break
        case 'ALREADY_EXISTS':
          stats.alreadyExists++
          break
        case 'SKIPPED_PAUSED':
          stats.skippedPaused++
          break
        case 'SKIPPED_CANCELED':
          stats.skippedCanceled++
          break
        case 'SKIPPED_NOT_DUE':
          stats.skippedNotDue++
          break
        case 'ZERO_PRICE_SETTLED':
          stats.zeroPriceSettled++
          break
        case 'ZERO_PRICE_ACTIVATED':
          stats.zeroPriceActivated++
          console.log(`[member-renewal-worker] Zero-price renewed sub ${sub.id}`)
          break
      }
    } catch (err) {
      stats.errors++
      console.error(`[member-renewal-worker] Error processing renewal for sub ${sub.id}:`, err)
    }
  }

  // 3. Scan and activate all due settled periods (periodStart <= asOf)
  try {
    const activationResult = await subscriptionService.activateDueSettledPeriods({
      organizationId,
      asOf,
      limit: 100,
    })
    stats.activated = activationResult.activated
    stats.errors += activationResult.errors
    if (activationResult.activated > 0) {
      console.log(`[member-renewal-worker] Activated ${activationResult.activated} due settled periods`)
    }
  } catch (err) {
    stats.errors++
    console.error('[member-renewal-worker] Error activating due settled periods:', err)
  }

  if (stats.errors > 0) {
    // BullMQ must retain the failure and apply its configured retry/backoff.
    // Already committed periods are protected by the domain idempotency keys.
    throw new Error(`Member renewal requires retry or reconciliation (${stats.errors} errors)`)
  }
  console.log(`[member-renewal-worker] Finished job ${job.id}:`, stats)
  return stats
}

/**
 * Creates BullMQ worker instance for member renewal queue.
 */
export function createMemberRenewalWorker(
  prismaClient: PrismaClient,
  connectionOptions: ConnectionOptions,
): Worker {
  const spec = QUEUE_SPECIFICATIONS[MEMBER_RENEWAL_QUEUE_NAME]!

  return new Worker<MemberRenewalPayload, MemberRenewalStats>(
    MEMBER_RENEWAL_QUEUE_NAME,
    async (job) => {
      return await processMemberRenewalJob(job, prismaClient)
    },
    {
      connection: connectionOptions,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
    },
  )
}
