/**
 * services/worker/src/membership-unfreeze.worker.ts — Automatic Membership Unfreeze Cron Worker
 *
 * Implements R2-12 Invariants:
 * 1. Scheduled unfreeze check: endDate <= now AND status = 'ACTIVE'.
 * 2. Strict Invariant: Exactly one validUntil extension per freeze interval.
 * 3. Concurrent & Crash Protection: Atomic status transition guard; duplicate runs are no-ops.
 * 4. Manual Early Unfreeze Compatibility: If membership is already ACTIVE, freeze marks COMPLETED without second extension.
 * 5. Tenant Isolation: Wrapped in `withTenantContext(freeze.organizationId)`.
 */

import { Queue, Worker, Job } from 'bullmq'
import { PrismaClient, withTenantContext } from '@stuvin/db'
import {
  QUEUE_NAMES,
  CRON_JOB_IDS,
  CRON_PATTERNS,
  QUEUE_SPECIFICATIONS,
} from './queue-registry'

export const MEMBERSHIP_UNFREEZE_QUEUE_NAME = QUEUE_NAMES.MEMBERSHIP_UNFREEZE
export const MEMBERSHIP_UNFREEZE_CRON_JOB_ID = CRON_JOB_IDS.MEMBERSHIP_UNFREEZE
export const MEMBERSHIP_UNFREEZE_CRON_PATTERN = CRON_PATTERNS.MEMBERSHIP_UNFREEZE

export interface MembershipUnfreezePayload {
  organizationId?: string
}

export interface MembershipUnfreezeStats {
  scanned: number
  unfrozen: number
  extended: number
  skipped: number
  errors: number
}

/**
 * Registers daily unfreeze cron in BullMQ.
 * Stable jobId prevents duplicate scheduling across horizontal replicas.
 */
export async function scheduleMembershipUnfreezeCron(queue: Queue<MembershipUnfreezePayload>) {
  console.log(
    `[unfreeze-scheduler] Registering cron job "${MEMBERSHIP_UNFREEZE_CRON_JOB_ID}" (${MEMBERSHIP_UNFREEZE_CRON_PATTERN})...`,
  )
  await queue.add(
    'auto-unfreeze-expired-memberships',
    {},
    {
      jobId: MEMBERSHIP_UNFREEZE_CRON_JOB_ID,
      repeat: { pattern: MEMBERSHIP_UNFREEZE_CRON_PATTERN },
      attempts: QUEUE_SPECIFICATIONS[MEMBERSHIP_UNFREEZE_QUEUE_NAME]!.maxAttempts,
      backoff: {
        type: QUEUE_SPECIFICATIONS[MEMBERSHIP_UNFREEZE_QUEUE_NAME]!.backoffType,
        delay: QUEUE_SPECIFICATIONS[MEMBERSHIP_UNFREEZE_QUEUE_NAME]!.backoffDelayMs,
      },
    },
  )
}

/**
 * Processes unfreezing of expired membership pauses.
 */
