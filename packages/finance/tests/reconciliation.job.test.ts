/**
 * reconciliation.job.test.ts — Unit tests for Finance Reconciliation Job
 */

import { describe, it, expect, vi } from 'vitest'
import { Prisma } from '@prisma/client'
import { ReconciliationJob } from '../src/reconciliation.job.ts'

describe('ReconciliationJob', () => {
  it('scans unmatched active enrollments for a tenant and creates invoices idempotently', async () => {
    const mockPrisma = {
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'enr_rec_1',
            organizationId: 'org_rec_1',
            studentId: 'stu_rec_1',
            classScheduleId: 'cs_rec_1',
            enrollmentFeeAmountSnapshot: new Prisma.Decimal('500000'),
            enrollmentFeeCurrencySnapshot: 'VND',
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: 'cs_rec_1',
            classSchedule: {
              id: 'cs_rec_1',
              name: 'Math 101',
            },
          },
        ]),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }

    const mockInvoiceRepo = {
      findBySourceKey: vi.fn().mockResolvedValue(null),
      createWithPaymentCode: vi.fn().mockResolvedValue({ id: 'inv_rec_1' }),
    }

    const job = new ReconciliationJob(mockPrisma as any)
    const result = await job.runForOrganization('org_rec_1', mockInvoiceRepo as any)

    expect(result.scanned).toBe(1)
    expect(result.created).toBe(1)
    expect(result.skipped).toBe(0)
    expect(mockInvoiceRepo.createWithPaymentCode).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_rec_1',
        sourceId: 'enr_rec_1',
        sourceKey: 'enrollment:enr_rec_1:activation',
        amount: '500000',
        currency: 'VND',
      })
    )
  })

  // ---------------------------------------------------------------------------
  // Requirement 1: Legacy enrollment snapshot Policy B
  // ---------------------------------------------------------------------------
  it('Policy B: skips active enrollment if pricing snapshot is null (does NOT use live price)', async () => {
    const mockPrisma = {
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'enr_legacy_null_snapshot',
            organizationId: 'org_rec_1',
            studentId: 'stu_rec_1',
            classScheduleId: 'cs_rec_1',
            enrollmentFeeAmountSnapshot: null, // Legacy enrollment without snapshot!
            enrollmentFeeCurrencySnapshot: null,
            classSchedule: {
              id: 'cs_rec_1',
              name: 'Legacy Course',
              enrollmentFeeAmount: new Prisma.Decimal('500000'), // Live price exists!
              enrollmentFeeCurrency: 'VND',
            },
          },
        ]),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }

    const mockInvoiceRepo = {
      findBySourceKey: vi.fn(),
      createWithPaymentCode: vi.fn(),
    }

    const job = new ReconciliationJob(mockPrisma as any)
    const result = await job.runForOrganization('org_rec_1', mockInvoiceRepo as any)

    expect(result.scanned).toBe(1)
    expect(result.created).toBe(0)
    expect(result.skipped).toBe(1) // Skipped per Policy B REVIEW_REQUIRED
    expect(mockInvoiceRepo.createWithPaymentCode).not.toHaveBeenCalled()
  })

  // ---------------------------------------------------------------------------
  // Requirement 2: Batch tenant isolation
  // ---------------------------------------------------------------------------
  it('Batch tenant isolation: Org A job does NOT query or create invoices for Org B', async () => {
    const mockPrisma = {
      enrollment: {
        findMany: vi.fn().mockImplementation((args: { where?: { organizationId?: string } }) => {
          if (args.where?.organizationId === 'org_A') {
            return Promise.resolve([
              {
                id: 'enr_org_A',
                organizationId: 'org_A',
                studentId: 'stu_A',
                classScheduleId: 'cs_A',
                enrollmentFeeAmountSnapshot: new Prisma.Decimal('300000'),
                enrollmentFeeCurrencySnapshot: 'VND',
                pricingSourceType: 'CLASS_SCHEDULE',
                pricingSourceId: 'cs_A',
                classSchedule: { id: 'cs_A', name: 'Course A' },
              },
            ])
          }
          return Promise.resolve([])
        }),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }

    const repoA = {
      findBySourceKey: vi.fn().mockResolvedValue(null),
      createWithPaymentCode: vi.fn().mockResolvedValue({ id: 'inv_A' }),
    }

    const job = new ReconciliationJob(mockPrisma as any)
    const resultA = await job.runForOrganization('org_A', repoA as any)

    expect(resultA.scanned).toBe(1)
    expect(resultA.created).toBe(1)
    expect(repoA.createWithPaymentCode).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org_A' })
    )

    // Verify findMany was strictly called with organizationId: 'org_A'
    expect(mockPrisma.enrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org_A' }),
      })
    )
  })

  it('uses Enrollment pricing snapshot instead of current ClassSchedule price if ClassSchedule price changed', async () => {
    const mockPrisma = {
      enrollment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'enr_snapshot_test',
            organizationId: 'org_rec_1',
            studentId: 'stu_rec_1',
            classScheduleId: 'cs_rec_1',
            enrollmentFeeAmountSnapshot: new Prisma.Decimal('1000000'),
            enrollmentFeeCurrencySnapshot: 'VND',
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: 'cs_rec_1',
            classSchedule: {
              id: 'cs_rec_1',
              name: 'Advanced Physics',
              enrollmentFeeAmount: new Prisma.Decimal('1500000'), // Live price changed!
            },
          },
        ]),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }

    const mockInvoiceRepo = {
      findBySourceKey: vi.fn().mockResolvedValue(null),
      createWithPaymentCode: vi.fn().mockResolvedValue({ id: 'inv_snapshot_1' }),
    }

    const job = new ReconciliationJob(mockPrisma as any)
    const result = await job.runForOrganization('org_rec_1', mockInvoiceRepo as any)

    expect(result.created).toBe(1)
    // Invoice amount MUST be 1,000,000 (from snapshot), NOT 1,500,000
    expect(mockInvoiceRepo.createWithPaymentCode).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '1000000',
      })
    )
  })
})
