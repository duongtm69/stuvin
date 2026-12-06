/**
 * packages/notification/src/webhook-delivery.service.ts
 *
 * Developer Webhook Delivery Pipeline (HMAC-SHA256 Signed, Exponential Backoff, Durable DB Persistence & Crash Recovery).
 */

import crypto from 'crypto'
import { prisma } from '@stuvin/db'

export interface WebhookDeliveryPayload {
  id: string
  organizationId: string
  eventId: string
  eventType: string
  targetUrl: string
  endpointId?: string | undefined
  secret: string
  payload: Record<string, unknown>
  attemptCount?: number | undefined
  maxAttempts?: number | undefined
}

export interface WebhookDispatchResult {
  deliveryId: string
  status: 'DELIVERED' | 'FAILED'
  httpStatusCode?: number | undefined
  durationMs: number
  responseBodySnippet?: string | undefined
  errorMessage?: string | undefined
  nextRetryAt?: Date | null | undefined
  attemptCount: number
}

export class WebhookDeliveryService {
  /**
   * Generates HMAC-SHA256 signature for a webhook payload.
   * Format: HMAC_SHA256(secret, `${timestamp}.${payloadString}`)
   */
  static generateSignature(secret: string, timestamp: number, payloadString: string): string {
    const signaturePayload = `${timestamp}.${payloadString}`
    return crypto.createHmac('sha256', secret).update(signaturePayload).digest('hex')
  }

  /**
   * Persists a PENDING webhook delivery record into the database before queueing.
   */
  static async persistPendingDelivery(
    organizationId: string,
    delivery: WebhookDeliveryPayload,
  ) {
    const idempotencyKey = `wh_del:${organizationId}:${delivery.id}`

    return prisma.notificationDelivery.create({
      data: {
        id: delivery.id,
        organizationId,
        notification: {
          create: {
            organizationId,
            type: `WEBHOOK_${delivery.eventType.toUpperCase()}`,
            title: `Webhook: ${delivery.eventType}`,
            body: JSON.stringify(delivery.payload).slice(0, 1900),
            sourceEventId: delivery.eventId,
            sourceEventType: delivery.eventType,
            idempotencyKey: `wh_evt:${organizationId}:${delivery.eventId}:${delivery.id}`,
            data: {
              targetUrl: delivery.targetUrl,
              endpointId: delivery.endpointId,
              secret: delivery.secret,
              payload: delivery.payload as unknown as Record<string, string>,
            },
          },
        },
        channel: 'PUSH', // Uses durable notification channel delivery model
        destination: delivery.targetUrl,
        status: 'PENDING',
        attemptCount: delivery.attemptCount || 0,
        idempotencyKey,
        scheduledAt: new Date(),
      },
    })
  }

  /**
   * Dispatches a webhook delivery to the developer's targetUrl with signature headers and updates DB status.
   */
  static async dispatchDelivery(
    delivery: WebhookDeliveryPayload,
    customFetch?: typeof fetch,
  ): Promise<WebhookDispatchResult> {
    const fetchImpl = customFetch || fetch
    const timestamp = Date.now()
    const payloadString = JSON.stringify(delivery.payload)
    const signature = this.generateSignature(delivery.secret, timestamp, payloadString)

    const attemptCount = (delivery.attemptCount || 0) + 1
    const maxAttempts = delivery.maxAttempts || 4

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'STUVIN-Webhook-Dispatcher/1.0',
      'x-stuvin-event-id': delivery.eventId,
      'x-stuvin-event-type': delivery.eventType,
      'x-stuvin-delivery-id': delivery.id,
      'x-stuvin-timestamp': String(timestamp),
      'x-stuvin-signature-256': signature,
    }

    const startTime = Date.now()

