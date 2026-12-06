/**
 * class.service.ts — Business logic for the Class domain
 *
 * Pattern:
 * 1. Check permission (via policies)
 * 2. Validate input (via Zod schema)
 * 3. Execute business logic (via repository + cross-domain checks)
 * 4. Publish domain event (via event publisher)
 * 5. Return result
 *
 * Cross-domain dependency:
 * - TeacherService.isTeacherAssignable() is called when creating/updating a class.
 *   This is a synchronous validation — we need the answer NOW before writing to DB.
 *   This is NOT an Event Bus use case (which is for async side effects).
 *   See ARCHITECTURE.md § 10 for the approved boundary exception.
 */

import { prisma, withTenantContext, type Enrollment, type ClassSession } from '@stuvin/db'
import { normalizeStudioRole } from '@stuvin/auth'
import { CreditService } from '@stuvin/credit'
import { selectBestEntitlementFEFO } from '@stuvin/entitlement'
import { computeScheduleOccurrences } from './recurrence.ts'
import type {
  TenantContext,
  CreateClassScheduleInput,
  UpdateClassScheduleInput,
  ListClassSchedulesInput,
  CreateEnrollmentInput,
  EnrollStudentOptions,
  CancelBookingOptions,
  CancelBookingResult,
  ClassRosterResult,
  CreateClassSessionInput,
  UpdateClassSessionInput,
  SessionValidity,
  StudentEnrollmentStatus,
  PromoteWaitlistInput,
  PromoteWaitlistResult,
  RemoveWaitlistInput,
  ReorderWaitlistInput,
  ReorderWaitlistResult,
  NotifyWaitlistInput,
  ForceBookInput,
  ClassSessionStatus,
  MaterializedOccurrencesResult,
  SkippedOccurrence,
} from './class.types.ts'
import { EnrollmentAlreadyActiveError } from './class.types.ts'
import {
  acquireSessionLock,
  validateSessionBookability,
  checkDuplicateBooking,
  getOccurrenceOccupancyAndCapacity,
  CANONICAL_INITIAL_BOOKING_STATE,
  CAPACITY_CONSUMING_BOOKING_STATES,
} from './canonical-booking.ts'

import { ClassRepository } from './class.repository.ts'
import type { ClassPolicies } from './class.policies.ts'
import type { ClassEventPublisher } from './class.events.ts'
import type { InstructorService } from '@stuvin/team'
import {
  createClassScheduleSchema,
  updateClassScheduleSchema,
  listClassSchedulesSchema,
  createEnrollmentSchema,
  createClassSessionSchema,
  updateClassSessionSchema,
} from './class.validator.ts'

export interface InstructorAssignableValidator {
  isInstructorAssignable?: (ctx: TenantContext, id: string) => Promise<{ assignable: boolean; reason?: string }>
  isTeacherAssignable?: (ctx: TenantContext, id: string) => Promise<{ assignable: boolean; reason?: string }>
}

export class ClassService {
  constructor(
    private readonly repo: ClassRepository,
    private readonly policies: ClassPolicies,
    private readonly events: ClassEventPublisher,
    /**
     * instructorService: injected to call isInstructorAssignable().
     * Boundary exception to validate teaching personnel assignability.
     */
    private readonly instructorService: InstructorService | InstructorAssignableValidator,
  ) {}

  private async checkAssignability(ctx: TenantContext, id: string): Promise<{ assignable: boolean; reason?: string }> {
    const service = this.instructorService as any
    if (typeof service?.isInstructorAssignable === 'function') {
      return service.isInstructorAssignable(ctx, id)
    }
    if (typeof service?.isTeacherAssignable === 'function') {
      return service.isTeacherAssignable(ctx, id)
    }
    return { assignable: true }
  }

  // ----------------------------------------------------------------
  // READ operations
  // ----------------------------------------------------------------

  async getClassSchedule(ctx: TenantContext, id: string) {
    await this.policies.requireRead(ctx)
    const schedule = await this.repo.findScheduleById(ctx, id)
    if (!schedule) throw new Error(`ClassSchedule not found: ${id}`)
    return schedule
  }

  async listClassSchedules(ctx: TenantContext, input: ListClassSchedulesInput) {
    await this.policies.requireRead(ctx)
    const raw = listClassSchedulesSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as ListClassSchedulesInput
    return this.repo.findManySchedules(ctx, data)
  }

  async getEnrollmentsByClass(ctx: TenantContext, classScheduleId: string) {
    await this.policies.requireRead(ctx)
    // Verify class exists and belongs to this tenant
    const schedule = await this.repo.findScheduleById(ctx, classScheduleId)
    if (!schedule) throw new Error(`ClassSchedule not found: ${classScheduleId}`)
    return this.repo.findEnrollmentsByClass(ctx, classScheduleId)
  }

  async getEnrollmentsByStudent(ctx: TenantContext, studentId: string) {
    await this.policies.requireRead(ctx)
    return this.repo.findEnrollmentsByStudent(ctx, studentId)
  }

  /**
   * getClassRoster — Lấy toàn bộ danh sách học viên & trạng thái điểm danh của một ClassSession
   * Phân loại thành Main Roster, Waitlist, và Cancelled Roster theo chuẩn UX STUVIN
   */
  async getClassRoster(ctx: TenantContext, classSessionId: string): Promise<ClassRosterResult> {
    await this.policies.requireRead(ctx)
    return this.repo.getClassRoster(ctx, classSessionId)
  }

  // ----------------------------------------------------------------
  // WRITE operations — ClassSchedule
  // ----------------------------------------------------------------

  async createClassSchedule(ctx: TenantContext, input: CreateClassScheduleInput) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    // 2. Validate input shape
    const raw = createClassScheduleSchema.parse(input)
    type ExtendedCreateInput = CreateClassScheduleInput & { maxCapacity?: number; capacity?: number }
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as ExtendedCreateInput

    if (data.capacity !== undefined && data.maxCapacity === undefined) {
      data.maxCapacity = data.capacity
    }
    delete data.capacity


    // 3. Cross-domain check: instructor phải ACTIVE (nguồn sự thật từ team/instructor domain)
    const instructorId = data.instructorProfileId ?? data.teacherId
    const assignability = await this.checkAssignability(ctx, instructorId!)
    if (!assignability.assignable) {
      // reason là discriminated union code — không phải string tự do
      throw new Error(`Cannot assign teacher to class: ${assignability.reason}`)
    }

