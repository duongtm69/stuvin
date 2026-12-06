import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InboxDeliveryService } from '../src/inbox-delivery.service'

const { mockPrisma, dbDeliveries, dbAttempts } = vi.hoisted(() => {
  const deliveries: any[] = []
  const attempts: any[] = []

  const prismaMock = {
    inboxMessageDelivery: {
      findFirst: vi.fn(({ where }) => {
        return (
          deliveries.find(
            (d) => d.id === where.id && (!where.organizationId || d.organizationId === where.organizationId),
          ) || null
        )
      }),
      findUniqueOrThrow: vi.fn(({ where }) => {
        const found = deliveries.find((d) => d.id === where.id)
        if (!found) throw new Error('Not found')
        return found
      }),
      update: vi.fn(({ where, data }) => {
        const item = deliveries.find((d) => d.id === where.id)
        if (!item) throw new Error('Not found')
        if (data.attemptCount?.increment) {
          item.attemptCount = (item.attemptCount || 0) + data.attemptCount.increment
        }
        Object.assign(item, {
          ...data,
          attemptCount: item.attemptCount,
        })
        return item
      }),
    },
    inboxDeliveryAttempt: {
      create: vi.fn(({ data }) => {
        const attempt = { id: `att_${attempts.length + 1}`, ...data }
        attempts.push(attempt)
        return attempt
      }),
    },
    customerProfile: { findFirst: vi.fn().mockResolvedValue({ id: 'c1', email: 'c1@stuvin.local' }) },
    lead: { findFirst: vi.fn().mockResolvedValue(null) },
    instructorProfile: { findFirst: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(async (fn) => fn(prismaMock)),
  }

  return { mockPrisma: prismaMock, dbDeliveries: deliveries, dbAttempts: attempts }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  platformPrisma: mockPrisma,
}))

describe('Phase C6: Delivery Outbox State-Machine Certification', () => {
  const mockPort = {
    sendEmail: vi.fn(),
  }

  const ctx = {
    organizationId: 'org_test_state_machine',
    userId: 'usr_staff_1',
  }

  beforeEach(() => {
    dbDeliveries.length = 0
    dbAttempts.length = 0
    vi.clearAllMocks()
  })

  it('Valid Path: PENDING -> PROCESSING -> SENT on provider success', async () => {
    const service = new InboxDeliveryService(mockPort as any)

    dbDeliveries.push({
      id: 'del_valid_1',
      organizationId: ctx.organizationId,
      state: 'PENDING',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 0,
      stableDeliveryId: 'stable_del_1',
      message: {
        id: 'm1',
        conversationId: 'conv1',
        channel: 'EMAIL',
        body: '<p>Invoice details</p>',
        conversation: { subjectType: 'CUSTOMER', subjectId: 'c1' },
      },
    })

    mockPort.sendEmail.mockResolvedValue({
      success: true,
      externalMessageId: 'resend_msg_123',
    })

    const result = await service.dispatchDelivery(ctx, 'del_valid_1', 'worker_1')

    expect(result).not.toBeNull()
    expect(result?.state).toBe('SENT')
    expect(result?.lockedUntil).toBeNull()
    expect(result?.attemptCount).toBe(1)

    // Verify delivery attempt was created with SUCCESS
    expect(dbAttempts.length).toBe(1)
    expect(dbAttempts[0].status).toBe('SUCCESS')
  })

  it('Transient Failure Path: PENDING -> PROCESSING -> PENDING for retry when attemptCount < 3', async () => {
    const service = new InboxDeliveryService(mockPort as any)

    dbDeliveries.push({
      id: 'del_transient_1',
      organizationId: ctx.organizationId,
      state: 'PENDING',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 0,
      stableDeliveryId: 'stable_del_2',
      message: {
        id: 'm2',
        conversationId: 'conv2',
        channel: 'EMAIL',
        body: '<p>Welcome</p>',
        conversation: { subjectType: 'CUSTOMER', subjectId: 'c1' },
      },
    })

    mockPort.sendEmail.mockResolvedValue({
      success: false,
      errorCode: 'RATE_LIMIT_429',
      errorCategory: 'TRANSIENT',
    })

    const result = await service.dispatchDelivery(ctx, 'del_transient_1', 'worker_1')

    expect(result?.state).toBe('PENDING') // Reset to PENDING for retry
    expect(result?.attemptCount).toBe(1)
    expect(result?.lockedUntil).toBeNull() // Lock released
    expect(dbAttempts[0].status).toBe('FAILURE')
  })

  it('Permanent Exhaustion Path: transitions to FAILED when attemptCount reaches threshold', async () => {
    const service = new InboxDeliveryService(mockPort as any)

    dbDeliveries.push({
      id: 'del_exhausted_1',
      organizationId: ctx.organizationId,
      state: 'PENDING',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 2, // 3rd attempt will exhaust
      stableDeliveryId: 'stable_del_3',
      message: {
        id: 'm3',
        conversationId: 'conv3',
        channel: 'EMAIL',
        body: '<p>Booking</p>',
        conversation: { subjectType: 'CUSTOMER', subjectId: 'c1' },
      },
    })

    mockPort.sendEmail.mockResolvedValue({
      success: false,
      errorCode: 'INVALID_RECIPIENT_550',
      errorCategory: 'PERMANENT',
    })

    const result = await service.dispatchDelivery(ctx, 'del_exhausted_1', 'worker_1')

    expect(result?.state).toBe('FAILED')
    expect(result?.attemptCount).toBe(3)
    expect(dbAttempts[0].status).toBe('RETRY_EXHAUSTED')
  })

  it('Uncertain Outcome Path: transitions to UNKNOWN_RECONCILIATION_REQUIRED', async () => {
    const service = new InboxDeliveryService(mockPort as any)

    dbDeliveries.push({
      id: 'del_uncertain_1',
      organizationId: ctx.organizationId,
      state: 'PENDING',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 0,
      stableDeliveryId: 'stable_del_4',
      message: {
        id: 'm4',
        conversationId: 'conv4',
        channel: 'EMAIL',
        body: '<p>Receipt</p>',
        conversation: { subjectType: 'CUSTOMER', subjectId: 'c1' },
      },
    })

    mockPort.sendEmail.mockResolvedValue({
      success: false,
      errorCode: 'SOCKET_HANG_UP',
      errorCategory: 'UNCERTAIN',
    })

    const result = await service.dispatchDelivery(ctx, 'del_uncertain_1', 'worker_1')

    expect(result?.state).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
  })

  it('Invalid Transition: already SENT delivery is never dispatched or transitioned', async () => {
    const service = new InboxDeliveryService(mockPort as any)

    dbDeliveries.push({
      id: 'del_already_sent',
      organizationId: ctx.organizationId,
      state: 'SENT',
      lockedUntil: null,
      lockedBy: null,
      attemptCount: 1,
      stableDeliveryId: 'stable_del_5',
      message: {
        id: 'm5',
        conversationId: 'conv5',
        channel: 'EMAIL',
        body: '<p>Done</p>',
        conversation: { subjectType: 'CUSTOMER', subjectId: 'c1' },
      },
    })

    const result = await service.dispatchDelivery(ctx, 'del_already_sent', 'worker_1')
    expect(result).toBeNull()
    expect(mockPort.sendEmail).not.toHaveBeenCalled()
  })
})
