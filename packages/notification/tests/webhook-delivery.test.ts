import { describe, it, expect, vi, beforeEach } from 'vitest'
import { WebhookDeliveryService } from '../src/webhook-delivery.service.ts'
import { prisma } from '@stuvin/db'
import crypto from 'crypto'

describe('P1.2-B.R BR-2 — Webhook Durability, Persistence & Worker Crash Recovery Suite', () => {
  const orgA = 'org_test_webhook_a'
  const secret = 'whsec_test_secret_key_12345678'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('1. Generates verifiable HMAC-SHA256 signature', () => {
    const timestamp = 1700000000000
    const payload = JSON.stringify({ event: 'booking.created', bookingId: 'bk_123' })

    const signature = WebhookDeliveryService.generateSignature(secret, timestamp, payload)

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${timestamp}.${payload}`)
      .digest('hex')

    expect(signature).toBe(expected)
    expect(signature).toHaveLength(64)
  })

  it('2. Persists pending delivery in database with complete metadata', async () => {
    const dbCreateSpy = vi.spyOn(prisma.notificationDelivery, 'create').mockResolvedValue({
      id: 'del_persist_1',
      organizationId: orgA,
      status: 'PENDING',
    } as any)

    const deliveryPayload = {
      id: 'del_persist_1',
      organizationId: orgA,
      eventId: 'evt_booking_1',
      eventType: 'class.booking_created',
      targetUrl: 'https://example.com/webhook',
      endpointId: 'ep_1',
      secret,
      payload: { studentId: 'stu_1', scheduleId: 'sched_1' },
    }

    const created = await WebhookDeliveryService.persistPendingDelivery(orgA, deliveryPayload)

    expect(created.id).toBe('del_persist_1')
    expect(dbCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: 'del_persist_1',
          organizationId: orgA,
          status: 'PENDING',
          destination: 'https://example.com/webhook',
        }),
      }),
    )
  })

  it('3. Successful HTTP 200 delivery updates DB status to DELIVERED with latency', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue('{"received":true}'),
    })

    const dbUpdateSpy = vi.spyOn(prisma.notificationDelivery, 'updateMany').mockResolvedValue({ count: 1 } as any)

    const result = await WebhookDeliveryService.dispatchDelivery(
      {
        id: 'del_1',
        organizationId: orgA,
        eventId: 'evt_1',
        eventType: 'class.booking_created',
        targetUrl: 'https://example.com/webhook',
        secret,
        payload: { studentId: 'stu_1' },
      },
      mockFetch as any,
    )

    expect(result.status).toBe('DELIVERED')
    expect(result.httpStatusCode).toBe(200)
    expect(result.responseBodySnippet).toContain('received')
    expect(dbUpdateSpy).toHaveBeenCalledWith({
      where: { id: 'del_1', organizationId: orgA },
      data: expect.objectContaining({
        status: 'DELIVERED',
        attemptCount: 1,
      }),
    })
  })

  it('4. Failed HTTP 500 updates DB status to FAILED and computes exponential backoff', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      text: vi.fn().mockResolvedValue('Server down'),
    })

    const dbUpdateSpy = vi.spyOn(prisma.notificationDelivery, 'updateMany').mockResolvedValue({ count: 1 } as any)

    const result = await WebhookDeliveryService.dispatchDelivery(
      {
        id: 'del_2',
        organizationId: orgA,
        eventId: 'evt_2',
        eventType: 'payment.succeeded',
        targetUrl: 'https://api.partner.com/hooks',
        secret,
        payload: { amount: 500000 },
        attemptCount: 1, // First attempt -> next retry backoff is 300s (5m)
      },
      mockFetch as any,
    )

    expect(result.status).toBe('FAILED')
    expect(result.httpStatusCode).toBe(500)
    expect(result.nextRetryAt).toBeInstanceOf(Date)
    expect(dbUpdateSpy).toHaveBeenCalledWith({
      where: { id: 'del_2', organizationId: orgA },
      data: expect.objectContaining({
        status: 'FAILED',
        attemptCount: 2,
        lastError: 'HTTP 500: Internal Server Error',
      }),
    })
  })

  it('5. Worker Crash & Restart Recovery Test: Stale PENDING delivery is discovered and successfully dispatched', async () => {
    // 1. Create stale PENDING delivery in DB before worker crash
    const staleDeliveryRecord = {
      id: 'del_crashed_1',
      organizationId: orgA,
      status: 'PENDING',
      attemptCount: 0,
      updatedAt: new Date(Date.now() - 5 * 60 * 1000), // 5m old (stale)
      notification: {
        sourceEventId: 'evt_crash_recovery_1',
        sourceEventType: 'payment.succeeded',
        data: {
          targetUrl: 'https://webhook.site/test',
          secret,
          payload: { orderId: 'ord_999', status: 'PAID' },
        },
      },
    }

    vi.spyOn(prisma.notificationDelivery, 'findMany').mockResolvedValue([staleDeliveryRecord as any])
    vi.spyOn(prisma.notificationDelivery, 'updateMany').mockResolvedValue({ count: 1 } as any)

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue('{"success":true}'),
    })

    // 2. Restart worker -> run recovery job
    const recoveryResult = await WebhookDeliveryService.recoverStaleDeliveries(2, mockFetch as any)

    expect(recoveryResult.recoveredCount).toBe(1)
    expect(recoveryResult.results[0]?.status).toBe('DELIVERED')
    expect(recoveryResult.results[0]?.deliveryId).toBe('del_crashed_1')
    expect(mockFetch).toHaveBeenCalledWith(
      'https://webhook.site/test',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-stuvin-event-id': 'evt_crash_recovery_1',
          'x-stuvin-event-type': 'payment.succeeded',
        }),
      }),
    )
  })

  it('6. Replay verifies tenant ownership and writes audit log', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue('ok'),
    })

    const auditSpy = vi.spyOn(prisma.auditLogBusiness, 'create').mockResolvedValue({ id: 'aud_1' } as any)
    vi.spyOn(prisma.notificationDelivery, 'updateMany').mockResolvedValue({ count: 1 } as any)

    const deliveryPayload = {
      id: 'del_replay_1',
      organizationId: orgA,
      eventId: 'evt_replay',
      eventType: 'customer.created',
      targetUrl: 'https://example.com/hook',
      secret,
      payload: { name: 'Alice' },
    }

    const result = await WebhookDeliveryService.replayDelivery(
      orgA,
      deliveryPayload,
      'usr_dev_1',
      mockFetch as any,
    )

    expect(result.status).toBe('DELIVERED')
    expect(auditSpy).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'webhook_manual_replayed',
        entity: 'WebhookDelivery',
        actorId: 'usr_dev_1',
      }),
    })
  })

  it('7. Replay rejects cross-tenant delivery mismatch', async () => {
    const deliveryPayload = {
      id: 'del_cross_1',
      organizationId: 'org_OTHER',
      eventId: 'evt_1',
      eventType: 'payment.succeeded',
      targetUrl: 'https://example.com/hook',
      secret,
      payload: {},
    }

    await expect(
      WebhookDeliveryService.replayDelivery(orgA, deliveryPayload, 'usr_dev_1')
    ).rejects.toThrow(/Tenant access mismatch/)
  })
})