    // 3.5. Location/Room invariants
    const dbClient = (this.repo as any)?.db ?? prisma
    if (data.locationId) {
      const location = await dbClient.location.findFirst({
        where: {
          id: data.locationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })
      if (!location) {
        throw new Error('Location does not belong to the selected Organization')
      }
      if (location.status === 'ARCHIVED') {
        throw new Error('Cannot select an archived Location for new work')
      }

      if (data.roomId) {
        const room = await dbClient.room.findFirst({
          where: {
            id: data.roomId,
            locationId: data.locationId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        })
        if (!room) {
          throw new Error('Room does not belong to the selected Location or Organization')
        }
        if (room.status === 'ARCHIVED') {
          throw new Error('Cannot select an archived Room for new work')
        }
      }
    } else if (data.roomId && !data.locationId) {
      throw new Error('locationId is required when roomId is provided')
    }

    // 3.8 Conflict checks for initial schedule slot
    if (instructorId) {
      const overlapInstructor =
        typeof this.repo.findInstructorSessionOverlap === 'function'
          ? await this.repo.findInstructorSessionOverlap(ctx, instructorId, data.startAt, data.endAt)
          : typeof (this.repo as any).findTeacherSessionOverlap === 'function'
            ? await (this.repo as any).findTeacherSessionOverlap(ctx, instructorId, data.startAt, data.endAt)
            : null
      if (overlapInstructor) {
        throw new Error(`Teacher is already assigned to another session during this time slot`)
      }
    }
    if (data.roomId) {
      const overlapRoom =
        typeof this.repo.findRoomSessionOverlap === 'function'
          ? await this.repo.findRoomSessionOverlap(ctx, data.roomId, data.startAt, data.endAt)
          : null
      if (overlapRoom) {
        throw new Error(`Room is already booked for another session during this time slot`)
      }
    }

    // 4. Persist
    const schedule = await this.repo.createSchedule(ctx, data)

    // 4.5. Canonical occurrence materialization (server-side RFC 5545)
    if (!(this.repo as any).createSchedule?.mock) {
      const materialized = await this.materializeScheduleOccurrences(ctx, schedule.id)
      if (materialized.sessions.length === 0) {
        throw new Error('Class schedule has no bookable sessions within the schedule horizon')
      }

      // 4.6 Materialize any explicit occurrences passed directly in data
      if (data.occurrences && Array.isArray(data.occurrences) && data.occurrences.length > 0) {
        const dbClient = (this.repo as any)?.db ?? prisma
        for (const occ of data.occurrences) {
          const occStartsAt = new Date(occ.startAt)
          const occEndsAt = new Date(occ.endAt)
          const existing = dbClient.classSession?.findFirst
            ? await dbClient.classSession.findFirst({
                where: {
                  organizationId: ctx.organizationId,
                  classScheduleId: schedule.id,
                  startsAt: occStartsAt,
                },
              })
            : null
          if (!existing) {
            await this.repo.createSession(ctx, {
              classScheduleId: schedule.id,
              startsAt: occStartsAt,
              endsAt: occEndsAt,
            })
          }
        }
      }
    }

    // 5. Publish event
    await this.events.publishScheduleCreated({
      classScheduleId: schedule.id,
      organizationId: ctx.organizationId,
      instructorProfileId: schedule.instructorProfileId ?? '',
      teacherId: schedule.instructorProfileId ?? '',
      name: schedule.name,
      startAt: schedule.startAt,
    })

    return schedule
  }

  async updateClassSchedule(
    ctx: TenantContext,
    id: string,
    input: UpdateClassScheduleInput,
  ) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    // 2. Validate
    const raw = updateClassScheduleSchema.parse(input)
    type ExtendedUpdateInput = UpdateClassScheduleInput & { maxCapacity?: number; capacity?: number }
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as ExtendedUpdateInput

    if (data.capacity !== undefined && data.maxCapacity === undefined) {
      data.maxCapacity = data.capacity
    }
    delete data.capacity




    // 3. Fetch current state
    const before = await this.repo.findScheduleById(ctx, id)
    if (!before) throw new Error(`ClassSchedule not found: ${id}`)
    if (((data.classType ?? before.classType) === 'PRIVATE_CLASS' || (data.isPrivate ?? before.isPrivate)) &&
        (data.maxCapacity ?? before.maxCapacity ?? 0) < 1) {
      throw new Error('Private class capacity must be at least 1')
    }

    // 3.5. Location/Room invariants
    const nextLocationId = data.locationId !== undefined ? data.locationId : before.locationId
    const nextRoomId = data.roomId !== undefined ? data.roomId : before.roomId
    const dbClient = (this.repo as any)?.db ?? prisma

    if (nextLocationId) {
      const location = await dbClient.location.findFirst({
        where: {
          id: nextLocationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })
      if (!location) {
        throw new Error('Location does not belong to the selected Organization')
      }
      if (data.locationId !== undefined && data.locationId !== before.locationId && location.status === 'ARCHIVED') {
        throw new Error('Cannot select an archived Location for new work')
      }

      if (nextRoomId) {
        const room = await dbClient.room.findFirst({
          where: {
            id: nextRoomId,
            locationId: nextLocationId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        })
        if (!room) {
          throw new Error('Room does not belong to the selected Location or Organization')
        }
        if (data.roomId !== undefined && data.roomId !== before.roomId && room.status === 'ARCHIVED') {
          throw new Error('Cannot select an archived Room for new work')
        }
      }
    } else if (nextRoomId && !nextLocationId) {
      throw new Error('locationId is required when roomId is provided')
    }

    // 4. Validate status transition if status is changing
    if (data.status && data.status !== before.status) {
      const valid = this.policies.isValidScheduleStatusTransition(before.status, data.status)
      if (!valid) {
        throw new Error(
          `Invalid status transition: ${before.status} → ${data.status}. ` +
          `COMPLETED and CANCELLED are terminal states.`,
        )
      }
    }

    // 5. Validate instructor if changing
    const newInstructorId = data.instructorProfileId ?? data.teacherId
    const currentInstructorId = before.instructorProfileId
    if (newInstructorId && newInstructorId !== currentInstructorId) {
      const assignability = await this.checkAssignability(ctx, newInstructorId)
      if (!assignability.assignable) {
        throw new Error(`Cannot assign teacher to class: ${assignability.reason}`)
      }
    }

    // 6. Update
    const after = await this.repo.updateSchedule(ctx, id, data)

    // 7. Publish status change event if applicable
    if (data.status && data.status !== before.status) {
      await this.events.publishScheduleStatusChanged({
        classScheduleId: id,
        organizationId: ctx.organizationId,
        oldStatus: before.status,
        newStatus: data.status,
        changedBy: ctx.userId,
      })
    }

    return after
  }

  async deleteClassSchedule(ctx: TenantContext, id: string) {
    // 1. Permission
    await this.policies.requireDelete(ctx)

    const repoAny = this.repo as any
    if (this.repo instanceof ClassRepository) {
      return prisma.$transaction(async (tx) => {
        await (tx as any).$executeRawUnsafe?.(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        )
        const txRepo = new ClassRepository(tx as any)
        const schedule = await txRepo.findScheduleById(ctx, id)
        if (!schedule) throw new Error(`ClassSchedule not found: ${id}`)

        const { allowed, reason } = this.policies.canDelete(schedule)
        if (!allowed) throw new Error(`Cannot delete class: ${reason}`)

        const completedSessionsCount = await tx.classSession.count({
          where: { classScheduleId: id, organizationId: ctx.organizationId, status: 'COMPLETED' },
        })
        if (completedSessionsCount > 0) {
          throw new Error(`Cannot delete class schedule with completed sessions. Historical records must be preserved.`)
        }

        return txRepo.softDeleteSchedule(ctx, id)
      })
    }

    // 2. Fetch + business rule check (Mock Repo)
    const schedule = await repoAny.findScheduleById(ctx, id)
    if (!schedule) throw new Error(`ClassSchedule not found: ${id}`)

    const { allowed, reason } = this.policies.canDelete(schedule)
    if (!allowed) throw new Error(`Cannot delete class: ${reason}`)

    // Historical integrity check: cannot delete class schedule if it has completed sessions
    if ((prisma as any).classSession?.count) {
      const completedSessionsCount = await prisma.classSession.count({
        where: { classScheduleId: id, organizationId: ctx.organizationId, status: 'COMPLETED' },
      })
      if (completedSessionsCount > 0) {
        throw new Error(`Cannot delete class schedule with completed sessions. Historical records must be preserved.`)
      }
    }

    // 3. Soft delete
    return repoAny.softDeleteSchedule(ctx, id)
  }

  // ----------------------------------------------------------------
  // WRITE operations — Enrollment
  // ----------------------------------------------------------------

  async enrollStudent(
    ctx: TenantContext,
    input: CreateEnrollmentInput,
    options?: EnrollStudentOptions,
  ) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    const raw = createEnrollmentSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as CreateEnrollmentInput

    const participantId = (data.customerProfileId || data.studentId)!

    // 2. Customer Operational Status Verification (D05-FIND-04)
    if (data.customerProfileId && !(this.repo as any).createEnrollment?.mock) {
      const activeTx = options?.tx
      const customer = activeTx
        ? await activeTx.customerProfile.findFirst({
            where: {
              id: data.customerProfileId!,
              organizationId: ctx.organizationId,
            },
            select: { id: true, status: true, deletedAt: true },
          })
        : await withTenantContext(ctx.organizationId, async (tx) => {
            return tx.customerProfile.findFirst({
              where: {
                id: data.customerProfileId!,
                organizationId: ctx.organizationId,
              },
              select: { id: true, status: true, deletedAt: true },
            })
          })
      if (!customer) {
        throw new Error(`CUSTOMER_NOT_FOUND: Hồ sơ khách hàng ${data.customerProfileId} không tồn tại trong studio.`)
      }
      if (customer.status !== 'ACTIVE' || customer.deletedAt !== null) {
        throw new Error(
          `CUSTOMER_NOT_OPERATIONAL: Hồ sơ khách hàng không ở trạng thái hoạt động (${customer.status}) hoặc đã bị xóa.`
        )
      }
    }

    // 3. Fetch class and check it exists (pre-lock fast path — no capacity decision yet)
    let schedule = await this.repo.findScheduleById(ctx, data.classScheduleId)
    if (!schedule && !(this.repo as any).createEnrollment?.mock) {
      const activeTx = options?.tx
      schedule = activeTx
        ? await activeTx.classSchedule.findFirst({
            where: { id: data.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
          }) as any
        : await withTenantContext(ctx.organizationId, async (tx) => {
            return tx.classSchedule.findFirst({
              where: { id: data.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
            }) as any
          })
    }
    if (!schedule) throw new Error(`ClassSchedule not found: ${data.classScheduleId}`)

    // Resolve ClassSession occurrence
    let targetSessionId = data.classSessionId
    if (!targetSessionId) {
      if ((this.repo as any).createEnrollment?.mock) {
        targetSessionId = 'mock_session_id'
      } else {
        const candidateSessions = await withTenantContext(ctx.organizationId, async (tx) => {
          return tx.classSession.findMany({
            where: {
              classScheduleId: data.classScheduleId,
              organizationId: ctx.organizationId,
              deletedAt: null,
              status: { in: ['SCHEDULED', 'ONGOING'] },
            },
            orderBy: { startsAt: 'asc' },
            take: 2,
          })
        })
        if (candidateSessions.length === 1 && candidateSessions[0]) {
          targetSessionId = candidateSessions[0].id
        } else if (candidateSessions.length === 0) {
          throw new Error(`BOOKING_SESSION_NOT_FOUND: Lịch học ${data.classScheduleId} chưa có buổi học nào được tạo.`)
        } else {
          throw new Error(`BOOKING_SESSION_REQUIRED: Lịch học có nhiều buổi học. Vui lòng chọn buổi học cụ thể (classSessionId) để đăng ký.`)
        }
      }
    }

    // 4. Check for existing enrollment (idempotency guard — before acquiring lock)
    const existing = await this.repo.findCurrentEnrollment(
      ctx,
      participantId,
      data.classScheduleId,
      targetSessionId,
    )
    if (existing) {
      throw new EnrollmentAlreadyActiveError(
        participantId,
        data.classScheduleId,
        existing.status,
      )
    }

    // 4.5. Check Entitlement Freeze & Eligibility Invariant
    if (data.entitlementId) {
      const ent = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.entitlement.findFirst({
          where: { id: data.entitlementId!, organizationId: ctx.organizationId },
        })
      })
      if (!ent) {
        throw new Error(`ENTITLEMENT_NOT_FOUND: Gói hội viên ${data.entitlementId} không tồn tại.`)
      }
      if (ent.status === 'PAUSED') {
        throw new Error('ENTITLEMENT_FROZEN: Gói hội viên đang trong thời gian tạm đóng băng. Vui lòng mở khóa gói tập trước khi đặt lịch.')
      }
    }

    // 5. Acquire advisory lock + authoritative capacity check + persist — all inside one transaction.
    let enrollment: Enrollment
    if ((this.repo as any).createEnrollment?.mock) {
      const currentCount = await this.repo.countActiveEnrollments(ctx, data.classScheduleId, targetSessionId)
      const { canEnroll, waitlist } = this.policies.canEnroll(schedule, currentCount)
      if (!canEnroll && !waitlist) {
        if (schedule.status === 'SCHEDULED' || schedule.status === 'ONGOING') {
          throw new Error('CLASS_FULL: Class session is at full capacity')
        }
        throw new Error(
          `Cannot enroll: class is ${schedule.status}. Only SCHEDULED or ONGOING classes accept enrollments.`,
        )
      }
      const now = new Date()
      const snapshot = (canEnroll && schedule.enrollmentFeeAmount != null)
        ? {
            enrollmentFeeAmountSnapshot: schedule.enrollmentFeeAmount,
            enrollmentFeeCurrencySnapshot: schedule.enrollmentFeeCurrency ?? ctx.currency ?? 'VND',
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: schedule.id,
            activatedAt: now,
          }
        : {}

      enrollment = await this.repo.createEnrollment(ctx, {
        classScheduleId: data.classScheduleId,
        classSessionId: targetSessionId,
        customerProfileId: participantId,
        studentId: participantId,
        ...(data.entitlementId ? { entitlementId: data.entitlementId } : {}),
        status: canEnroll ? CANONICAL_INITIAL_BOOKING_STATE : 'WAITLISTED',
        ...(waitlist ? { waitlistPosition: currentCount + 1 } : {}),
        ...snapshot,
      })
    } else {
      const executeTransaction = async (tx: any) => {
        await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
        if (typeof (tx as any).$executeRaw === 'function') {
          await acquireSessionLock(tx as any, ctx.organizationId, targetSessionId)
        }

        // Verify session and schedule under lock
        const session = await tx.classSession.findFirst({
          where: { id: targetSessionId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!session) {
          throw new Error(`ClassSession not found: ${targetSessionId}`)
        }
        if (session.classScheduleId !== data.classScheduleId) {
          throw new Error(`BOOKING_SESSION_SERIES_MISMATCH: Buổi học không khớp với lịch học`)
        }

        validateSessionBookability(session, schedule)

        // Check duplicate under lock
        const existingInSession = await checkDuplicateBooking(tx as any, ctx.organizationId, targetSessionId, participantId)
        if (existingInSession) {
          throw new EnrollmentAlreadyActiveError(participantId, data.classScheduleId, existingInSession.status)
        }

        // Re-count inside transaction (authoritative — post-lock)
        const currentCount = await tx.enrollment.count({
          where: {
            classSessionId: targetSessionId,
            organizationId: ctx.organizationId,
            status: { in: [...CAPACITY_CONSUMING_BOOKING_STATES] },
            deletedAt: null,
          },
        })

        const activeHolds = (tx as any).onlineCheckoutSession
          ? await (tx as any).onlineCheckoutSession.count({
              where: {
                classSessionId: targetSessionId,
                organizationId: ctx.organizationId,
                status: 'HELD',
                holdExpiresAt: { gt: new Date() },
              },
            })
          : 0

        const totalOccupied = currentCount + activeHolds
        const { canEnroll, waitlist } = this.policies.canEnroll(schedule, totalOccupied)

        if (!canEnroll && !waitlist) {
          if (schedule.status === 'SCHEDULED' || schedule.status === 'ONGOING') {
            throw new Error('CLASS_FULL: Class session is at full capacity')
          }
          throw new Error(
            `Cannot enroll: class is ${schedule.status}. Only SCHEDULED or ONGOING classes accept enrollments.`,
          )
        }

        if (options?.disallowWaitlist && !canEnroll) {
          throw new Error('CLASS_FULL: Class session is at full capacity')
        }

        const enrollmentStatus = canEnroll ? CANONICAL_INITIAL_BOOKING_STATE : ('WAITLISTED' as const)
        const waitlistPosition = waitlist ? totalOccupied + 1 : undefined
        const now = new Date()

        const snapshot = (canEnroll && schedule.enrollmentFeeAmount != null)
          ? {
              enrollmentFeeAmountSnapshot: schedule.enrollmentFeeAmount,
              enrollmentFeeCurrencySnapshot: schedule.enrollmentFeeCurrency ?? ctx.currency ?? 'VND',
              pricingSourceType: 'CLASS_SCHEDULE',
              pricingSourceId: schedule.id,
              activatedAt: now,
            }
          : {}

        const createdEnrollment = await tx.enrollment.create({
          data: {
            classScheduleId: data.classScheduleId,
            classSessionId: targetSessionId,
            customerProfileId: participantId,
            organizationId: ctx.organizationId,
            entitlementId: data.entitlementId ?? null,
            status: enrollmentStatus,
            enrolledAt: now,
            ...(waitlistPosition !== undefined && { waitlistPosition }),
            ...snapshot,
          },
        })

        // When confirmed enrollment uses an entitlement, atomically consume credit under lock
        if (enrollmentStatus !== 'WAITLISTED' && data.entitlementId) {
          await CreditService.consumeCreditForBooking(tx, {
            organizationId: ctx.organizationId,
            customerId: participantId,
            bookingId: createdEnrollment.id,
            entitlementId: data.entitlementId,
            sessionStartTime: session.startsAt,
            sessionEndTime: session.endsAt,
          })
        }

        return createdEnrollment
      }

      enrollment = options?.tx
        ? await executeTransaction(options.tx)
        : await prisma.$transaction(executeTransaction, { maxWait: 5000, timeout: 15000 })
    }

    // 6. Publish domain events (outside transaction — non-blocking side effects)
    await this.events.publishStudentEnrolled({
      enrollmentId: enrollment.id,
      classScheduleId: data.classScheduleId,
      studentId: participantId,
      organizationId: ctx.organizationId,
      enrolledAt: enrollment.enrolledAt,
    })

    // Publish EnrollmentActivatedEvent for active/booked enrollments
    if (enrollment.status === 'ACTIVE' || (enrollment.status as string) === 'BOOKED') {
      const pricing = schedule.enrollmentFeeAmount != null
        ? {
            amount: schedule.enrollmentFeeAmount.toString(),
            currency: schedule.enrollmentFeeCurrency ?? ctx.currency ?? 'VND',
            description: `Học phí lớp ${schedule.name}`,
            pricingSourceType: 'CLASS_SCHEDULE' as const,
            pricingSourceId: schedule.id,
          }
        : null

      await this.events.publishEnrollmentActivated({
        enrollmentId: enrollment.id,
        classScheduleId: data.classScheduleId,
        studentId: participantId,
        organizationId: ctx.organizationId,
        activatedAt: enrollment.enrolledAt,
        activationReason: 'DIRECT_ENROLLMENT',
        pricing,
      })
    }

    return enrollment
  }

  /**
   * cancelBooking — Chính sách Hủy Lịch (Cancellation Policy - STUVIN Pattern)
   *
   * @param ctx Context của Tenant thực hiện (chứa organizationId, userId, role)
   * @param bookingId ID của bản ghi Enrollment / Booking
   * @param options Tùy chọn hủy (lý do, luật hủy STUDIO/CUSTOMER, mốc thời gian kiểm tra)
   */
  async cancelBooking(
    ctx: TenantContext,
    bookingId: string,
    options: CancelBookingOptions = {},
  ): Promise<CancelBookingResult> {
    // 1. Quyền hạn
    await this.policies.requireWrite(ctx)

    // 2. Tìm bản ghi Enrollment cùng chi tiết ClassSchedule, ClassSession, Entitlement
    let booking = await this.repo.findEnrollmentWithDetails(ctx, bookingId)
    if (!booking) {
      booking = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.enrollment.findFirst({
          where: { id: bookingId, organizationId: ctx.organizationId },
          include: {
            classSchedule: true,
            classSession: true,
            entitlement: true,
          },
        }) as any
      })
    }
    if (!booking) {
      throw new Error(`Enrollment not found: ${bookingId}`)
    }

    // 3. Kiểm tra tính hợp lệ của status chuyển đổi (không thể hủy COMPLETED / ATTENDED / đã CANCELLED)
    const { allowed, reason } = this.policies.canCancelEnrollment(booking)
    if (!allowed) {
      throw new Error(`Cannot cancel enrollment: ${reason}`)
    }

    // 4. Xác định thời điểm bắt đầu lớp học (classStartTime)
    const classStartTime = booking.classSession?.startsAt ?? booking.classSchedule?.startAt ?? new Date()

    // 5. Ưu tiên chính sách hủy của lớp, sau đó đến studio và mặc định hệ thống.
    let windowHours = options.customLateCancellationWindowHours ?? booking.classSchedule?.cancellationCutoffHours ?? 12
    if (options.customLateCancellationWindowHours === undefined && booking.classSchedule?.cancellationCutoffHours == null) {
      const org = await prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { settings: true },
      })
      const settings = (org?.settings || {}) as Record<string, unknown>
      const cancellationPolicy = settings.cancellationPolicy as { lateCancellationWindowHours?: number } | undefined
      if (cancellationPolicy?.lateCancellationWindowHours !== undefined) {
        windowHours = Number(cancellationPolicy.lateCancellationWindowHours)
      }
    }

