/**
 * reconciliation-worker.test.ts — Unit tests for Reconciliation Scheduler & Worker
 */

import { describe, it, expect, vi } from 'vitest'
import {
  scheduleReconciliationCron,
  processReconciliationJob,
  RECONCILIATION_CRON_JOB_ID,
  RECONCILIATION_CRON_PATTERN,
} from '../src/reconciliation-worker.js'
import { Prisma } from '@prisma/client'

describe('Reconciliation Worker & Scheduler', () => {
  it('scheduleReconciliationCron enqueues job with stable jobId and 5-min cron pattern', async () => {
    const mockQueue = {
      add: vi.fn().mockResolvedValue({ id: RECONCILIATION_CRON_JOB_ID }),
    }

    await scheduleReconciliationCron(mockQueue as never)

    expect(mockQueue.add).toHaveBeenCalledWith(
      'reconcile-unmatched-enrollments',
      {},
      expect.objectContaining({
        jobId: RECONCILIATION_CRON_JOB_ID,
        repeat: {
          pattern: RECONCILIATION_CRON_PATTERN,
        },
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
      }),
    )
  })

  it('processReconciliationJob executes ReconciliationJob runner and returns statistics', async () => {
    const mockJob = {
      id: 'job_test_123',
      data: { organizationId: 'org_worker_test', batchSize: 50 },
    }

    const mockPrisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'enr_worker_1',
            organizationId: 'org_worker_test',
            customerProfileId: 'cust_1',
            enrollmentFeeAmountSnapshot: new Prisma.Decimal('600000'),
            enrollmentFeeCurrencySnapshot: 'VND',
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: 'cs_1',
            classSchedule: {
              id: 'cs_1',
              name: 'Science 101',
              enrollmentFeeAmount: new Prisma.Decimal('600000'),
              enrollmentFeeCurrency: 'VND',
            },
          },
        ]),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'inv_worker_1' }),
      },
    }

    const mockInvoiceRepo = {
      findBySourceKey: vi.fn().mockResolvedValue(null),
      createWithPaymentCode: vi.fn().mockResolvedValue({ id: 'inv_worker_1' }),
    }

    const result = await processReconciliationJob(mockJob as never, mockPrisma as never, mockInvoiceRepo as never)

    expect(result.scanned).toBe(1)
    expect(result.created).toBe(1)
    expect(result.errors).toBe(0)
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(4)
    const recoveryQueries = mockPrisma.$queryRaw.mock.calls
      .map(([query]) => (query as Prisma.Sql).sql)
      .filter((sql) => sql.includes('class-checkout-settlement:'))
    expect(recoveryQueries).toHaveLength(1)
    expect(recoveryQueries[0]).toContain('i.status=\'PAID\'')
  })
})
