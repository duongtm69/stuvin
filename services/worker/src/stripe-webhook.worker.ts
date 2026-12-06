/**
 * services/worker/src/stripe-webhook.worker.ts — Stripe Webhook Background Worker
 *
 * Implements R3-A:
 * 1. Consumes Stripe webhook processing jobs from BullMQ queue 'stripe-webhook'.
 * 2. Processes events using StripeWebhookProcessor from @stuvin/finance.
 * 3. Ensures safe, idempotent financial settlement outside the HTTP request path.
 */

import { Worker, Job, Queue } from 'bullmq'
import { PrismaClient, platformPrisma } from '@stuvin/db'
import { StripeWebhookProcessor, StripeWebhookProcessingResult } from '@stuvin/finance'
import {
  QUEUE_NAMES,
  QUEUE_SPECIFICATIONS,
  getRedisConnectionOptions,
} from './queue-registry'

export const STRIPE_WEBHOOK_QUEUE_NAME = QUEUE_NAMES.STRIPE_WEBHOOK

export interface StripeWebhookJobPayload {
  paymentEventId?: string
  providerEventId?: string
}

let sharedStripeWebhookQueue: Queue<StripeWebhookJobPayload> | null = null

export function getStripeWebhookQueue(redisOptions?: unknown): Queue<StripeWebhookJobPayload> {
  if (!sharedStripeWebhookQueue) {
    const opts = redisOptions || getRedisConnectionOptions()
    sharedStripeWebhookQueue = new Queue<StripeWebhookJobPayload>(STRIPE_WEBHOOK_QUEUE_NAME, {
      connection: opts as never,
    })
  }
  return sharedStripeWebhookQueue
}

export async function closeStripeWebhookQueue(): Promise<void> {
  if (sharedStripeWebhookQueue) {
    await sharedStripeWebhookQueue.close()
    sharedStripeWebhookQueue = null
  }
}

/**
 * BullMQ job processor for Stripe webhook events.
 */
export async function processStripeWebhookJob(
  job: Job<StripeWebhookJobPayload>,
  prisma: PrismaClient = platformPrisma,
): Promise<StripeWebhookProcessingResult> {
  const processor = new StripeWebhookProcessor(prisma)
  const { paymentEventId, providerEventId } = job.data

  if (paymentEventId) {
    return await processor.processEventById(paymentEventId)
  }

  if (providerEventId) {
    return await processor.processByProviderEventId(providerEventId)
  }

  throw new Error(`Invalid Stripe webhook job payload: missing paymentEventId and providerEventId (job: ${job.id})`)
}

/**
 * Initializes BullMQ Worker for Stripe webhook processing.
 */
export function createStripeWebhookWorker(
  prisma: PrismaClient = platformPrisma,
  redisConnectionOptions: unknown,
) {
  const spec = QUEUE_SPECIFICATIONS[STRIPE_WEBHOOK_QUEUE_NAME]

  return new Worker<StripeWebhookJobPayload, StripeWebhookProcessingResult>(
    STRIPE_WEBHOOK_QUEUE_NAME,
    async (job) => {
      return await processStripeWebhookJob(job, prisma)
    },
    {
      connection: redisConnectionOptions as never,
      concurrency: spec.concurrency,
      lockDuration: spec.lockDurationMs,
    },
  )
}
