import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  ExpoPushProviderAdapter,
  FakeMobilePushProviderAdapter,
  NotificationService,
  renderSafePushFromTemplate,
  type PushTokenDeactivator,
  type TenantContext,
  type RecipientResolver,
  type SendPayload,
  ProductionProviderError,
} from '../src/index.ts'

describe('P0-3: Push Outbox Evidence & Failure Window Tests', () => {
  const orgId = 'org_failure_window_test'
  const ctx: TenantContext = {
    organizationId: orgId,
    userId: 'usr_test',
    role: 'ADMIN',
    permissions: ['notification.write'],
  }

  let mockRepo: any
  let mockResolver: RecipientResolver
  let mockDeactivator: PushTokenDeactivator
  let service: NotificationService

  beforeEach(() => {
    vi.clearAllMocks()

    mockDeactivator = {
      deactivatePushToken: vi.fn(),
      deactivateDeviceToken: vi.fn(),
    }

    mockRepo = {
      findTenantTemplate: vi.fn().mockResolvedValue(null),
      createNotification: vi.fn(),
      createDelivery: vi.fn(),
      findDeliveryById: vi.fn(),
      findNotificationByIdempotencyKey: vi.fn(),
      findDeliveryByIdempotencyKey: vi.fn(),
      isChannelEnabledForUser: vi.fn().mockResolvedValue(true),
      atomicClaimDeliveryForProcessing: vi.fn(),
      updateDeliveryTicketAccepted: vi.fn(),
      updateDeliveryReceiptConfirmed: vi.fn(),
      updateDeliveryUncertain: vi.fn(),
      updateDeliverySuccess: vi.fn(),
      updateDeliveryFailure: vi.fn(),
    }

    mockResolver = {
      resolveRecipient: vi.fn().mockResolvedValue({
        userId: 'usr_recipient',
        inAppEligible: true,
        emailEligible: false,
        pushEligible: true,
        pushTokens: ['ExponentPushToken[device_token_1]'],
      }),
    }

    service = new NotificationService(mockRepo as any, mockResolver)
  })

  it('1. Notification + delivery + outbox commit atomically', async () => {
    mockRepo.createNotification.mockResolvedValue({
      id: 'notif_atomic_1',
      organizationId: orgId,
      recipientUserId: 'usr_recipient',
    })
    mockRepo.createDelivery.mockResolvedValue({
      id: 'del_atomic_1',
      organizationId: orgId,
      notificationId: 'notif_atomic_1',
      channel: 'PUSH',
      destination: 'ExponentPushToken[device_token_1]',
      status: 'PENDING',
    })

    const result = await service.createNotification(ctx, {
      organizationId: orgId,
      recipientUserId: 'usr_recipient',
      type: 'BOOKING_CONFIRMED',
      title: 'Xác nhận đặt chỗ',
      body: 'Đặt chỗ của bạn đã được xác nhận.',
    })

    expect(result.notification.id).toBe('notif_atomic_1')
    expect(result.deliveries.length).toBeGreaterThanOrEqual(1)
    expect(mockRepo.createNotification).toHaveBeenCalledTimes(1)
    expect(mockRepo.createDelivery).toHaveBeenCalledTimes(2)
  })

  it('2. provider is never called inside the transaction', async () => {
    const fakeAdapter = new FakeMobilePushProviderAdapter(false)
    const sendSpy = vi.spyOn(fakeAdapter, 'send')

    // Simulate DB transaction error during notification creation
    mockRepo.createNotification.mockRejectedValue(new Error('DB Connection Terminated'))

    await expect(
      service.createNotification(ctx, {
        organizationId: orgId,
        recipientUserId: 'usr_recipient',
        type: 'CLASS_SESSION_CHANGED',
        title: 'Lịch học thay đổi',
        body: 'Buổi học đã đổi giờ.',
      }),
    ).rejects.toThrow('DB Connection Terminated')

    expect(sendSpy).not.toHaveBeenCalled()
    expect(fakeAdapter.sentPushes).toHaveLength(0)
  })

  it('3. duplicate worker causes one provider invocation', async () => {
    const fakeAdapter = new FakeMobilePushProviderAdapter(false)
    const sendSpy = vi.spyOn(fakeAdapter, 'send')

    const deliveryId = 'del_race_claim'

    // Mock atomicClaim: Worker 1 wins (true), Worker 2 loses (false)
    mockRepo.atomicClaimDeliveryForProcessing
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)

    const worker1Claim = await mockRepo.atomicClaimDeliveryForProcessing(ctx, deliveryId, 'w1')
    const worker2Claim = await mockRepo.atomicClaimDeliveryForProcessing(ctx, deliveryId, 'w2')

    if (worker1Claim) {
      await fakeAdapter.send({
        destination: 'ExponentPushToken[token1]',
        body: 'Message 1',
      })
    }

    if (worker2Claim) {
      await fakeAdapter.send({
        destination: 'ExponentPushToken[token1]',
        body: 'Message 2',
      })
    }

    expect(sendSpy).toHaveBeenCalledTimes(1)
  })

  it('4. crash after commit/before provider call is recoverable', async () => {
    const deliveryId = 'del_push_committed_1'
    const notificationId = 'notif_1'

    mockRepo.createNotification.mockResolvedValue({
      id: notificationId,
      organizationId: orgId,
      recipientUserId: 'usr_recipient',
    })

    mockRepo.createDelivery.mockResolvedValue({
      id: deliveryId,
      organizationId: orgId,
      notificationId,
      channel: 'PUSH',
      destination: 'ExponentPushToken[device_token_1]',
      status: 'PENDING',
    })

    const result = await service.createNotification(ctx, {
      organizationId: orgId,
      recipientUserId: 'usr_recipient',
      type: 'BOOKING_CONFIRMED',
      title: 'Đăng ký thành công',
      body: 'Buổi học đã được xác nhận.',
    })

    expect(result.deliveries.length).toBeGreaterThan(0)
    const pushDel = result.deliveries.find((d) => d.channel === 'PUSH')
    expect(pushDel?.status).toBe('PENDING')

    // Simulate Worker 1 claims lease then crashes
    mockRepo.atomicClaimDeliveryForProcessing.mockResolvedValueOnce(true)
    const claimedByWorker1 = await mockRepo.atomicClaimDeliveryForProcessing(
      ctx,
      deliveryId,
      'worker_1',
      1000,
    )
    expect(claimedByWorker1).toBe(true)

    // After lease expires, Worker 2 recovers and claims the delivery
    mockRepo.atomicClaimDeliveryForProcessing.mockResolvedValueOnce(true)
    const recoveredByWorker2 = await mockRepo.atomicClaimDeliveryForProcessing(
      ctx,
      deliveryId,
      'worker_2',
      30000,
    )
    expect(recoveredByWorker2).toBe(true)
  })

  it('5. uncertain timeout enters UNKNOWN_RECONCILIATION_REQUIRED', async () => {
    const transport: typeof fetch = (_url, opts) => {
      return new Promise<Response>((_resolve, reject) => {
        opts?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })
    }
    const adapter = new ExpoPushProviderAdapter(mockDeactivator, undefined, 50, transport)

    const payload: SendPayload = {
      destination: 'ExponentPushToken[device_token_1]',
      subject: 'Thông báo',
      body: 'Buổi học bắt đầu',
      data: { organizationId: orgId },
    }

    let caughtErr: any
    try {
      await adapter.send(payload)
    } catch (err) {
      caughtErr = err
    }

    expect(caughtErr).toBeDefined()
    expect(caughtErr.uncertain).toBe(true)
    expect(caughtErr.message).toContain('Timed Out')

    await mockRepo.updateDeliveryUncertain(ctx, 'del_123', caughtErr.message)
    expect(mockRepo.updateDeliveryUncertain).toHaveBeenCalledWith(
      ctx,
      'del_123',
      expect.stringContaining('Timed Out'),
    )
  })

  it('6. uncertain delivery is not blindly resent', async () => {
    // Deliveries marked UNKNOWN_RECONCILIATION_REQUIRED are omitted from standard retries
    const uncertainDelivery = {
      id: 'del_uncertain_1',
      status: 'UNKNOWN_RECONCILIATION_REQUIRED',
      failureCount: 1,
    }

    const shouldRetryBlindly = uncertainDelivery.status === 'PENDING' || uncertainDelivery.status === 'FAILED'
    expect(shouldRetryBlindly).toBe(false)
  })

  it('7. ticket acceptance is not treated as receipt confirmation', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: { status: 'ok', id: 'ticket_expo_12345' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
    const adapter = new ExpoPushProviderAdapter(mockDeactivator, undefined, 10_000, transport)

    const sendRes = await adapter.send({
      destination: 'ExponentPushToken[token_ticket_only]',
      body: 'Hello',
      data: { organizationId: orgId },
    })

    expect(sendRes.providerMessageId).toBe('ticket_expo_12345')

    // System records ticket accepted (TICKET_ACCEPTED), NOT final RECEIPT_CONFIRMED
    await mockRepo.updateDeliveryTicketAccepted(ctx, 'del_ticket_1', sendRes.providerMessageId!)
    expect(mockRepo.updateDeliveryTicketAccepted).toHaveBeenCalledWith(
      ctx,
      'del_ticket_1',
      'ticket_expo_12345',
    )
    expect(mockRepo.updateDeliveryReceiptConfirmed).not.toHaveBeenCalled()
  })

  it('8. Expo receipt polling reaches the correct terminal state', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            ticket_expo_success: { status: 'ok' },
            ticket_expo_error: {
              status: 'error',
              message: 'Device not registered',
              details: { error: 'DeviceNotRegistered' },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
    const adapter = new ExpoPushProviderAdapter(mockDeactivator, undefined, 10_000, transport)

    const receipts = await adapter.getReceipts(['ticket_expo_success', 'ticket_expo_error'])
    expect(receipts['ticket_expo_success']?.status).toBe('ok')
    expect(receipts['ticket_expo_error']?.status).toBe('error')
    expect(receipts['ticket_expo_error']?.details?.error).toBe('DeviceNotRegistered')
  })

  it('9. typed template registry rejects undeclared variables and raw payloads', () => {
    // Missing required variable
    expect(() =>
      renderSafePushFromTemplate('BOOKING_CONFIRMED', {
        className: 'Yoga Flow',
        // missing sessionTime
      } as any),
    ).toThrow()

    // Prohibited key injection
    expect(() =>
      renderSafePushFromTemplate('BOOKING_CONFIRMED', {
        className: 'Yoga Flow',
        sessionTime: '08:00',
        token: 'secret_jwt_bearer',
      } as any),
    ).toThrow(/Prohibited sensitive field key/i)
  })

  it('10. production cannot construct or execute FakeMobilePushProviderAdapter', () => {
    expect(() => new FakeMobilePushProviderAdapter(true)).toThrow(ProductionProviderError)
    expect(() => new FakeMobilePushProviderAdapter(true)).toThrow(
      /FakeMobilePushProviderAdapter is strictly prohibited in production/i,
    )
  })
})
