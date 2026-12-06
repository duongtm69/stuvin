/**
 * notification-worker.test.ts — Unit tests for Notification Worker & Adapters
 *
 * Covers Mandated Cases:
 * 1. Concurrent workers: atomic claim prevents duplicate execution
 * 2. Production environment refuses ConsoleEmailAdapter
 * 3. Production environment without RESEND_API_KEY refuses ResendEmailAdapter
 */

import { describe, it, expect, vi } from 'vitest'
import {
  processNotificationDeliveryJob,
} from '../src/notification-worker.js'
import { ConsoleEmailAdapter, ResendEmailAdapter, createEmailAdapter, NotificationRepository } from '@stuvin/notification'

describe('Notification Worker & Email Adapter Guardrails', () => {
  it('Production environment strictly PROHIBITS ConsoleEmailAdapter', () => {
    expect(() => new ConsoleEmailAdapter(true)).toThrow('strictly prohibited in production')
    expect(() => createEmailAdapter('console', undefined, true)).toThrow('not allowed in production')
  })

  it('Production environment strictly FAILS if Resend is requested without RESEND_API_KEY', () => {
    expect(() => new ResendEmailAdapter('', true)).toThrow('RESEND_API_KEY is missing')
    expect(() => createEmailAdapter('resend', '', true)).toThrow('RESEND_API_KEY is missing')
  })

  it('Concurrent workers: atomic claim prevents second worker from calling adapter.send()', async () => {
    const mockJob = {
      id: 'job_delivery_123',
      data: { organizationId: 'org_worker_test', deliveryId: 'deliv_atomic_1' },
    }

    const mockAdapter = {
      channel: 'EMAIL' as const,
      providerName: 'RESEND' as const,
      send: vi.fn().mockResolvedValue({ providerMessageId: 'msg_123' }),
    }

    // Worker 1 claims status PROCESSING -> atomicClaim returns true
    // Worker 2 tries claiming status PROCESSING -> atomicClaim returns false (count: 0)
    let claimedCount = 0
    const mockPrisma = {
      notificationDelivery: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'deliv_atomic_1',
          organizationId: 'org_worker_test',
          notificationId: 'notif_1',
          channel: 'EMAIL',
          destination: 'user@example.com',
          status: 'PENDING',
          scheduledAt: new Date(0),
          idempotencyKey: 'notification-worker-unit-test',
        }),
        updateMany: vi.fn().mockImplementation((args) => {
          if (args.data.status !== 'PROCESSING') return Promise.resolve({ count: 1 })
          claimedCount++
          return Promise.resolve({ count: claimedCount === 1 ? 1 : 0 })
        }),
        update: vi.fn().mockImplementation((args) => Promise.resolve(args.data)),
      },
      notification: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'notif_1',
          organizationId: 'org_worker_test',
          title: 'Test Notification',
          body: 'Test Body',
          type: 'CLASS_REMINDER',
        }),
      },
    }

    const repo = new NotificationRepository(mockPrisma as never)
    vi.spyOn(repo, 'quarantineExpiredDelivery').mockResolvedValue(false)

    // Simulating two workers attempting job concurrently
    const [res1, res2] = await Promise.all([
      processNotificationDeliveryJob(mockJob as any, { EMAIL: mockAdapter as any }, repo),
      processNotificationDeliveryJob(mockJob as any, { EMAIL: mockAdapter as any }, repo),
    ])

    // Only ONE worker should have executed send()
    expect(mockAdapter.send).toHaveBeenCalledTimes(1)
    expect(res1.outcome === 'sent' || res2.outcome === 'sent').toBe(true)
    expect(res1.outcome === 'already_processed' || res2.outcome === 'already_processed').toBe(true)
  })
})
