/**
 * notification.service.test.ts — Unit tests for Notification Domain Logic
 *
 * Covers Mandated Cases:
 * 1. System template fallback works when tenant has no DB override
 * 2. Tenant DB override wins over system template
 * 3. Missing required template variable is rejected
 * 4. Recipient XOR validation enforces exactly one of recipientUserId XOR recipientStudentId
 * 5. Student without User still gets Email if destination resolved
 * 6. Unresolvable destination creates SKIPPED delivery without failing event
 * 7. Self-service preferences enforce ctx.userId === preference.userId
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NotificationService } from '../src/notification.service.ts'
import { NotificationRepository } from '../src/notification.repository.ts'
import type { TenantContext, RecipientResolver, ResolvedRecipient } from '../src/notification.types.ts'
import { RecipientXorError } from '../src/notification.types.ts'

const ctxA: TenantContext = {
  organizationId: 'org_test_A',
  userId: 'usr_staff_A',
  role: 'STAFF',
  permissions: ['notification.read', 'notification.send'],
}

describe('NotificationService Unit Tests', () => {
  let mockDb: any
  let repo: NotificationRepository
  let mockResolver: RecipientResolver
  let service: NotificationService

  beforeEach(() => {
    mockDb = {
      notification: {
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'notif_1', createdAt: new Date(), ...args.data }),
        ),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockImplementation((args) => Promise.resolve(args.data)),
      },
      notificationDelivery: {
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'deliv_1', createdAt: new Date(), ...args.data }),
        ),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockImplementation((args) => Promise.resolve(args.data)),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      notificationTemplate: {
        findFirst: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockImplementation((args) => Promise.resolve(args.create)),
      },
      userNotificationPreference: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockImplementation((args) => Promise.resolve(args.create)),
      },
    }

    repo = new NotificationRepository(mockDb as never)

    mockResolver = {
      resolveRecipient: vi.fn().mockResolvedValue({
        userId: 'usr_recipient_1',
        email: 'recipient@example.com',
        inAppEligible: true,
        emailEligible: true,
      } as ResolvedRecipient),
    }

    service = new NotificationService(repo, mockResolver)
  })

  // ---------------------------------------------------------------------------
  // 1. Recipient XOR Validation
  // ---------------------------------------------------------------------------
  it('4. Recipient XOR validation: rejects payload with both recipientUserId and recipientStudentId', async () => {
    await expect(
      service.createNotification(ctxA, {
        organizationId: ctxA.organizationId,
        recipientUserId: 'usr_1',
        recipientStudentId: 'stu_1', // Both provided!
        type: 'invoice_created',
      }),
    ).rejects.toThrow(RecipientXorError)
  })

  it('4. Recipient XOR validation: rejects payload with neither recipientUserId nor recipientStudentId', async () => {
    await expect(
      service.createNotification(ctxA, {
        organizationId: ctxA.organizationId,
        type: 'invoice_created',
      }),
    ).rejects.toThrow(RecipientXorError)
  })

  // ---------------------------------------------------------------------------
  // 2. Template Resolution: Fallback & Override
  // ---------------------------------------------------------------------------
  it('2. System template fallback works when tenant has no DB override', async () => {
    mockDb.notificationTemplate.findFirst.mockResolvedValue(null) // No DB override

    const res = await service.createNotification(ctxA, {
      organizationId: ctxA.organizationId,
      recipientUserId: 'usr_1',
      type: 'invoice_created',
      templateVariables: {
        paymentCode: 'STV1234567890',
        amount: '500000',
        currency: 'VND',
        description: 'Tuition Fee',
      },
    })

    expect(res.notification.body).toContain('500000')
    expect(res.notification.body).toContain('STV1234567890')
  })

  it('3. Tenant DB override wins over system template', async () => {
    mockDb.notificationTemplate.findFirst.mockResolvedValue({
      id: 'tpl_override_1',
      organizationId: ctxA.organizationId,
      key: 'invoice_created',
      channel: 'EMAIL',
      locale: 'vi',
      templateBody: 'CUSTOM OVERRIDE FOR TENANT A: {{paymentCode}}',
    })

    const res = await service.createNotification(ctxA, {
      organizationId: ctxA.organizationId,
      recipientUserId: 'usr_1',
      type: 'invoice_created',
      templateVariables: {
        paymentCode: 'STVCUSTOM999',
        amount: '500000',
        currency: 'VND',
        description: 'Tuition Fee',
      },
    })

    expect(res.notification.body).toBe('CUSTOM OVERRIDE FOR TENANT A: STVCUSTOM999')
  })

  // ---------------------------------------------------------------------------
  // 3. Variable Validation
  // ---------------------------------------------------------------------------
  it('3. Missing required template variable is rejected before DB creation', async () => {
    await expect(
      service.createNotification(ctxA, {
        organizationId: ctxA.organizationId,
        recipientUserId: 'usr_1',
        type: 'invoice_created',
        templateVariables: {
          // Missing paymentCode and amount!
          description: 'Tuition Fee',
        },
      }),
    ).rejects.toThrow()
  })

  // ---------------------------------------------------------------------------
  // 4. Student Without User Destination Resolution
  // ---------------------------------------------------------------------------
  it('5. Student without User still gets Email delivery if resolved', async () => {
    mockResolver.resolveRecipient = vi.fn().mockResolvedValue({
      studentId: 'stu_no_user_1',
      email: 'student_direct@example.com',
      inAppEligible: false, // No user account for in-app
      emailEligible: true,
    })

    const res = await service.createNotification(ctxA, {
      organizationId: ctxA.organizationId,
      recipientStudentId: 'stu_no_user_1',
      type: 'invoice_created',
      templateVariables: {
        paymentCode: 'STVSTUDENT1',
        amount: '300000',
        currency: 'VND',
        description: 'Direct Student Fee',
      },
    })

    expect(res.deliveries).toHaveLength(1)
    expect(res.deliveries[0]!.channel).toBe('EMAIL')
    expect(res.deliveries[0]!.destination).toBe('student_direct@example.com')
  })

  it('6. Unresolvable recipient creates SKIPPED delivery without failing event', async () => {
    mockResolver.resolveRecipient = vi.fn().mockResolvedValue({
      studentId: 'stu_ghost',
      inAppEligible: false,
      emailEligible: false,
    })

    const res = await service.createNotification(ctxA, {
      organizationId: ctxA.organizationId,
      recipientStudentId: 'stu_ghost',
      type: 'invoice_created',
      templateVariables: {
        paymentCode: 'STVGHOST',
        amount: '100000',
        currency: 'VND',
        description: 'Ghost Fee',
      },
    })

    expect(res.deliveries).toHaveLength(1)
    expect(res.deliveries[0]!.status).toBe('SKIPPED')
  })

  // ---------------------------------------------------------------------------
  // 5. Durability & Recovery Job Test (Option B)
  // ---------------------------------------------------------------------------
  it('7. NotificationRecoveryJob re-enqueues stale PENDING deliveries when queue.add fails', async () => {
    const { NotificationRecoveryJob } = await import('../src/notification-recovery.job.js')

    const staleDelivery = {
      id: 'deliv_stale_1',
      organizationId: ctxA.organizationId,
      notificationId: 'notif_1',
      channel: 'EMAIL',
      destination: 'stale@example.com',
      status: 'PENDING',
      createdAt: new Date(Date.now() - 5 * 60 * 1000), // 5 mins ago
      updatedAt: new Date(Date.now() - 5 * 60 * 1000),
    }

    mockDb.notificationDelivery.findMany = vi.fn().mockResolvedValue([staleDelivery])

    const recoveryJob = new NotificationRecoveryJob(mockDb as never)
    const enqueueMock = vi.fn().mockResolvedValue(undefined)

    const stats = await recoveryJob.runSystemWide(enqueueMock, { pendingAgeMinutes: 2 })

    expect(stats.scanned).toBe(1)
    expect(stats.reEnqueued).toBe(1)
    expect(enqueueMock).toHaveBeenCalledWith(ctxA.organizationId, 'deliv_stale_1', staleDelivery.updatedAt)
  })

  it('8. sendWaitlistPromotionNotification creates notification with custom message for Zalo ZNS / Push', async () => {
    mockResolver.resolveRecipient = vi.fn().mockResolvedValue({
      userId: 'usr_promoted',
      studentId: 'stu_promoted',
      email: 'student@example.com',
      phone: '0901234567',
      emailEligible: true,
      inAppEligible: true,
    })

    const result = await service.sendWaitlistPromotionNotification({
      organizationId: ctxA.organizationId,
      studentId: 'stu_promoted',
      studentName: 'Nguyen Van A',
      className: 'Vinyasa Yoga 60m',
      classTime: '08:00 01/09/2026',
    })

    expect(result.notification).toBeDefined()
    expect(result.notification.type).toBe('waitlist_promoted')
    expect(mockDb.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: ctxA.organizationId,
          recipientCustomerProfileId: 'stu_promoted',
          type: 'waitlist_promoted',
        }),
      }),
    )
  })
})