export async function processMembershipUnfreezeJob(
  job: Job<MembershipUnfreezePayload>,
  prisma: PrismaClient,
): Promise<MembershipUnfreezeStats> {
  const { organizationId } = job.data || {}
  const now = new Date()

  console.log(`[unfreeze-worker] Starting job ${job.id} (org: ${organizationId ?? 'SYSTEM-WIDE'})`)

  const stats: MembershipUnfreezeStats = {
    scanned: 0,
    unfrozen: 0,
    extended: 0,
    skipped: 0,
    errors: 0,
  }

  // Find all ACTIVE freezes whose scheduled endDate has passed
  const expiredFreezes = await prisma.membershipFreeze.findMany({
    where: {
      status: 'ACTIVE',
      endDate: { lte: now },
      deletedAt: null,
      ...(organizationId ? { organizationId } : {}),
    },
    include: {
      membership: true,
    },
    orderBy: { endDate: 'asc' },
  })

  stats.scanned = expiredFreezes.length
  console.log(`[unfreeze-worker] Found ${expiredFreezes.length} active expired freezes to inspect`)

  for (const freeze of expiredFreezes) {
    try {
      if (!freeze.membership) {
        console.warn(`[unfreeze-worker] Freeze ${freeze.id} has no linked entitlement — skipping`)
        stats.skipped++
        continue
      }

      // Execute unfreeze transaction within tenant RLS context
      await withTenantContext(freeze.organizationId, async (tx) => {
        // 1. Atomic guard: re-verify freeze record inside transaction
        const currentFreeze = await tx.membershipFreeze.findFirst({
          where: {
            id: freeze.id,
            organizationId: freeze.organizationId,
            deletedAt: null,
          },
        })

        // If already completed/cancelled or already resumed, skip immediately
        if (!currentFreeze || currentFreeze.status !== 'ACTIVE' || currentFreeze.resumedAt !== null) {
          stats.skipped++
          return
        }

        // 2. Fetch current entitlement status
        const entitlement = await tx.entitlement.findFirst({
          where: {
            id: freeze.membershipId,
            organizationId: freeze.organizationId,
            deletedAt: null,
          },
        })

        if (!entitlement) {
          stats.skipped++
          return
        }

        // 3. Manual Early Unfreeze Compatibility:
        // If entitlement was already set to ACTIVE manually by staff, complete freeze record WITHOUT second extension
        if (entitlement.status === 'ACTIVE') {
          await tx.membershipFreeze.update({
            where: { id: freeze.id },
            data: { status: 'COMPLETED', resumedAt: now },
          })
          stats.skipped++
          return
        }

        // 4. Calculate exact frozen duration in milliseconds
        const startDate = freeze.startDate
        const endDate = freeze.endDate ?? now
        const frozenMs = Math.max(0, endDate.getTime() - startDate.getTime())
        const frozenDays = Math.ceil(frozenMs / (1000 * 60 * 60 * 24))

        // Invariant: Exact extension of validUntil
        const currentValidUntil = entitlement.validUntil ?? now
        const newValidUntil = new Date(currentValidUntil.getTime() + frozenMs)

        // 5. Atomic mutations:
        // a) Unfreeze entitlement and extend validity
        await tx.entitlement.update({
          where: { id: entitlement.id },
          data: {
            status: 'ACTIVE',
            validUntil: newValidUntil,
            version: { increment: 1 },
          },
        })

        // b) Mark freeze record as COMPLETED with resumedAt timestamp
        await tx.membershipFreeze.update({
          where: { id: freeze.id },
          data: {
            status: 'COMPLETED',
            resumedAt: now,
          },
        })

        // c) Idempotent customer notification
        const customerId = entitlement.customerId
        if (customerId) {
          const idempotencyKey = `unfreeze:${freeze.id}:completed`
          const existingNotif = await tx.notification.findFirst({
            where: {
              organizationId: freeze.organizationId,
              idempotencyKey,
            },
          })

          if (!existingNotif) {
            await tx.notification.create({
              data: {
                organizationId: freeze.organizationId,
                recipientUserId: customerId,
                type: 'MEMBERSHIP_UNFROZEN',
                title: 'Gói tập đã kích hoạt trở lại',
                body: `Gói tập của bạn đã được tự động kích hoạt sau ${frozenDays} ngày bảo lưu. Hạn sử dụng mới: ${newValidUntil.toLocaleDateString('vi-VN')}.`,
                idempotencyKey,
              },
            })
          }
        }

        stats.unfrozen++
        stats.extended++
        console.log(
          `[unfreeze-worker] Successfully unfroze entitlement ${entitlement.id}: +${frozenDays} days, new validUntil=${newValidUntil.toISOString()}`,
        )
      })
    } catch (err) {
      stats.errors++
      console.error(`[unfreeze-worker] Error processing freeze ${freeze.id}:`, err)
    }
  }

  console.log(
    `[unfreeze-worker] Finished job ${job.id}: scanned=${stats.scanned} unfrozen=${stats.unfrozen} extended=${stats.extended} skipped=${stats.skipped} errors=${stats.errors}`,
  )

  if (stats.errors > 0) {
    throw new Error(`Membership unfreeze completed with ${stats.errors} errors`)
  }

  return stats
}

/**
 * Initializes BullMQ Worker process for Membership Unfreeze.
 */
export function createMembershipUnfreezeWorker(
  prisma: PrismaClient,
  redisConnectionOptions: unknown,
) {
  const spec = QUEUE_SPECIFICATIONS[MEMBERSHIP_UNFREEZE_QUEUE_NAME]!
  return new Worker<MembershipUnfreezePayload>(
    MEMBERSHIP_UNFREEZE_QUEUE_NAME,
    async (job) => processMembershipUnfreezeJob(job, prisma),
    {
      connection: redisConnectionOptions as never,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
    },
  )
}
