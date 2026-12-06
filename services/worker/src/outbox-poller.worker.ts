/**
 * services/worker/src/outbox-poller.worker.ts — Durable Outbox Event Replay Worker
 *
 * Implements GAP-010:
 * 1. Atomic claiming via PostgreSQL `FOR UPDATE SKIP LOCKED` (via claimOutboxEvents).
 * 2. Automatic lease recovery for orphaned/crashed worker executions.
 * 3. Strict tenant isolation: Domain mutations executed under `withTenantContext` with `stuvin_app`.
 * 4. Consumer idempotency: Checks existing database side-effects before mutation.
 * 5. Bounded exponential backoff on retryable failures, transition to DEAD_LETTER on exhaustion.
 */

import { Queue, Worker, Job } from 'bullmq'
import { processAppointmentPaymentFulfillment, processAppointmentPaymentReview } from './appointment-payment-fulfillment'
import { processClassPaymentFulfillment, processClassFulfillmentReview } from './class-payment-fulfillment'
import { CLASS_CHECKOUT_FULFILLMENT_EVENT, CLASS_CHECKOUT_REVIEW_EVENT } from '@stuvin/class'
import { processPlatformInvoiceReceipt } from './platform-invoice-receipt'
import { processBankReceiptRecorded, processBankReceiptReview, markBankReceiptRecoveryExhausted, enqueueBankReceiptSettlementRecovery } from './bank-receipt.worker'
import { MemberProviderWebhookService, MEMBER_PROVIDER_WEBHOOK_EVENT, TUITION_REFUND_RETURN_COMPENSATION_EVENT, processTuitionRefundReturnCompensation } from '@stuvin/finance'
import {
  PrismaClient,
  claimOutboxEvents,
  markEventProcessed,
  renewEventLease,
  markEventFailed,
  withTenantContext,
  ClaimedOutboxEvent,
  platformPrisma,
} from '@stuvin/db'
import {
  QUEUE_NAMES,
  CRON_JOB_IDS,
  CRON_PATTERNS,
  QUEUE_SPECIFICATIONS,
} from './queue-registry'
import {
  getStripeWebhookQueue,
  STRIPE_WEBHOOK_QUEUE_NAME,
} from './stripe-webhook.worker'

export const OUTBOX_POLLER_QUEUE_NAME = QUEUE_NAMES.OUTBOX_POLLER
export const OUTBOX_POLLER_CRON_JOB_ID = CRON_JOB_IDS.OUTBOX_POLLER
export const OUTBOX_POLLER_CRON_PATTERN = CRON_PATTERNS.OUTBOX_POLLER

export interface OutboxPollerPayload {
  batchSize?: number
}

export interface OutboxPollerStats {
  polled: number
  replayed: number
  failed: number
  skipped: number
}

export interface LeaseRenewalOptions {
  renewalIntervalMs?: number
  hardTimeoutMs?: number
  db?: PrismaClient
}

/**
 * Executes a handler with automatic Heartbeat Lease Renewal (Model B)
 * and an enforced Hard Execution Timeout (Model A).
 * 
 * 1. While the handler runs, lockedAt is atomically renewed every renewalIntervalMs.
 * 2. If the handler exceeds hardTimeoutMs, AbortController aborts execution safely below lease duration.
 * 3. When the handler completes or crashes, the heartbeat timer is cleared.
 */
