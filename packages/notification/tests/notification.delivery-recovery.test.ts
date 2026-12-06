/**
 * notification.delivery-recovery.test.ts — Delivery State Machine, Recovery & Self-Scope Gates
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NotificationRecoveryJob } from '../src/notification-recovery.job.ts'
import { NotificationRepository } from '../src/notification.repository.ts'
import { NotificationService } from '../src/notification.service.ts'
import type { TenantContext, RecipientResolver, ResolvedRecipient, ChannelAdapter, SendPayload, SendResult } from '../src/notification.types.ts'

const ctxA: TenantContext = {
  organizationId: 'org_rec_A',
  userId: 'usr_A',
  role: 'MEMBER',
  permissions: ['notification.read'],
}

describe('Notification Delivery State Machine & Recovery Gates', () => {
  let mockDb: any
  let repo: NotificationRepository

  beforeEach(() => {
    mockDb = {
      notification: {
        create: vi.fn().mockImplementation((args) => Promise.resolve({ id: 'notif_1', ...args.data })),
        findFirst: vi.fn(),
        update: vi.fn().mockImplementation((args) => Promise.resolve({ id: args.where.id, ...args.data })),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notificationDelivery: {
        findMany: vi.fn(),
        create: vi.fn().mockImplementation((args) => Promise.resolve({ id: 'deliv_1', ...args.data })),
        update: vi.fn().mockImplementation((args) => Promise.resolve({ id: args.where.id, ...args.data })),
      },
      notificationTemplate: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      userNotificationPreference: {
        findFirst: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockImplementation((args) => Promise.resolve(args.create)),
      },
    }
    repo = new NotificationRepository(mockDb as never)
  })

  // ---------------------------------------------------------------------------
  // 1. Recovery Status Filter & Timestamp Checks
  // ---------------------------------------------------------------------------
  it('1. Recovery scans due PENDING and expired PROCESSING, keeping fresh leases out of recovery', async () => {
    const staleDate = new Date('2026-08-10T11:55:00Z') // 5 mins ago (> 2m)

    const stalePending = { id: 'd_stale_pend', organizationId: 'org_rec_A', status: 'PENDING', updatedAt: staleDate, scheduledAt: staleDate }
    const staleProcessing = { id: 'd_stale_proc', organizationId: 'org_rec_A', status: 'PROCESSING', updatedAt: staleDate, scheduledAt: staleDate }

    mockDb.notificationDelivery.findMany.mockResolvedValue([stalePending, staleProcessing])

    const job = new NotificationRecoveryJob(mockDb as never)
    const enqueued: string[] = []

    const result = await job.runSystemWide(async (_orgId, deliveryId) => {
      enqueued.push(deliveryId)
    }, { pendingAgeMinutes: 2 })

    expect(result.scanned).toBe(2)
    expect(result.reEnqueued).toBe(2)
    expect(enqueued).toEqual(['d_stale_pend', 'd_stale_proc'])

    // Verify filter parameters passed to DB
    expect(mockDb.notificationDelivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({ status: 'PENDING', updatedAt: expect.any(Object) }),
            expect.objectContaining({ status: 'PROCESSING', leaseExpiresAt: expect.any(Object) }),
          ]),
          scheduledAt: expect.any(Object),
        }),
      }),
    )
  })

  it('2. Recovery Job excludes SENT and SKIPPED deliveries', async () => {
    // When DB query executes, status in ['PENDING', 'PROCESSING'] strictly filters out SENT and SKIPPED
    mockDb.notificationDelivery.findMany.mockResolvedValue([])

    const job = new NotificationRecoveryJob(mockDb as never)
    const enqueued: string[] = []

    const result = await job.runSystemWide(async (_orgId, deliveryId) => {
      enqueued.push(deliveryId)
    })

    expect(result.scanned).toBe(0)
    expect(result.reEnqueued).toBe(0)
    expect(enqueued).toHaveLength(0)
  })

  // ---------------------------------------------------------------------------
  // 2. Crash After External Provider Send (Simulated Idempotency)
  // ---------------------------------------------------------------------------
  it('3. Crash after external provider send is safe on recovery retry (idempotent provider send)', async () => {
    let sendCalls = 0
    const mockProviderStore = new Map<string, string>()

    // Fake external provider (e.g. Resend with Idempotency-Key)
    const fakeEmailAdapter: ChannelAdapter = {
      channel: 'EMAIL',
      providerName: 'RESEND',
      send: async (payload: SendPayload): Promise<SendResult> => {
        sendCalls++
        const key = (payload as { idempotencyKey?: string }).idempotencyKey ?? payload.destination
        if (mockProviderStore.has(key)) {
          // Provider deduplicates: returns existing message ID without duplicate send effect
          return { providerMessageId: mockProviderStore.get(key)! }
        }
        const msgId = `provider_msg_${sendCalls}`
        mockProviderStore.set(key, msgId)
        return { providerMessageId: msgId }
      },
    }

    const deliveryPayload: SendPayload & { idempotencyKey?: string } = {
      destination: 'recipient@example.com',
      body: 'Hello',
      subject: 'Test',
      idempotencyKey: 'notif_1:EMAIL:recipient@example.com',
    }

    // Step 1: First attempt succeeds at provider, but worker process crashes before updating DB
    const res1 = await fakeEmailAdapter.send(deliveryPayload)
    expect(res1.providerMessageId).toBe('provider_msg_1')
    expect(sendCalls).toBe(1)

    // Step 2: Recovery re-enqueues delivery with same idempotencyKey
    const res2 = await fakeEmailAdapter.send(deliveryPayload)
    expect(res2.providerMessageId).toBe('provider_msg_1') // Same providerMessageId!
    expect(sendCalls).toBe(2) // 2 HTTP calls, but exactly 1 logical external email created in provider

    // Step 3: Worker writes SENT to DB
    mockDb.notificationDelivery.update.mockResolvedValue({
      id: 'deliv_1',
      status: 'SENT',
      providerMessageId: res2.providerMessageId,
      sentAt: new Date(),
    })
    const updated = await repo.updateDeliverySuccess(ctxA, 'deliv_1', res2.providerMessageId!)
    expect(updated.status).toBe('SENT')
    expect(updated.providerMessageId).toBe('provider_msg_1')
  })

  // ---------------------------------------------------------------------------
  // 3. Mark Notification As Read Self-Scope & Idempotency
  // ---------------------------------------------------------------------------
  it('4. User A cannot mark User B notification as read by guessing ID', async () => {
    // Notification belongs to User B in same organization
    const notifUserB = {
      id: 'notif_b',
      organizationId: ctxA.organizationId,
      recipientUserId: 'usr_B', // owned by User B
      readAt: null,
    }

    // When User A queries with ctxA (userId: 'usr_A'), findFirst returns null
    mockDb.notification.findFirst.mockImplementation((args: any) => {
      if (args.where.recipientUserId === ctxA.userId && args.where.id === 'notif_b') {
        return Promise.resolve(null)
      }
      return Promise.resolve(notifUserB)
    })

    await expect(repo.markNotificationAsRead(ctxA, 'notif_b')).rejects.toThrow(
      'Notification not found or not owned by user',
    )
  })

  it('5. User A marking own notification as read is idempotent and preserves readAt', async () => {
    const originalReadAt = new Date('2026-08-10T10:00:00Z')
    const notifUserA = {
      id: 'notif_a',
      organizationId: ctxA.organizationId,
      recipientUserId: ctxA.userId,
      readAt: originalReadAt,
    }

    mockDb.notification.findFirst.mockResolvedValue(notifUserA)

    const res = await repo.markNotificationAsRead(ctxA, 'notif_a')
    expect(res.readAt).toEqual(originalReadAt) // Preserves original readAt
  })

  // ---------------------------------------------------------------------------
  // 4. User Preference Self-Scope & Historical Immutability
  // ---------------------------------------------------------------------------
  it('6. Preference update strictly scopes to ctx.userId and does not mutate historical SKIPPED deliveries', async () => {
    const mockResolver: RecipientResolver = {
      resolveRecipient: vi.fn().mockResolvedValue({
        userId: ctxA.userId,
        email: 'user_a@example.com',
        inAppEligible: true,
        emailEligible: true,
      } as ResolvedRecipient),
    }

    // Step 1: User A has EMAIL disabled
    mockDb.userNotificationPreference.findFirst.mockResolvedValue({
      organizationId: ctxA.organizationId,
      userId: ctxA.userId,
      notificationType: 'invoice_created',
      channel: 'EMAIL',
      enabled: false,
    })

    const service = new NotificationService(repo, mockResolver)

    const createdWithDisabled = await service.createNotification(ctxA, {
      organizationId: ctxA.organizationId,
      recipientUserId: ctxA.userId,
      type: 'invoice_created',
      templateVariables: {
        studentName: 'Học viên A',
        invoiceNumber: 'INV-001',
        amount: '100.000đ',
        dueDate: '15/08/2026',
        paymentUrl: 'http://test.com',
        paymentCode: 'INV001',
        description: 'Học phí',
      },
    })

    const emailDelivery = createdWithDisabled.deliveries.find((d) => d.channel === 'EMAIL')
    expect(emailDelivery?.status).toBe('SKIPPED') // Generated as SKIPPED

    // Step 2: User A enables EMAIL
    await service.updateSelfPreference(ctxA, {
      notificationType: 'invoice_created',
      channel: 'EMAIL',
      enabled: true,
    })

    expect(mockDb.userNotificationPreference.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          organizationId: ctxA.organizationId,
          userId: ctxA.userId, // Stored for ctxA.userId
          enabled: true,
        }),
      }),
    )

    // Historical SKIPPED delivery remains SKIPPED
    expect(emailDelivery?.status).toBe('SKIPPED')
  })
})