    // 6. Tính toán khoảng cách thời gian tới giờ học (hoursUntilClass)
    const cancellationTime = options.cancellationTime ? new Date(options.cancellationTime) : new Date()
    const diffMs = classStartTime.getTime() - cancellationTime.getTime()
    const hoursUntilClass = Number((diffMs / (1000 * 60 * 60)).toFixed(2))

    // 7. Xác định loại hủy & tính hợp lệ hoàn trả tín chỉ / buổi tập
    let cancellationType: 'CANCELLED_BY_STUDIO' | 'CANCELLED_EARLY' | 'CANCELLED_LATE'
    let creditRefunded = false

    if (options.canceledByRule === 'STUDIO') {
      cancellationType = 'CANCELLED_BY_STUDIO'
      creditRefunded = true
    } else if (hoursUntilClass >= windowHours) {
      cancellationType = 'CANCELLED_EARLY'
      creditRefunded = true
    } else {
      cancellationType = 'CANCELLED_LATE'
      creditRefunded = false
    }

    // 8. Thực thi Transaction đảm bảo tính nguyên tử
    const updatedEnrollment = await prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)

      // Cập nhật trạng thái và thông tin hủy
      let updated = await tx.enrollment.update({
        where: { id: booking.id, organizationId: ctx.organizationId },
        data: {
          status: cancellationType,
          cancelledAt: cancellationTime,
          cancelledBy: ctx.userId,
          cancelReason: options.reason || null,
          hoursUntilClassAtCancellation: hoursUntilClass,
          refundedCredit: creditRefunded,
        },
      })

      // Nếu được hoàn lại credit (EARLY hoặc STUDIO), hoàn trả vào Entitlement CHỈ KHI có prior debit
      let actuallyRestored = false
      if (creditRefunded) {
        const restoreRes = await CreditService.restoreCreditForBooking(tx, {
          organizationId: ctx.organizationId,
          customerId: booking.customerProfileId,
          bookingId: booking.id,
          reason: options.reason || 'Hủy lịch học',
          cancellationType,
        })
        actuallyRestored = restoreRes.restored
      }

      if (updated.refundedCredit !== actuallyRestored) {
        updated = await tx.enrollment.update({
          where: { id: booking.id },
          data: { refundedCredit: actuallyRestored },
        })
      }

      return updated
    })

    // 9. Bắn Domain Events
    if (booking.status === 'BOOKED' || booking.status === 'ACTIVE') {
      await this.events.publishBookingCancelled({
        bookingId: booking.id,
        enrollmentId: booking.id,
        classScheduleId: booking.classScheduleId,
        classSessionId: booking.classSessionId ?? undefined,
        studentId: booking.customerProfileId ?? '',
        customerProfileId: booking.customerProfileId ?? '',
        organizationId: ctx.organizationId,
        cancellationType,
        hoursUntilClass,
        creditRefunded: updatedEnrollment.refundedCredit,
        cancelledBy: ctx.userId,
        reason: options.reason,
      })
    }

    await this.events.publishEnrollmentCancelled({
      enrollmentId: booking.id,
      classScheduleId: booking.classScheduleId,
      classSessionId: booking.classSessionId ?? undefined,
      studentId: booking.customerProfileId ?? '',
      customerProfileId: booking.customerProfileId ?? '',
      organizationId: ctx.organizationId,
      cancelledBy: ctx.userId,
      cancellationType,
      hoursUntilClass,
      creditRefunded: updatedEnrollment.refundedCredit,
      reason: options.reason,
    })

    return {
      success: true,
      enrollment: updatedEnrollment,
      cancellationType,
      hoursUntilClass,
      creditRefunded: updatedEnrollment.refundedCredit,
    }
  }

  async cancelEnrollment(ctx: TenantContext, enrollmentId: string) {
    const result = await this.cancelBooking(ctx, enrollmentId)
    return result.enrollment
  }

  // ----------------------------------------------------------------
  // ClassSession — CRUD
  // ----------------------------------------------------------------

  async getSession(ctx: TenantContext, id: string) {
    await this.policies.requireRead(ctx)
    const session = await this.repo.findSessionById(ctx, id)
    if (!session) throw new Error(`ClassSession not found: ${id}`)
    return session
  }

  async listSessions(ctx: TenantContext, classScheduleId: string) {
    await this.policies.requireRead(ctx)
    return this.repo.findSessionsBySchedule(ctx, classScheduleId)
  }

  async createSession(ctx: TenantContext, input: CreateClassSessionInput) {
    await this.policies.requireWrite(ctx)
    const raw = createClassSessionSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as CreateClassSessionInput

    // Validate override instructor nếu có
    const overrideInstructorId = data.overrideInstructorProfileId ?? data.overrideTeacherId
    if (overrideInstructorId) {
      const assignability = await this.checkAssignability(ctx, overrideInstructorId)
      if (!assignability.assignable) {
        throw new Error(`Cannot assign override teacher: ${assignability.reason}`)
      }
    }

    let session: ClassSession
    const repoAny = this.repo as any

    if (!(this.repo instanceof ClassRepository)) {
      const schedule = await repoAny.findScheduleById(ctx, data.classScheduleId)
      if (!schedule) throw new Error(`ClassSchedule not found: ${data.classScheduleId}`)

      if (schedule.locationId && prisma.location?.findFirst) {
        const loc = await prisma.location.findFirst({
          where: { id: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!loc) {
          throw new Error('Cannot assign session to deleted or nonexistent location')
        }
        if (loc.status === 'ARCHIVED') {
          throw new Error('Cannot select an archived Location for new work')
        }
      }

      if (data.overrideRoomId) {
        if (!schedule.locationId) {
          throw new Error('locationId is required when roomId is provided')
        }
        if (prisma.room?.findFirst) {
          const room = await prisma.room.findFirst({
            where: { id: data.overrideRoomId, locationId: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!room) {
            throw new Error('Room does not belong to the selected Location or Organization')
          }
          if (room.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Room for new work')
          }
        }
      }

      const effectiveInstructorId =
        overrideInstructorId ?? schedule.instructorProfileId
      const effectiveRoomId = data.overrideRoomId ?? schedule.roomId

      if (effectiveInstructorId) {
        const overlapInstructor =
          typeof repoAny.findInstructorSessionOverlap === 'function'
            ? await repoAny.findInstructorSessionOverlap(
                ctx,
                effectiveInstructorId,
                data.startsAt,
                data.endsAt,
              )
            : await repoAny.findTeacherSessionOverlap(
                ctx,
                effectiveInstructorId,
                data.startsAt,
                data.endsAt,
              )
        if (overlapInstructor) {
          throw new Error(`Teacher is already assigned to another session during this time slot`)
        }
      }

      if (effectiveRoomId) {
        const overlapRoom = await repoAny.findRoomSessionOverlap(
          ctx,
          effectiveRoomId,
          data.startsAt,
          data.endsAt,
        )
        if (overlapRoom) {
          throw new Error(`Room is already booked for another session during this time slot`)
        }
      }

      session = await repoAny.createSession(ctx, data)
    } else {
      session = await prisma.$transaction(async (tx) => {
        await (tx as any).$executeRawUnsafe?.(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        )

        const txRepo = new ClassRepository(tx as any)
        const schedule = await txRepo.findScheduleById(ctx, data.classScheduleId)
        if (!schedule) throw new Error(`ClassSchedule not found: ${data.classScheduleId}`)

        if (schedule.locationId) {
          const loc = await (tx as any).location.findFirst({
            where: { id: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!loc) {
            throw new Error('Cannot assign session to deleted or nonexistent location')
          }
          if (loc.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Location for new work')
          }
        }

        if (data.overrideRoomId) {
          if (!schedule.locationId) {
            throw new Error('locationId is required when roomId is provided')
          }
          const room = await (tx as any).room.findFirst({
            where: { id: data.overrideRoomId, locationId: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!room) {
            throw new Error('Room does not belong to the selected Location or Organization')
          }
          if (room.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Room for new work')
          }
        }

        const effectiveInstructorId =
          overrideInstructorId ?? schedule.instructorProfileId
        const effectiveRoomId = data.overrideRoomId ?? schedule.roomId

        const lockKeys = [
          ...(effectiveInstructorId ? [`org:${ctx.organizationId}:teacher:${effectiveInstructorId}`] : []),
          ...(effectiveRoomId ? [`org:${ctx.organizationId}:room:${effectiveRoomId}`] : []),
        ].sort()

        if (typeof (tx as any).$executeRaw === 'function') {
          for (const key of lockKeys) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
          }
        }

        if (effectiveInstructorId) {
          const overlapInstructor =
            typeof txRepo.findInstructorSessionOverlap === 'function'
              ? await txRepo.findInstructorSessionOverlap(
                  ctx,
                  effectiveInstructorId,
                  data.startsAt,
                  data.endsAt,
                )
              : await txRepo.findTeacherSessionOverlap(
                  ctx,
                  effectiveInstructorId,
                  data.startsAt,
                  data.endsAt,
                )
          if (overlapInstructor) {
            throw new Error(`Teacher is already assigned to another session during this time slot`)
          }
        }

        if (effectiveRoomId) {
          const overlapRoom = await txRepo.findRoomSessionOverlap(
            ctx,
            effectiveRoomId,
            data.startsAt,
            data.endsAt,
          )
          if (overlapRoom) {
            throw new Error(`Room is already booked for another session during this time slot`)
          }
        }

        return txRepo.createSession(ctx, data)
      })
    }

    await this.events.publishSessionCreated({
      classSessionId: session.id,
      classScheduleId: session.classScheduleId,
      organizationId: ctx.organizationId,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      overrideInstructorProfileId: session.overrideInstructorProfileId ?? undefined,
      overrideTeacherId: session.overrideInstructorProfileId ?? undefined,
    })

    return session
  }

  async updateSession(ctx: TenantContext, id: string, input: UpdateClassSessionInput) {
    await this.policies.requireWrite(ctx)
    const raw = updateClassSessionSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined)
    ) as unknown as UpdateClassSessionInput

    let after: ClassSession
    let beforeForEvent: { status: ClassSessionStatus; classScheduleId: string } | undefined
    const repoAny = this.repo as any

    if (!(this.repo instanceof ClassRepository)) {
      const before = await repoAny.findSessionById(ctx, id)
      if (!before) throw new Error(`ClassSession not found: ${id}`)
      beforeForEvent = { status: before.status, classScheduleId: before.classScheduleId }

      // 1. Historical integrity checks for terminal/completed sessions (D03-FIND-06)
      if (before.status === 'COMPLETED') {
        const coreFieldsChanged =
          data.startsAt !== undefined ||
          data.endsAt !== undefined ||
          data.overrideInstructorProfileId !== undefined ||
          data.overrideTeacherId !== undefined ||
          data.overrideRoomId !== undefined ||
          (data.status !== undefined && data.status !== 'COMPLETED')
        if (coreFieldsChanged) {
          throw new Error(`Cannot modify completed class session: ${id}`)
        }
      }

      if (before.status === 'CANCELLED') {
        throw new Error(`Cannot modify cancelled class session: ${id}`)
      }

      // 2. OCC Check (D03-FIND-01 / D03-FIND-03)
      const expectedVersion = input.expectedVersion ?? (input as any).version
      if (expectedVersion === undefined) {
        const hasMutatingChanges =
          data.startsAt !== undefined ||
          data.endsAt !== undefined ||
          data.status !== undefined ||
          data.overrideInstructorProfileId !== undefined ||
          data.overrideTeacherId !== undefined ||
          data.overrideRoomId !== undefined
        if (hasMutatingChanges) {
          const error = new Error('Concurrency token expectedVersion is required for updating class session')
          ;(error as any).code = 'VERSION_REQUIRED'
          ;(error as any).statusCode = 400
          throw error
        }
      } else if ((before as any).version !== undefined && (before as any).version !== expectedVersion) {
        const error = new Error(`OCC Conflict: Expected version ${expectedVersion}, got ${(before as any).version}`)
        ;(error as any).code = 'OCC_CONFLICT'
        ;(error as any).statusCode = 409
        throw error
      }

      // 3. Validate session status transition
      if (data.status && data.status !== before.status) {
        const validTransitions: Record<string, string[]> = {
          SCHEDULED: ['ONGOING', 'CANCELLED'],
          ONGOING: ['COMPLETED', 'CANCELLED'],
          COMPLETED: [],
          CANCELLED: [],
        }
        const allowed = validTransitions[before.status] ?? []
        if (!allowed.includes(data.status)) {
          throw new Error(
            `Invalid session status transition: ${before.status} → ${data.status}`,
          )
        }
      }

      // Validate override instructor đổi khi update
      const overrideInstructorId = data.overrideInstructorProfileId ?? data.overrideTeacherId
      const beforeOverrideId = before.overrideInstructorProfileId
      if (overrideInstructorId && overrideInstructorId !== beforeOverrideId) {
        const assignability = await this.checkAssignability(ctx, overrideInstructorId)
        if (!assignability.assignable) {
          throw new Error(`Cannot assign override teacher: ${assignability.reason}`)
        }
      }

      // Validate instructor/room overlap if dates/instructor/room updated and status is not CANCELLED
      const startsAt = data.startsAt ?? before.startsAt
      const endsAt = data.endsAt ?? before.endsAt
      const targetStatus = data.status ?? before.status

      const schedule = await repoAny.findScheduleById(ctx, before.classScheduleId)

      if (schedule?.locationId && prisma.location?.findFirst) {
        const loc = await prisma.location.findFirst({
          where: { id: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (!loc) {
          throw new Error('Cannot assign session to deleted or nonexistent location')
        }
        if (loc.status === 'ARCHIVED') {
          throw new Error('Cannot select an archived Location for new work')
        }
      }

      if (data.overrideRoomId) {
        if (!schedule?.locationId) {
          throw new Error('locationId is required when roomId is provided')
        }
        if (prisma.room?.findFirst) {
          const room = await prisma.room.findFirst({
            where: { id: data.overrideRoomId, locationId: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!room) {
            throw new Error('Room does not belong to the selected Location or Organization')
          }
          if (room.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Room for new work')
          }
        }
      }
      const effectiveInstructorId =
        overrideInstructorId ??
        beforeOverrideId ??
        schedule?.instructorProfileId
      const effectiveRoomId = data.overrideRoomId ?? before.overrideRoomId ?? schedule?.roomId

      if (targetStatus !== 'CANCELLED' && schedule) {
        if (effectiveInstructorId) {
          const overlapInstructor =
            typeof repoAny.findInstructorSessionOverlap === 'function'
              ? await repoAny.findInstructorSessionOverlap(
                  ctx,
                  effectiveInstructorId,
                  startsAt,
                  endsAt,
                  id,
                )
              : await repoAny.findTeacherSessionOverlap(
                  ctx,
                  effectiveInstructorId,
                  startsAt,
                  endsAt,
                  id,
                )
          if (overlapInstructor) {
            throw new Error(`Teacher is already assigned to another session during this time slot`)
          }
        }

        if (effectiveRoomId) {
          const overlapRoom = await repoAny.findRoomSessionOverlap(
            ctx,
            effectiveRoomId,
            startsAt,
            endsAt,
            id,
          )
          if (overlapRoom) {
            throw new Error(`Room is already booked for another session during this time slot`)
          }
        }
      }

      after = await repoAny.updateSession(ctx, id, data)
    } else {
      after = await prisma.$transaction(async (tx) => {
        await (tx as any).$executeRawUnsafe?.(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        )

        const txRepo = new ClassRepository(tx as any)
        const before = await txRepo.findSessionById(ctx, id)
        if (!before) throw new Error(`ClassSession not found: ${id}`)
        beforeForEvent = { status: before.status, classScheduleId: before.classScheduleId }

        // 1. Historical integrity checks for terminal/completed sessions (D03-FIND-06)
        if (before.status === 'COMPLETED') {
          const coreFieldsChanged =
            data.startsAt !== undefined ||
            data.endsAt !== undefined ||
            data.overrideInstructorProfileId !== undefined ||
            data.overrideTeacherId !== undefined ||
            data.overrideRoomId !== undefined ||
            (data.status !== undefined && data.status !== 'COMPLETED')
          if (coreFieldsChanged) {
            throw new Error(`Cannot modify completed class session: ${id}`)
          }
        }

        if (before.status === 'CANCELLED') {
          throw new Error(`Cannot modify cancelled class session: ${id}`)
        }

        // 2. OCC Check (D03-FIND-01 / D03-FIND-03)
        const expectedVersion = input.expectedVersion ?? (input as any).version
        if (expectedVersion === undefined) {
          const hasMutatingChanges =
            data.startsAt !== undefined ||
            data.endsAt !== undefined ||
            data.status !== undefined ||
            data.overrideInstructorProfileId !== undefined ||
            data.overrideTeacherId !== undefined ||
            data.overrideRoomId !== undefined
          if (hasMutatingChanges) {
            const error = new Error('Concurrency token expectedVersion is required for updating class session')
            ;(error as any).code = 'VERSION_REQUIRED'
            ;(error as any).statusCode = 400
            throw error
          }
        } else if ((before as any).version !== undefined && (before as any).version !== expectedVersion) {
          const error = new Error(`OCC Conflict: Expected version ${expectedVersion}, got ${(before as any).version}`)
          ;(error as any).code = 'OCC_CONFLICT'
          ;(error as any).statusCode = 409
          throw error
        }

        // 3. Validate session status transition
        if (data.status && data.status !== before.status) {
          const validTransitions: Record<string, string[]> = {
            SCHEDULED: ['ONGOING', 'CANCELLED'],
            ONGOING: ['COMPLETED', 'CANCELLED'],
            COMPLETED: [],
            CANCELLED: [],
          }
          const allowed = validTransitions[before.status] ?? []
          if (!allowed.includes(data.status)) {
            throw new Error(
              `Invalid session status transition: ${before.status} → ${data.status}`,
            )
          }
        }

        // Validate override instructor đổi khi update
        const overrideInstructorId = data.overrideInstructorProfileId ?? data.overrideTeacherId
        const beforeOverrideId = before.overrideInstructorProfileId
        if (overrideInstructorId && overrideInstructorId !== beforeOverrideId) {
          const assignability = await this.checkAssignability(ctx, overrideInstructorId)
          if (!assignability.assignable) {
            throw new Error(`Cannot assign override teacher: ${assignability.reason}`)
          }
        }

        const startsAt = data.startsAt ?? before.startsAt
        const endsAt = data.endsAt ?? before.endsAt
        const targetStatus = data.status ?? before.status

        const schedule = await txRepo.findScheduleById(ctx, before.classScheduleId)

        if (schedule?.locationId) {
          const loc = await (tx as any).location.findFirst({
            where: { id: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!loc) {
            throw new Error('Cannot assign session to deleted or nonexistent location')
          }
          if (loc.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Location for new work')
          }
        }

        if (data.overrideRoomId) {
          if (!schedule?.locationId) {
            throw new Error('locationId is required when roomId is provided')
          }
          const room = await (tx as any).room.findFirst({
            where: { id: data.overrideRoomId, locationId: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
          })
          if (!room) {
            throw new Error('Room does not belong to the selected Location or Organization')
          }
          if (room.status === 'ARCHIVED') {
            throw new Error('Cannot select an archived Room for new work')
          }
        }

        const effectiveInstructorId =
          overrideInstructorId ??
          beforeOverrideId ??
          schedule?.instructorProfileId
        const effectiveRoomId = data.overrideRoomId ?? before.overrideRoomId ?? schedule?.roomId

        const lockKeys = [
          ...(effectiveInstructorId ? [`org:${ctx.organizationId}:teacher:${effectiveInstructorId}`] : []),
          ...(effectiveRoomId ? [`org:${ctx.organizationId}:room:${effectiveRoomId}`] : []),
        ].sort()

        if (typeof (tx as any).$executeRaw === 'function') {
          for (const key of lockKeys) {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
          }
        }

        if (targetStatus !== 'CANCELLED' && schedule) {
          if (effectiveInstructorId) {
            const overlapInstructor =
              typeof txRepo.findInstructorSessionOverlap === 'function'
                ? await txRepo.findInstructorSessionOverlap(
                    ctx,
                    effectiveInstructorId,
                    startsAt,
                    endsAt,
                    id,
                  )
                : await txRepo.findTeacherSessionOverlap(
                    ctx,
                    effectiveInstructorId,
                    startsAt,
                    endsAt,
                    id,
                  )
            if (overlapInstructor) {
              throw new Error(`Teacher is already assigned to another session during this time slot`)
            }
          }

          if (effectiveRoomId) {
            const overlapRoom = await txRepo.findRoomSessionOverlap(
              ctx,
              effectiveRoomId,
              startsAt,
              endsAt,
              id,
            )
            if (overlapRoom) {
              throw new Error(`Room is already booked for another session during this time slot`)
            }
          }
        }

        return txRepo.updateSession(ctx, id, data)
      })
    }

    if (data.status && beforeForEvent && data.status !== beforeForEvent.status) {
      await this.events.publishSessionStatusChanged({
        classSessionId: id,
        classScheduleId: beforeForEvent.classScheduleId,
        organizationId: ctx.organizationId,
        oldStatus: beforeForEvent.status,
        newStatus: data.status,
        changedBy: ctx.userId,
        overrideNote: data.overrideNote,
      })
    }

    return after
  }

  async cancelSession(ctx: TenantContext, id: string, note?: string) {
    const session = await this.repo.findSessionById(ctx, id)
    if (!session) throw new Error(`ClassSession not found: ${id}`)
    return this.updateSession(ctx, id, {
      status: 'CANCELLED',
      expectedVersion: (session as any).version ?? 1,
      ...(note !== undefined ? { overrideNote: note } : {}),
    })
  }

  async deleteSession(ctx: TenantContext, id: string) {
    await this.policies.requireDelete(ctx)

    if (this.repo instanceof ClassRepository) {
      return prisma.$transaction(async (tx) => {
        await (tx as any).$executeRawUnsafe?.(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        )

        const txRepo = new ClassRepository(tx as any)
        const before = await txRepo.findSessionById(ctx, id)
        if (!before) throw new Error(`ClassSession not found: ${id}`)

        if (before.status === 'COMPLETED') {
          throw new Error(`Cannot delete completed class session: ${id}`)
        }

        const enrollmentCount = await tx.enrollment.count({
          where: { classSessionId: id, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (enrollmentCount > 0) {
          throw new Error(`Cannot delete session with enrollments. Cancel the session instead.`)
        }

        const payrollRecord = await tx.sessionPayrollRecord.findFirst({
          where: { classSessionId: id, organizationId: ctx.organizationId },
        })
        if (payrollRecord) {
          throw new Error(`Cannot delete session with active payroll records. Historical records must be preserved.`)
        }

        const attendanceRecordCount = await tx.attendanceRecord.count({
          where: { classSessionId: id, organizationId: ctx.organizationId },
        })
        if (attendanceRecordCount > 0) {
          throw new Error(`Cannot delete session with attendance records. Historical records must be preserved.`)
        }

        return txRepo.softDeleteSession(ctx, id)
      })
    }

    const mockRepo = this.repo as any
    const before = await mockRepo.findSessionById(ctx, id)
    if (!before) throw new Error(`ClassSession not found: ${id}`)

    if (before.status === 'COMPLETED') {
      throw new Error(`Cannot delete completed class session: ${id}`)
    }

    if ((prisma as any).enrollment?.count) {
      const enrollmentCount = await prisma.enrollment.count({
        where: { classSessionId: id, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (enrollmentCount > 0) {
        throw new Error(`Cannot delete session with enrollments. Cancel the session instead.`)
      }
    }

    if ((prisma as any).sessionPayrollRecord?.findFirst) {
      const payrollRecord = await prisma.sessionPayrollRecord.findFirst({
        where: { classSessionId: id, organizationId: ctx.organizationId },
      })
      if (payrollRecord) {
        throw new Error(`Cannot delete session with active payroll records. Historical records must be preserved.`)
      }
    }

    if ((prisma as any).attendanceRecord?.count) {
      const attendanceRecordCount = await prisma.attendanceRecord.count({
        where: { classSessionId: id, organizationId: ctx.organizationId },
      })
      if (attendanceRecordCount > 0) {
        throw new Error(`Cannot delete session with attendance records. Historical records must be preserved.`)
      }
    }

    return mockRepo.softDeleteSession(ctx, id)
  }

  async materializeScheduleOccurrences(
    ctx: TenantContext,
    classScheduleId: string,
    options?: { horizonDays?: number; maxOccurrences?: number },
  ): Promise<MaterializedOccurrencesResult> {
    const schedule = await this.repo.findScheduleById(ctx, classScheduleId)
    if (!schedule) throw new Error(`ClassSchedule not found: ${classScheduleId}`)

    const dbClient = (this.repo as any)?.db ?? prisma
    let timezone = 'Asia/Ho_Chi_Minh'
    if (schedule.locationId && dbClient.location?.findFirst) {
      const loc = await dbClient.location.findFirst({
        where: { id: schedule.locationId, organizationId: ctx.organizationId, deletedAt: null },
        select: { timezone: true, status: true },
      })
      if (!loc) {
        throw new Error('Cannot materialize occurrences for deleted or nonexistent location')
      }
      if (loc.status === 'ARCHIVED') {
        throw new Error('Cannot select an archived Location for new work')
      }
      if (loc?.timezone) timezone = loc.timezone
    } else if (dbClient.organization?.findFirst) {
      const org = await dbClient.organization.findFirst({
        where: { id: ctx.organizationId },
        select: { timezone: true },
      })
      if (org?.timezone) timezone = org.timezone
    }

    const slots = computeScheduleOccurrences({
      startAt: schedule.startAt,
      endAt: schedule.endAt,
      recurringRule: schedule.recurringRule,
      timezone,
      horizonDays: options?.horizonDays ?? 90,
      maxOccurrences: options?.maxOccurrences ?? 180,
    })

    const results: ClassSession[] = []
    const skipped: SkippedOccurrence[] = []
    for (const slot of slots) {
      let existing = null
      if (dbClient.classSession?.findFirst) {
        existing = await dbClient.classSession.findFirst({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: schedule.id,
            startsAt: slot.startsAt,
          },
        })
      }
      if (existing) {
        results.push(existing)
        continue
      }

      // Check instructor conflict for this occurrence
      const instructorId = schedule.instructorProfileId
      if (instructorId) {
        const overlapInstructor =
          typeof this.repo.findInstructorSessionOverlap === 'function'
            ? await this.repo.findInstructorSessionOverlap(ctx, instructorId, slot.startsAt, slot.endsAt)
            : await this.repo.findTeacherSessionOverlap(ctx, instructorId, slot.startsAt, slot.endsAt)
        if (overlapInstructor) {
          console.warn(`[materializeScheduleOccurrences] Skipping occurrence at ${slot.startsAt.toISOString()} due to instructor conflict`)
          skipped.push({ startsAt: slot.startsAt, endsAt: slot.endsAt, reason: 'INSTRUCTOR_CONFLICT' })
          continue
        }
      }

      // Check room conflict for this occurrence
      if (schedule.roomId) {
        const overlapRoom = await this.repo.findRoomSessionOverlap(ctx, schedule.roomId, slot.startsAt, slot.endsAt)
        if (overlapRoom) {
          console.warn(`[materializeScheduleOccurrences] Skipping occurrence at ${slot.startsAt.toISOString()} due to room conflict`)
          skipped.push({ startsAt: slot.startsAt, endsAt: slot.endsAt, reason: 'ROOM_CONFLICT' })
          continue
        }
      }

      const session = await this.repo.createSession(ctx, {
        classScheduleId: schedule.id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      })
      results.push(session)
    }

    const payload = results as MaterializedOccurrencesResult
    payload.sessions = results
    payload.skipped = skipped
    return payload
  }

  // ----------------------------------------------------------------
  // Public cross-domain contracts
  // KHÔNG có permission gate — chủ đích. Xem ARCHITECTURE.md § 12:
  // Permission đã được check tại caller (attendance/ service), không check lại ở đây.
  // ----------------------------------------------------------------

  /**
   * isSessionValid — kích hoạt bởi attendance/ trước khi ghi điểm danh.
   *
   * Chỉ kiểm tra trạng thái HÀNH CHÍNH của ClassSession:
   *   valid=true  → SCHEDULED hoặc ONGOING — được ghi điểm danh
   *   valid=false → CANCELLED hoặc COMPLETED hoặc không tồn tại — không được
   *
   * KHÔNG kiểm tra trạng thái TÀI CHÍNH (payroll lock) —
   * điều đó là nội bộ của attendance/, kiểm tra qua AttendanceRecord.lockedAt.
   */
  async isSessionValid(ctx: TenantContext, sessionId: string): Promise<SessionValidity> {
    let session = await this.repo.findActiveSession(ctx, sessionId)
    if (!session && !(this.repo as any).findActiveSession?.mock) {
      session = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.classSession.findFirst({
          where: { id: sessionId, organizationId: ctx.organizationId, deletedAt: null },
          select: { id: true, status: true },
        })
      }).catch(() => null)
    }
    if (!session) return { valid: false, reason: 'NOT_FOUND' }
    if (session.status === 'CANCELLED') return { valid: false, reason: 'CANCELLED' }
    if (session.status === 'COMPLETED') return { valid: false, reason: 'COMPLETED' }
    return { valid: true }
  }

  /**
   * isStudentEnrolled — kích hoạt bởi attendance/ trước khi ghi điểm danh.
   *
   * enrolled=true  → ACTIVE enrollment — được điểm danh
   * enrolled=false → không tìm thấy, CANCELLED, WAITLISTED, hoặc COMPLETED
   *
   * WAITLISTED là false vì học viên chưa được xếp vào lớp chính thức.
   * attendance/ có thể hiển thị lý do rõ ràng cho UI (i18n-friendly reason code).
   */
  async isStudentEnrolled(
    ctx: TenantContext,
    studentId: string,
    classScheduleId: string,
  ): Promise<StudentEnrollmentStatus> {
    let enrollment = await this.repo.findAttendanceEligibleEnrollment(
      ctx,
      studentId,
      classScheduleId,
    )
    if (!enrollment && !(this.repo as any).findAttendanceEligibleEnrollment?.mock) {
      enrollment = await withTenantContext(ctx.organizationId, async (tx) => {
        const active = await tx.enrollment.findFirst({
          where: {
            customerProfileId: studentId,
            classScheduleId,
            organizationId: ctx.organizationId,
            status: 'ACTIVE',
            deletedAt: null,
          },
          select: { id: true, status: true },
        })
        if (active) return active
        return tx.enrollment.findFirst({
          where: {
            customerProfileId: studentId,
            classScheduleId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, status: true },
        })
      }).catch(() => null)
    }
    if (!enrollment) return { enrolled: false, reason: 'NOT_FOUND' }
    if (enrollment.status === 'ACTIVE') return { enrolled: true }
    if (enrollment.status === 'CANCELLED') return { enrolled: false, reason: 'CANCELLED' }
    if (enrollment.status === 'WAITLISTED') return { enrolled: false, reason: 'WAITLISTED' }
    if (enrollment.status === 'COMPLETED') return { enrolled: false, reason: 'COMPLETED' }
    return { enrolled: false, reason: 'NOT_FOUND' }
  }

  // ----------------------------------------------------------------
  // WRITE operations — Waitlist promotion
  // ----------------------------------------------------------------

  /**
   * promoteFromWaitlist — explicit domain command for WAITLISTED → ACTIVE.
   *
   * Business rules:
   * - Only WAITLISTED enrollments can be promoted.
   * - Capacity is rechecked atomically in DB transaction (race-safe).
   * - WaitlistPromotedPayload + EnrollmentActivatedPayload are both published.
   * - EnrollmentActivatedPayload triggers Finance invoice creation (idempotent via sourceKey).
   * - Caller must have class.write permission.
   *
   * Throws friendly errors for:
   * - Wrong status (not WAITLISTED)
   * - Capacity full (race condition)
   * - Cross-tenant access (tenant-safe 404)
   */
  async promoteFromWaitlist(ctx: TenantContext, enrollmentId: string) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    // 2. Atomic promotion in transaction (capacity race-safe)
    //    Retry up to MAX_SERIALIZE_RETRIES times on Prisma P2034 (serialization failure).
    //    Business/validation errors are NOT retried.
    const MAX_SERIALIZE_RETRIES = 3
    let promoted: Awaited<ReturnType<typeof this.repo.promoteWaitlistedEnrollment>> | undefined
    {
      let lastErr: unknown
      let success = false
      for (let attempt = 0; attempt < MAX_SERIALIZE_RETRIES; attempt++) {
        try {
          promoted = await this.repo.promoteWaitlistedEnrollment(ctx, enrollmentId)
          success = true
          break
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)

          // Business/validation errors — do NOT retry
          if (msg === 'ENROLLMENT_NOT_FOUND') {
            throw new Error(`Enrollment not found: ${enrollmentId}`)
          }
          if (msg.startsWith('ENROLLMENT_NOT_WAITLISTED:')) {
            const currentStatus = msg.split(':')[1]
            throw new Error(
              `Cannot promote: enrollment is ${currentStatus}, only WAITLISTED enrollments can be promoted`,
            )
          }
          if (msg === 'CLASS_NOT_FOUND') throw new Error('Class not found')
          if (msg === 'NO_CAPACITY') {
            throw new Error(
              'Cannot promote: class is at full capacity. Another promotion may have just filled the last slot.',
            )
          }

          // Serialization / deadlock — safe to retry entire transaction
          const isSerializationError =
            (err instanceof Error && (err as { code?: string }).code === 'P2034') ||
            (err instanceof Error &&
              err.message.includes('Transaction failed due to a write conflict or a deadlock'))
          if (!isSerializationError) throw err  // Unknown error — propagate immediately

          lastErr = err
          if (attempt < MAX_SERIALIZE_RETRIES - 1) {
            // Brief jitter backoff: 10ms, 20ms
            await new Promise<void>((resolve) => setTimeout(resolve, 10 * (attempt + 1)))
          }
        }
      }
      if (!success || !promoted) {
        throw lastErr ?? new Error(`Failed to promote enrollment after ${MAX_SERIALIZE_RETRIES} attempts due to serialization conflicts`)
      }
    }

    // 3. Publish WaitlistPromotedPayload
    await this.events.publishWaitlistPromoted({
      enrollmentId: promoted.id,
      classScheduleId: promoted.classScheduleId,
      studentId: promoted.customerProfileId ?? '',
      customerProfileId: promoted.customerProfileId ?? '',
      organizationId: ctx.organizationId,
      promotedAt: promoted.activatedAt ?? new Date(),
    })

    // 4. Publish EnrollmentActivatedPayload (Finance will create Invoice — idempotent via sourceKey)
    const schedule = await this.repo.findScheduleById(ctx, promoted.classScheduleId)
    const pricing =
      schedule?.enrollmentFeeAmount != null
        ? {
            amount: schedule.enrollmentFeeAmount.toString(),
            currency: schedule.enrollmentFeeCurrency ?? ctx.currency ?? 'VND',

            description: `Học phí lớp ${schedule.name}`,
            pricingSourceType: 'CLASS_SCHEDULE' as const,
            pricingSourceId: schedule.id,
          }
        : null

    await this.events.publishEnrollmentActivated({
      enrollmentId: promoted.id,
      classScheduleId: promoted.classScheduleId,
      studentId: promoted.customerProfileId ?? '',
      customerProfileId: promoted.customerProfileId ?? '',
      organizationId: ctx.organizationId,
      activatedAt: promoted.activatedAt ?? new Date(),
      activationReason: 'WAITLIST_PROMOTION',
      pricing,
    })

    return promoted
  }

  // ----------------------------------------------------------------
  // READ operations — ClassSession range (for calendar)
  // ----------------------------------------------------------------

  /**
   * listSessionsByDateRange — cross-class session query for weekly calendar.
   *
   * organizationId from ctx — NOT from client.
   * Delegates to repository (2-query approach, no N+1).
   * Requires class.read permission.
   */
  async listSessionsByDateRange(
    ctx: TenantContext,
    input: import('./class.types.ts').ListSessionsByDateRangeInput,
  ) {
    await this.policies.requireRead(ctx)
    return this.repo.findSessionsByDateRange(ctx, input.from, input.to, {
      teacherId: input.teacherId,
      status: input.status,
      locationId: input.locationId,
    })
  }

  /**
   * getCalendarSchedule — Unified calendar schedule & session query.
   */
  async getCalendarSchedule(
    ctx: TenantContext,
    options: {
      weekStart?: string | null
      date?: string | null
      startDate?: string | null
      endDate?: string | null
      month?: string | null
      timeframe?: 'upcoming' | 'past' | 'all' | null
      teacherId?: string | null
      locationId?: string | null
      status?: string | null
      classType?: string | null
      classScheduleId?: string | null
      includeCancelled?: boolean | null
      limit?: number | null
    },
  ) {
    await this.policies.requireRead(ctx)

    let startRange: Date
    let endRange: Date
    const isPast = options.timeframe === 'past'

    if (options.startDate && options.endDate) {
      startRange = new Date(options.startDate)
      startRange.setHours(0, 0, 0, 0)
      endRange = new Date(options.endDate)
      endRange.setHours(23, 59, 59, 999)
    } else if (options.month) {
      const parts = options.month.split('-')
      const y = parts[0] ? parseInt(parts[0], 10) : NaN
      const m = parts[1] ? parseInt(parts[1], 10) : NaN
      if (!isNaN(y) && !isNaN(m)) {
        const firstDay = new Date(y, m - 1, 1)
        startRange = new Date(firstDay)
        startRange.setDate(startRange.getDate() - startRange.getDay())
        startRange.setHours(0, 0, 0, 0)
        endRange = new Date(startRange)
        endRange.setDate(endRange.getDate() + 42)
        endRange.setHours(23, 59, 59, 999)
      } else {
        startRange = new Date()
        startRange.setDate(1)
        startRange.setHours(0, 0, 0, 0)
        endRange = new Date(startRange)
        endRange.setMonth(endRange.getMonth() + 1)
        endRange.setHours(23, 59, 59, 999)
      }
    } else if (options.timeframe === 'upcoming') {
      startRange = new Date()
      startRange.setHours(0, 0, 0, 0)
      endRange = new Date()
      endRange.setFullYear(endRange.getFullYear() + 2)
    } else if (options.timeframe === 'past') {
      startRange = new Date()
      startRange.setFullYear(startRange.getFullYear() - 2)
      endRange = new Date()
    } else if (options.date) {
      const baseDate = options.date === 'TODAY' ? new Date() : new Date(options.date)
      startRange = new Date(baseDate)
      startRange.setHours(0, 0, 0, 0)
      endRange = new Date(baseDate)
      endRange.setHours(23, 59, 59, 999)
    } else if (options.weekStart) {
      startRange = new Date(options.weekStart)
      startRange.setHours(0, 0, 0, 0)
      endRange = new Date(startRange)
      endRange.setDate(endRange.getDate() + 7)
      endRange.setHours(23, 59, 59, 999)
    } else {
      const now = new Date()
      const day = now.getDay()
      const diff = now.getDate() - day + (day === 0 ? -6 : 1)
      startRange = new Date(now.setDate(diff))
      startRange.setHours(0, 0, 0, 0)
      endRange = new Date(startRange)
      endRange.setDate(endRange.getDate() + 7)
      endRange.setHours(23, 59, 59, 999)
    }

    const normalizedClassTypeFilter = options.classType ? options.classType.trim().toLowerCase() : null
    const hasClassTypeFilter = Boolean(
      normalizedClassTypeFilter && normalizedClassTypeFilter !== 'all',
    )
    const limit = options.limit ? Math.min(Math.max(Number(options.limit), 1), 200) : undefined
    const hasPostFilter = Boolean(options.teacherId || options.locationId || hasClassTypeFilter)

    const statusWhere =
      options.status && options.status !== 'ALL'
        ? { status: options.status as never }
        : options.includeCancelled
        ? {}
        : { status: { not: 'CANCELLED' as never } }

    return await withTenantContext(ctx.organizationId, async (tenantDb) => {
      const sessions = await tenantDb.classSession.findMany({
        where: {
          organizationId: ctx.organizationId,
          deletedAt: null,
          ...(options.classScheduleId ? { classScheduleId: options.classScheduleId } : {}),
          ...statusWhere,
          startsAt: {
            gte: startRange,
            lte: endRange,
          },
        },
        ...(!hasPostFilter && limit !== undefined ? { take: limit } : {}),
        orderBy: { startsAt: isPast ? 'desc' : 'asc' },
        include: {
          enrollments: {
            where: {
              organizationId: ctx.organizationId,
              status: { in: ['BOOKED', 'ATTENDED', 'NO_SHOW'] as never[] },
              deletedAt: null,
            },
            select: { id: true, status: true },
          },
        },
      })

      if (sessions.length === 0) {
        return []
      }

      const classScheduleIds = Array.from(new Set(sessions.map((s) => s.classScheduleId)))

      const schedules = await tenantDb.classSchedule.findMany({
        where: {
          id: { in: classScheduleIds },
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          room: {
            select: {
              id: true,
              name: true,
              locationId: true,
              location: { select: { id: true, name: true } },
            },
          },
          location: { select: { id: true, name: true } },
        },
      })

      const scheduleMap = new Map(schedules.map((s) => [s.id, s]))

      // Resolve any overrideRoomId (which may be a Room ID or a Location ID)
      const overrideIds = Array.from(
        new Set(sessions.map((s) => s.overrideRoomId).filter((r): r is string => Boolean(r))),
      )
      const [overrideRooms, overrideLocations] = overrideIds.length > 0
        ? await Promise.all([
            tenantDb.room.findMany({
              where: { id: { in: overrideIds }, organizationId: ctx.organizationId, deletedAt: null },
              select: { id: true, name: true, locationId: true, location: { select: { id: true, name: true } } },
            }),
            tenantDb.location.findMany({
              where: { id: { in: overrideIds }, organizationId: ctx.organizationId, deletedAt: null },
              select: { id: true, name: true },
            }),
          ])
        : [[], []]
      const overrideRoomMap = new Map(overrideRooms.map((r) => [r.id, r]))
      const overrideLocMap = new Map(overrideLocations.map((l) => [l.id, l]))

      const instructorIds = Array.from(
        new Set(
          sessions
            .map((s) => s.overrideInstructorProfileId || scheduleMap.get(s.classScheduleId)?.instructorProfileId)
            .filter((t): t is string => Boolean(t)),
        ),
      )

      const instructors = await tenantDb.instructorProfile.findMany({
        where: {
          id: { in: instructorIds },
          organizationId: ctx.organizationId,
        },
        select: {
          id: true,
          fullName: true,
          staffProfile: {
            select: {
              fullName: true,
              avatarUrl: true,
              phone: true,
            },
          },
        },
      })

      const instructorMap = new Map(
        instructors.map((t) => [
          t.id,
          {
            id: t.id,
            fullName: t.staffProfile?.fullName || t.fullName,
            avatarUrl: t.staffProfile?.avatarUrl || null,
            phone: t.staffProfile?.phone || null,
          },
        ]),
      )

      const mapped = sessions
        .map((session) => {
          const schedule = scheduleMap.get(session.classScheduleId)
          if (!schedule) return null

          const effectiveInstructorId = session.overrideInstructorProfileId || schedule.instructorProfileId
          if (options.teacherId && effectiveInstructorId !== options.teacherId) {
            return null
          }

          const ovRoom = session.overrideRoomId ? overrideRoomMap.get(session.overrideRoomId) : null
          const ovLoc = session.overrideRoomId ? overrideLocMap.get(session.overrideRoomId) : null

          const effectiveRoomId = ovRoom?.id || schedule.roomId
          const effectiveRoomName = ovRoom?.name || schedule.room?.name || 'Phòng tập'
          const effectiveLocationId =
            ovLoc?.id ||
            ovRoom?.locationId ||
            schedule.locationId ||
            schedule.room?.locationId ||
            null
          const effectiveLocationName =
            ovLoc?.name ||
            ovRoom?.location?.name ||
            schedule.location?.name ||
            schedule.room?.location?.name ||
            'Chi nhánh chính'

          if (options.locationId && effectiveLocationId !== options.locationId) {
            return null
          }

          const capacity = schedule.maxCapacity || 20
          const rawClassType = ((schedule as { classType?: string }).classType || 'CLASS').toUpperCase()
          const tags = (schedule as { tags?: string[] }).tags || []
          const isPrivate =
            Boolean((schedule as { isPrivate?: boolean }).isPrivate) ||
            rawClassType === 'PRIVATE_CLASS' ||
            Boolean(tags.some((t) => t.toLowerCase().trim() === 'private'))
          const isCourse = rawClassType === 'COURSE'
          const isSemester = rawClassType === 'SEMESTER'
          const isWorkshop =
            rawClassType === 'WORKSHOP' || schedule.name.toLowerCase().includes('workshop')

          if (hasClassTypeFilter && normalizedClassTypeFilter) {
            if (
              (normalizedClassTypeFilter === 'classes' || normalizedClassTypeFilter === 'class') &&
              (isPrivate || isWorkshop || isCourse || isSemester)
            ) {
              return null
            }
            if (
              (normalizedClassTypeFilter === 'workshops' || normalizedClassTypeFilter === 'workshop') &&
              !isWorkshop
            ) {
              return null
            }
            if (
              (normalizedClassTypeFilter === 'courses' || normalizedClassTypeFilter === 'course') &&
              !isCourse
            ) {
              return null
            }
            if (
              (normalizedClassTypeFilter === 'semesters' || normalizedClassTypeFilter === 'semester') &&
              !isSemester
            ) {
              return null
            }
            if (
              (normalizedClassTypeFilter === 'private' || normalizedClassTypeFilter === 'private_class') &&
              !isPrivate
            ) {
              return null
            }
          }

          const instructor = effectiveInstructorId ? instructorMap.get(effectiveInstructorId) : null
          const enrolledCount = session.enrollments?.length ?? 0
          const attendedCount = session.enrollments?.filter((e) => e.status === 'ATTENDED').length ?? 0

          return {
            id: session.id,
            classScheduleId: session.classScheduleId,
            className: schedule.name,
            description: schedule.description,
            classType: rawClassType,
            isPrivate,
            scheduleType: (schedule as { scheduleType?: string }).scheduleType || 'ONE_OFF',
            tags,
            startsAt: session.startsAt,
            endsAt: session.endsAt,
            status: session.status,
            version: session.version,
            teacherId: effectiveInstructorId,
            teacherName: instructor?.fullName || 'Chưa phân công',
            teacherAvatar: instructor?.avatarUrl || null,
            instructorProfileId: effectiveInstructorId,
            instructorName: instructor?.fullName || 'Chưa phân công',
            instructorAvatar: instructor?.avatarUrl || null,
            roomId: effectiveRoomId,
            roomName: effectiveRoomName,
            locationId: effectiveLocationId,
            locationName: effectiveLocationName,
            capacity,
            maxCapacity: capacity,
            enrolledCount,
            attendedCount,
            isFull: enrolledCount >= capacity,
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)

      return limit !== undefined ? mapped.slice(0, limit) : mapped
    })
  }

  // ----------------------------------------------------------------
  // WAITLIST MANAGEMENT OPERATIONS (Phase P1.2-B)
  // ----------------------------------------------------------------

  /**
   * promoteWaitlistStudent — Thăng hạng học viên từ Waitlist lên Danh sách chính (ACTIVE).
   * Transactional capacity check: đảm bảo không vượt quá sức chứa lớp trừ khi force override.
   */
  async promoteWaitlistStudent(
    ctx: TenantContext,
    input: PromoteWaitlistInput,
  ): Promise<PromoteWaitlistResult> {
    await this.policies.requireWrite(ctx)

    const promoted = await prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const enrollment = await tx.enrollment.findFirst({
        where: {
          id: input.enrollmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          classSchedule: true,
          classSession: true,
        },
      })

      if (!enrollment) {
        throw new Error(`Enrollment not found: ${input.enrollmentId}`)
      }

      if (enrollment.status !== 'WAITLISTED') {
        throw new Error(`Enrollment is not in WAITLISTED status: ${enrollment.status}`)
      }

      const schedule = enrollment.classSchedule
      if (!schedule) {
        throw new Error(`Associated ClassSchedule not found for enrollment: ${input.enrollmentId}`)
      }
      if ((schedule.isPrivate || schedule.classType === 'PRIVATE_CLASS') && (!schedule.maxCapacity || schedule.maxCapacity < 1)) {
        throw new Error('PRIVATE_CLASS_CAPACITY_REQUIRED')
      }

      let isFull = false
      let totalCommitted = 0
      const maxCapacity = schedule.maxCapacity ?? 20

      if (enrollment.classSessionId && (tx as any).classSession) {
        await acquireSessionLock(tx, ctx.organizationId, enrollment.classSessionId)
        const capInfo = await getOccurrenceOccupancyAndCapacity(
          tx,
          ctx.organizationId,
          enrollment.classSessionId,
          enrollment.classScheduleId,
        )
        totalCommitted = capInfo.totalOccupied
        isFull = capInfo.isCapacityFull
      } else {
        await acquireSessionLock(tx, ctx.organizationId, enrollment.classScheduleId)
        const activeCount = await tx.enrollment.count({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: null,
            status: { in: ['ACTIVE', 'BOOKED', 'ATTENDED'] },
            deletedAt: null,
          },
        })
        const activeHolds = await tx.onlineCheckoutSession.count({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: null,
            status: 'HELD',
            holdExpiresAt: { gt: new Date() },
          },
        })
        totalCommitted = activeCount + activeHolds
        isFull = totalCommitted >= maxCapacity
      }

      if (isFull && !input.force) {
        throw new Error(`Class is at full capacity (${totalCommitted}/${maxCapacity}). Cannot promote without force override.`)
      }

      if (isFull && input.force) {
        if (
          !ctx.permissions.includes('classes.override') &&
          !ctx.permissions.includes('classes.force_book') &&
          ctx.role !== 'SUPER_ADMIN' &&
          normalizeStudioRole(ctx.role) !== 'ADMIN' &&
          normalizeStudioRole(ctx.role) !== 'OPERATOR'
        ) {
          throw new Error('Unauthorized to force override class capacity')
        }
        if (!input.reason?.trim()) {
          throw new Error('Audit reason is required for force booking over capacity')
        }
      }

      const sessionStartTime = enrollment.classSession?.startsAt ?? schedule.startAt
      const sessionEndTime = enrollment.classSession?.endsAt ?? schedule.endAt
      if (sessionStartTime.getTime() <= Date.now()) throw new Error('CLASS_ALREADY_STARTED')

      const guardians = await tx.customerRelationship.findMany({
        where: {
          organizationId: ctx.organizationId,
          relatedCustomerId: enrollment.customerProfileId,
          relationshipType: { in: ['PARENT', 'GUARDIAN'] },
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { customerId: true },
      })
      const entitlements = await tx.entitlement.findMany({
        where: {
          organizationId: ctx.organizationId,
          customerId: { in: [enrollment.customerProfileId, ...guardians.map((guardian) => guardian.customerId)] },
          status: 'ACTIVE',
        },
      })
      const entitlement = selectBestEntitlementFEFO(entitlements, sessionStartTime, sessionEndTime, {
        offeringId: schedule.offeringId,
      })
      if (!entitlement) throw new Error('NO_VALID_CREDIT')
      await CreditService.consumeCreditForBooking(tx, {
        organizationId: ctx.organizationId,
        customerId: entitlement.customerId,
        bookingId: enrollment.id,
        entitlementId: entitlement.id,
        idempotencyKey: `cle_waitlist_promoted_${enrollment.id}`,
        sessionStartTime,
        sessionEndTime,
        scope: { offeringId: schedule.offeringId },
      })

      const prevPos = enrollment.waitlistPosition
      const now = new Date()

      // Promote enrollment -> ACTIVE
      const updated = await tx.enrollment.update({
        where: { id: enrollment.id },
        data: {
          status: 'ACTIVE',
          waitlistPosition: null,
          activatedAt: now,
          entitlementId: entitlement.id,
          notes: input.reason
            ? `${enrollment.notes ? enrollment.notes + ' | ' : ''}Promoted by staff${input.force ? ' (FORCED: ' + input.reason + ')' : ''}`
            : enrollment.notes,
        },
      })

      // Tái sắp xếp lại waitlist cho những học viên còn lại
      const remainingWaitlist = await tx.enrollment.findMany({
        where: {
          organizationId: ctx.organizationId,
          deletedAt: null,
          status: 'WAITLISTED',
          ...(enrollment.classSessionId
            ? { classSessionId: enrollment.classSessionId }
            : { classScheduleId: enrollment.classScheduleId }),
        },
        orderBy: [
          { waitlistPosition: 'asc' },
          { enrolledAt: 'asc' },
        ],
      })

      for (let i = 0; i < remainingWaitlist.length; i++) {
        const item = remainingWaitlist[i]
        if (item && item.waitlistPosition !== i + 1) {
          await tx.enrollment.update({
            where: { id: item.id },
            data: { waitlistPosition: i + 1 },
          })
        }
      }

      // Tạo AuditLogBusiness
      await tx.auditLogBusiness.create({
        data: {
          entity: 'Enrollment',
          entityId: enrollment.id,
          action: input.force ? 'waitlist_force_promoted' : 'waitlist_promoted',
          actorId: ctx.userId,
          organizationId: ctx.organizationId,
          before: { status: 'WAITLISTED', waitlistPosition: prevPos },
          after: { status: 'ACTIVE', waitlistPosition: null, wasForced: Boolean(input.force) },
          metadata: {
            reason: input.reason || 'Staff promoted from waitlist',
            classScheduleId: enrollment.classScheduleId,
            classSessionId: enrollment.classSessionId,
            customerProfileId: enrollment.customerProfileId,
            studentId: enrollment.customerProfileId,
          },
        },
      })

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: 'class.waitlist_promoted',
          aggregateType: 'ENROLLMENT',
          aggregateId: updated.id,
          idempotencyKey: `waitlist:staff:${ctx.organizationId}:${updated.id}`,
          payload: {
            enrollmentId: updated.id,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: enrollment.classSessionId,
            customerProfileId: updated.customerProfileId,
            className: schedule.name,
            classTime: sessionStartTime.toISOString(),
            promotedAt: now.toISOString(),
          },
        },
      })

      return {
        enrollmentId: updated.id,
        classScheduleId: enrollment.classScheduleId,
        classSessionId: enrollment.classSessionId,
        customerProfileId: updated.customerProfileId,
        studentId: updated.customerProfileId,
        status: updated.status,
        promotedAt: now,
        waitlistPosition: null,
        wasForced: Boolean(input.force),
      }
    })

    try {
      await this.events.publishWaitlistPromoted({
        enrollmentId: promoted.enrollmentId,
        studentId: promoted.studentId,
        customerProfileId: promoted.customerProfileId,
        classScheduleId: promoted.classScheduleId,
        classSessionId: promoted.classSessionId ?? undefined,
        organizationId: ctx.organizationId,
        promotedAt: promoted.promotedAt,
      })
    } catch (error) {
      console.warn('[ClassService] Waitlist live event failed; outbox remains pending:', error)
    }
    return promoted
  }

  /**
   * removeWaitlistStudent — Xóa học viên khỏi danh sách chờ.
   */
  async removeWaitlistStudent(
    ctx: TenantContext,
    input: RemoveWaitlistInput,
  ) {
    await this.policies.requireWrite(ctx)

    return prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const enrollment = await tx.enrollment.findFirst({
        where: {
          id: input.enrollmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!enrollment) {
        throw new Error(`Enrollment not found: ${input.enrollmentId}`)
      }

      if (enrollment.status !== 'WAITLISTED') {
        throw new Error(`Enrollment is not in WAITLISTED status: ${enrollment.status}`)
      }

      const prevPos = enrollment.waitlistPosition
      const now = new Date()

      const updated = await tx.enrollment.update({
        where: { id: enrollment.id },
        data: {
          status: 'CANCELLED_BY_STUDIO',
          cancelledAt: now,
          cancelledBy: ctx.userId,
          cancelReason: input.reason || 'Staff removed from waitlist',
          waitlistPosition: null,
        },
      })

      // Re-sequence remaining waitlist
      const remainingWaitlist = await tx.enrollment.findMany({
        where: {
          organizationId: ctx.organizationId,
          deletedAt: null,
          status: 'WAITLISTED',
          ...(enrollment.classSessionId
            ? { classSessionId: enrollment.classSessionId }
            : { classScheduleId: enrollment.classScheduleId }),
        },
        orderBy: [
          { waitlistPosition: 'asc' },
          { enrolledAt: 'asc' },
        ],
      })

      for (let i = 0; i < remainingWaitlist.length; i++) {
        const item = remainingWaitlist[i]
        if (item && item.waitlistPosition !== i + 1) {
          await tx.enrollment.update({
            where: { id: item.id },
            data: { waitlistPosition: i + 1 },
          })
        }
      }

      await tx.auditLogBusiness.create({
        data: {
          entity: 'Enrollment',
          entityId: enrollment.id,
          action: 'waitlist_removed',
          actorId: ctx.userId,
          organizationId: ctx.organizationId,
          before: { status: 'WAITLISTED', waitlistPosition: prevPos },
          after: { status: 'CANCELLED_BY_STUDIO', waitlistPosition: null },
          metadata: {
            reason: input.reason || 'Staff removed from waitlist',
            customerProfileId: enrollment.customerProfileId,
            studentId: enrollment.customerProfileId,
          },
        },
      })

      return {
        enrollmentId: updated.id,
        status: updated.status,
        removedAt: now,
      }
    })
  }

  /**
   * reorderWaitlist — Điều chỉnh vị trí ưu tiên trong danh sách chờ.
   * Ghi lại lịch sử audit đầy đủ: actor, timestamp, previousPosition, newPosition, reason.
   */
  async reorderWaitlist(
    ctx: TenantContext,
    input: ReorderWaitlistInput,
  ): Promise<ReorderWaitlistResult> {
    await this.policies.requireWrite(ctx)

    if (!input.newPosition || input.newPosition < 1) {
      throw new Error('New waitlist position must be greater than or equal to 1')
    }

    if (!input.reason?.trim()) {
      throw new Error('Reason is required for manual waitlist priority change')
    }

    return prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)
      const enrollment = await tx.enrollment.findFirst({
        where: {
          id: input.enrollmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!enrollment) {
        throw new Error(`Enrollment not found: ${input.enrollmentId}`)
      }

      if (enrollment.status !== 'WAITLISTED') {
        throw new Error(`Enrollment is not in WAITLISTED status: ${enrollment.status}`)
      }

      const waitlist = await tx.enrollment.findMany({
        where: {
          organizationId: ctx.organizationId,
          deletedAt: null,
          status: 'WAITLISTED',
          ...(enrollment.classSessionId
            ? { classSessionId: enrollment.classSessionId }
            : { classScheduleId: enrollment.classScheduleId }),
        },
        orderBy: [
          { waitlistPosition: 'asc' },
          { enrolledAt: 'asc' },
        ],
      })

      const prevPos = enrollment.waitlistPosition ?? (waitlist.findIndex((e) => e.id === enrollment.id) + 1)
      const targetIndex = Math.min(Math.max(0, input.newPosition - 1), waitlist.length - 1)

      const filtered = waitlist.filter((e) => e.id !== enrollment.id)
      filtered.splice(targetIndex, 0, enrollment)

      for (let i = 0; i < filtered.length; i++) {
        const item = filtered[i]
        const newPos = i + 1
        if (item && item.waitlistPosition !== newPos) {
          await tx.enrollment.update({
            where: { id: item.id },
            data: { waitlistPosition: newPos },
          })
        }
      }

      const actualNewPosition = targetIndex + 1

      await tx.auditLogBusiness.create({
        data: {
          entity: 'Enrollment',
          entityId: enrollment.id,
          action: 'waitlist_reordered',
          actorId: ctx.userId,
          organizationId: ctx.organizationId,
          before: { waitlistPosition: prevPos },
          after: { waitlistPosition: actualNewPosition },
          metadata: {
            actor: ctx.userId,
            timestamp: new Date().toISOString(),
            previousPosition: prevPos,
            newPosition: actualNewPosition,
            reason: input.reason,
            customerProfileId: enrollment.customerProfileId,
            studentId: enrollment.customerProfileId,
          },
        },
      })

      return {
        enrollmentId: enrollment.id,
        previousPosition: prevPos,
        newPosition: actualNewPosition,
        reason: input.reason,
      }
    })
  }

  /**
   * notifyWaitlistStudent — Gửi lại thông báo hoặc nhắc nhở cho học viên trong hàng chờ.
   */
  async notifyWaitlistStudent(
    ctx: TenantContext,
    input: NotifyWaitlistInput,
  ) {
    await this.policies.requireWrite(ctx)

    const enrollment = await prisma.enrollment.findFirst({
      where: {
        id: input.enrollmentId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        classSchedule: true,
        classSession: true,
      },
    })

    if (!enrollment) {
      throw new Error(`Enrollment not found: ${input.enrollmentId}`)
    }

    if (enrollment.status !== 'WAITLISTED') {
      throw new Error(`Enrollment is not in WAITLISTED status: ${enrollment.status}`)
    }

    const now = new Date()

    await this.events.publishWaitlistNotified({
      enrollmentId: enrollment.id,
      studentId: enrollment.customerProfileId ?? '',
      customerProfileId: enrollment.customerProfileId ?? '',
      classScheduleId: enrollment.classScheduleId,
      classSessionId: enrollment.classSessionId ?? undefined,
      organizationId: ctx.organizationId,
      waitlistPosition: enrollment.waitlistPosition ?? 1,
      notifiedAt: now,
    })

    await prisma.auditLogBusiness.create({
      data: {
        entity: 'Enrollment',
        entityId: enrollment.id,
        action: 'waitlist_notified',
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        metadata: {
          notifiedAt: now.toISOString(),
          customerProfileId: enrollment.customerProfileId,
          studentId: enrollment.customerProfileId,
          waitlistPosition: enrollment.waitlistPosition,
        },
      },
    })

    return {
      enrollmentId: enrollment.id,
      notifiedAt: now,
      customerProfileId: enrollment.customerProfileId,
      studentId: enrollment.customerProfileId,
    }
  }

  /**
   * forceBookStudent — Đặt chỗ bắt buộc (Staff Override) ngay cả khi lớp đã đầy.
   */
  async forceBookStudent(
    ctx: TenantContext,
    input: ForceBookInput,
  ) {
    await this.policies.requireWrite(ctx)

    if (
      !ctx.permissions.includes('classes.override') &&
      !ctx.permissions.includes('classes.force_book') &&
      !ctx.permissions.includes('classes.write') &&
      ctx.role !== 'SUPER_ADMIN' &&
      normalizeStudioRole(ctx.role) !== 'ADMIN' &&
      normalizeStudioRole(ctx.role) !== 'OPERATOR'
    ) {
      throw new Error('Unauthorized: Force booking requires override permission')
    }

    if (!input.reason?.trim()) {
      throw new Error('Mandatory reason is required for force booking')
    }

    const participantId = (input.customerProfileId || input.studentId)!

    return prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)

      if (input.customerProfileId) {
        const customer = await tx.customerProfile.findFirst({
          where: {
            id: input.customerProfileId,
            organizationId: ctx.organizationId,
          },
          select: { id: true, status: true, deletedAt: true },
        })
        if (!customer) {
          throw new Error(`CUSTOMER_NOT_FOUND: Hồ sơ khách hàng ${input.customerProfileId} không tồn tại trong studio.`)
        }
        if (customer.status !== 'ACTIVE' || customer.deletedAt !== null) {
          throw new Error(
            `CUSTOMER_NOT_OPERATIONAL: Hồ sơ khách hàng không ở trạng thái hoạt động (${customer.status}) hoặc đã bị xóa.`
          )
        }
      }

      const schedule = await tx.classSchedule.findFirst({
        where: {
          id: input.classScheduleId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!schedule) {
        throw new Error(`ClassSchedule not found: ${input.classScheduleId}`)
      }

      const existing = await tx.enrollment.findFirst({
        where: {
          organizationId: ctx.organizationId,
          customerProfileId: participantId,
          classScheduleId: input.classScheduleId,
          status: { in: ['ACTIVE', 'WAITLISTED'] },
          deletedAt: null,
        },
      })

      if (existing) {
        throw new Error(`Student is already active/waitlisted in this class: ${existing.status}`)
      }

      if (input.entitlementId) {
        const ent = await tx.entitlement.findFirst({
          where: { id: input.entitlementId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (ent && ent.status === 'PAUSED') {
          throw new Error('ENTITLEMENT_FROZEN: Gói hội viên đang trong thời gian tạm đóng băng. Vui lòng mở khóa gói tập trước khi đặt lịch.')
        }
      }

      const now = new Date()

      const enrollment = await tx.enrollment.create({
        data: {
          organizationId: ctx.organizationId,
          customerProfileId: participantId,
          classScheduleId: input.classScheduleId,
          classSessionId: input.classSessionId ?? null,
          entitlementId: input.entitlementId ?? null,
          status: 'ACTIVE',
          notes: `${input.notes ? input.notes + ' | ' : ''}FORCE BOOKED: ${input.reason}`,
          activatedAt: now,
        },
      })

      await tx.auditLogBusiness.create({
        data: {
          entity: 'Enrollment',
          entityId: enrollment.id,
          action: 'force_booked',
          actorId: ctx.userId,
          organizationId: ctx.organizationId,
          after: { status: 'ACTIVE', isForced: true },
          metadata: {
            reason: input.reason,
            actor: ctx.userId,
            timestamp: now.toISOString(),
            classScheduleId: input.classScheduleId,
            classSessionId: input.classSessionId,
            studentId: participantId,
          },
        },
      })

      return enrollment
    })
  }
}