export async function executeWithLeaseRenewal<T>(
  eventId: string,
  workerId: string,
  fn: (signal: AbortSignal) => Promise<T>,
  options: LeaseRenewalOptions = {},
): Promise<T> {
  const {
    renewalIntervalMs = 15000,
    hardTimeoutMs = 45000,
    db,
  } = options

  const abortController = new AbortController()
  let isDone = false

  // Model B: Heartbeat interval
  const heartbeatTimer = setInterval(async () => {
    if (isDone) return
    try {
      const renewed = await renewEventLease(eventId, workerId, db)
      if (!renewed && !isDone) {
        console.warn(`[outbox-poller] Heartbeat lease renewal failed for event ${eventId} (worker ${workerId})`)
      }
    } catch (err) {
      console.error(`[outbox-poller] Error during lease renewal for event ${eventId}:`, err)
    }
  }, renewalIntervalMs)

  // Model A: Hard timeout cancellation
  let timeoutTimer: NodeJS.Timeout | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutTimer = setTimeout(() => {
      abortController.abort(new Error(`OUTBOX_HANDLER_TIMEOUT: Execution exceeded hard bound of ${hardTimeoutMs}ms`))
      reject(new Error(`OUTBOX_HANDLER_TIMEOUT: Handler for event ${eventId} exceeded hard bound of ${hardTimeoutMs}ms safely below lease`))
    }, hardTimeoutMs)
  })

  try {
    return await Promise.race([
      fn(abortController.signal),
      timeoutPromise,
    ])
  } finally {
    isDone = true
    clearInterval(heartbeatTimer)
    if (timeoutTimer) clearTimeout(timeoutTimer)
  }
}

/**
 * Registers recurring Outbox poller cron in BullMQ.
 * Stable jobId prevents duplicate scheduling across worker restarts or horizontal replicas.
 */
export async function scheduleOutboxPollerCron(queue: Queue<OutboxPollerPayload>) {
  console.log(
    `[outbox-scheduler] Registering cron job "${OUTBOX_POLLER_CRON_JOB_ID}" (${OUTBOX_POLLER_CRON_PATTERN})...`,
  )
  await queue.add(
    'poll-and-replay-outbox-events',
    { batchSize: 50 },
    {
      jobId: OUTBOX_POLLER_CRON_JOB_ID,
      repeat: { pattern: OUTBOX_POLLER_CRON_PATTERN },
      attempts: QUEUE_SPECIFICATIONS[OUTBOX_POLLER_QUEUE_NAME]!.maxAttempts,
      backoff: {
        type: QUEUE_SPECIFICATIONS[OUTBOX_POLLER_QUEUE_NAME]!.backoffType,
        delay: QUEUE_SPECIFICATIONS[OUTBOX_POLLER_QUEUE_NAME]!.backoffDelayMs,
      },
    },
  )
}

/**
 * Polls, atomically claims via FOR UPDATE SKIP LOCKED, and processes outbox events.
 */
export async function pollAndProcessOutboxEvents(
  workerId = `worker_${process.pid}_${Date.now()}`,
  batchSize = 50,
  leaseDurationSeconds = 60,
  prismaClient?: PrismaClient,
  organizationId?: string | string[],
  memberWebhooks = new MemberProviderWebhookService(prismaClient),
): Promise<OutboxPollerStats> {
  const stats: OutboxPollerStats = {
    polled: 0,
    replayed: 0,
    failed: 0,
    skipped: 0,
  }
  if (Array.isArray(organizationId) && organizationId.length === 0) return stats

  // Recovery persists dispatch for verified Connect events that arrived before their mapping.
  if (!organizationId) await memberWebhooks.recoverWaiting(batchSize)
  await enqueueBankReceiptSettlementRecovery(prismaClient ?? platformPrisma, { batchSize, ...(organizationId ? { organizationId } : {}) })

  // 1. Atomic claim with FOR UPDATE SKIP LOCKED
  const claimedEvents = await claimOutboxEvents({
    batchSize,
    workerId,
    leaseDurationSeconds,
    excludedEventTypes: ['marketing.automation.send_email'],
    ...(organizationId ? { organizationId } : {}),
    ...(prismaClient ? { db: prismaClient } : {}),
  })

  stats.polled = claimedEvents.length

  if (claimedEvents.length === 0) {
    return stats
  }

  console.log(`[outbox-poller] Worker ${workerId} claimed ${claimedEvents.length} events`)

  for (const event of claimedEvents) {
    try {
      await executeWithLeaseRenewal(
        event.id,
        workerId,
        async () => {
          await processSingleOutboxEvent(event, memberWebhooks)
        },
        {
          renewalIntervalMs: Math.max(1000, Math.floor((leaseDurationSeconds * 1000) / 4)),
          hardTimeoutMs: Math.max(2000, Math.floor((leaseDurationSeconds * 1000) * 0.75)),
          ...(prismaClient ? { db: prismaClient } : {}),
        },
      )
      await markEventProcessed(event.id, prismaClient)
      stats.replayed++
    } catch (err: unknown) {
      stats.failed++
      console.error(`[outbox-poller] Failed processing event ${event.id} (type: ${event.eventType}):`, err)
      const failure = await markEventFailed({
        eventId: event.id,
        error: err instanceof Error ? err : String(err),
        maxAttempts: 5,
        baseDelayMs: 2000,
        maxDelayMs: 60000,
        ...(prismaClient ? { db: prismaClient } : {}),
      })
      if (event.eventType === MEMBER_PROVIDER_WEBHOOK_EVENT && failure.status === 'DEAD_LETTER' && event.aggregateId) await memberWebhooks.markDeadLetter(event.organizationId, event.aggregateId)
      if (event.eventType === 'billing.bank_receipt_recorded' && failure.status === 'DEAD_LETTER') await markBankReceiptRecoveryExhausted(event)
    }
  }

  return stats
}

