import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ClassService } from '../src/class.service.ts'
import { prisma } from '@stuvin/db'
import { CreditService } from '@stuvin/credit'

describe('P1.2-B Task B1 — Class Roster Waitlist Operations & Concurrency Suite', () => {
  let service: ClassService
  const orgA = 'org_test_waitlist_a'
  const orgB = 'org_test_waitlist_b'
  const futureStart = new Date(Date.now() + 48 * 60 * 60 * 1000)
  const futureEnd = new Date(futureStart.getTime() + 60 * 60 * 1000)
  const eligibleCredit = {
    id: 'ent_waitlist_1', customerId: 'stu_1', status: 'ACTIVE',
    remainingCredits: 3, initialCredits: 5, validFrom: null,
    validUntil: new Date(futureEnd.getTime() + 86400000), createdAt: new Date(),
  }

  const staffCtxA = {
    organizationId: orgA,
    userId: 'usr_staff_a',
    role: 'STAFF',
    permissions: ['classes.write', 'classes.read'],
  }

  const managerCtxA = {
    organizationId: orgA,
    userId: 'usr_mgr_a',
    role: 'MANAGER',
    permissions: ['classes.write', 'classes.override', 'classes.read'],
  }

  const unauthorizedCtxA = {
    organizationId: orgA,
    userId: 'usr_member_a',
    role: 'MEMBER',
    permissions: ['classes.read'],
  }

  const staffCtxB = {
    organizationId: orgB,
    userId: 'usr_staff_b',
    role: 'STAFF',
    permissions: ['classes.write', 'classes.read'],
  }

  const mockPolicies = {
    requireRead: vi.fn().mockImplementation((ctx) => {
      if (!ctx.permissions?.includes('classes.read') && !ctx.permissions?.includes('class.read')) {
        throw new Error('Permission denied: class.read')
      }
      return Promise.resolve()
    }),
    requireWrite: vi.fn().mockImplementation((ctx) => {
      if (!ctx.permissions?.includes('classes.write') && !ctx.permissions?.includes('class.write')) {
        throw new Error('Permission denied: class.write')
      }
      return Promise.resolve()
    }),
  }

  const mockEvents = {
    publishWaitlistPromoted: vi.fn().mockResolvedValue(undefined),
    publishWaitlistNotified: vi.fn().mockResolvedValue(undefined),
    publishStudentEnrolled: vi.fn().mockResolvedValue(undefined),
    publishEnrollmentActivated: vi.fn().mockResolvedValue(undefined),
  }

  beforeEach(() => {
    vi.restoreAllMocks()
    service = new ClassService(
      {} as any,
      mockPolicies as any,
      mockEvents as any,
      {} as any,
    )
    vi.clearAllMocks()
    vi.spyOn(CreditService, 'consumeCreditForBooking').mockResolvedValue({
      success: true, entitlementId: eligibleCredit.id, amountConsumed: 1, isUnlimited: false,
    })
  })

  it('1. Promotes waitlisted student successfully when capacity is available', async () => {
    const mockEnrollment = {
      id: 'enr_waitlist_1',
      organizationId: orgA,
      studentId: 'stu_1',
      customerProfileId: 'stu_1',
      classScheduleId: 'sched_1',
      classSessionId: 'sess_1',
      status: 'WAITLISTED',
      waitlistPosition: 1,
      classSchedule: { id: 'sched_1', maxCapacity: 20, startAt: futureStart, endAt: futureEnd, offeringId: null, name: 'Yoga' },
      classSession: { id: 'sess_1', startsAt: futureStart, endsAt: futureEnd },
      notes: null,
    }

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        enrollment: {
          findFirst: vi.fn().mockResolvedValue(mockEnrollment),
          count: vi.fn().mockResolvedValue(10), // 10 active < 20 maxCapacity
          update: vi.fn().mockImplementation(({ where, data }) =>
            Promise.resolve({ ...mockEnrollment, ...data, id: where.id })
          ),
          findMany: vi.fn().mockResolvedValue([]),
        },
        onlineCheckoutSession: { count: vi.fn().mockResolvedValue(0) },
        customerRelationship: { findMany: vi.fn().mockResolvedValue([]) },
        entitlement: { findMany: vi.fn().mockResolvedValue([eligibleCredit]) },
        outboxEvent: { create: vi.fn() },
        auditLogBusiness: {
          create: vi.fn().mockResolvedValue({ id: 'audit_1' }),
        },
      }
      return callback(tx)
    })

    const result = await service.promoteWaitlistStudent(staffCtxA, {
      enrollmentId: 'enr_waitlist_1',
    })

    expect(result.status).toBe('ACTIVE')
    expect(result.waitlistPosition).toBeNull()
    expect(result.wasForced).toBe(false)
    expect(mockEvents.publishWaitlistPromoted).toHaveBeenCalled()
  })

  it('2. Full class blocks unsafe manual promotion without force override', async () => {
    const mockEnrollment = {
      id: 'enr_waitlist_1',
      organizationId: orgA,
      studentId: 'stu_1',
      customerProfileId: 'stu_1',
      classScheduleId: 'sched_1',
      classSessionId: 'sess_1',
      status: 'WAITLISTED',
      waitlistPosition: 1,
      classSchedule: { id: 'sched_1', maxCapacity: 20, startAt: futureStart, endAt: futureEnd, offeringId: null, name: 'Yoga' },
      classSession: { id: 'sess_1', startsAt: futureStart, endsAt: futureEnd },
      notes: null,
    }

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        enrollment: {
          findFirst: vi.fn().mockResolvedValue(mockEnrollment),
          count: vi.fn().mockResolvedValue(20), // Exactly at capacity (20/20)
          update: vi.fn(),
          findMany: vi.fn(),
        },
        onlineCheckoutSession: { count: vi.fn().mockResolvedValue(0) },
        auditLogBusiness: {
          create: vi.fn(),
        },
      }
      return callback(tx)
    })

    await expect(
      service.promoteWaitlistStudent(staffCtxA, {
        enrollmentId: 'enr_waitlist_1',
      })
    ).rejects.toThrow(/Class is at full capacity/)
  })

  it('3. Force Book promotes student over capacity when authorized with mandatory audit reason', async () => {
    const mockEnrollment = {
      id: 'enr_waitlist_1',
      organizationId: orgA,
      studentId: 'stu_1',
      customerProfileId: 'stu_1',
      classScheduleId: 'sched_1',
      classSessionId: 'sess_1',
      status: 'WAITLISTED',
      waitlistPosition: 1,
      classSchedule: { id: 'sched_1', maxCapacity: 20, startAt: futureStart, endAt: futureEnd, offeringId: null, name: 'Yoga' },
      classSession: { id: 'sess_1', startsAt: futureStart, endsAt: futureEnd },
      notes: null,
    }

    let auditLogged = false
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        enrollment: {
          findFirst: vi.fn().mockResolvedValue(mockEnrollment),
          count: vi.fn().mockResolvedValue(20), // full capacity
          update: vi.fn().mockImplementation(({ where, data }) =>
            Promise.resolve({ ...mockEnrollment, ...data, id: where.id })
          ),
          findMany: vi.fn().mockResolvedValue([]),
        },
        onlineCheckoutSession: { count: vi.fn().mockResolvedValue(0) },
        customerRelationship: { findMany: vi.fn().mockResolvedValue([]) },
        entitlement: { findMany: vi.fn().mockResolvedValue([eligibleCredit]) },
        outboxEvent: { create: vi.fn() },
        auditLogBusiness: {
          create: vi.fn().mockImplementation((args) => {
            auditLogged = true
            expect(args.data.action).toBe('waitlist_force_promoted')
            expect(args.data.metadata.reason).toBe('VIP guest override')
            return Promise.resolve({ id: 'audit_1' })
          }),
        },
      }
      return callback(tx)
    })

    const result = await service.promoteWaitlistStudent(managerCtxA, {
      enrollmentId: 'enr_waitlist_1',
      force: true,
      reason: 'VIP guest override',
    })

    expect(result.status).toBe('ACTIVE')
    expect(result.wasForced).toBe(true)
    expect(auditLogged).toBe(true)
  })

  it('4. Reorder waitlist shifts positions and logs audit trail', async () => {
    const items = [
      { id: 'enr_1', waitlistPosition: 1, studentId: 's1', organizationId: orgA, status: 'WAITLISTED' },
      { id: 'enr_2', waitlistPosition: 2, studentId: 's2', organizationId: orgA, status: 'WAITLISTED' },
      { id: 'enr_3', waitlistPosition: 3, studentId: 's3', organizationId: orgA, status: 'WAITLISTED' },
    ]

    let auditHistory: any = null
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        enrollment: {
          findFirst: vi.fn().mockResolvedValue(items[2]), // Target item 3
          findMany: vi.fn().mockResolvedValue(items),
          update: vi.fn().mockResolvedValue({}),
        },
        auditLogBusiness: {
          create: vi.fn().mockImplementation((args) => {
            auditHistory = args.data.metadata
            return Promise.resolve({ id: 'audit_reorder' })
          }),
        },
      }
      return callback(tx)
    })

    const result = await service.reorderWaitlist(staffCtxA, {
      enrollmentId: 'enr_3',
      newPosition: 1, // Move #3 to #1
      reason: 'Teacher approved early slot',
    })

    expect(result.previousPosition).toBe(3)
    expect(result.newPosition).toBe(1)
    expect(auditHistory.previousPosition).toBe(3)
    expect(auditHistory.newPosition).toBe(1)
    expect(auditHistory.reason).toBe('Teacher approved early slot')
    expect(auditHistory.actor).toBe(staffCtxA.userId)
  })

  it('5. Cross-tenant waitlist mutation is strictly rejected', async () => {
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      const tx = {
        enrollment: {
          // orgA enrollment requested by orgB context returns null due to organizationId filter
          findFirst: vi.fn().mockResolvedValue(null),
        },
      }
      return callback(tx)
    })

    await expect(
      service.promoteWaitlistStudent(staffCtxB, {
        enrollmentId: 'enr_waitlist_1',
      })
    ).rejects.toThrow(/Enrollment not found/)
  })

  it('6. Unauthorized role is rejected by permission gate', async () => {
    await expect(
      service.promoteWaitlistStudent(unauthorizedCtxA, {
        enrollmentId: 'enr_waitlist_1',
      })
    ).rejects.toThrow()
  })
})
