/**
 * tests/class.service.test.ts
 *
 * Unit tests for ClassService business logic.
 * Covers: permission denied, status transitions, capacity/waitlist, teacher validation.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ClassService } from '../src/class.service.ts'
import { EnrollmentAlreadyActiveError, type TenantContext } from '../src/class.types.ts'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => {
  const txMock = {
    enrollment: {
      update: vi.fn().mockImplementation((args: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve({ id: args.where.id, ...args.data })
      ),
    },
    entitlement: {
      findUnique: vi.fn().mockResolvedValue({ id: 'ent_1', remainingCredits: 5, version: 1 }),
      findFirst: vi.fn().mockResolvedValue({ id: 'ent_1', remainingCredits: 5, version: 1 }),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    student: {
      findFirst: vi.fn(),
    },
    creditLedgerEntry: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockImplementation((args: any) =>
        Promise.resolve({
          id: 'cle_1',
          organizationId: args?.where?.organizationId ?? 'org_test',
          customerId: args?.where?.customerId ?? 'cust_1',
          entitlementId: 'ent_1',
          amount: -1,
          remainingCredits: 5,
          version: 1,
        })
      ),
      create: vi.fn().mockResolvedValue({ id: 'cle_restore' }),
    },
  }

  return {
    prisma: {
      location: { findFirst: vi.fn() },
      room: { findFirst: vi.fn() },
      organization: { findUnique: vi.fn() },
      $transaction: vi.fn((callback: (tx: typeof txMock) => unknown) => callback(txMock)),
      ...txMock,
    },
  }
})
// ----------------------------------------------------------------
// Context fixtures
// ----------------------------------------------------------------

const adminCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_admin',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
}

const teacherCtx: TenantContext = {
  organizationId: 'org_test',
  userId: 'user_teacher',
  role: 'TEACHER',
  permissions: ['class.read'],
}

// ----------------------------------------------------------------
// Mocks
// ----------------------------------------------------------------

const mockRepo = {
  findScheduleById: vi.fn(),
  findManySchedules: vi.fn(),
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  softDeleteSchedule: vi.fn(),
  findEnrollmentById: vi.fn(),
  findEnrollmentWithDetails: vi.fn(),
  findCurrentEnrollment: vi.fn(),
  findEnrollmentByStudentAndClass: vi.fn(),
  findEnrollmentsByClass: vi.fn(),
  findEnrollmentsByStudent: vi.fn(),
  countActiveEnrollments: vi.fn(),
  countByOrganization: vi.fn(),
  createEnrollment: vi.fn(),
  updateEnrollment: vi.fn(),
  softDeleteEnrollment: vi.fn(),
  getClassRoster: vi.fn(),
}


const mockPolicies = {
  requireRead: vi.fn(),
  requireWrite: vi.fn(),
  requireDelete: vi.fn(),
  isValidScheduleStatusTransition: vi.fn(),
  canEnroll: vi.fn(),
  canDelete: vi.fn(),
  canCancelEnrollment: vi.fn(),
}

const mockEvents = {
  publishScheduleCreated: vi.fn(),
  publishScheduleStatusChanged: vi.fn(),
  publishStudentEnrolled: vi.fn(),
  publishEnrollmentCancelled: vi.fn(),
  publishBookingCancelled: vi.fn(),
  publishWaitlistPromoted: vi.fn(),
  publishEnrollmentActivated: vi.fn(),
}

const mockTeacherService = {
  isTeacherAssignable: vi.fn(),
}

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------

const makeSchedule = (overrides = {}) => ({
  id: 'class_1',
  organizationId: 'org_test',
  teacherId: 'teacher_1',
  name: 'Yoga cơ bản',
  startAt: new Date('2026-09-01T09:00:00Z'),
  endAt: new Date('2026-09-01T10:30:00Z'),
  status: 'SCHEDULED',
  maxCapacity: 10,
  ...overrides,
})

const makeEnrollment = (overrides = {}) => ({
  id: 'enrollment_1',
  organizationId: 'org_test',
  studentId: 'student_1',
  classScheduleId: 'class_1',
  status: 'ACTIVE',
  enrolledAt: new Date(),
  ...overrides,
})

// ----------------------------------------------------------------
// Tests
// ----------------------------------------------------------------

describe('ClassService', () => {
  let service: ClassService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new ClassService(
      mockRepo as any,
      mockPolicies as any,
      mockEvents as any,
      mockTeacherService as any,
    )
  })

  // ----------------------------------------------------------------
  // createClassSchedule
  // ----------------------------------------------------------------
  describe('createClassSchedule()', () => {
    it('should create schedule and publish ClassScheduleCreated event', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })
      mockRepo.createSchedule.mockResolvedValue(makeSchedule())
      mockEvents.publishScheduleCreated.mockResolvedValue(undefined)

      const result = await service.createClassSchedule(adminCtx, {
        teacherId: 'teacher_1',
        name: 'Yoga cơ bản',
        startAt: new Date('2026-09-01T09:00:00Z'),
        endAt: new Date('2026-09-01T10:30:00Z'),
      })

      expect(result.id).toBe('class_1')
      expect(mockTeacherService.isTeacherAssignable).toHaveBeenCalledWith(adminCtx, 'teacher_1')
      expect(mockEvents.publishScheduleCreated).toHaveBeenCalledOnce()
    })

    it('should throw when teacher is ON_LEAVE (isTeacherAssignable returns false)', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({
        assignable: false,
        reason: 'Teacher "Nguyen B" is ON_LEAVE, not ACTIVE.',
      })

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_on_leave',
          name: 'Yoga nâng cao',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
        }),
      ).rejects.toThrow('Cannot assign teacher')

      expect(mockRepo.createSchedule).not.toHaveBeenCalled()
      expect(mockEvents.publishScheduleCreated).not.toHaveBeenCalled()
    })

    it('should throw when user without class.write tries to create', async () => {
      mockPolicies.requireWrite.mockRejectedValue(
        new Error('Permission denied: class.write required'),
      )

      await expect(
        service.createClassSchedule(teacherCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
        }),
      ).rejects.toThrow('Permission denied')

      expect(mockTeacherService.isTeacherAssignable).not.toHaveBeenCalled()
    })

    it('should throw when endAt is before startAt', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T10:00:00Z'),
          endAt: new Date('2026-09-01T09:00:00Z'), // before startAt
        }),
      ).rejects.toThrow() // Zod refinement error
    })

    it('should throw if roomId is provided but locationId is missing', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
          roomId: 'room_1', // No locationId
        }),
      ).rejects.toThrow('locationId is required when roomId is provided')
    })

    it('should throw if location is archived', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })
      vi.mocked(prisma.location.findFirst).mockResolvedValueOnce({ id: 'loc_1', status: 'ARCHIVED' } as any)

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
          locationId: 'loc_1',
        }),
      ).rejects.toThrow('Cannot select an archived Location for new work')
    })

    it('should throw if room is archived', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })
      vi.mocked(prisma.location.findFirst).mockResolvedValueOnce({ id: 'loc_1', status: 'ACTIVE' } as any)
      vi.mocked(prisma.room.findFirst).mockResolvedValueOnce({ id: 'room_1', status: 'ARCHIVED' } as any)

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
          locationId: 'loc_1',
          roomId: 'room_1',
        }),
      ).rejects.toThrow('Cannot select an archived Room for new work')
    })

    it('should throw if room does not belong to location/org', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })
      vi.mocked(prisma.location.findFirst).mockResolvedValueOnce({ id: 'loc_1', status: 'ACTIVE' } as any)
      vi.mocked(prisma.room.findFirst).mockResolvedValueOnce(null) // Room not found for this location

      await expect(
        service.createClassSchedule(adminCtx, {
          teacherId: 'teacher_1',
          name: 'Yoga',
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
          roomId: 'room_1',
          locationId: 'loc_1',
        }),
      ).rejects.toThrow('Room does not belong to the selected Location or Organization')
    })

    it('succeeds for legacy schedules with null locationId and roomId', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockTeacherService.isTeacherAssignable.mockResolvedValue({ assignable: true })
      mockRepo.createSchedule.mockResolvedValueOnce({ id: 'sched_legacy', name: 'Legacy Class' } as any)

      const result = await service.createClassSchedule(adminCtx, {
        teacherId: 'teacher_1',
        name: 'Legacy Class',
        startAt: new Date('2026-09-01T09:00:00Z'),
        endAt: new Date('2026-09-01T10:30:00Z'),
      })

      expect(result.id).toBe('sched_legacy')
    })
  })

  // ----------------------------------------------------------------
  // updateClassSchedule — status transitions
  // ----------------------------------------------------------------
  describe('updateClassSchedule() — status transitions', () => {
    it('should publish ClassScheduleStatusChanged when status changes', async () => {
      const before = makeSchedule({ status: 'SCHEDULED' })
      const after = makeSchedule({ status: 'CANCELLED' })

      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.isValidScheduleStatusTransition.mockReturnValue(true)
      mockRepo.findScheduleById.mockResolvedValue(before)
      mockRepo.updateSchedule.mockResolvedValue(after)
      mockEvents.publishScheduleStatusChanged.mockResolvedValue(undefined)

      await service.updateClassSchedule(adminCtx, 'class_1', { status: 'CANCELLED' })

      expect(mockEvents.publishScheduleStatusChanged).toHaveBeenCalledOnce()
      expect(mockEvents.publishScheduleStatusChanged).toHaveBeenCalledWith(
        expect.objectContaining({
          oldStatus: 'SCHEDULED',
          newStatus: 'CANCELLED',
          changedBy: adminCtx.userId,
        }),
      )
    })

    it('should throw on invalid transition (COMPLETED → SCHEDULED)', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockPolicies.isValidScheduleStatusTransition.mockReturnValue(false)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule({ status: 'COMPLETED' }))

      await expect(
        service.updateClassSchedule(adminCtx, 'class_1', { status: 'SCHEDULED' }),
      ).rejects.toThrow('Invalid status transition')

      expect(mockRepo.updateSchedule).not.toHaveBeenCalled()
    })

    it('should validate new teacher when teacherId changes', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule())
      mockTeacherService.isTeacherAssignable.mockResolvedValue({
        assignable: false,
        reason: 'Teacher not found: teacher_new',
      })

      await expect(
        service.updateClassSchedule(adminCtx, 'class_1', { teacherId: 'teacher_new' }),
      ).rejects.toThrow('Cannot assign teacher')
    })
  })

  // ----------------------------------------------------------------
  // enrollStudent — capacity + waitlist
  // ----------------------------------------------------------------
  describe('enrollStudent()', () => {
    it('should enroll student as ACTIVE when class has capacity', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule({ maxCapacity: 10 }))
      mockRepo.findCurrentEnrollment.mockResolvedValue(null)
      mockRepo.countActiveEnrollments.mockResolvedValue(5) // 5 < 10 → có chỗ
      mockPolicies.canEnroll.mockReturnValue({ canEnroll: true, waitlist: false })
      mockRepo.createEnrollment.mockResolvedValue(makeEnrollment({ status: 'ACTIVE' }))
      mockEvents.publishStudentEnrolled.mockResolvedValue(undefined)

      const result = await service.enrollStudent(adminCtx, {
        studentId: 'student_1',
        classScheduleId: 'class_1',
      })

      expect(result.status).toBe('ACTIVE')
      expect(mockEvents.publishStudentEnrolled).toHaveBeenCalledOnce()
    })

    it('should enroll student as WAITLISTED when class is full', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule({ maxCapacity: 5 }))
      mockRepo.findCurrentEnrollment.mockResolvedValue(null)
      mockRepo.countActiveEnrollments.mockResolvedValue(5) // đầy
      mockPolicies.canEnroll.mockReturnValue({ canEnroll: false, waitlist: true })
      mockRepo.createEnrollment.mockResolvedValue(
        makeEnrollment({ status: 'WAITLISTED', waitlistPosition: 6 }),
      )
      mockEvents.publishStudentEnrolled.mockResolvedValue(undefined)

      const result = await service.enrollStudent(adminCtx, {
        studentId: 'student_2',
        classScheduleId: 'class_1',
      })

      expect(result.status).toBe('WAITLISTED')
      expect(result.waitlistPosition).toBe(6)
    })

    it('should throw EnrollmentAlreadyActiveError when student has an existing ACTIVE enrollment', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule())
      mockRepo.findCurrentEnrollment.mockResolvedValue(
        makeEnrollment({ status: 'ACTIVE' }),
      )

      await expect(
        service.enrollStudent(adminCtx, {
          studentId: 'student_1',
          classScheduleId: 'class_1',
        }),
      ).rejects.toThrow(EnrollmentAlreadyActiveError)

      expect(mockRepo.createEnrollment).not.toHaveBeenCalled()
    })


    it('should allow creating a NEW enrollment when previous enrollment was CANCELLED or COMPLETED', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule({ maxCapacity: 10 }))
      // findCurrentEnrollment returns null because status is CANCELLED (not ACTIVE or WAITLISTED)
      mockRepo.findCurrentEnrollment.mockResolvedValue(null)
      mockRepo.countActiveEnrollments.mockResolvedValue(0)
      mockPolicies.canEnroll.mockReturnValue({ canEnroll: true, waitlist: false })
      mockRepo.createEnrollment.mockResolvedValue(
        makeEnrollment({ id: 'new_enrollment_id', status: 'ACTIVE' }),
      )
      mockEvents.publishStudentEnrolled.mockResolvedValue(undefined)

      const result = await service.enrollStudent(adminCtx, {
        studentId: 'student_1',
        classScheduleId: 'class_1',
      })

      expect(result.id).toBe('new_enrollment_id')
      expect(result.status).toBe('ACTIVE')
      expect(mockRepo.createEnrollment).toHaveBeenCalledOnce()
    })

    it('should throw when class is CANCELLED', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findScheduleById.mockResolvedValue(makeSchedule({ status: 'CANCELLED' }))
      mockRepo.findCurrentEnrollment.mockResolvedValue(null)
      mockRepo.countActiveEnrollments.mockResolvedValue(0)
      mockPolicies.canEnroll.mockReturnValue({ canEnroll: false, waitlist: false })


      await expect(
        service.enrollStudent(adminCtx, {
          studentId: 'student_3',
          classScheduleId: 'class_1',
        }),
      ).rejects.toThrow('Cannot enroll')
    })
  })

  // ----------------------------------------------------------------
  // cancelEnrollment
  // ----------------------------------------------------------------
  describe('cancelEnrollment() & cancelBooking()', () => {
    it('should cancel ACTIVE enrollment and publish event', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findEnrollmentById.mockResolvedValue(makeEnrollment({ status: 'ACTIVE' }))
      mockRepo.findEnrollmentWithDetails.mockResolvedValue(
        makeEnrollment({
          status: 'ACTIVE',
          classSchedule: makeSchedule({ startAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }),
        })
      )
      mockPolicies.canCancelEnrollment.mockReturnValue({ allowed: true })
      mockRepo.updateEnrollment.mockResolvedValue(makeEnrollment({ status: 'CANCELLED_EARLY' }))
      mockEvents.publishEnrollmentCancelled.mockResolvedValue(undefined)
      mockEvents.publishBookingCancelled.mockResolvedValue(undefined)

      const result = await service.cancelEnrollment(adminCtx, 'enrollment_1')

      expect(result.status).toBe('CANCELLED_EARLY')
      expect(mockEvents.publishEnrollmentCancelled).toHaveBeenCalledOnce()
    })

    it('should throw when trying to cancel a COMPLETED enrollment', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      mockRepo.findEnrollmentById.mockResolvedValue(makeEnrollment({ status: 'COMPLETED' }))
      mockRepo.findEnrollmentWithDetails.mockResolvedValue(makeEnrollment({ status: 'COMPLETED' }))
      mockPolicies.canCancelEnrollment.mockReturnValue({
        allowed: false,
        reason: 'Cannot cancel a COMPLETED enrollment.',
      })

      await expect(service.cancelEnrollment(adminCtx, 'enrollment_1')).rejects.toThrow(
        'Cannot cancel enrollment',
      )

      expect(mockRepo.updateEnrollment).not.toHaveBeenCalled()
    })

    it('cancelBooking: cancels as CANCELLED_EARLY and restores credit if cancelled >= 12h before class', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      const classStart = new Date('2026-09-01T18:00:00.000Z')
      const cancellationTime = new Date('2026-09-01T04:00:00.000Z') // 14 hours before class

      mockRepo.findEnrollmentWithDetails.mockResolvedValue({
        id: 'booking_1',
        organizationId: 'org_test',
        studentId: 'student_1',
        classScheduleId: 'class_1',
        entitlementId: 'ent_1',
        status: 'ACTIVE',
        classSession: { startsAt: classStart },
        classSchedule: { startAt: classStart },
      })
      mockPolicies.canCancelEnrollment.mockReturnValue({ allowed: true })

      const res = await service.cancelBooking(adminCtx, 'booking_1', {
        cancellationTime,
        reason: 'Busy with work',
      })

      expect(res.success).toBe(true)
      expect(res.cancellationType).toBe('CANCELLED_EARLY')
      expect(res.hoursUntilClass).toBe(14)
      expect(res.creditRefunded).toBe(true)
      expect(mockEvents.publishBookingCancelled).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking_1',
          cancellationType: 'CANCELLED_EARLY',
          creditRefunded: true,
        })
      )
    })

    it('cancelBooking: cancels as CANCELLED_LATE and does NOT restore credit if cancelled < 12h before class', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      const classStart = new Date('2026-09-01T18:00:00.000Z')
      const cancellationTime = new Date('2026-09-01T14:00:00.000Z') // 4 hours before class (< 12h)

      mockRepo.findEnrollmentWithDetails.mockResolvedValue({
        id: 'booking_2',
        organizationId: 'org_test',
        studentId: 'student_1',
        classScheduleId: 'class_1',
        entitlementId: 'ent_1',
        status: 'ACTIVE',
        classSession: { startsAt: classStart },
        classSchedule: { startAt: classStart },
      })
      mockPolicies.canCancelEnrollment.mockReturnValue({ allowed: true })

      const res = await service.cancelBooking(adminCtx, 'booking_2', {
        cancellationTime,
        reason: 'Traffic jam',
      })

      expect(res.success).toBe(true)
      expect(res.cancellationType).toBe('CANCELLED_LATE')
      expect(res.hoursUntilClass).toBe(4)
      expect(res.creditRefunded).toBe(false)
      expect(mockEvents.publishBookingCancelled).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking_2',
          cancellationType: 'CANCELLED_LATE',
          creditRefunded: false,
        })
      )
    })

    it('cancelBooking: cancels as CANCELLED_BY_STUDIO and always restores credit even if last minute', async () => {
      mockPolicies.requireWrite.mockResolvedValue(undefined)
      const classStart = new Date('2026-09-01T18:00:00.000Z')
      const cancellationTime = new Date('2026-09-01T17:30:00.000Z') // 30 mins before class

      mockRepo.findEnrollmentWithDetails.mockResolvedValue({
        id: 'booking_3',
        organizationId: 'org_test',
        studentId: 'student_1',
        classScheduleId: 'class_1',
        entitlementId: 'ent_1',
        status: 'ACTIVE',
        classSession: { startsAt: classStart },
        classSchedule: { startAt: classStart },
      })
      mockPolicies.canCancelEnrollment.mockReturnValue({ allowed: true })

      const res = await service.cancelBooking(adminCtx, 'booking_3', {
        canceledByRule: 'STUDIO',
        cancellationTime,
        reason: 'Teacher sudden illness',
      })

      expect(res.success).toBe(true)
      expect(res.cancellationType).toBe('CANCELLED_BY_STUDIO')
      expect(res.creditRefunded).toBe(true)
      expect(mockEvents.publishBookingCancelled).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking_3',
          cancellationType: 'CANCELLED_BY_STUDIO',
          creditRefunded: true,
        })
      )
    })
  })

  describe('getClassRoster()', () => {
    it('fetches class roster with main, waitlist, cancelled groups and capacity metrics', async () => {
      mockPolicies.requireRead.mockResolvedValue(undefined)
      const mockResult = {
        session: {
          id: 'session_roster_1',
          classScheduleId: 'class_1',
          className: 'Yoga Flow',
          startsAt: new Date('2026-09-01T09:00:00Z'),
          endsAt: new Date('2026-09-01T10:30:00Z'),
          status: 'SCHEDULED' as const,
          teacher: { id: 't_1', fullName: 'Nguyen Van A' },
          room: { id: 'r_1', name: 'Studio A' },
          location: { id: 'l_1', name: 'District 1' },
          capacity: {
            maxCapacity: 20,
            bookedCount: 15,
            attendedCount: 0,
            noShowCount: 0,
            waitlistCount: 2,
            cancelledCount: 1,
            availableSlots: 5,
          },
        },
        roster: {
          main: [
            {
              id: 'enr_1',
              studentId: 'stu_1',
              student: { id: 'stu_1', fullName: 'Le Thi B', phone: '0901234567', email: 'b@gmail.com', avatarUrl: null },
              status: 'BOOKED' as const,
              enrolledAt: new Date(),
              waitlistPosition: null,
              entitlement: { id: 'ent_1', offeringName: 'Gói 10 Buổi', remainingCredits: 9, status: 'ACTIVE' },
              checkInStatus: 'PENDING' as const,
              checkInTime: null,
              checkInMethod: null,
              notes: null,
              cancelledAt: null,
              cancelReason: null,
            },
          ],
          waitlist: [],
          cancelled: [],
        },
      }

      mockRepo.getClassRoster.mockResolvedValue(mockResult)

      const result = await service.getClassRoster(adminCtx, 'session_roster_1')

      expect(mockPolicies.requireRead).toHaveBeenCalledWith(adminCtx)
      expect(mockRepo.getClassRoster).toHaveBeenCalledWith(adminCtx, 'session_roster_1')
      expect(result.session.className).toBe('Yoga Flow')
      expect(result.roster.main.length).toBe(1)
    })
  })
})

// ================================================================
// ClassService.isSessionValid() — public contract
// Called by attendance/ before recording attendance.
// ================================================================

describe('ClassService.isSessionValid() — public contract', () => {
  let service: ClassService

  const makeSession = (overrides: Record<string, unknown> = {}) => ({
    id: 'session_1',
    organizationId: 'org_test',
    classScheduleId: 'class_1',
    startsAt: new Date('2026-09-01T09:00:00Z'),
    endsAt: new Date('2026-09-01T10:30:00Z'),
    status: 'SCHEDULED',
    overrideTeacherId: null,
    overrideRoomId: null,
    overrideNote: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  })

  // Thêm ClassSession mock methods vào mockRepo
  const mockRepoWithSession = {
    ...mockRepo,
    findActiveSession: vi.fn(),
    findEnrollmentByStudentAndSchedule: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    service = new ClassService(
      mockRepoWithSession as any,
      mockPolicies as any,
      { ...mockEvents, publishSessionCreated: vi.fn(), publishSessionStatusChanged: vi.fn() } as any,
      mockTeacherService as any,
    )
  })

  it('returns { valid: true } for SCHEDULED session', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(makeSession({ status: 'SCHEDULED' }))
    const result = await service.isSessionValid(adminCtx, 'session_1')
    expect(result).toEqual({ valid: true })
  })

  it('returns { valid: true } for ONGOING session', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(makeSession({ status: 'ONGOING' }))
    const result = await service.isSessionValid(adminCtx, 'session_1')
    expect(result).toEqual({ valid: true })
  })

  it('returns { valid: false, reason: NOT_FOUND } when session does not exist', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(null)
    const result = await service.isSessionValid(adminCtx, 'session_1')
    expect(result).toEqual({ valid: false, reason: 'NOT_FOUND' })
  })

  it('returns { valid: false, reason: CANCELLED } for CANCELLED session', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(makeSession({ status: 'CANCELLED' }))
    const result = await service.isSessionValid(adminCtx, 'session_1')
    expect(result).toEqual({ valid: false, reason: 'CANCELLED' })
  })

  it('returns { valid: false, reason: COMPLETED } for COMPLETED session', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(makeSession({ status: 'COMPLETED' }))
    const result = await service.isSessionValid(adminCtx, 'session_1')
    expect(result).toEqual({ valid: false, reason: 'COMPLETED' })
  })

  it('does NOT call requireRead — no permission gate (ARCHITECTURE.md § 12)', async () => {
    mockRepoWithSession.findActiveSession.mockResolvedValue(makeSession())
    await service.isSessionValid(adminCtx, 'session_1')
    expect(mockPolicies.requireRead).not.toHaveBeenCalled()
  })
})

// ================================================================
// ClassService.isStudentEnrolled() — public contract
// Called by attendance/ before recording attendance.
// ================================================================

describe('ClassService.isStudentEnrolled() — public contract', () => {
  let service: ClassService

  const makeEnrollmentStub = (overrides: Record<string, unknown> = {}) => ({
    id: 'enrollment_1',
    status: 'ACTIVE',
    ...overrides,
  })

  const mockRepoWithEnrollment = {
    ...mockRepo,
    findActiveSession: vi.fn(),
    findAttendanceEligibleEnrollment: vi.fn(),
    findEnrollmentByStudentAndSchedule: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    service = new ClassService(
      mockRepoWithEnrollment as any,
      mockPolicies as any,
      { ...mockEvents, publishSessionCreated: vi.fn(), publishSessionStatusChanged: vi.fn() } as any,
      mockTeacherService as any,
    )
  })

  it('returns { enrolled: true } for ACTIVE enrollment', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(
      makeEnrollmentStub({ status: 'ACTIVE' }),
    )
    const result = await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(result).toEqual({ enrolled: true })
  })

  it('returns { enrolled: false, reason: NOT_FOUND } when no enrollment', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(null)
    const result = await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(result).toEqual({ enrolled: false, reason: 'NOT_FOUND' })
  })

  it('returns { enrolled: false, reason: CANCELLED } for CANCELLED enrollment', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(
      makeEnrollmentStub({ status: 'CANCELLED' }),
    )
    const result = await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(result).toEqual({ enrolled: false, reason: 'CANCELLED' })
  })

  it('returns { enrolled: false, reason: WAITLISTED } — chưa chính thức vào lớp', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(
      makeEnrollmentStub({ status: 'WAITLISTED' }),
    )
    const result = await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(result).toEqual({ enrolled: false, reason: 'WAITLISTED' })
  })

  it('returns { enrolled: false, reason: COMPLETED } for COMPLETED enrollment', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(
      makeEnrollmentStub({ status: 'COMPLETED' }),
    )
    const result = await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(result).toEqual({ enrolled: false, reason: 'COMPLETED' })
  })

  it('does NOT call requireRead — no permission gate (ARCHITECTURE.md § 12)', async () => {
    mockRepoWithEnrollment.findAttendanceEligibleEnrollment.mockResolvedValue(
      makeEnrollmentStub(),
    )
    await service.isStudentEnrolled(adminCtx, 'student_1', 'class_1')
    expect(mockPolicies.requireRead).not.toHaveBeenCalled()
  })
})

// ================================================================
// ClassService.promoteFromWaitlist() — domain command
// ================================================================

describe('ClassService.promoteFromWaitlist()', () => {
  let service: ClassService

  const mockRepoWithPromote = {
    ...mockRepo,
    findEnrollmentById: vi.fn(),
    findScheduleById: vi.fn(),
    promoteWaitlistedEnrollment: vi.fn(),
    findActiveSession: vi.fn(),
    findEnrollmentByStudentAndSchedule: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockPolicies.requireWrite.mockResolvedValue(undefined)
    service = new ClassService(
      mockRepoWithPromote as any,
      mockPolicies as any,
      { ...mockEvents, publishSessionCreated: vi.fn(), publishSessionStatusChanged: vi.fn() } as any,
      mockTeacherService as any,
    )
  })

  const makePromotedEnrollment = (overrides = {}) => ({
    id: 'enrollment_1',
    organizationId: 'org_test',
    studentId: 'student_1',
    classScheduleId: 'class_1',
    status: 'ACTIVE',
    enrolledAt: new Date(),
    activatedAt: new Date(),
    waitlistPosition: null,
    enrollmentFeeAmountSnapshot: null,
    ...overrides,
  })

  it('should promote WAITLISTED → ACTIVE and publish both events', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockResolvedValue(makePromotedEnrollment())
    mockRepoWithPromote.findScheduleById.mockResolvedValue(makeSchedule())
    mockEvents.publishWaitlistPromoted.mockResolvedValue(undefined)
    mockEvents.publishEnrollmentActivated.mockResolvedValue(undefined)

    const result = await service.promoteFromWaitlist(adminCtx, 'enrollment_1')

    expect(result.status).toBe('ACTIVE')
    expect(mockEvents.publishWaitlistPromoted).toHaveBeenCalledOnce()
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenCalledWith(
      expect.objectContaining({
        enrollmentId: 'enrollment_1',
        activationReason: 'WAITLIST_PROMOTION',
      }),
    )
  })

  it('should throw friendly error when enrollment is ACTIVE (not WAITLISTED)', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(
      new Error('ENROLLMENT_NOT_WAITLISTED:ACTIVE'),
    )

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_1')).rejects.toThrow(
      'Cannot promote: enrollment is ACTIVE',
    )
    expect(mockEvents.publishWaitlistPromoted).not.toHaveBeenCalled()
  })

  it('should throw friendly error when enrollment is CANCELLED', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(
      new Error('ENROLLMENT_NOT_WAITLISTED:CANCELLED'),
    )

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_1')).rejects.toThrow(
      'Cannot promote: enrollment is CANCELLED',
    )
  })

  it('should throw tenant-safe 404 for wrong-tenant enrollment', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(
      new Error('ENROLLMENT_NOT_FOUND'),
    )

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_999')).rejects.toThrow(
      'Enrollment not found',
    )
    expect(mockEvents.publishWaitlistPromoted).not.toHaveBeenCalled()
  })

  it('should throw NO_CAPACITY when race condition fills last slot', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(
      new Error('NO_CAPACITY'),
    )

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_1')).rejects.toThrow(
      'full capacity',
    )
  })

  it('should retry up to 3 times on P2034 serialization error then succeed', async () => {
    const serializationErr = Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' })

    // Fail twice with P2034, succeed on third attempt
    mockRepoWithPromote.promoteWaitlistedEnrollment
      .mockRejectedValueOnce(serializationErr)
      .mockRejectedValueOnce(serializationErr)
      .mockResolvedValueOnce(makePromotedEnrollment())

    mockRepoWithPromote.findScheduleById.mockResolvedValue(makeSchedule())
    mockEvents.publishWaitlistPromoted.mockResolvedValue(undefined)
    mockEvents.publishEnrollmentActivated.mockResolvedValue(undefined)

    const result = await service.promoteFromWaitlist(adminCtx, 'enrollment_1')

    expect(result.status).toBe('ACTIVE')
    expect(mockRepoWithPromote.promoteWaitlistedEnrollment).toHaveBeenCalledTimes(3)
    // Events published exactly once — no duplicate
    expect(mockEvents.publishWaitlistPromoted).toHaveBeenCalledOnce()
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenCalledOnce()
  })

  it('should fail after 3 P2034 retries — not infinite loop', async () => {
    const serializationErr = Object.assign(
      new Error('Transaction failed due to a write conflict or a deadlock'),
      { code: 'P2034' },
    )
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(serializationErr)

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_1')).rejects.toThrow()
    expect(mockRepoWithPromote.promoteWaitlistedEnrollment).toHaveBeenCalledTimes(3)
    expect(mockEvents.publishWaitlistPromoted).not.toHaveBeenCalled()
    expect(mockEvents.publishEnrollmentActivated).not.toHaveBeenCalled()
  })

  it('should NOT retry business validation errors (NO_CAPACITY = not a P2034)', async () => {
    mockRepoWithPromote.promoteWaitlistedEnrollment.mockRejectedValue(
      new Error('NO_CAPACITY'),
    )

    await expect(service.promoteFromWaitlist(adminCtx, 'enrollment_1')).rejects.toThrow('full capacity')
    // Only called once — not retried
    expect(mockRepoWithPromote.promoteWaitlistedEnrollment).toHaveBeenCalledTimes(1)
  })

  it('concurrent promotion: second promotion should fail with NO_CAPACITY when 1 slot remains', async () => {
    // Simulate: first call succeeds (takes the slot), second call gets NO_CAPACITY
    mockRepoWithPromote.promoteWaitlistedEnrollment
      .mockResolvedValueOnce(makePromotedEnrollment({ id: 'enrollment_1' }))
      .mockRejectedValueOnce(new Error('NO_CAPACITY'))

    mockRepoWithPromote.findScheduleById.mockResolvedValue(makeSchedule({ maxCapacity: 1 }))
    mockEvents.publishWaitlistPromoted.mockResolvedValue(undefined)
    mockEvents.publishEnrollmentActivated.mockResolvedValue(undefined)

    // Launch two concurrent promotions
    const [result1, result2] = await Promise.allSettled([
      service.promoteFromWaitlist(adminCtx, 'enrollment_1'),
      service.promoteFromWaitlist(adminCtx, 'enrollment_2'),
    ])

    expect(result1.status).toBe('fulfilled')
    expect(result2.status).toBe('rejected')
    if (result2.status === 'rejected') {
      expect(result2.reason.message).toContain('full capacity')
    }
    // EnrollmentActivated published exactly once — no duplicate invoice
    expect(mockEvents.publishEnrollmentActivated).toHaveBeenCalledOnce()
  })

  it('should require class.write permission', async () => {
    mockPolicies.requireWrite.mockRejectedValue(new Error('Permission denied: class.write required'))

    await expect(service.promoteFromWaitlist(teacherCtx, 'enrollment_1')).rejects.toThrow('Permission denied')
    expect(mockRepoWithPromote.promoteWaitlistedEnrollment).not.toHaveBeenCalled()
  })
})
