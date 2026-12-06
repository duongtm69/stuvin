/**
 * services/worker/tests/member-renewal-worker.test.ts — Unit tests for Member Renewal Scheduler & Worker
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { MemberSubscriptionService } from '@stuvin/finance'
import {
  scheduleMemberRenewalCron,
  processMemberRenewalJob,
  MEMBER_RENEWAL_CRON_JOB_ID,
  MEMBER_RENEWAL_CRON_PATTERN,
  MEMBER_RENEWAL_QUEUE_NAME,
} from '../src/member-renewal.worker'
import { QUEUE_SPECIFICATIONS } from '../src/queue-registry'

describe('Member Renewal Worker & Scheduler (R4B-1)', () => {
  afterEach(() => vi.restoreAllMocks())
  it('scheduleMemberRenewalCron enqueues job with stable jobId and 5-min cron pattern', async () => {
    const mockQueue = {
      add: vi.fn().mockResolvedValue({ id: MEMBER_RENEWAL_CRON_JOB_ID }),
    }

    await scheduleMemberRenewalCron(mockQueue as never)

    const spec = QUEUE_SPECIFICATIONS[MEMBER_RENEWAL_QUEUE_NAME]!

    expect(mockQueue.add).toHaveBeenCalledWith(
      'process-due-member-renewals',
      {},
      expect.objectContaining({
        jobId: MEMBER_RENEWAL_CRON_JOB_ID,
        repeat: {
          pattern: MEMBER_RENEWAL_CRON_PATTERN,
        },
        attempts: spec.maxAttempts,
        backoff: {
          type: spec.backoffType,
          delay: spec.backoffDelayMs,
        },
      }),
    )
  })

  it('processMemberRenewalJob delegates through MemberSubscriptionService and collects execution stats', async () => {
    const mockJob = {
      id: 'job_renew_test_1',
      data: { organizationId: 'org_test_123', asOf: '2026-02-01T00:00:00Z' },
    }

    const query = vi.spyOn(MemberSubscriptionService.prototype, 'queryDueManualSubscriptions')
      .mockResolvedValue([{ id: 'sub_due_1', organizationId: 'org_test_123' }] as never)
    const renewal = vi.spyOn(MemberSubscriptionService.prototype, 'processManualRenewal')
      .mockResolvedValue({ outcome: 'CREATED', invoice: { id: 'inv_new_1' } } as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'activateDueSettledPeriods')
      .mockResolvedValue({ scanned: 0, activated: 0, alreadyActivated: 0, skippedNotDue: 0, errors: 0 })

    const stats = await processMemberRenewalJob(mockJob as never)
    expect(query).toHaveBeenCalledWith({ organizationId: 'org_test_123', asOf: new Date(mockJob.data.asOf), limit: 100 })
    expect(renewal).toHaveBeenCalledWith({ organizationId: 'org_test_123', memberSubscriptionId: 'sub_due_1', asOf: new Date(mockJob.data.asOf) })

    expect(stats.scanned).toBe(1)
    expect(stats.created).toBe(1)
    expect(stats.alreadyExists).toBe(0)
    expect(stats.activated).toBe(0)
    expect(stats.errors).toBe(0)
  })

  it('fails the job after an individual renewal fails so BullMQ retries instead of reporting completion', async () => {
    vi.spyOn(MemberSubscriptionService.prototype, 'queryDueManualSubscriptions')
      .mockResolvedValue([{ id: 'sub_due_1', organizationId: 'org_test_123' }] as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'processManualRenewal')
      .mockRejectedValue(new Error('database unavailable'))
    vi.spyOn(MemberSubscriptionService.prototype, 'activateDueSettledPeriods')
      .mockResolvedValue({ scanned: 0, activated: 0, alreadyActivated: 0, skippedNotDue: 0, errors: 0 })
    await expect(processMemberRenewalJob({ id: 'failed-renewal', data: { organizationId: 'org_test_123' } } as never))
      .rejects.toThrow('Member renewal requires retry or reconciliation (1 errors)')
  })

  it('fails the job when the activation batch reports a financial error', async () => {
    vi.spyOn(MemberSubscriptionService.prototype, 'queryDueManualSubscriptions').mockResolvedValue([])
    vi.spyOn(MemberSubscriptionService.prototype, 'activateDueSettledPeriods')
      .mockResolvedValue({ scanned: 1, activated: 0, alreadyActivated: 0, skippedNotDue: 0, errors: 1 })
    await expect(processMemberRenewalJob({ id: 'failed-activation', data: { organizationId: 'org_test_123' } } as never))
      .rejects.toThrow('Member renewal requires retry or reconciliation (1 errors)')
  })

  it('counts a stale scheduler claim outside its billing window without creating an obligation', async () => {
    vi.spyOn(MemberSubscriptionService.prototype, 'queryDueManualSubscriptions')
      .mockResolvedValue([{ id: 'sub_claimed_before_another_worker', organizationId: 'org_test_123' }] as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'processManualRenewal')
      .mockResolvedValue({ outcome: 'SKIPPED_NOT_DUE' } as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'activateDueSettledPeriods')
      .mockResolvedValue({ scanned: 0, activated: 0, alreadyActivated: 0, skippedNotDue: 0, errors: 0 })
    const stats = await processMemberRenewalJob({ id: 'stale-claim', data: {} } as never)
    expect(stats).toMatchObject({ scanned: 1, created: 0, skippedNotDue: 1, activated: 0, errors: 0 })
  })

  it('reports future zero-price settlement without claiming that access was activated', async () => {
    vi.spyOn(MemberSubscriptionService.prototype, 'queryDueManualSubscriptions')
      .mockResolvedValue([{ id: 'future_free_subscription', organizationId: 'org_test_123' }] as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'processManualRenewal')
      .mockResolvedValue({ outcome: 'ZERO_PRICE_SETTLED' } as never)
    vi.spyOn(MemberSubscriptionService.prototype, 'activateDueSettledPeriods')
      .mockResolvedValue({ scanned: 0, activated: 0, alreadyActivated: 0, skippedNotDue: 0, errors: 0 })
    const stats = await processMemberRenewalJob({ id: 'future-settlement', data: {} } as never)
    expect(stats).toMatchObject({ scanned: 1, zeroPriceSettled: 1, zeroPriceActivated: 0, activated: 0, errors: 0 })
  })

})