/**
 * BullMQ job handler.
 */
export async function processOutboxPollerJob(
  job: Job<OutboxPollerPayload>,
  prisma?: PrismaClient,
): Promise<OutboxPollerStats> {
  const batchSize = job.data?.batchSize ?? 50
  const workerId = `bullmq_${job.id}_${process.pid}`
  const stats = await pollAndProcessOutboxEvents(workerId, batchSize, 60, prisma)

  if (stats.failed > 0) {
    throw new Error(`Outbox poller completed with ${stats.failed} replay failures`)
  }

  return stats
}

/**
 * Processes a single claimed outbox event with consumer idempotency and tenant context.
 */
async function processSingleOutboxEvent(event: ClaimedOutboxEvent, memberWebhooks: MemberProviderWebhookService): Promise<void> {
  const payload = event.payload as Record<string, unknown>
  const orgId = event.organizationId
  if (event.eventType === 'appointment.payment_fulfillment') { await processAppointmentPaymentFulfillment(event); return }
  if (event.eventType === 'appointment.payment_review_required') { await processAppointmentPaymentReview(event); return }
  if (event.eventType === 'billing.bank_receipt_recorded') { await processBankReceiptRecorded(event); return }
  if (event.eventType === 'billing.bank_receipt_review_required') { await processBankReceiptReview(event); return }

  if (event.eventType === 'PAYMENT_CONFIRMED' || event.eventType === CLASS_CHECKOUT_FULFILLMENT_EVENT) {
    await processClassPaymentFulfillment(event)
    return
  }
  if (event.eventType === CLASS_CHECKOUT_REVIEW_EVENT) {
    await processClassFulfillmentReview(event)
    return
  }

  if (event.eventType === 'platform.billing.invoice_paid') {
    await processPlatformInvoiceReceipt(event)
    return
  }

  if (event.eventType === TUITION_REFUND_RETURN_COMPENSATION_EVENT) {
    const refundReturnId = payload.refundReturnId
    if (!orgId || typeof refundReturnId !== 'string' || event.aggregateType !== 'REFUND_RETURN' || event.aggregateId !== refundReturnId) {
      throw new Error('Invalid tuition refund return compensation envelope')
    }
    // REVIEW_REQUIRED is a durable acknowledged business outcome. Operational
    // failures propagate to the established outbox retry and dead-letter policy.
    await processTuitionRefundReturnCompensation({ organizationId: orgId, refundReturnId })
    return
  }

  if (event.eventType === MEMBER_PROVIDER_WEBHOOK_EVENT) {
    const eventId = payload.memberProviderWebhookEventId
    if (!orgId || typeof eventId !== 'string' || event.aggregateType !== 'MEMBER_PROVIDER_WEBHOOK_EVENT' || event.aggregateId !== eventId) throw new Error('Invalid member provider webhook outbox envelope')
    await memberWebhooks.process(orgId, eventId)
    return
  }

  // Platform billing webhook events run through the canonical single BullMQ path:
  // OutboxEvent -> BullMQ stripe-webhook queue -> StripeWebhookWorker -> StripeWebhookProcessor
  // Enforces NORMAL_WEBHOOK_PROCESSING_PATH_COUNT = 1
  if (event.eventType === 'platform.stripe_webhook' || event.aggregateType === 'PLATFORM_PAYMENT_EVENT') {
    const queue = getStripeWebhookQueue()
    const paymentEventId = (payload.platformPaymentEventId as string) || (payload.paymentEventId as string) || undefined
    const providerEventId = (payload.eventId as string) || (payload.providerEventId as string) || (event.aggregateId as string) || undefined

    const spec = QUEUE_SPECIFICATIONS[STRIPE_WEBHOOK_QUEUE_NAME]!
    await queue.add(
      spec.jobName,
      { ...(paymentEventId ? { paymentEventId } : {}), ...(providerEventId ? { providerEventId } : {}) },
      {
        jobId: `stripe-webhook-${event.id}`,
        attempts: spec.maxAttempts,
        backoff: {
          type: spec.backoffType,
          delay: spec.backoffDelayMs,
        },
      },
    )
    return
  }

  if (!orgId) {
    console.warn(`[outbox-poller] Event ${event.id} has empty organizationId — marking dead letter`)
    throw new Error('Event missing mandatory organizationId')
  }

  // Strict tenant execution boundary via stuvin_app and withTenantContext
  await withTenantContext(orgId, async (tx) => {
    switch (event.eventType) {
      case 'class.enrollment_activated':
      case 'ENROLLMENT_ACTIVATED': {
        const participantId = (payload.customerProfileId || payload.studentId || payload.recipientCustomerProfileId || payload.recipientStudentId) as string | undefined
        const enrollmentId = (payload.enrollmentId || payload.aggregateId || event.aggregateId) as string | undefined

        if (participantId && enrollmentId) {
          if (event.idempotencyKey.startsWith('class-checkout-fulfilled:')) {
            const checkoutId = payload.checkoutSessionId
            const invoiceId = payload.invoiceId
            if (typeof checkoutId !== 'string' || typeof invoiceId !== 'string') throw new Error('CLASS_ACTIVATION_INVALID_ENVELOPE')
            const checkout = await tx.onlineCheckoutSession.findFirst({ where: { id: checkoutId, organizationId: orgId, invoiceId, customerProfileId: participantId, status: 'COMPLETED' } })
            const enrollment = await tx.enrollment.findFirst({ where: { id: enrollmentId, organizationId: orgId, customerProfileId: participantId, classSessionId: checkout?.classSessionId ?? '', status: { in: ['ACTIVE', 'BOOKED'] }, deletedAt: null } })
            // An activation delayed until after cancellation must not announce a current booking.
            if (!checkout || !enrollment) return
          }
          // Idempotency check: Notification uniqueness by sourceEventId + orgId
          const existing = await tx.notification.findFirst({
            where: {
              organizationId: orgId,
              recipientCustomerProfileId: participantId,
              sourceEventId: enrollmentId,
            },
          })

          if (!existing) {
            await tx.notification.create({
              data: {
                organizationId: orgId,
                recipientCustomerProfileId: participantId,
                type: 'BOOKING_CONFIRMED',
                title: 'Đặt lịch thành công',
                body: 'Lịch học của bạn đã được xác nhận thành công.',
                sourceEventId: enrollmentId,
                sourceEventType: event.eventType,
                idempotencyKey: `notif:enr:${enrollmentId}`,
              },
            })
          }
        }
        break
      }

      case 'class.booking_cancelled':
      case 'BOOKING_CANCELLED': {
        const participantId = (payload.customerProfileId || payload.studentId || payload.recipientCustomerProfileId || payload.recipientStudentId) as string | undefined
        const enrollmentId = (payload.enrollmentId || payload.aggregateId || event.aggregateId) as string | undefined

        if (participantId && enrollmentId) {
          const existing = await tx.notification.findFirst({
            where: {
              organizationId: orgId,
              recipientCustomerProfileId: participantId,
              sourceEventId: enrollmentId,
              type: 'BOOKING_CANCELLED',
            },
          })

          if (!existing) {
            await tx.notification.create({
              data: {
                organizationId: orgId,
                recipientCustomerProfileId: participantId,
                type: 'BOOKING_CANCELLED',
                title: 'Lịch học đã bị hủy',
                body: 'Lịch đặt của bạn đã được hủy thành công.',
                sourceEventId: enrollmentId,
                sourceEventType: event.eventType,
                idempotencyKey: `notif:cancel:${enrollmentId}`,
              },
            })
          }
        }
        break
      }

      case 'portal.class_waitlisted':
      case 'WAITLIST_JOINED': {
        const participantId = (payload.customerProfileId || payload.studentId || payload.recipientCustomerProfileId || payload.recipientStudentId) as string | undefined
        const classScheduleId = payload.classScheduleId as string | undefined

        if (participantId && classScheduleId) {
          const idempotencyKey = `notif:waitlist:${event.id}`
          const existing = await tx.notification.findFirst({
            where: {
              organizationId: orgId,
              idempotencyKey,
            },
          })

          if (!existing) {
            await tx.notification.create({
              data: {
                organizationId: orgId,
                recipientCustomerProfileId: participantId,
                type: 'WAITLIST_CONFIRMATION',
                title: 'Đã vào danh sách chờ',
                body: 'Bạn đã được thêm vào danh sách chờ của lớp học.',
                sourceEventId: event.id,
                sourceEventType: event.eventType,
                idempotencyKey,
              },
            })
          }
        }
        break
      }

      case 'class.waitlist_promoted': {
        const enrollmentId = payload.enrollmentId as string | undefined
        const customerProfileId = payload.customerProfileId as string | undefined
        if (enrollmentId && customerProfileId) {
          const idempotencyKey = `notif:${orgId}:${enrollmentId}:waitlist_promoted:${customerProfileId}`
          const existing = await tx.notification.findFirst({ where: { organizationId: orgId, idempotencyKey } })
          if (!existing) {
            const className = typeof payload.className === 'string' ? payload.className : 'lớp học'
            await tx.notification.create({
              data: {
                organizationId: orgId,
                recipientCustomerProfileId: customerProfileId,
                type: 'waitlist_promoted',
                title: 'Bạn đã có chỗ chính thức',
                body: `Bạn đã được xác nhận vào lớp ${className}.`,
                sourceEventId: enrollmentId,
                sourceEventType: event.eventType,
                idempotencyKey,
              },
            })
          }
        }
        break
      }

      case 'membership.unfrozen':
      case 'MEMBERSHIP_UNFROZEN': {
        const customerId = (payload.customerId || payload.userId) as string | undefined
        const freezeId = payload.freezeId as string | undefined

        if (customerId && freezeId) {
          const idempotencyKey = `notif:unfreeze:${freezeId}`
          const existing = await tx.notification.findFirst({
            where: {
              organizationId: orgId,
              idempotencyKey,
            },
          })

          if (!existing) {
            await tx.notification.create({
              data: {
                organizationId: orgId,
                recipientUserId: customerId,
                type: 'MEMBERSHIP_UNFROZEN',
                title: 'Gói tập đã kích hoạt trở lại',
                body: 'Gói tập của bạn đã được tự động kích hoạt sau thời gian bảo lưu.',
                idempotencyKey,
              },
            })
          }
        }
        break
      }

      default: {
        console.log(`[outbox-poller] Processed event type "${event.eventType}" for event ${event.id}`)
      }
    }
  })
}

/**
 * Initializes BullMQ Worker process for Outbox Poller.
 */
export function createOutboxPollerWorker(
  prisma: PrismaClient,
  redisConnectionOptions: unknown,
) {
  const spec = QUEUE_SPECIFICATIONS[OUTBOX_POLLER_QUEUE_NAME]!
  return new Worker<OutboxPollerPayload>(
    OUTBOX_POLLER_QUEUE_NAME,
    async (job) => processOutboxPollerJob(job, prisma),
    {
      connection: redisConnectionOptions as never,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
    },
  )
}
