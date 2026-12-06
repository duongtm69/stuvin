/**
 * tests/payroll.service.test.ts
 *
 * Unit tests cho PayrollService với mock repos + mock events.
 * Tập trung vào:
 * 1. Idempotency — gọi calculatePeriod() nhiều lần → chỉ tính 1 lần
 * 2. Lock order — PROCESSING status set TRƯỚC khi query sessions
 * 3. LOCKED period — không được sửa
 * 4. Sub-teacher — PER_SESSION gán đúng effective teacher
 * 5. addAllowance() — guard + cộng đúng totalAmount
 * 6. approvePeriod() — state machine đúng
 * 7. Error rollback — PROCESSING → DRAFT khi lỗi giữa chừng
 */

import { describe, it, expect, vi } from 'vitest'
import { PayrollService, PayrollCurrencyMismatchError, MissingPayrollCurrencyError } from '../src/payroll.service'
import { PayrollPolicies } from '../src/payroll.policies'

const { mockTx } = vi.hoisted(() => {
  return {
    mockTx: {
      classSession: {
        findFirst: vi.fn(),
      },
      classSchedule: {
        findFirst: vi.fn(),
      },
      enrollment: {
        count: vi.fn(),
      },
      attendanceRecord: {
        count: vi.fn(),
      },
      payRate: {
        findMany: vi.fn(),
      },
      instructorProfile: {
        findFirst: vi.fn(),
      },
      teacherPayConfig: {
        findFirst: vi.fn(),
      },
      sessionPayrollRecord: {
        upsert: vi.fn().mockImplementation((args: any) =>
          Promise.resolve({
            id: 'spr_1',
            ...args.create,
          })
        ),
      },
    },
  }
})

vi.mock('@stuvin/db', () => {
  return {
    prisma: {
      $transaction: vi.fn((cb: any) => cb(mockTx)),
      ...mockTx,
    },
    withTenantContext: vi.fn((_organizationId: string, cb: any) => cb(mockTx)),
    createTenantDb: vi.fn(() => ({})),
  }
})


import { PayrollPeriodStatus } from '../src/payroll.types'
import type {
  PayrollPeriod,
  PayrollRecord,
  PayrollComponent,
  TeacherPayConfig,
} from '../src/payroll.types'
import type { TenantContext } from '../src/payroll.types'

// ================================================================
// Helpers
// ================================================================

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  permissions: ['payroll.view', 'payroll.process'],
}