    try {
      const response = await fetchImpl(delivery.targetUrl, {
        method: 'POST',
        headers,
        body: payloadString,
        signal: AbortSignal.timeout(10000), // 10s timeout
      })

      const durationMs = Date.now() - startTime
      let responseBodySnippet = ''
      try {
        const text = await response.text()
        responseBodySnippet = text.slice(0, 500)
      } catch {
        // Snippet extraction error ignored
      }

      if (response.ok) {
        const result: WebhookDispatchResult = {
          deliveryId: delivery.id,
          status: 'DELIVERED',
          httpStatusCode: response.status,
          durationMs,
          responseBodySnippet,
          nextRetryAt: null,
          attemptCount,
        }

        // Persist DELIVERED status in DB if record exists
        if (prisma.notificationDelivery?.updateMany) {
          await prisma.notificationDelivery.updateMany({
            where: { id: delivery.id, organizationId: delivery.organizationId },
            data: {
              status: 'DELIVERED',
              sentAt: new Date(),
              attemptCount,
              lastError: null,
            },
          })
        }

        return result
      }

      // HTTP Error 4xx/5xx
      const nextRetryAt = this.calculateNextRetry(attemptCount, maxAttempts)
      const errorMsg = `HTTP ${response.status}: ${response.statusText}`

      if (prisma.notificationDelivery?.updateMany) {
        await prisma.notificationDelivery.updateMany({
          where: { id: delivery.id, organizationId: delivery.organizationId },
          data: {
            status: 'FAILED',
            attemptCount,
            lastError: errorMsg,
            scheduledAt: nextRetryAt || new Date(),
          },
        })
      }

      return {
        deliveryId: delivery.id,
        status: 'FAILED',
        httpStatusCode: response.status,
        durationMs,
        responseBodySnippet,
        errorMessage: errorMsg,
        nextRetryAt,
        attemptCount,
      }
    } catch (err: unknown) {
      const durationMs = Date.now() - startTime
      const nextRetryAt = this.calculateNextRetry(attemptCount, maxAttempts)
      const errorMsg = err instanceof Error ? err.message : 'Network dispatch error'

      if (prisma.notificationDelivery?.updateMany) {
        await prisma.notificationDelivery.updateMany({
          where: { id: delivery.id, organizationId: delivery.organizationId },
          data: {
            status: 'FAILED',
            attemptCount,
            lastError: errorMsg,
            scheduledAt: nextRetryAt || new Date(),
          },
        })
      }

      return {
        deliveryId: delivery.id,
        status: 'FAILED',
        durationMs,
        errorMessage: errorMsg,
        nextRetryAt,
        attemptCount,
      }
    }
  }

  /**
   * Calculates exponential backoff retry timestamp: 60s, 300s, 900s, 3600s.
   */
  static calculateNextRetry(attemptCount: number, maxAttempts: number): Date | null {
    if (attemptCount >= maxAttempts) return null

    const backoffSeconds = [60, 300, 900, 3600]
    const delaySeconds = backoffSeconds[attemptCount - 1] || 3600
    return new Date(Date.now() + delaySeconds * 1000)
  }

  /**
   * Scans for stale PENDING/PROCESSING webhook deliveries after worker restart/crash.
   */
  static async recoverStaleDeliveries(
    staleAgeMinutes: number = 2,
    customFetch?: typeof fetch,
  ): Promise<{ recoveredCount: number; results: WebhookDispatchResult[] }> {
    const threshold = new Date(Date.now() - staleAgeMinutes * 60 * 1000)

    const staleRecords = await prisma.notificationDelivery.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        updatedAt: { lte: threshold },
      },
      include: { notification: true },
      take: 50,
    })

    const results: WebhookDispatchResult[] = []

    for (const record of staleRecords) {
      const notifData = (record.notification?.data as Record<string, unknown> | null) || {}
      if (typeof notifData.targetUrl === 'string' && typeof notifData.secret === 'string') {
        const payload: WebhookDeliveryPayload = {
          id: record.id,
          organizationId: record.organizationId,
          eventId: record.notification?.sourceEventId || `evt_${record.id}`,
          eventType: record.notification?.sourceEventType || 'domain.event',
          targetUrl: notifData.targetUrl,
          endpointId: typeof notifData.endpointId === 'string' ? notifData.endpointId : undefined,
          secret: notifData.secret,
          payload: (notifData.payload as Record<string, unknown>) || {},
          attemptCount: record.attemptCount,
        }

        const dispatchRes = await this.dispatchDelivery(payload, customFetch)
        results.push(dispatchRes)
      }
    }

    return {
      recoveredCount: results.length,
      results,
    }
  }

  /**
   * Replays a webhook delivery with tenant authorization and audit log.
   */
  static async replayDelivery(
    organizationId: string,
    delivery: WebhookDeliveryPayload,
    actorUserId?: string,
    customFetch?: typeof fetch,
  ): Promise<WebhookDispatchResult> {
    if (delivery.organizationId !== organizationId) {
      throw new Error('Tenant access mismatch: delivery does not belong to this organization')
    }

    const result = await this.dispatchDelivery(
      {
        ...delivery,
        attemptCount: 0, // Reset attempt count for manual replay
      },
      customFetch,
    )

    if (prisma.auditLogBusiness?.create) {
      await prisma.auditLogBusiness.create({
        data: {
          entity: 'WebhookDelivery',
          entityId: delivery.id,
          action: 'webhook_manual_replayed',
          actorId: actorUserId || 'SYSTEM',
          organizationId,
          metadata: {
            deliveryId: delivery.id,
            targetUrl: delivery.targetUrl,
            eventType: delivery.eventType,
            status: result.status,
            httpStatusCode: result.httpStatusCode,
            durationMs: result.durationMs,
          },
        },
      })
    }

    return result
  }
}
