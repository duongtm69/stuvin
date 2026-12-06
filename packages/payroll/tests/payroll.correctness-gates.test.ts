/**
 * packages/payroll/tests/payroll.correctness-gates.test.ts
 *
 * Specific correctness gates required prior to Founder UAT:
 * 1. Timezone boundary selection (Vietnam UTC+7)
 * 2. DST conversion accuracy (America/New_York)
 * 3. Forced-failure rollback (Atomic transaction)
 * 4. Concurrent PROCESSING lock (Atomic mutex)
 */

import { describe, it, expect, vi } from 'vitest'
import { parsePeriod, PayrollPeriodStatus } from '../src/payroll.types'
import { PayrollPeriodRepository } from '../src/payroll.repository'
import { PayrollService } from '../src/payroll.service'
import { PayrollPolicies } from '../src/payroll.policies'
import type { TenantContext } from '../src/payroll.types'

describe('P0 — Organization Timezone & Correctness Gates', () => {
  describe('TIMEZONE REGRESSION TEST — VIETNAM (Asia/Ho_Chi_Minh)', () => {
    it('correctly calculates UTC boundaries for 2026-08 in Asia/Ho_Chi_Minh', () => {
      const { periodStartUtc, nextPeriodStartUtc } = parsePeriod('2026-08', 'Asia/Ho_Chi_Minh')

      // 2026-08-01 00:00:00 in UTC+7 = 2026-07-31T17:00:00.000Z
      expect(periodStartUtc.toISOString()).toBe('2026-07-31T17:00:00.000Z')

      // 2026-09-01 00:00:00 in UTC+7 = 2026-08-31T17:00:00.000Z
      expect(nextPeriodStartUtc.toISOString()).toBe('2026-08-31T17:00:00.000Z')
    })

    it('correctly filters sessions A, B, C, D around Vietnam month boundaries', () => {
      const { periodStartUtc, nextPeriodStartUtc } = parsePeriod('2026-08', 'Asia/Ho_Chi_Minh')

      // Session A: 2026-08-01 01:00 local (2026-07-31T18:00:00Z UTC)
      const sessionA = new Date('2026-07-31T18:00:00Z')
      const isAIncluded = sessionA >= periodStartUtc && sessionA < nextPeriodStartUtc
      expect(isAIncluded).toBe(true)

      // Session B: 2026-07-31 23:30 local (2026-07-31T16:30:00Z UTC)
      const sessionB = new Date('2026-07-31T16:30:00Z')
      const isBIncluded = sessionB >= periodStartUtc && sessionB < nextPeriodStartUtc
      expect(isBIncluded).toBe(false) // EXCLUDED (was July in VN time)

      // Session C: 2026-08-31 23:30 local (2026-08-31T16:30:00Z UTC)
      const sessionC = new Date('2026-08-31T16:30:00Z')
      const isCIncluded = sessionC >= periodStartUtc && sessionC < nextPeriodStartUtc
      expect(isCIncluded).toBe(true) // INCLUDED (was August 31 in VN time)

      // Session D: 2026-09-01 01:00 local (2026-08-31T18:00:00Z UTC)
      const sessionD = new Date('2026-08-31T18:00:00Z')
      const isDIncluded = sessionD >= periodStartUtc && sessionD < nextPeriodStartUtc
      expect(isDIncluded).toBe(false) // EXCLUDED (was September in VN time)
    })
  })

  describe('DST REGRESSION TEST — AMERICA/NEW_YORK', () => {
    it('accurately resolves UTC boundaries across DST transitions without fixed 24h day multipliers', () => {
      // Nov 2026 in NY transitions EDT (UTC-4) -> EST (UTC-5) on Nov 1
      const { periodStartUtc, nextPeriodStartUtc } = parsePeriod('2026-11', 'America/New_York')

      // Nov 1 00:00 EDT (UTC-4) = 04:00Z
      expect(periodStartUtc.toISOString()).toBe('2026-11-01T04:00:00.000Z')

      // Dec 1 00:00 EST (UTC-5) = 05:00Z
      expect(nextPeriodStartUtc.toISOString()).toBe('2026-12-01T05:00:00.000Z')

      const monthMs = nextPeriodStartUtc.getTime() - periodStartUtc.getTime()
      // 30 days + 1 extra hour due to DST fall back = (30 * 24 + 1) * 3600 * 1000 = 2595600000 ms
      expect(monthMs).toBe(721 * 3600 * 1000)
    })
  })

  describe('P0 — PROCESSING LOCK CONCURRENCY', () => {
    it('prevents concurrent calculation execution using atomic acquireProcessingLock', async () => {
      const mockPeriodRepo = {
        findOrCreateDraft: vi.fn().mockResolvedValue({ id: 'period_1', status: PayrollPeriodStatus.DRAFT }),
        acquireProcessingLock: vi.fn()
          .mockResolvedValueOnce({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT })
          .mockResolvedValueOnce({ acquired: false, previousStatus: PayrollPeriodStatus.PROCESSING }),
        restorePreviousStatus: vi.fn(),
        saveCalculatedResultsAtomic: vi.fn(),
      }

      const mockSessionRepo = { findCompletedInPeriod: vi.fn().mockResolvedValue([]) }
      const mockPayConfigRepo = {
        findTeacherIdsWithConfig: vi.fn().mockResolvedValue([]),
        findForTeacher: vi.fn().mockResolvedValue([]),
      }
      const mockEvents = { publishPeriodCalculated: vi.fn() }

      const ctx: TenantContext = {
        organizationId: 'org_lock_test',
        userId: 'admin_1',
        permissions: ['payroll.process'],
        timezone: 'Asia/Ho_Chi_Minh',
      }

      const service = new PayrollService(
        new PayrollPolicies(),
        mockEvents as never,
        mockPayConfigRepo as never,
        mockPeriodRepo as never,
        {} as never,
        {} as never,
        mockSessionRepo as never,
      )

      const [res1, res2] = await Promise.all([
        service.calculatePeriod(ctx, { period: '2026-08', processedBy: 'admin_1' }),
        service.calculatePeriod(ctx, { period: '2026-08', processedBy: 'admin_1' }),
      ])

      const successCount = [res1, res2].filter((r) => r.success).length
      const busyCount = [res1, res2].filter((r) => !r.success && r.reason === 'ALREADY_PROCESSING').length

      expect(successCount).toBe(1)
      expect(busyCount).toBe(1)
    })
  })

  describe('P0 — PREVIOUS STABLE STATUS RECOVERY ON FAILURE', () => {
    it('REGRESSION TEST 1 — DRAFT failure restores status to DRAFT', async () => {
      const mockPeriodRepo = {
        findOrCreateDraft: vi.fn().mockResolvedValue({ id: 'period_1', status: PayrollPeriodStatus.DRAFT }),
        acquireProcessingLock: vi.fn().mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT }),
        restorePreviousStatus: vi.fn().mockResolvedValue(true),
        saveCalculatedResultsAtomic: vi.fn().mockRejectedValue(new Error('Forced DB write error')),
      }

      const mockSessionRepo = { findCompletedInPeriod: vi.fn().mockResolvedValue([]) }
      const mockPayConfigRepo = {
        findTeacherIdsWithConfig: vi.fn().mockResolvedValue(['teacher_A']),
        findForTeacher: vi.fn().mockResolvedValue([{
          id: 'cfg_1',
          organizationId: 'org_test',
          teacherId: 'teacher_A',
          baseSalary: 5000000,
          ratePerSession: 0,
          currency: 'VND',
          effectiveFrom: new Date('2026-01-01'),
          effectiveTo: null,
        }]),
      }
      const mockEvents = { publishPeriodCalculated: vi.fn() }

      const ctx: TenantContext = {
        organizationId: 'org_fail_test',
        userId: 'admin_1',
        permissions: ['payroll.process'],
        timezone: 'Asia/Ho_Chi_Minh',
      }

      const service = new PayrollService(
        new PayrollPolicies(),
        mockEvents as never,
        mockPayConfigRepo as never,
        mockPeriodRepo as never,
        {} as never,
        {} as never,
        mockSessionRepo as never,
      )

      await expect(
        service.calculatePeriod(ctx, { period: '2026-08', processedBy: 'admin_1' }),
      ).rejects.toThrow('Forced DB write error')

      // Restores exact previousStatus (DRAFT)
      expect(mockPeriodRepo.restorePreviousStatus).toHaveBeenCalledWith(ctx, 'period_1', PayrollPeriodStatus.DRAFT)
    })

    it('REGRESSION TEST 2 — PROCESSED recalculation failure restores status to PROCESSED (critical requirement)', async () => {
      const mockPeriodRepo = {
        findOrCreateDraft: vi.fn().mockResolvedValue({ id: 'period_processed_1', status: PayrollPeriodStatus.PROCESSED }),
        acquireProcessingLock: vi.fn().mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.PROCESSED }),
        restorePreviousStatus: vi.fn().mockResolvedValue(true),
        saveCalculatedResultsAtomic: vi.fn().mockRejectedValue(new Error('Forced atomic persistence failure')),
      }

      const mockSessionRepo = { findCompletedInPeriod: vi.fn().mockResolvedValue([]) }
      const mockPayConfigRepo = {
        findTeacherIdsWithConfig: vi.fn().mockResolvedValue(['teacher_A']),
        findForTeacher: vi.fn().mockResolvedValue([{
          id: 'cfg_1',
          organizationId: 'org_test',
          teacherId: 'teacher_A',
          baseSalary: 5000000,
          ratePerSession: 0,
          currency: 'VND',
          effectiveFrom: new Date('2026-01-01'),
          effectiveTo: null,
        }]),
      }
      const mockEvents = { publishPeriodCalculated: vi.fn() }

      const ctx: TenantContext = {
        organizationId: 'org_recalc_test',
        userId: 'admin_1',
        permissions: ['payroll.process'],
        timezone: 'Asia/Ho_Chi_Minh',
      }

      const service = new PayrollService(
        new PayrollPolicies(),
        mockEvents as never,
        mockPayConfigRepo as never,
        mockPeriodRepo as never,
        {} as never,
        {} as never,
        mockSessionRepo as never,
      )

      await expect(
        service.calculatePeriod(ctx, { period: '2026-08', processedBy: 'admin_1' }),
      ).rejects.toThrow('Forced atomic persistence failure')

      // Restores exact previousStatus (PROCESSED) — NOT DRAFT!
      expect(mockPeriodRepo.restorePreviousStatus).toHaveBeenCalledWith(ctx, 'period_processed_1', PayrollPeriodStatus.PROCESSED)
    })

    it('REGRESSION TEST 3 — Successful recalculation replaces calculation atomically and sets PROCESSED', async () => {
      const mockPeriodRepo = {
        findOrCreateDraft: vi.fn().mockResolvedValue({ id: 'period_processed_1', status: PayrollPeriodStatus.PROCESSED }),
        acquireProcessingLock: vi.fn().mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.PROCESSED }),
        saveCalculatedResultsAtomic: vi.fn().mockResolvedValue(undefined),
      }

      const mockSessionRepo = { findCompletedInPeriod: vi.fn().mockResolvedValue([]) }
      const mockPayConfigRepo = {
        findTeacherIdsWithConfig: vi.fn().mockResolvedValue(['teacher_A']),
        findForTeacher: vi.fn().mockResolvedValue([{
          id: 'cfg_1',
          organizationId: 'org_test',
          teacherId: 'teacher_A',
          baseSalary: 6000000,
          ratePerSession: 0,
          currency: 'VND',
          effectiveFrom: new Date('2026-01-01'),
          effectiveTo: null,
        }]),
      }
      const mockEvents = { publishPeriodCalculated: vi.fn().mockResolvedValue(undefined) }

      const ctx: TenantContext = {
        organizationId: 'org_recalc_success_test',
        userId: 'admin_1',
        permissions: ['payroll.process'],
        timezone: 'Asia/Ho_Chi_Minh',
      }

      const service = new PayrollService(
        new PayrollPolicies(),
        mockEvents as never,
        mockPayConfigRepo as never,
        mockPeriodRepo as never,
        {} as never,
        {} as never,
        mockSessionRepo as never,
      )

      const result = await service.calculatePeriod(ctx, { period: '2026-08', processedBy: 'admin_1' })

      expect(result.success).toBe(true)
      expect(mockPeriodRepo.saveCalculatedResultsAtomic).toHaveBeenCalledTimes(1)
      const calls = mockPeriodRepo.saveCalculatedResultsAtomic.mock.calls[0]
      const records = (calls?.[2] ?? []) as Array<{ totalAmount: number }>
      expect(records[0]?.totalAmount).toBe(6000000)
    })
  })

  describe('P1 — STALE PROCESSING LOCK RECOVERY', () => {
    it('1. fresh PROCESSING lock cannot be stolen', async () => {
      const now = new Date('2026-08-10T12:00:00Z')
      const freshUpdatedAt = new Date('2026-08-10T11:58:00Z') // 2 mins old (< 5 mins)

      const period = { id: 'period_fresh', status: PayrollPeriodStatus.PROCESSING, updatedAt: freshUpdatedAt }

      const mockTx = {
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(period),
          updateMany: vi.fn(),
        },
        payrollRecord: { count: vi.fn() },
      }

      const dbMock = {
        $transaction: vi.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      }

      const repo = new PayrollPeriodRepository(dbMock as never)
      const ctx: TenantContext = { organizationId: 'org_stale_1', userId: 'usr_1', permissions: [] }

      const result = await repo.acquireProcessingLock(ctx, 'period_fresh', now)

      expect(result.acquired).toBe(false)
      expect(result.previousStatus).toBe(PayrollPeriodStatus.PROCESSING)
      expect(mockTx.payrollRecord.count).not.toHaveBeenCalled()
    })

    it('2. stale PROCESSING from DRAFT with no processedAt marker restores DRAFT and allows lock acquisition', async () => {
      const now = new Date('2026-08-10T12:00:00Z')
      const staleUpdatedAt = new Date('2026-08-10T11:50:00Z') // 10 mins old (> 5 mins)

      const period = { id: 'period_stale_draft', status: PayrollPeriodStatus.PROCESSING, updatedAt: staleUpdatedAt, processedAt: null }

      const mockTx = {
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(period),
          updateMany: vi.fn()
            .mockResolvedValueOnce({ count: 1 }) // recovery updateMany to DRAFT succeeds
            .mockResolvedValueOnce({ count: 1 }), // lock updateMany DRAFT -> PROCESSING succeeds
        },
      }

      const dbMock = {
        $transaction: vi.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      }

      const repo = new PayrollPeriodRepository(dbMock as never)
      const ctx: TenantContext = { organizationId: 'org_stale_2', userId: 'usr_1', permissions: [] }

      const result = await repo.acquireProcessingLock(ctx, 'period_stale_draft', now)

      expect(result.acquired).toBe(true)
      expect(result.previousStatus).toBe(PayrollPeriodStatus.DRAFT)
      expect(mockTx.payrollPeriod.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id: 'period_stale_draft',
          organizationId: 'org_stale_2',
          status: PayrollPeriodStatus.PROCESSING,
          updatedAt: staleUpdatedAt,
        },
        data: { status: PayrollPeriodStatus.DRAFT },
      })
    })

    it('3. stale PROCESSING from PROCESSED with processedAt marker restores PROCESSED and allows lock acquisition', async () => {
      const now = new Date('2026-08-10T12:00:00Z')
      const staleUpdatedAt = new Date('2026-08-10T11:50:00Z') // 10 mins old (> 5 mins)
      const processedAt = new Date('2026-08-10T11:45:00Z')

      const period = { id: 'period_stale_processed', status: PayrollPeriodStatus.PROCESSING, updatedAt: staleUpdatedAt, processedAt }

      const mockTx = {
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(period),
          updateMany: vi.fn()
            .mockResolvedValueOnce({ count: 1 }) // recovery updateMany to PROCESSED succeeds
            .mockResolvedValueOnce({ count: 1 }), // lock updateMany PROCESSED -> PROCESSING succeeds
        },
      }

      const dbMock = {
        $transaction: vi.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      }

      const repo = new PayrollPeriodRepository(dbMock as never)
      const ctx: TenantContext = { organizationId: 'org_stale_3', userId: 'usr_1', permissions: [] }

      const result = await repo.acquireProcessingLock(ctx, 'period_stale_processed', now)

      expect(result.acquired).toBe(true)
      expect(result.previousStatus).toBe(PayrollPeriodStatus.PROCESSED)
      expect(mockTx.payrollPeriod.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id: 'period_stale_processed',
          organizationId: 'org_stale_3',
          status: PayrollPeriodStatus.PROCESSING,
          updatedAt: staleUpdatedAt,
        },
        data: { status: PayrollPeriodStatus.PROCESSED },
      })
    })

    it('4. stale PROCESSING from PROCESSED with ZERO PayrollRecords correctly recovers PROCESSED (not DRAFT)', async () => {
      const now = new Date('2026-08-10T12:00:00Z')
      const staleUpdatedAt = new Date('2026-08-10T11:50:00Z')
      const processedAt = new Date('2026-08-10T11:45:00Z')

      // A legitimately processed period that happens to have 0 records (e.g., no completed sessions)
      const period = { id: 'period_zero_records', status: PayrollPeriodStatus.PROCESSING, updatedAt: staleUpdatedAt, processedAt }

      const mockTx = {
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(period),
          updateMany: vi.fn()
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 1 }),
        },
      }

      const dbMock = {
        $transaction: vi.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      }

      const repo = new PayrollPeriodRepository(dbMock as never)
      const ctx: TenantContext = { organizationId: 'org_stale_4', userId: 'usr_1', permissions: [] }

      const result = await repo.acquireProcessingLock(ctx, 'period_zero_records', now)

      expect(result.acquired).toBe(true)
      expect(result.previousStatus).toBe(PayrollPeriodStatus.PROCESSED) // MUST recover PROCESSED, not DRAFT
      expect(mockTx.payrollPeriod.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id: 'period_zero_records',
          organizationId: 'org_stale_4',
          status: PayrollPeriodStatus.PROCESSING,
          updatedAt: staleUpdatedAt,
        },
        data: { status: PayrollPeriodStatus.PROCESSED },
      })
    })

    it('4. concurrent stale recovery attempts: only one wins safely', async () => {
      const now = new Date('2026-08-10T12:00:00Z')
      const staleUpdatedAt = new Date('2026-08-10T11:50:00Z')

      const period = { id: 'period_concurrent', status: PayrollPeriodStatus.PROCESSING, updatedAt: staleUpdatedAt }

      // First caller's recovery attempt succeeds (returns count: 1 for recovery & lock), second caller fails (returns count: 0 for recovery)
      let firstAttemptDone = false
      const mockTx = {
        payrollPeriod: {
          findFirst: vi.fn().mockImplementation(() => Promise.resolve(
            firstAttemptDone ? { ...period, status: PayrollPeriodStatus.PROCESSING } : period
          )),
          updateMany: vi.fn().mockImplementation(({ data }: { data: { status: string } }) => {
            if (!firstAttemptDone) {
              if (data.status === PayrollPeriodStatus.PROCESSING) firstAttemptDone = true
              return Promise.resolve({ count: 1 })
            }
            return Promise.resolve({ count: 0 })
          }),
        },
        payrollRecord: { count: vi.fn().mockResolvedValue(0) },
      }

      const dbMock = {
        $transaction: vi.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      }

      const repo = new PayrollPeriodRepository(dbMock as never)
      const ctx: TenantContext = { organizationId: 'org_stale_4', userId: 'usr_1', permissions: [] }

      const res1 = await repo.acquireProcessingLock(ctx, 'period_concurrent', now)
      const res2 = await repo.acquireProcessingLock(ctx, 'period_concurrent', now)

      expect(res1.acquired).toBe(true)
      expect(res2.acquired).toBe(false)
    })
  })
})