function makePeriod(overrides: Partial<PayrollPeriod> = {}): PayrollPeriod {
  return {
    id: 'period_1',
    organizationId: 'org_test',
    period: '2026-08',
    status: PayrollPeriodStatus.DRAFT,
    processedBy: null,
    processedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeRecord(overrides: Partial<PayrollRecord> = {}): PayrollRecord {
  return {
    id: 'record_1',
    organizationId: 'org_test',
    periodId: 'period_1',
    teacherId: 'teacher_A',
    totalAmount: 5_000_000 as unknown as PayrollRecord['totalAmount'],
    currency: 'VND',
    calculatedAt: new Date(),
    calculatedBy: 'user_admin',
    components: [] as PayrollComponent[],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeConfig(overrides: Partial<TeacherPayConfig> = {}): TeacherPayConfig {
  return {
    id: 'config_1',
    organizationId: 'org_test',
    teacherId: 'teacher_A',
    baseSalary: 5_000_000 as unknown as TeacherPayConfig['baseSalary'],
    ratePerSession: 150_000 as unknown as TeacherPayConfig['ratePerSession'],
    currency: 'VND',
    effectiveFrom: new Date('2026-01-01'),
    effectiveTo: null,
    note: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

// ================================================================
// Mock setup
// ================================================================

function makeMocks() {
  const mockPeriodRepo = {
    findOrCreateDraft: vi.fn(),
    findById: vi.fn(),
    findByPeriod: vi.fn(),
    updateStatus: vi.fn(),
    lockPeriodAndAttendance: vi.fn().mockResolvedValue({ attendanceLockedCount: 0 }),
    acquireProcessingLock: vi.fn().mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT }),
    restorePreviousStatus: vi.fn().mockResolvedValue(true),
    saveCalculatedResultsAtomic: vi.fn().mockResolvedValue(undefined),
  }

  const mockRecordRepo = {
    findOrCreate: vi.fn(),
    updateTotal: vi.fn(),
    findByPeriod: vi.fn(),
    findByTeacherAndPeriod: vi.fn(),
  }

  const mockComponentRepo = {
    createMany: vi.fn().mockResolvedValue([]),
    createOne: vi.fn(),
    addAllowanceAtomic: vi.fn(),
    findByRecord: vi.fn(),
  }

  const mockPayConfigRepo = {
    findForTeacher: vi.fn(),
    findTeacherIdsWithConfig: vi.fn().mockResolvedValue(['teacher_A']),
    create: vi.fn(),
    closeCurrentConfig: vi.fn(),
  }

  const mockSessionRepo = {
    findCompletedInPeriod: vi.fn().mockResolvedValue([]),
  }

  const mockEvents = {
    publishPeriodCalculated: vi.fn().mockResolvedValue(undefined),
    publishPeriodLocked: vi.fn().mockResolvedValue(undefined),
  }

  const policies = new PayrollPolicies()

  const service = new PayrollService(
    policies,
    mockEvents as any,
    mockPayConfigRepo as any,
    mockPeriodRepo as any,
    mockRecordRepo as any,
    mockComponentRepo as any,
    mockSessionRepo as any,
  )

  return { service, mockPeriodRepo, mockRecordRepo, mockComponentRepo, mockPayConfigRepo, mockSessionRepo, mockEvents }
}

// ================================================================
// calculatePeriod — idempotency
// ================================================================

describe('calculatePeriod() — idempotency', () => {
  it('returns PERIOD_LOCKED immediately without any DB writes when period is LOCKED', async () => {
    const { service, mockPeriodRepo, mockSessionRepo } = makeMocks()
    mockPeriodRepo.findOrCreateDraft.mockResolvedValue(
      makePeriod({ status: PayrollPeriodStatus.LOCKED }),
    )

    const result = await service.calculatePeriod(adminCtx, {
      period: '2026-08',
      processedBy: 'user_admin',
    })

    expect(result).toEqual({ success: false, reason: 'PERIOD_LOCKED', period: '2026-08' })
    // Không query sessions, không viết gì
    expect(mockSessionRepo.findCompletedInPeriod).not.toHaveBeenCalled()
  })

  it('returns ALREADY_PROCESSING when another worker is running', async () => {
    const { service, mockPeriodRepo } = makeMocks()
    mockPeriodRepo.findOrCreateDraft.mockResolvedValue(
      makePeriod({ status: PayrollPeriodStatus.PROCESSING }),
    )

    const result = await service.calculatePeriod(adminCtx, {
      period: '2026-08',
      processedBy: 'user_admin',
    })

    expect(result).toEqual({ success: false, reason: 'ALREADY_PROCESSING', period: '2026-08' })
  })
})

// ================================================================
// calculatePeriod — PROCESSING status lock order
// ================================================================

describe('calculatePeriod() — concurrent lock (PROCESSING set TRƯỚC query)', () => {
  it('sets PROCESSING status before querying sessions', async () => {
    const { service, mockPeriodRepo, mockSessionRepo, mockPayConfigRepo } = makeMocks()

    mockPeriodRepo.findOrCreateDraft.mockResolvedValue(makePeriod())
    mockPeriodRepo.acquireProcessingLock.mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT })
    mockPayConfigRepo.findForTeacher.mockResolvedValue([makeConfig()])

    const callOrder: string[] = []
    mockPeriodRepo.acquireProcessingLock.mockImplementation(() => {
      callOrder.push('acquireProcessingLock')
      return Promise.resolve({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT })
    })
    mockSessionRepo.findCompletedInPeriod.mockImplementation(() => {
      callOrder.push('findCompletedInPeriod')
      return Promise.resolve([])
    })

    await service.calculatePeriod(adminCtx, { period: '2026-08', processedBy: 'user_admin' })

    const lockIdx = callOrder.indexOf('acquireProcessingLock')
    const queryIdx = callOrder.indexOf('findCompletedInPeriod')
    expect(lockIdx).toBeLessThan(queryIdx)
  })
})

// ================================================================
// calculatePeriod — sub-teacher
// ================================================================

describe('calculatePeriod() — sub-teacher PER_SESSION attribution', () => {
  it('credits substitute teacher for sessions they taught', async () => {
    const { service, mockPeriodRepo, mockSessionRepo, mockPayConfigRepo } = makeMocks()

    mockPeriodRepo.findOrCreateDraft.mockResolvedValue(makePeriod())
    mockPeriodRepo.acquireProcessingLock.mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT })
    mockPayConfigRepo.findTeacherIdsWithConfig.mockResolvedValue(['teacher_A', 'teacher_B'])
    mockPayConfigRepo.findForTeacher.mockResolvedValue([makeConfig()])

    // Session có override → teacher_B dạy thay
    mockSessionRepo.findCompletedInPeriod.mockResolvedValue([
      { id: 's1', startsAt: new Date(), overrideTeacherId: 'teacher_B', scheduleTeacherId: 'teacher_A' },
      { id: 's2', startsAt: new Date(), overrideTeacherId: null, scheduleTeacherId: 'teacher_A' },
    ])

    await service.calculatePeriod(adminCtx, { period: '2026-08', processedBy: 'user_admin' })

    expect(mockPeriodRepo.saveCalculatedResultsAtomic).toHaveBeenCalledTimes(1)
    const calls = mockPeriodRepo.saveCalculatedResultsAtomic.mock.calls[0]
    const recordsCreated = (calls?.[2] ?? []) as Array<{ teacherId: string; totalAmount: number }>

    const teacherARecord = recordsCreated.find((r) => r.teacherId === 'teacher_A')
    const teacherBRecord = recordsCreated.find((r) => r.teacherId === 'teacher_B')

    // teacher_A: BASE_SALARY (5M) + PER_SESSION 1 buổi (150k) = 5_150_000
    expect(teacherARecord?.totalAmount).toBe(5_150_000)
    // teacher_B: BASE_SALARY (5M) + PER_SESSION 1 buổi (150k) = 5_150_000
    expect(teacherBRecord?.totalAmount).toBe(5_150_000)
  })
})

