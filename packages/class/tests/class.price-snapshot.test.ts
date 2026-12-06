/**
 * tests/class.price-snapshot.test.ts
 *
 * Founder UAT Gate 11 Regression Test:
 * Changing class price must NOT mutate pricing snapshots already stored on existing enrollments.
 * Existing invoices/enrollments remain at original snapshot price (300,000 VND).
 * Only future enrollments use the new class price (400,000 VND).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ClassService } from '../src/class.service.ts'
import { ClassPolicies } from '../src/class.policies.ts'
import type { TenantContext } from '../src/class.types.ts'

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
}

describe('Founder UAT Gate 11 — Price Snapshot Regression', () => {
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


  it('guarantees existing enrollment price snapshot remains unchanged when class price is updated', async () => {
    // 1. Create class schedule with price = 300,000 VND
    const classScheduleV1 = {
      id: 'cs_price_test',
      organizationId: 'org_test',
      teacherId: 'tch_1',
      name: 'Lớp Yoga Giá V1',
      startAt: new Date('2026-09-01T08:00:00Z'),
      endAt: new Date('2026-09-01T09:30:00Z'),
      maxCapacity: 10,
      status: 'SCHEDULED' as const,
      enrollmentFeeAmount: '300000',
      enrollmentFeeCurrency: 'VND',
    }

    mockRepo.findScheduleById.mockResolvedValue(classScheduleV1)
    mockRepo.findCurrentEnrollment.mockResolvedValue(null)
    mockRepo.countActiveEnrollments.mockResolvedValue(0)

    const enrollmentV1Obj = {
      id: 'enr_student_A',
      organizationId: 'org_test',
      classScheduleId: 'cs_price_test',
      studentId: 'stu_A',
      status: 'ACTIVE' as const,
      enrolledAt: new Date(),
      enrollmentFeeAmountSnapshot: '300000',
      enrollmentFeeCurrencySnapshot: 'VND',
    }
    mockRepo.createEnrollment.mockResolvedValue(enrollmentV1Obj)

    // 2. Enroll Student A
    const enrollmentA = await service.enrollStudent(adminCtx, {
      classScheduleId: 'cs_price_test',
      studentId: 'stu_A',
    })

    // Verify Student A snapshot = 300,000 VND
    expect(mockRepo.createEnrollment).toHaveBeenLastCalledWith(
      adminCtx,
      expect.objectContaining({
        studentId: 'stu_A',
        enrollmentFeeAmountSnapshot: '300000',
        enrollmentFeeCurrencySnapshot: 'VND',
      })
    )
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enrollmentId: 'enr_student_A',
        pricing: expect.objectContaining({
          amount: '300000',
          currency: 'VND',
        }),
      })
    )

    // 3. Edit class schedule price to 400,000 VND
    const classScheduleV2 = {
      ...classScheduleV1,
      enrollmentFeeAmount: '400000',
    }
    mockRepo.updateSchedule.mockResolvedValue(classScheduleV2)
    mockRepo.findScheduleById.mockResolvedValue(classScheduleV2)

    await service.updateClassSchedule(adminCtx, 'cs_price_test', {
      enrollmentFeeAmount: '400000',
      enrollmentFeeCurrency: 'VND',
    })

    // Verify Student A's enrollment object was NOT mutated by class price update
    expect(enrollmentA.enrollmentFeeAmountSnapshot).toBe('300000')

    // 4. Enroll Student B after price update
    mockRepo.countActiveEnrollments.mockResolvedValue(1)
    const enrollmentV2Obj = {
      id: 'enr_student_B',
      organizationId: 'org_test',
      classScheduleId: 'cs_price_test',
      studentId: 'stu_B',
      status: 'ACTIVE' as const,
      enrolledAt: new Date(),
      enrollmentFeeAmountSnapshot: '400000',
      enrollmentFeeCurrencySnapshot: 'VND',
    }
    mockRepo.createEnrollment.mockResolvedValue(enrollmentV2Obj)

    await service.enrollStudent(adminCtx, {
      classScheduleId: 'cs_price_test',
      studentId: 'stu_B',
    })

    // Verify Student B receives new price snapshot = 400,000 VND
    expect(mockRepo.createEnrollment).toHaveBeenLastCalledWith(
      adminCtx,
      expect.objectContaining({
        studentId: 'stu_B',
        enrollmentFeeAmountSnapshot: '400000',
        enrollmentFeeCurrencySnapshot: 'VND',
      })
    )
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enrollmentId: 'enr_student_B',
        pricing: expect.objectContaining({
          amount: '400000',
          currency: 'VND',
        }),
      })
    )
  })
})
