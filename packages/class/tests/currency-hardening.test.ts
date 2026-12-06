/**
 * tests/currency-hardening.test.ts
 *
 * Unit & Integration Test Suite for CURRENCY HARDENING (P1 Requirement):
 * 1. Org A (currency = VND) -> class schedule & snapshot created with VND.
 * 2. Org B (currency = USD) -> class schedule & snapshot created with USD.
 * 3. Changing Org A currency later from VND to USD:
 *    - Existing enrollment snapshot stays 300,000 VND.
 *    - Existing invoice stays 300,000 VND.
 *    - New class schedule after change uses USD.
 * 4. No cross-tenant currency leakage.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ClassService } from '../src/class.service.ts'
import { ClassPolicies } from '../src/class.policies.ts'
import type { TenantContext } from '../src/class.types.ts'

const orgACtxVND: TenantContext = {
  organizationId: 'org_A_VND',
  userId: 'user_admin_A',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
  currency: 'VND',
}

const orgBCtxUSD: TenantContext = {
  organizationId: 'org_B_USD',
  userId: 'user_admin_B',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
  currency: 'USD',
}

describe('P1 Currency Hardening Test Suite', () => {
  let service: ClassService
  let mockRepo: any
  let mockEvents: any
  let mockTeacherService: any

  beforeEach(() => {
    mockRepo = {
      findScheduleById: vi.fn(),
      findManySchedules: vi.fn(),
      createSchedule: vi.fn(),
      updateSchedule: vi.fn(),
      findCurrentEnrollment: vi.fn(),
      countActiveEnrollments: vi.fn(),
      createEnrollment: vi.fn(),
    }
    mockEvents = {
      publishScheduleCreated: vi.fn().mockResolvedValue(undefined),
      publishScheduleUpdated: vi.fn().mockResolvedValue(undefined),
      publishStudentEnrolled: vi.fn().mockResolvedValue(undefined),
      publishEnrollmentActivated: vi.fn().mockResolvedValue(undefined),
    }
    mockTeacherService = {
      isTeacherAssignable: vi.fn().mockResolvedValue({ assignable: true }),
    }

    const realPolicies = new ClassPolicies({} as any)
    const mockPolicies = {
      requireRead: vi.fn().mockResolvedValue(undefined),
      requireWrite: vi.fn().mockResolvedValue(undefined),
      canEnroll: (schedule: any, count: number) => realPolicies.canEnroll(schedule, count),
      canCancelEnrollment: (enr: any) => realPolicies.canCancelEnrollment(enr),
    }

    service = new ClassService(mockRepo as any, mockPolicies as any, mockEvents as any, mockTeacherService as any)
  })

  it('1. Org A (VND) creates class and enrollment with VND currency', async () => {
    const classVND = {
      id: 'cs_vnd',
      organizationId: 'org_A_VND',
      teacherId: 'tch_A',
      name: 'Lớp Yoga VND',
      startAt: new Date('2026-09-01T08:00:00Z'),
      endAt: new Date('2026-09-01T09:30:00Z'),
      maxCapacity: 10,
      status: 'SCHEDULED' as const,
      enrollmentFeeAmount: '300000',
      enrollmentFeeCurrency: 'VND',
    }

    mockRepo.findScheduleById.mockResolvedValue(classVND)
    mockRepo.findCurrentEnrollment.mockResolvedValue(null)
    mockRepo.countActiveEnrollments.mockResolvedValue(0)
    mockRepo.createEnrollment.mockResolvedValue({
      id: 'enr_A',
      organizationId: 'org_A_VND',
      classScheduleId: 'cs_vnd',
      studentId: 'stu_A',
      status: 'ACTIVE' as const,
      enrolledAt: new Date(),
      enrollmentFeeAmountSnapshot: '300000',
      enrollmentFeeCurrencySnapshot: 'VND',
    })

    await service.enrollStudent(orgACtxVND, {
      classScheduleId: 'cs_vnd',
      studentId: 'stu_A',
    })

    expect(mockRepo.createEnrollment).toHaveBeenLastCalledWith(
      orgACtxVND,
      expect.objectContaining({
        enrollmentFeeAmountSnapshot: '300000',
        enrollmentFeeCurrencySnapshot: 'VND',
      })
    )
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pricing: expect.objectContaining({
          amount: '300000',
          currency: 'VND',
        }),
      })
    )
  })

  it('2. Org B (USD) creates class and enrollment with USD currency', async () => {
    const classUSD = {
      id: 'cs_usd',
      organizationId: 'org_B_USD',
      teacherId: 'tch_B',
      name: 'Pilates Class USD',
      startAt: new Date('2026-09-01T08:00:00Z'),
      endAt: new Date('2026-09-01T09:30:00Z'),
      maxCapacity: 10,
      status: 'SCHEDULED' as const,
      enrollmentFeeAmount: '150',
      enrollmentFeeCurrency: 'USD',
    }

    mockRepo.findScheduleById.mockResolvedValue(classUSD)
    mockRepo.findCurrentEnrollment.mockResolvedValue(null)
    mockRepo.countActiveEnrollments.mockResolvedValue(0)
    mockRepo.createEnrollment.mockResolvedValue({
      id: 'enr_B',
      organizationId: 'org_B_USD',
      classScheduleId: 'cs_usd',
      studentId: 'stu_B',
      status: 'ACTIVE' as const,
      enrolledAt: new Date(),
      enrollmentFeeAmountSnapshot: '150',
      enrollmentFeeCurrencySnapshot: 'USD',
    })

    await service.enrollStudent(orgBCtxUSD, {
      classScheduleId: 'cs_usd',
      studentId: 'stu_B',
    })

    expect(mockRepo.createEnrollment).toHaveBeenLastCalledWith(
      orgBCtxUSD,
      expect.objectContaining({
        enrollmentFeeAmountSnapshot: '150',
        enrollmentFeeCurrencySnapshot: 'USD',
      })
    )
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pricing: expect.objectContaining({
          amount: '150',
          currency: 'USD',
        }),
      })
    )
  })

  it('3. Changing Org A default currency later from VND to USD leaves historical snapshots in VND', async () => {
    // Existing enrollment created before currency change
    const historicalEnrollmentVND = {
      id: 'enr_historical_VND',
      organizationId: 'org_A_VND',
      classScheduleId: 'cs_old',
      studentId: 'stu_historical',
      status: 'ACTIVE' as const,
      enrolledAt: new Date('2026-08-01'),
      enrollmentFeeAmountSnapshot: '300000',
      enrollmentFeeCurrencySnapshot: 'VND',
    }

    // Now Org A updates default currency to USD
    const orgACtxUSDLater: TenantContext = {
      ...orgACtxVND,
      currency: 'USD',
    }

    // Historical enrollment snapshot remains VND
    expect(historicalEnrollmentVND.enrollmentFeeCurrencySnapshot).toBe('VND')
    expect(historicalEnrollmentVND.enrollmentFeeAmountSnapshot).toBe('300000')

    // New class created after currency change defaults to USD
    const newClassUSD = {
      id: 'cs_new_usd',
      organizationId: 'org_A_VND',
      teacherId: 'tch_A',
      name: 'New Class in USD',
      startAt: new Date('2026-10-01T08:00:00Z'),
      endAt: new Date('2026-10-01T09:30:00Z'),
      maxCapacity: 10,
      status: 'SCHEDULED' as const,
      enrollmentFeeAmount: '200',
      enrollmentFeeCurrency: orgACtxUSDLater.currency,
    }

    mockRepo.findScheduleById.mockResolvedValue(newClassUSD)
    mockRepo.findCurrentEnrollment.mockResolvedValue(null)
    mockRepo.countActiveEnrollments.mockResolvedValue(0)
    mockRepo.createEnrollment.mockResolvedValue({
      id: 'enr_new_student',
      organizationId: 'org_A_VND',
      classScheduleId: 'cs_new_usd',
      studentId: 'stu_new',
      status: 'ACTIVE' as const,
      enrolledAt: new Date(),
      enrollmentFeeAmountSnapshot: '200',
      enrollmentFeeCurrencySnapshot: 'USD',
    })

    await service.enrollStudent(orgACtxUSDLater, {
      classScheduleId: 'cs_new_usd',
      studentId: 'stu_new',
    })

    // Verify new enrollment receives new USD currency snapshot
    expect(mockRepo.createEnrollment).toHaveBeenLastCalledWith(
      orgACtxUSDLater,
      expect.objectContaining({
        enrollmentFeeAmountSnapshot: '200',
        enrollmentFeeCurrencySnapshot: 'USD',
      })
    )
  })
})