// ================================================================
// calculatePeriod — error rollback
// ================================================================

describe('calculatePeriod() — error rollback', () => {
  it('resets status to DRAFT when an error occurs mid-calculation', async () => {
    const { service, mockPeriodRepo, mockSessionRepo } = makeMocks()

    mockPeriodRepo.findOrCreateDraft.mockResolvedValue(makePeriod())
    mockPeriodRepo.acquireProcessingLock.mockResolvedValue({ acquired: true, previousStatus: PayrollPeriodStatus.DRAFT })

    // Simulate lỗi khi query sessions
    mockSessionRepo.findCompletedInPeriod.mockRejectedValue(new Error('DB connection lost'))

    await expect(
      service.calculatePeriod(adminCtx, { period: '2026-08', processedBy: 'user_admin' }),
    ).rejects.toThrow('DB connection lost')

    // Status phải được rollback về previousStatus (DRAFT)
    expect(mockPeriodRepo.restorePreviousStatus).toHaveBeenCalledWith(adminCtx, 'period_1', PayrollPeriodStatus.DRAFT)
  })
})

// ================================================================
// addAllowance
// ================================================================

describe('addAllowance()', () => {
  it('adds allowance and updates total when period is not LOCKED', async () => {
    const { service, mockPeriodRepo, mockRecordRepo, mockComponentRepo } = makeMocks()

    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.PROCESSED }))
    mockRecordRepo.findByTeacherAndPeriod.mockResolvedValue(makeRecord({ totalAmount: 5_000_000 as any }))
    mockComponentRepo.addAllowanceAtomic.mockResolvedValue({
      component: { id: 'comp_1' },
      newTotal: 5_500_000,
    })

    const result = await service.addAllowance(adminCtx, {
      periodId: 'period_1',
      teacherId: 'teacher_A',
      amount: 500_000,
      description: 'Phụ cấp xăng xe tháng 8',
    })

    expect(result).toEqual({
      success: true,
      componentId: 'comp_1',
      newTotal: 5_500_000,
    })
    expect(mockComponentRepo.addAllowanceAtomic).toHaveBeenCalledWith(adminCtx, {
      periodId: 'period_1',
      recordId: 'record_1',
      amount: 500_000,
      description: 'Phụ cấp xăng xe tháng 8',
      actorId: 'user_admin',
    })
  })

  it('returns PERIOD_LOCKED when period is LOCKED — cannot add allowance', async () => {
    const { service, mockPeriodRepo } = makeMocks()
    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.LOCKED }))

    const result = await service.addAllowance(adminCtx, {
      periodId: 'period_1',
      teacherId: 'teacher_A',
      amount: 500_000,
      description: 'Test',
    })

    expect(result).toEqual({ success: false, reason: 'PERIOD_LOCKED', periodId: 'period_1' })
  })

  it('returns RECORD_NOT_FOUND when teacher has no record in period', async () => {
    const { service, mockPeriodRepo, mockRecordRepo } = makeMocks()
    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.PROCESSED }))
    mockRecordRepo.findByTeacherAndPeriod.mockResolvedValue(null)

    const result = await service.addAllowance(adminCtx, {
      periodId: 'period_1',
      teacherId: 'teacher_unknown',
      amount: 500_000,
      description: 'Test',
    })

    expect(result).toEqual({ success: false, reason: 'RECORD_NOT_FOUND', teacherId: 'teacher_unknown' })
  })
})

