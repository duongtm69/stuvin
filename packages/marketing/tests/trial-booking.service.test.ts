import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TrialBookingService } from '../src/trial-booking.service.ts'
import {
  ClassFullError,
  ClassSessionNotAvailableError,
  LeadAlreadyConvertedError,
} from '../src/trial.types.ts'
import type { TenantContext } from '../src/types.ts'

const ctx: TenantContext = {
  organizationId: 'org_test_1',
  userId: 'usr_staff_1',
  permissions: ['marketing.write'],
}

describe('TrialBookingService Unit Tests', () => {
  let mockEventBus: any
  let mockDb: any
  let service: TrialBookingService

  beforeEach(() => {
    mockEventBus = {
      publish: vi.fn(),
      subscribe: vi.fn(),
    }

    mockDb = {
      classSession: {
        findFirst: vi.fn(),
      },
      classSchedule: {
        findFirst: vi.fn(),
      },
      enrollment: {
        count: vi.fn(),
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'enr_trial_1', ...args.data }),
        ),
      },
      leadPipelineStage: {
        findFirst: vi.fn().mockResolvedValue({ id: 'stage_1' }),
      },
      lead: {
        findFirst: vi.fn(),
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'lead_1', ...args.data }),
        ),
        update: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: args.where.id, ...args.data }),
        ),
      },
      customerProfile: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'cust_shadow_1', ...args.data }),
        ),
      },
      staffProfile: {
        findFirst: vi.fn().mockResolvedValue({ id: 'staff_prof_1' }),
      },
      staffTask: {
        create: vi.fn().mockImplementation((args) =>
          Promise.resolve({ id: 'task_1', ...args.data }),
        ),
      },
      $transaction: vi.fn((cb) => cb(mockDb)),
    }

    service = new TrialBookingService(mockEventBus, mockDb)
  })

  it('successfully books trial for a new lead and creates shadow student, enrollment, and sales staff task (+2h)', async () => {
    const sessionEndTime = new Date('2026-09-01T10:00:00.000Z')
    const expectedDueDate = new Date('2026-09-01T12:00:00.000Z') // +2 hours

    mockDb.classSession.findFirst.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sched_1',
      status: 'SCHEDULED',
      endsAt: sessionEndTime,
    })

    mockDb.classSchedule.findFirst.mockResolvedValue({
      id: 'sched_1',
      name: 'Vinyasa Yoga 60m',
      maxCapacity: 15,
    })

    mockDb.enrollment.count.mockResolvedValue(3) // 3 booked < 15 capacity
    mockDb.lead.findFirst.mockResolvedValue(null) // New lead

    const result = await service.bookTrialClass(ctx, {
      fullName: 'Nguyen Van Khach',
      phoneNumber: '0987654321',
      classSessionId: 'sess_1',
      trialSource: 'ZALO_ADS',
    })

    expect(result.success).toBe(true)
    expect(result.isNewLead).toBe(true)
    expect(result.isNewStudent).toBe(true)
    expect(result.studentId).toBe('cust_shadow_1')
    expect(result.customerProfileId).toBe('cust_shadow_1')
    expect(result.leadId).toBe('lead_1')
    expect(result.enrollmentId).toBe('enr_trial_1')
    expect(result.staffTaskId).toBe('task_1')

    // Verifies Shadow Customer created with status ACTIVE
    expect(mockDb.customerProfile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fullName: 'Nguyen Van Khach',
          phone: '0987654321',
          status: 'ACTIVE',
        }),
      }),
    )

    // Verifies Lead created with TRIAL_BOOKED
    expect(mockDb.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fullName: 'Nguyen Van Khach',
          phoneNumber: '0987654321',
          status: 'TRIAL_BOOKED',
          convertedCustomerProfileId: 'cust_shadow_1',
          source: 'ZALO_ADS',
        }),
      }),
    )

    // Verifies Enrollment created with isTrial = true, entitlementId = null
    expect(mockDb.enrollment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerProfileId: 'cust_shadow_1',
          classSessionId: 'sess_1',
          status: 'BOOKED',
          isTrial: true,
          entitlementId: null,
          trialSource: 'ZALO_ADS',
        }),
      }),
    )

    // Verifies StaffTask created with dueDate = sessionEndTime + 2h
    expect(mockDb.staffTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'Follow-up khách tập thử: Nguyen Van Khach',
          dueDate: expectedDueDate,
          status: 'TODO',
          customerProfileId: 'cust_shadow_1',
          assigneeId: 'staff_prof_1',
        }),
      }),
    )

    // Verifies EventBus publish
    expect(mockEventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'marketing.trial_booked',
        payload: expect.objectContaining({
          fullName: 'Nguyen Van Khach',
          phoneNumber: '0987654321',
          trialSource: 'ZALO_ADS',
        }),
      }),
    )
  })

  it('updates existing lead without shadow student, links new shadow student, and books trial', async () => {
    const sessionEndTime = new Date('2026-09-01T10:00:00.000Z')

    mockDb.classSession.findFirst.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sched_1',
      status: 'SCHEDULED',
      endsAt: sessionEndTime,
    })

    mockDb.classSchedule.findFirst.mockResolvedValue({
      id: 'sched_1',
      name: 'Vinyasa Yoga 60m',
      maxCapacity: 15,
    })

    mockDb.enrollment.count.mockResolvedValue(5)

    // Existing lead without studentId
    mockDb.lead.findFirst.mockResolvedValue({
      id: 'lead_existing_1',
      fullName: 'Tran Thi Cu',
      phoneNumber: '0912345678',
      status: 'NEW',
      studentId: null,
    })

    const result = await service.bookTrialClass(ctx, {
      fullName: 'Tran Thi Cu',
      phoneNumber: '0912345678',
      classSessionId: 'sess_1',
      trialSource: 'REFERRAL',
    })

    expect(result.success).toBe(true)
    expect(result.isNewLead).toBe(false)
    expect(result.isNewStudent).toBe(true)
    expect(mockDb.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead_existing_1' },
        data: expect.objectContaining({
          status: 'TRIAL_BOOKED',
          convertedCustomerProfileId: 'cust_shadow_1',
        }),
      }),
    )
  })

  it('rejects trial booking if lead has already been converted into an official customer', async () => {
    mockDb.classSession.findFirst.mockResolvedValue({
      id: 'sess_1',
      status: 'SCHEDULED',
      endsAt: new Date(),
    })
    mockDb.classSchedule.findFirst.mockResolvedValue({ id: 'sched_1', maxCapacity: 15 })
    mockDb.enrollment.count.mockResolvedValue(2)

    // Already converted
    mockDb.lead.findFirst.mockResolvedValue({
      id: 'lead_converted',
      status: 'CONVERTED',
    })

    await expect(
      service.bookTrialClass(ctx, {
        fullName: 'Le Van Da',
        phoneNumber: '0909090909',
        classSessionId: 'sess_1',
      }),
    ).rejects.toThrow(LeadAlreadyConvertedError)
  })

  it('rejects trial booking if class is full', async () => {
    mockDb.classSession.findFirst.mockResolvedValue({
      id: 'sess_1',
      classScheduleId: 'sched_1',
      status: 'SCHEDULED',
      endsAt: new Date(),
    })
    mockDb.classSchedule.findFirst.mockResolvedValue({ id: 'sched_1', maxCapacity: 10 })
    mockDb.enrollment.count.mockResolvedValue(10) // Đầy lớp

    await expect(
      service.bookTrialClass(ctx, {
        fullName: 'Pham Van E',
        phoneNumber: '0977889900',
        classSessionId: 'sess_1',
      }),
    ).rejects.toThrow(ClassFullError)
  })

  it('rejects trial booking if class session is not SCHEDULED', async () => {
    mockDb.classSession.findFirst.mockResolvedValue({
      id: 'sess_1',
      status: 'ONGOING',
    })

    await expect(
      service.bookTrialClass(ctx, {
        fullName: 'Pham Van F',
        phoneNumber: '0977889911',
        classSessionId: 'sess_1',
      }),
    ).rejects.toThrow(ClassSessionNotAvailableError)
  })
})
