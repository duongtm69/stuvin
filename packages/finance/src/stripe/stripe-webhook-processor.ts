/**
 * packages/finance/src/stripe/stripe-webhook-processor.ts
 *
 * Durable Asynchronous Stripe Webhook Processor.
 * 
 * Implements R3-A:
 * 1. Safe claiming and idempotent execution of Stripe webhook events.
 * 2. Derives current authoritative provider state from Stripe API.
 * 3. Worker crash recovery before settlement: retry completes settlement.
 * 4. Worker crash recovery after settlement commit: retry detects existing settlement,
 *    produces zero duplicate financial mutations, and marks event PROCESSED.
 * 5. Bounded retries with exponential backoff; terminal failure marks FAILED / DEAD_LETTER / MANUAL_REVIEW.
 */

import { prisma, PrismaClient, markEventProcessed, markEventFailed, ClaimedOutboxEvent } from '@stuvin/db'
import type Stripe from 'stripe'
import { StripeWebhookService } from './stripe-webhook.service.ts'

export interface StripeWebhookProcessingResult {
  status:
    | 'PROCESSED'
    | 'ALREADY_PROCESSED'
    | 'SETTLEMENT_ALREADY_COMMITTED'
    | 'DEAD_LETTER'
    | 'FAILED'
  eventId: string
  action?: string | undefined
  error?: string | undefined
}

export class StripeWebhookProcessor {
  private webhookService: StripeWebhookService

  constructor(
    private readonly db: typeof prisma | PrismaClient = prisma,
    private readonly stripeClient?: Stripe,
  ) {
    this.webhookService = new StripeWebhookService(this.db as typeof prisma, this.stripeClient)
  }

  /**
   * Processes a single PlatformPaymentEvent by its database ID.
   */
  async processEventById(paymentEventId: string): Promise<StripeWebhookProcessingResult> {
    const paymentEvent = await this.db.platformPaymentEvent.findUnique({
      where: { id: paymentEventId },
    })

    if (!paymentEvent) {
      throw new Error(`PlatformPaymentEvent not found: ${paymentEventId}`)
    }

    return await this.executePaymentEvent(paymentEvent)
  }

  /**
   * Processes a single PlatformPaymentEvent by its Stripe providerEventId (e.g. evt_...).
   */
  async processByProviderEventId(providerEventId: string): Promise<StripeWebhookProcessingResult> {
    const paymentEvent = await this.db.platformPaymentEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider: 'STRIPE',
          providerEventId,
        },
      },
    })

    if (!paymentEvent) {
      throw new Error(`PlatformPaymentEvent not found for providerEventId: ${providerEventId}`)
    }

    return await this.executePaymentEvent(paymentEvent)
  }

  /**
   * Core execution engine for a PlatformPaymentEvent.
   */
  private async executePaymentEvent(
    paymentEvent: {
      id: string
      provider: string
      providerEventId: string
      transactionRef: string
      rawPayload: unknown
      processingStatus: string
      reconciliationStatus?: string
      organizationId?: string | null
      invoiceId?: string | null
    },
  ): Promise<StripeWebhookProcessingResult> {
    const eventId = paymentEvent.providerEventId

    // 1. If already PROCESSED, return immediately (Idempotency)
    if (paymentEvent.processingStatus === 'PROCESSED') {
      return {
        status: 'ALREADY_PROCESSED',
        eventId,
        action: 'ALREADY_PROCESSED',
      }
    }

    const rawEvent = paymentEvent.rawPayload as Stripe.Event

    try {
      // 2. Worker Crash Simulation Check:
      // If worker crashed after financial settlement commit but before event was marked PROCESSED:
      // Check if PlatformPayment with this transactionRef is already settled!
      const existingPayment = await this.db.platformPayment.findUnique({
        where: {
          provider_transactionRef: {
            provider: 'STRIPE',
            transactionRef: paymentEvent.transactionRef,
          },
        },
      })

      if (existingPayment) {
        // Financial settlement already committed! Converge state without duplicate mutation.
        await this.db.platformPaymentEvent.update({
          where: { id: paymentEvent.id },
          data: {
            processingStatus: 'PROCESSED',
            reconciliationStatus: 'MATCHED',
            matchedPaymentId: existingPayment.id,
            settledAt: existingPayment.paymentDate,
          },
        })

        // Also resolve OutboxEvent if present
        const outbox = await this.db.outboxEvent.findUnique({
          where: { idempotencyKey: `stripe:event:${eventId}` },
        }).catch(() => null)
        if (outbox && outbox.status !== 'PROCESSED') {
          await markEventProcessed(outbox.id, this.db as PrismaClient).catch(() => {})
        }

        return {
          status: 'SETTLEMENT_ALREADY_COMMITTED',
          eventId,
          action: 'PAYMENT_ALREADY_SETTLED',
        }
      }

      // 3. Delegate to StripeWebhookService to retrieve authoritative provider state & settle
      const result = await this.webhookService.processEvent(rawEvent)

      // 4. Mark PlatformPaymentEvent PROCESSED
      await this.db.platformPaymentEvent.update({
        where: { id: paymentEvent.id },
        data: {
          processingStatus: 'PROCESSED',
          reconciliationStatus: 'MATCHED',
          settledAt: new Date(),
        },
      })

      // 5. Mark OutboxEvent PROCESSED if linked
      const outbox = await this.db.outboxEvent.findUnique({
        where: { idempotencyKey: `stripe:event:${eventId}` },
      }).catch(() => null)
      if (outbox && outbox.status !== 'PROCESSED') {
        await markEventProcessed(outbox.id, this.db as PrismaClient).catch(() => {})
      }

      return {
        status: 'PROCESSED',
        eventId,
        action: result.action ?? undefined,
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      console.error(`[StripeWebhookProcessor] Failed processing event ${eventId}:`, errorMsg)

      // 6. Handle failure, update attempts, and move to DEAD_LETTER / MANUAL_REVIEW if exhausted
      const outbox = await this.db.outboxEvent.findUnique({
        where: { idempotencyKey: `stripe:event:${eventId}` },
      }).catch(() => null)

      let isDeadLetter = false
      if (outbox) {
        const failureResult = await markEventFailed({
          eventId: outbox.id,
          error: err instanceof Error ? err : errorMsg,
          maxAttempts: 5,
          baseDelayMs: 2000,
          maxDelayMs: 60000,
          db: this.db as PrismaClient,
        }).catch(() => null)

        if (failureResult?.status === 'DEAD_LETTER') {
          isDeadLetter = true
        }
      }

      if (isDeadLetter || (outbox && outbox.attempts >= 4)) {
        await this.db.platformPaymentEvent.update({
          where: { id: paymentEvent.id },
          data: {
            processingStatus: 'FAILED',
            reconciliationStatus: 'MANUAL_REVIEW',
            discrepancyReason: `Terminal failure after max attempts: ${errorMsg}`,
          },
        }).catch(() => {})

        return {
          status: 'DEAD_LETTER',
          eventId,
          error: errorMsg,
        }
      }

      throw err
    }
  }

  /**
   * Processes a claimed OutboxEvent with eventType 'platform.stripe_webhook'.
   */
  async processSingleOutboxEvent(event: ClaimedOutboxEvent): Promise<StripeWebhookProcessingResult> {
    const payload = event.payload as { paymentEventId?: string; providerEventId?: string }
    if (payload.paymentEventId) {
      return await this.processEventById(payload.paymentEventId)
    }
    if (payload.providerEventId) {
      return await this.processByProviderEventId(payload.providerEventId)
    }
    throw new Error(`Invalid Stripe OutboxEvent payload for event ${event.id}`)
  }
}