// ================================================================
// approvePeriod — state machine
// ================================================================

describe('approvePeriod() — state machine', () => {
  it('transitions PROCESSED → LOCKED and publishes event', async () => {
    const { service, mockPeriodRepo, mockEvents } = makeMocks()
    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.PROCESSED }))
    mockPeriodRepo.lockPeriodAndAttendance.mockResolvedValue({ attendanceLockedCount: 3 })

    const result = await service.approvePeriod(adminCtx, { periodId: 'period_1' }, 'user_admin')

    expect(result).toEqual({ success: true, periodId: 'period_1' })
    expect(mockPeriodRepo.lockPeriodAndAttendance).toHaveBeenCalledWith(
      adminCtx,
      'period_1',
      '2026-08',
      'user_admin',
      expect.any(Date),
    )
    expect(mockEvents.publishPeriodLocked).toHaveBeenCalledOnce()
  })

  it('returns ALREADY_LOCKED when period is already LOCKED', async () => {
    const { service, mockPeriodRepo } = makeMocks()
    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.LOCKED }))

    const result = await service.approvePeriod(adminCtx, { periodId: 'period_1' }, 'user_admin')
    expect(result).toEqual({ success: false, reason: 'ALREADY_LOCKED' })
  })

  it('returns NOT_PROCESSED when period is DRAFT (chưa tính xong)', async () => {
    const { service, mockPeriodRepo } = makeMocks()
    mockPeriodRepo.findById.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.DRAFT }))

    const result = await service.approvePeriod(adminCtx, { periodId: 'period_1' }, 'user_admin')
    expect(result).toEqual({
      success: false,
      reason: 'NOT_PROCESSED',
      currentStatus: 'DRAFT',
    })
  })
})

// ================================================================
// Permission — ForbiddenError
// ================================================================

