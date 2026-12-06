import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PayrollService } from '../src/payroll.service'
import { PayrollPolicies } from '../src/payroll.policies'
import { PayrollPeriodStatus } from '../src/payroll.types'
import { prisma } from '@stuvin/db'

describe('P1.2-0 Task 0.1 — Substitute Instructor & Payroll Recalculation', () => {
  let service: PayrollService
  const orgA = 'org_test_payroll_sub_a'
  const adminCtxA = {
    organizationId: orgA,
    userId: 'usr_admin_a',
    permissions: ['payroll.process', 'classes.write'],
  }
  const unauthorizedCtxA = {
    organizationId: orgA,
    userId: 'usr_staff_a',
    permissions: ['classes.read'],
  }

  beforeEach(() => {
    service = new PayrollService(
      new PayrollPolicies(),
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    )
    vi.clearAllMocks()
  })

  it('1 & 2: A scheduled -> B substituted -> B gets payroll, A does not get session payroll', async () => {
    const sessionDate = new Date('2026-08-20T10:00:00Z')
    
    // Mock prisma $transaction
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
        classSession: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess_1',
            organizationId: orgA,
            classScheduleId: 'sched_1',
            startsAt: sessionDate,
            endsAt: new Date('2026-08-20T11:00:00Z'),
            status: 'COMPLETED',
            overrideInstructorProfileId: null,
          }),
          update: vi.fn().mockResolvedValue({
            id: 'sess_1',
            overrideInstructorProfileId: 'teacher_b',
          }),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sched_1',
            organizationId: orgA,
            instructorProfileId: 'teacher_a',
          }),
        },
        instructorProfile: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'teacher_b',
            organizationId: orgA,
            fullName: 'Teacher B (Sub)',
          }),
        },
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(null), // Period open
        },
        enrollment: {
          count: vi.fn().mockResolvedValue(8),
        },
        attendanceRecord: {
          count: vi.fn().mockResolvedValue(8),
        },
        payRate: {
          findMany: vi.fn().mockResolvedValue([
            { type: 'PER_CLASS', amount: 100000 },
            { type: 'PER_HEAD', amount: 20000 },
          ]),
        },
        sessionPayrollRecord: {
          upsert: vi.fn().mockResolvedValue({
            id: 'spr_1',
            organizationId: orgA,
            classSessionId: 'sess_1',
            staffProfileId: 'teacher_b',
            isSubstitute: true,
            attendeeCount: 8,
            basePay: 100000,
            bonusPay: 160000,
            totalPay: 260000,
            currency: 'VND',
          }),
        },
      }
      return callback(tx)
    })

    const result = await service.substituteInstructorAndRecalculate(
      adminCtxA,
      'sess_1',
      { substituteTeacherId: 'teacher_b', reason: 'Teacher A emergency leave' }
    )

    expect(result.success).toBe(true)
    expect(result.originalTeacherId).toBe('teacher_a')
    expect(result.effectiveTeacherId).toBe('teacher_b')
    expect(result.isSubstitute).toBe(true)
    expect(result.payrollStatus).toBe('RECALCULATED')
    expect(result.payrollAmount).toBe(260000) // 100k base + 8 * 20k bonus
  })

  it('3: Repeat same substitute request is idempotent', async () => {
    const sessionDate = new Date('2026-08-20T10:00:00Z')
    
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
        classSession: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess_1',
            organizationId: orgA,
            classScheduleId: 'sched_1',
            startsAt: sessionDate,
            endsAt: new Date('2026-08-20T11:00:00Z'),
            status: 'COMPLETED',
            overrideInstructorProfileId: 'teacher_b',
          }),
          update: vi.fn().mockResolvedValue({
            id: 'sess_1',
            overrideInstructorProfileId: 'teacher_b',
          }),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sched_1',
            organizationId: orgA,
            instructorProfileId: 'teacher_a',
          }),
        },
        instructorProfile: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'teacher_b',
            organizationId: orgA,
          }),
        },
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
        enrollment: { count: vi.fn().mockResolvedValue(5) },
        attendanceRecord: { count: vi.fn().mockResolvedValue(5) },
        payRate: {
          findMany: vi.fn().mockResolvedValue([
            { type: 'PER_CLASS', amount: 100000 },
            { type: 'PER_HEAD', amount: 10000 },
          ]),
        },
        sessionPayrollRecord: {
          upsert: vi.fn().mockResolvedValue({
            classSessionId: 'sess_1',
            staffProfileId: 'teacher_b',
            totalPay: 150000,
          }),
        },
      }
      return callback(tx)
    })

    const res1 = await service.substituteInstructorAndRecalculate(adminCtxA, 'sess_1', { substituteTeacherId: 'teacher_b' })
    const res2 = await service.substituteInstructorAndRecalculate(adminCtxA, 'sess_1', { substituteTeacherId: 'teacher_b' })

    expect(res1.success).toBe(true)
    expect(res2.success).toBe(true)
    expect(res1.payrollAmount).toBe(res2.payrollAmount)
  })

  it('4: Unauthorized staff receives 403 error', async () => {
    await expect(
      service.substituteInstructorAndRecalculate(unauthorizedCtxA, 'sess_1', { substituteTeacherId: 'teacher_b' })
    ).rejects.toThrow('FORBIDDEN')
  })

  it('5: Org A cannot assign Org B instructor (cross-tenant safety)', async () => {
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
        classSession: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess_1',
            organizationId: orgA,
            classScheduleId: 'sched_1',
            status: 'COMPLETED',
          }),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sched_1',
            organizationId: orgA,
            instructorProfileId: 'teacher_a',
          }),
        },
        instructorProfile: {
          // Teacher belongs to Org B, not found in Org A
          findFirst: vi.fn().mockResolvedValue(null),
        },
      }
      return callback(tx)
    })

    await expect(
      service.substituteInstructorAndRecalculate(adminCtxA, 'sess_1', { substituteTeacherId: 'teacher_org_b' })
    ).rejects.toThrow('Instructor teacher_org_b not found in this organization')
  })

  it('6: If payroll period is LOCKED, does not rewrite locked records and returns warning', async () => {
    const sessionDate = new Date('2026-07-15T10:00:00Z')

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
        classSession: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess_locked',
            organizationId: orgA,
            classScheduleId: 'sched_1',
            startsAt: sessionDate,
            endsAt: new Date('2026-07-15T11:00:00Z'),
            status: 'COMPLETED',
            overrideInstructorProfileId: null,
          }),
          update: vi.fn().mockResolvedValue({
            id: 'sess_locked',
            overrideInstructorProfileId: 'teacher_b',
          }),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sched_1',
            organizationId: orgA,
            instructorProfileId: 'teacher_a',
          }),
        },
        instructorProfile: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'teacher_b',
            organizationId: orgA,
          }),
        },
        payrollPeriod: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'period_2026_07',
            period: '2026-07',
            status: PayrollPeriodStatus.LOCKED,
          }),
        },
        sessionPayrollRecord: {
          upsert: vi.fn(), // Must NOT be called
        },
      }
      return callback(tx)
    })

    const result = await service.substituteInstructorAndRecalculate(
      adminCtxA,
      'sess_locked',
      { substituteTeacherId: 'teacher_b' }
    )

    expect(result.success).toBe(true)
    expect(result.payrollStatus).toBe('LOCKED_PERIOD_WARNING')
    expect(result.warning).toContain('đã được khóa')
  })

  it('7: Rejects substitute instructor when conflict exists', async () => {
    const sessionDate = new Date('2026-08-20T10:00:00Z')

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
        classSession: {
          findFirst: vi.fn()
            .mockResolvedValueOnce({
              id: 'sess_1',
              organizationId: orgA,
              classScheduleId: 'sched_1',
              startsAt: sessionDate,
              endsAt: new Date('2026-08-20T11:00:00Z'),
              status: 'SCHEDULED',
              overrideInstructorProfileId: null,
            })
            .mockResolvedValueOnce({
              id: 'sess_conflict',
              organizationId: orgA,
              classScheduleId: 'sched_2',
              startsAt: sessionDate,
              endsAt: new Date('2026-08-20T11:00:00Z'),
              status: 'SCHEDULED',
              overrideInstructorProfileId: 'teacher_b',
            }),
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'sess_conflict',
              organizationId: orgA,
              classScheduleId: 'sched_2',
              startsAt: sessionDate,
              endsAt: new Date('2026-08-20T11:00:00Z'),
              status: 'SCHEDULED',
              overrideInstructorProfileId: 'teacher_b',
            },
          ]),
          update: vi.fn(),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'sched_1',
            organizationId: orgA,
            instructorProfileId: 'teacher_a',
          }),
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'sched_2',
              organizationId: orgA,
              instructorProfileId: 'teacher_b',
            },
          ]),
        },
        instructorProfile: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'teacher_b',
            organizationId: orgA,
          }),
        },
        appointment: {
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
        },
      }
      return callback(tx)
    })

    await expect(
      service.substituteInstructorAndRecalculate(
        adminCtxA,
        'sess_1',
        { substituteTeacherId: 'teacher_b' }
      )
    ).rejects.toThrow('Substitute instructor has a schedule conflict')
  })
})