describe('permission gates', () => {
  it('calculatePeriod throws ForbiddenError without payroll.process', async () => {
    const { service } = makeMocks()
    const noPermCtx: TenantContext = { ...adminCtx, permissions: ['payroll.view'] }

    await expect(
      service.calculatePeriod(noPermCtx, { period: '2026-08', processedBy: 'user' }),
    ).rejects.toThrow(/payroll.process/)
  })

  it('getPeriodSummary throws ForbiddenError without payroll.view', async () => {
    const { service, mockPeriodRepo } = makeMocks()
    mockPeriodRepo.findByPeriod.mockResolvedValue(null)
    const noPermCtx: TenantContext = { ...adminCtx, permissions: [] }

    await expect(
      service.getPeriodSummary(noPermCtx, '2026-08'),
    ).rejects.toThrow(/payroll.view/)
  })

  it('calculatePeriod throws PayrollCurrencyMismatchError if teacher has multiple pay config currencies', async () => {
    const { service, mockPeriodRepo, mockPayConfigRepo } = makeMocks()
    mockPeriodRepo.findOrCreateDraft.mockResolvedValue({
      period: makePeriod({ status: PayrollPeriodStatus.DRAFT }),
      isNew: false,
    })
    mockPeriodRepo.updateStatus.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.PROCESSING }))
    mockPayConfigRepo.findTeacherIdsWithConfig.mockResolvedValue(['tch_multi'])
    mockPayConfigRepo.findForTeacher.mockResolvedValue([
      { id: 'cfg1', organizationId: 'org_test', teacherId: 'tch_multi', baseSalary: 5000000, ratePerSession: 150000, currency: 'VND', effectiveFrom: new Date('2026-01-01'), effectiveTo: new Date('2026-08-01'), note: null, createdAt: new Date(), updatedAt: new Date() },
      { id: 'cfg2', organizationId: 'org_test', teacherId: 'tch_multi', baseSalary: 500, ratePerSession: 50, currency: 'USD', effectiveFrom: new Date('2026-08-01'), effectiveTo: null, note: null, createdAt: new Date(), updatedAt: new Date() },
    ])

    await expect(
      service.calculatePeriod(adminCtx, { period: '2026-08', processedBy: 'user' }),
    ).rejects.toThrow(PayrollCurrencyMismatchError)
  })

  it('createPayConfig throws MissingPayrollCurrencyError if currency is missing in both input and ctx', async () => {
    const { service } = makeMocks()
    const noCurrencyCtx: TenantContext = { ...adminCtx, currency: undefined }

    await expect(
      service.createPayConfig(noCurrencyCtx, { teacherId: 'tch_1', baseSalary: 5000000 }),
    ).rejects.toThrow(MissingPayrollCurrencyError)
  })

  it('calculates historical VND payroll successfully even if current org currency is USD', async () => {
    const { service, mockPeriodRepo, mockPayConfigRepo, mockRecordRepo } = makeMocks()
    mockPeriodRepo.findOrCreateDraft.mockResolvedValue({
      period: makePeriod({ status: PayrollPeriodStatus.DRAFT }),
      isNew: false,
    })
    mockPeriodRepo.updateStatus.mockResolvedValue(makePeriod({ status: PayrollPeriodStatus.PROCESSING }))
    mockPayConfigRepo.findTeacherIdsWithConfig.mockResolvedValue(['tch_historical_vnd'])
    mockPayConfigRepo.findForTeacher.mockResolvedValue([
      { id: 'cfg_vnd', organizationId: 'org_test', teacherId: 'tch_historical_vnd', baseSalary: 5000000, ratePerSession: 150000, currency: 'VND', effectiveFrom: new Date('2026-01-01'), effectiveTo: null, note: null, createdAt: new Date(), updatedAt: new Date() },
    ])
    mockRecordRepo.findOrCreate.mockResolvedValue({
      record: { id: 'rec_vnd', organizationId: 'org_test', periodId: 'period_1', teacherId: 'tch_historical_vnd', totalAmount: 5000000, currency: 'VND' },
      isNew: true,
    })

    // Current Organization currency switched to USD
    const orgUsdCtx: TenantContext = { ...adminCtx, currency: 'USD' }

    const result = await service.calculatePeriod(orgUsdCtx, { period: '2026-08', processedBy: 'user' })

    expect(result.success).toBe(true)
    const calls = mockPeriodRepo.saveCalculatedResultsAtomic.mock.calls[0]
    const records = (calls?.[2] ?? []) as Array<{ currency: string }>
    expect(records[0]?.currency).toBe('VND') // Preserves historical VND currency from PayConfig snapshot
  })

  describe('calculateSessionPayroll() — Session Payroll & Substitute Teacher Engine', () => {
    it('calculates substitute teacher payroll with base pay and per-student bonus', async () => {
      const { service } = makeMocks()

      mockTx.classSession.findFirst.mockResolvedValue({
        id: 'session_sub_1',
        organizationId: 'org_test',
        classScheduleId: 'sched_1',
        overrideInstructorProfileId: 'teacher_substitute_1', // Dạy thay
        status: 'COMPLETED',
        startsAt: new Date('2026-09-01T09:00:00Z'),
      })

      mockTx.classSchedule.findFirst.mockResolvedValue({
        id: 'sched_1',
        organizationId: 'org_test',
        instructorProfileId: 'teacher_primary_1',
      })

      mockTx.enrollment.count.mockResolvedValue(8)
      mockTx.attendanceRecord.count.mockResolvedValue(8)

      mockTx.payRate.findMany.mockResolvedValue([
        { type: 'PER_CLASS', amount: 200000 },
        { type: 'PER_HEAD', amount: 25000 },
      ])

      const result = await service.calculateSessionPayroll(adminCtx, 'session_sub_1')

      expect(result.success).toBe(true)
      expect(result.teacherId).toBe('teacher_substitute_1')
      expect(result.isSubstitute).toBe(true)
      expect(result.attendeeCount).toBe(8)
      expect(result.basePay).toBe(200000)
      expect(result.bonusPay).toBe(200000) // 8 * 25,000 = 200,000
      expect(result.totalPay).toBe(400000) // 200,000 + 200,000 = 400,000
      expect(mockTx.enrollment.count).not.toHaveBeenCalled()
      expect(mockTx.attendanceRecord.count).toHaveBeenCalledWith({
        where: {
          organizationId: 'org_test',
          classSessionId: 'session_sub_1',
          status: { in: ['PRESENT', 'LATE'] },
          deletedAt: null,
        },
      })
      expect(mockTx.sessionPayrollRecord.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { classSessionId: 'session_sub_1' },
          create: expect.objectContaining({
            isSubstitute: true,
            totalPay: 400000,
          }),
        }),
      )
    })

    it('calculates primary teacher payroll when no substitute is assigned', async () => {
      const { service } = makeMocks()

      mockTx.classSession.findFirst.mockResolvedValue({
        id: 'session_primary_1',
        organizationId: 'org_test',
        classScheduleId: 'sched_2',
        overrideInstructorProfileId: null, // Không có dạy thay
        status: 'COMPLETED',
        startsAt: new Date('2026-09-01T14:00:00Z'),
      })

      mockTx.classSchedule.findFirst.mockResolvedValue({
        id: 'sched_2',
        organizationId: 'org_test',
        instructorProfileId: 'teacher_primary_2',
      })

      mockTx.enrollment.count.mockResolvedValue(10)
      mockTx.attendanceRecord.count.mockResolvedValue(10)

      mockTx.payRate.findMany.mockResolvedValue([
        { type: 'PER_CLASS', amount: 300000 },
        { type: 'PER_HEAD', amount: 20000 },
      ])

      const result = await service.calculateSessionPayroll(adminCtx, 'session_primary_1')

      expect(result.success).toBe(true)
      expect(result.teacherId).toBe('teacher_primary_2')
      expect(result.isSubstitute).toBe(false)
      expect(result.attendeeCount).toBe(10)
      expect(result.basePay).toBe(300000)
      expect(result.bonusPay).toBe(200000) // 10 * 20,000 = 200,000
      expect(result.totalPay).toBe(500000)
    })

    it('rejects payroll calculation if class session is not COMPLETED', async () => {
      const { service } = makeMocks()

      mockTx.classSession.findFirst.mockResolvedValue({
        id: 'session_ongoing_1',
        organizationId: 'org_test',
        classScheduleId: 'sched_3',
        status: 'SCHEDULED',
      })

      await expect(
        service.calculateSessionPayroll(adminCtx, 'session_ongoing_1'),
      ).rejects.toThrow('CANNOT_CALCULATE_PAYROLL')
    })
  })
})
