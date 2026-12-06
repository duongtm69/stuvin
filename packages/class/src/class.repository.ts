/**
 * class.repository.ts — Data access layer for the Class domain
 *
 * Rule: Repository = data access ONLY. No business logic here.
 * Always use `this.db` (tenant-scoped client), never raw prisma.
 */

import type { TenantPrismaClient } from '@stuvin/db'
import type {
  TenantContext,
  ClassSchedule,
  ClassSession,
  Enrollment,
  EnrollmentStatus,
  CreateClassScheduleInput,
  UpdateClassScheduleInput,
  ListClassSchedulesInput,
  CreateEnrollmentInput,
  CreateClassSessionInput,
  UpdateClassSessionInput,
  PaginatedResult,
  ClassRosterResult,
  ClassRosterItem,
} from './class.types.ts'
import { OverlapValidator } from '@stuvin/location'
import { CreditService } from '@stuvin/credit'
import { selectBestEntitlementFEFO } from '@stuvin/entitlement'

export class ClassRepository {
  constructor(public readonly db: TenantPrismaClient) {}

  // ---- ClassSchedule ----

  async findScheduleById(ctx: TenantContext, id: string): Promise<ClassSchedule | null> {
    return this.db.classSchedule.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findManySchedules(
    ctx: TenantContext,
    input: ListClassSchedulesInput,
  ): Promise<PaginatedResult<ClassSchedule & { studentCount?: number; sessionCount?: number; teacherName?: string; instructorName?: string }>> {
    const { status, instructorProfileId, teacherId, search, dateFrom, dateTo, page = 1, pageSize = 20 } = input
    const skip = (page - 1) * pageSize
    const effectiveInstructorFilter = instructorProfileId ?? teacherId

    const where: any = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(status && { status }),
      ...(effectiveInstructorFilter && {
        OR: [
          { instructorProfileId: effectiveInstructorFilter },
          { teacherId: effectiveInstructorFilter },
        ],
      }),
      ...(search && { name: { contains: search, mode: 'insensitive' as const } }),
      ...(dateFrom && { startAt: { gte: dateFrom } }),
      ...(dateTo && { startAt: { lte: dateTo } }),
    }

    const [items, total] = await Promise.all([
      this.db.classSchedule.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { startAt: 'asc' },
      }),
      this.db.classSchedule.count({ where }),
    ])

    if (items.length === 0) {
      return { items: [], total: 0, page, pageSize, hasNextPage: false }
    }

    const scheduleIds = items.map((s) => s.id)
    const instructorIds = [...new Set(items.map((s: any) => s.instructorProfileId ?? s.teacherId).filter(Boolean) as string[])]

    const [enrollmentCounts, sessionCounts, instructors] = await Promise.all([
      // Operational student count: ACTIVE enrollments for each schedule
      this.db.enrollment.groupBy({
        by: ['classScheduleId'],
        where: {
          classScheduleId: { in: scheduleIds },
          organizationId: ctx.organizationId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        _count: { id: true },
      }),

      // Operational session count: active non-cancelled sessions for each schedule
      this.db.classSession.groupBy({
        by: ['classScheduleId'],
        where: {
          classScheduleId: { in: scheduleIds },
          organizationId: ctx.organizationId,
          status: { not: 'CANCELLED' },
          deletedAt: null,
        },
        _count: { id: true },
      }),

      // Instructor profiles
      instructorIds.length > 0
        ? ((this.db as any).instructorProfile?.findMany({
            where: { id: { in: instructorIds }, organizationId: ctx.organizationId },
            select: { id: true, fullName: true, staffProfile: { select: { fullName: true } } },
          }) ??
          (this.db as any).teacher?.findMany({
            where: { id: { in: instructorIds }, organizationId: ctx.organizationId },
            select: { id: true, fullName: true },
          }) ??
          Promise.resolve([]))
        : Promise.resolve([]),
    ])

    const studentCountMap = new Map(enrollmentCounts.map((r) => [r.classScheduleId, r._count.id]))
    const sessionCountMap = new Map(sessionCounts.map((r) => [r.classScheduleId, r._count.id]))
    const instructorMap = new Map(
      instructors.map((i: any) => [i.id, i.fullName || i.staffProfile?.fullName || 'Chưa phân công']),
    )

    const enrichedItems = items.map((item: any) => {
      const assignedId = item.instructorProfileId ?? item.teacherId
      const name = assignedId ? (instructorMap.get(assignedId) ?? 'Chưa phân công') : 'Chưa phân công'
      return {
        ...item,
        studentCount: studentCountMap.get(item.id) ?? 0,
        sessionCount: sessionCountMap.get(item.id) ?? 0,
        teacherName: name,
        instructorName: name,
      }
    })

    return { items: enrichedItems, total, page, pageSize, hasNextPage: skip + items.length < total }
  }

  async createSchedule(
    ctx: TenantContext,
    data: CreateClassScheduleInput,
  ): Promise<ClassSchedule> {
    const { teacherId, occurrences, additionalInstructors, ...rest } = data as any
    const instructorId = data.instructorProfileId ?? teacherId
    return this.db.classSchedule.create({
      data: {
        ...rest,
        organizationId: ctx.organizationId,
        instructorProfileId: instructorId,
      },
    })
  }

  async updateSchedule(
    ctx: TenantContext,
    id: string,
    data: UpdateClassScheduleInput,
  ): Promise<ClassSchedule> {
    const { teacherId, occurrences, additionalInstructors, ...updateData }: any = { ...data }
    const instructorId = data.instructorProfileId ?? data.teacherId
    if (instructorId) {
      updateData.instructorProfileId = instructorId
      updateData.teacherId = instructorId
    }
    return this.db.classSchedule.update({
      where: { id, organizationId: ctx.organizationId },
      data: updateData,
    })
  }

  async softDeleteSchedule(ctx: TenantContext, id: string): Promise<ClassSchedule> {
    return this.db.classSchedule.update({
      where: { id, organizationId: ctx.organizationId },
      data: { deletedAt: new Date(), deletedBy: ctx.userId },
    })
  }

  // ---- Enrollment ----

  async findEnrollmentById(ctx: TenantContext, id: string): Promise<Enrollment | null> {
    return this.db.enrollment.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findEnrollmentWithDetails(ctx: TenantContext, id: string) {
    return this.db.enrollment.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        classSchedule: true,
        classSession: true,
        entitlement: true,
      },
    })
  }

  /**
   * findCurrentEnrollment — returns currently active or waitlisted enrollment for a student in a class.
   * Ignores CANCELLED / COMPLETED historical records.
   */
  async findCurrentEnrollment(
    ctx: TenantContext,
    studentId: string,
    classScheduleId: string,
    classSessionId?: string,
  ): Promise<Enrollment | null> {
    return this.db.enrollment.findFirst({
      where: {
        organizationId: ctx.organizationId,
        customerProfileId: studentId,
        ...(classSessionId ? { classSessionId } : { classScheduleId }),
        status: { in: ['BOOKED', 'ACTIVE', 'WAITLISTED'] },
        deletedAt: null,
      },
    })
  }

  async findEnrollmentByStudentAndClass(
    ctx: TenantContext,
    studentId: string,
    classScheduleId: string,
    classSessionId?: string,
  ): Promise<Enrollment | null> {
    return this.findCurrentEnrollment(ctx, studentId, classScheduleId, classSessionId)
  }


  async findEnrollmentsByClass(
    ctx: TenantContext,
    classScheduleId: string,
  ): Promise<Array<Enrollment & { studentName?: string }>> {
    const enrollments = await this.db.enrollment.findMany({
      where: {
        classScheduleId,
        organizationId: ctx.organizationId,
      },
      orderBy: { enrolledAt: 'asc' },
    })

    const studentIds = Array.from(new Set(enrollments.map((e) => e.customerProfileId)))
    const customerProfiles = studentIds.length > 0
      ? await this.db.customerProfile.findMany({
          where: {
            id: { in: studentIds },
            organizationId: ctx.organizationId,
          },
          select: { id: true, fullName: true },
        })
      : []

    const customerNameMap = new Map<string, string>(customerProfiles.map((c) => [c.id, c.fullName]))

    return enrollments.map((e) => {
      const studentName = customerNameMap.get(e.customerProfileId)
      return {
        ...e,
        ...(studentName !== undefined ? { studentName } : {}),
      }
    })
  }

  async findEnrollmentsByStudent(
    ctx: TenantContext,
    studentId: string,
  ): Promise<Enrollment[]> {
    return this.db.enrollment.findMany({
      where: {
        organizationId: ctx.organizationId,
        customerProfileId: studentId,
      },
      orderBy: { enrolledAt: 'desc' },
    })
  }

  async countActiveEnrollments(ctx: TenantContext, classScheduleId: string, classSessionId?: string): Promise<number> {
    return this.db.enrollment.count({
      where: {
        organizationId: ctx.organizationId,
        ...(classSessionId ? { classSessionId } : { classScheduleId }),
        status: { in: ['BOOKED', 'ACTIVE', 'WAITLISTED'] },
        deletedAt: null,
      },
    })
  }

  async countByOrganization(ctx: TenantContext): Promise<number> {
    return this.db.classSchedule.count({
      where: { organizationId: ctx.organizationId },
    })
  }

  async createEnrollment(
    ctx: TenantContext,
    data: CreateEnrollmentInput & {
      status: EnrollmentStatus | 'BOOKED' | 'ACTIVE' | 'WAITLISTED'
      waitlistPosition?: number
      enrollmentFeeAmountSnapshot?: unknown
      enrollmentFeeCurrencySnapshot?: string
      pricingSourceType?: string
      pricingSourceId?: string
      activatedAt?: Date
    },
  ): Promise<Enrollment> {
    const { studentId: _, ...rest } = data
    const customerProfileId = data.customerProfileId ?? data.studentId
    return this.db.enrollment.create({
      data: {
        ...rest,
        organizationId: ctx.organizationId,
        customerProfileId: customerProfileId!,
      } as never,
    })
  }

  async updateEnrollment(
    ctx: TenantContext,
    id: string,
    data: Partial<{
      status: EnrollmentStatus
      cancelledAt: Date
      cancelledBy: string
      cancelReason: string | null
      hoursUntilClassAtCancellation: number | null
      refundedCredit: boolean
      waitlistPosition: number | null
      enrollmentFeeAmountSnapshot: unknown
      enrollmentFeeCurrencySnapshot: string
      pricingSourceType: string
      pricingSourceId: string
      activatedAt: Date
      notes: string | null
    }>,
  ): Promise<Enrollment> {
    return this.db.enrollment.update({
      where: { id, organizationId: ctx.organizationId },
      data: data as never,
    })
  }

  async softDeleteEnrollment(ctx: TenantContext, id: string): Promise<Enrollment> {
    return this.db.enrollment.update({
      where: { id, organizationId: ctx.organizationId },
      data: { deletedAt: new Date(), deletedBy: ctx.userId },
    })
  }

  // ---- ClassSession ----

  async findSessionById(ctx: TenantContext, id: string): Promise<ClassSession | null> {
    return this.db.classSession.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findSessionsBySchedule(
    ctx: TenantContext,
    classScheduleId: string,
  ): Promise<ClassSession[]> {
    return this.db.classSession.findMany({
      where: { classScheduleId, organizationId: ctx.organizationId },
      orderBy: { startsAt: 'asc' },
    })
  }

  async createSession(
    ctx: TenantContext,
    input: CreateClassSessionInput,
  ): Promise<ClassSession> {
    const overrideInstructor = input.overrideInstructorProfileId ?? input.overrideTeacherId
    return this.db.classSession.create({
      data: {
        organizationId: ctx.organizationId,
        classScheduleId: input.classScheduleId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        ...(overrideInstructor !== undefined
          ? {
              overrideInstructorProfileId: overrideInstructor,
            }
          : {}),
        ...(input.overrideRoomId !== undefined ? { overrideRoomId: input.overrideRoomId } : {}),
        ...(input.overrideNote !== undefined ? { overrideNote: input.overrideNote } : {}),
      },
    })
  }

  async updateSession(
    ctx: TenantContext,
    id: string,
    data: UpdateClassSessionInput,
  ): Promise<ClassSession> {
    const { expectedVersion, version, overrideTeacherId, ...rest } = data as any
    const updateData: any = { ...rest }
    const overrideInstructor = data.overrideInstructorProfileId ?? data.overrideTeacherId
    if (overrideInstructor !== undefined) {
      updateData.overrideInstructorProfileId = overrideInstructor
    }
    updateData.version = { increment: 1 }

    const whereClause: any = { id, organizationId: ctx.organizationId }
    if (expectedVersion !== undefined) {
      whereClause.version = expectedVersion
    }

    return this.db.classSession.update({
      where: whereClause,
      data: updateData,
    })
  }

  async softDeleteSession(ctx: TenantContext, id: string): Promise<ClassSession> {
    return this.db.classSession.update({
      where: { id, organizationId: ctx.organizationId },
      data: { deletedAt: new Date(), deletedBy: ctx.userId },
    })
  }

  /**
   * findTeacherSessionOverlap / findInstructorSessionOverlap — checks if effective instructor has an overlapping active session.
   * Overlap condition: session.startsAt < endsAt AND session.endsAt > startsAt.
   * Adjacent sessions (e.g. 08:00-09:00 and 09:00-10:00) do NOT overlap.
   * CANCELLED sessions do NOT count.
   */
  async findInstructorSessionOverlap(
    ctx: TenantContext,
    instructorId: string,
    startsAt: Date,
    endsAt: Date,
    excludeSessionId?: string,
  ): Promise<ClassSession | null> {
    return this.findTeacherSessionOverlap(ctx, instructorId, startsAt, endsAt, excludeSessionId)
  }

  async findTeacherSessionOverlap(
    ctx: TenantContext,
    teacherId: string,
    startsAt: Date,
    endsAt: Date,
    excludeSessionId?: string,
  ): Promise<ClassSession | null> {
    const validator = new OverlapValidator(this.db)
    const result = await validator.checkOverlaps({
      organizationId: ctx.organizationId,
      startAt: startsAt,
      endAt: endsAt,
      instructorProfileId: teacherId,
      excludeClassSessionId: excludeSessionId,
    })
    if (result.hasOverlap && result.conflictType === 'TEACHER') {
      return {
        id: result.conflictingAppointmentId ?? 'conflict',
        organizationId: ctx.organizationId,
        classScheduleId: 'conflict',
        startsAt,
        endsAt,
        overrideInstructorProfileId: teacherId,
        overrideTeacherId: teacherId,
        status: 'SCHEDULED' as any,
        version: 1,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown as ClassSession
    }
    return null
  }

  /**
   * findRoomSessionOverlap — checks if effective room has an overlapping active session.
   * Delegates to canonical OverlapValidator (ScheduleConflictEngine).
   */
  async findRoomSessionOverlap(
    ctx: TenantContext,
    roomId: string,
    startsAt: Date,
    endsAt: Date,
    excludeSessionId?: string,
  ): Promise<ClassSession | null> {
    const validator = new OverlapValidator(this.db)
    const result = await validator.checkOverlaps({
      organizationId: ctx.organizationId,
      startAt: startsAt,
      endAt: endsAt,
      roomId,
      excludeClassSessionId: excludeSessionId,
    })
    if (result.hasOverlap && result.conflictType === 'ROOM') {
      return {
        id: result.conflictingAppointmentId ?? 'conflict',
        organizationId: ctx.organizationId,
        classScheduleId: 'conflict',
        startsAt,
        endsAt,
        overrideRoomId: roomId,
        status: 'SCHEDULED' as any,
        version: 1,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown as ClassSession
    }
    return null
  }


  // ---- Cross-domain contract queries ----

  /**
   * Dùng bởi isSessionValid() — kiểm tra session tồn tại + status hành chính.
   * Không expose payroll/financial state — chỉ class domain state.
   */
  async findActiveSession(
    ctx: TenantContext,
    sessionId: string,
  ): Promise<Pick<ClassSession, 'id' | 'status'> | null> {
    return this.db.classSession.findFirst({
      where: { id: sessionId, organizationId: ctx.organizationId },
      select: { id: true, status: true },
    })
  }

  /**
   * Dùng bởi isStudentEnrolled() — kiểm tra enrollment ACTIVE/WAITLISTED.
   * attendance/ cần biết: học viên có hợp lệ để điểm danh không?
   */
  /**
   * findAttendanceEligibleEnrollment — Query specifically for Attendance domain.
   * Prioritizes ACTIVE enrollment. If no ACTIVE enrollment exists, returns the latest
   * non-deleted enrollment record (WAITLISTED / CANCELLED / COMPLETED) so that
   * ClassService.isStudentEnrolled can explain the exact ineligibility reason.
   */
  async findAttendanceEligibleEnrollment(
    ctx: TenantContext,
    studentId: string,
    classScheduleId: string,
  ): Promise<Pick<Enrollment, 'id' | 'status'> | null> {
    const active = await this.db.enrollment.findFirst({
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

    return this.db.enrollment.findFirst({
      where: {
        customerProfileId: studentId,
        classScheduleId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      select: { id: true, status: true },
      orderBy: { createdAt: 'desc' },
    })
  }

  async findEnrollmentByStudentAndSchedule(
    ctx: TenantContext,
    studentId: string,
    classScheduleId: string,
  ): Promise<Pick<Enrollment, 'id' | 'status'> | null> {
    return this.findAttendanceEligibleEnrollment(ctx, studentId, classScheduleId)
  }

  /**
   * findSessionsByDateRange — used by /api/class-sessions range endpoint.
   *
   * Returns sessions within [from, to] with enriched classSchedule data.
   * 2-query approach: sessions (with include) + enrollment counts (groupBy).
   * No N+1. Index: organizationId + startsAt (add migration if missing).
   *
   * teacherId filter applies to BOTH classSchedule.teacherId AND overrideTeacherId.
   * locationId filter applies to classSchedule.locationId.
   */
  async findSessionsByDateRange(
    ctx: TenantContext,
    from: Date,
    to: Date,
    options: {
      instructorProfileId?: string | undefined
      teacherId?: string | undefined
      status?: string | undefined
      locationId?: string | undefined
    } = {},
  ): Promise<import('./class.types.ts').ClassSessionCalendarItem[]> {
    // Query 1: sessions
    const sessions = await this.db.classSession.findMany({
      where: {
        organizationId: ctx.organizationId,
        // Overlap semantics — catches sessions that span across range boundaries:
        //   session.startsAt < rangeEnd  (session starts before range ends)
        //   session.endsAt   > rangeStart (session ends after range starts)
        // More correct than: startsAt BETWEEN from AND to
        startsAt: { lt: to },
        endsAt: { gt: from },
        // Soft-delete aware
        deletedAt: null,
        ...(options.status ? { status: options.status as import('./class.types.ts').ClassSessionStatus } : {}),
      },
      orderBy: { startsAt: 'asc' },
    })

    if (sessions.length === 0) return []

    // Query 2: batch fetch classSchedules
    const classScheduleIds = [...new Set(sessions.map((s) => s.classScheduleId))]
    const classSchedules = await this.db.classSchedule.findMany({
      where: {
        id: { in: classScheduleIds },
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        instructorProfileId: true,
        locationId: true,
        roomId: true,
        maxCapacity: true,
      },
    })
    const classScheduleMap = new Map(classSchedules.map((c) => [c.id, c]))
    // Query 3: batch enrollment count per classScheduleId (ACTIVE only)
    const enrollmentCounts = await this.db.enrollment.groupBy({
      by: ['classScheduleId'],
      where: {
        classScheduleId: { in: classScheduleIds },
        organizationId: ctx.organizationId,
        status: 'ACTIVE',
      },
      _count: { id: true },
    })
    const countMap = new Map(enrollmentCounts.map((r) => [r.classScheduleId, r._count.id]))

    // Apply in-memory filters for instructorId and locationId
    let filtered = sessions.map((s) => ({
      session: s,
      schedule: classScheduleMap.get(s.classScheduleId)!,
    })).filter((item) => item.schedule !== undefined)

    const filterInstructorId = options.instructorProfileId ?? options.teacherId
    if (filterInstructorId) {
      filtered = filtered.filter(
        ({ session, schedule }) => {
          const effective =
            session.overrideInstructorProfileId ??
            schedule.instructorProfileId
          return (
            schedule.instructorProfileId === filterInstructorId ||
            session.overrideInstructorProfileId === filterInstructorId ||
            effective === filterInstructorId
          )
        },
      )
    }
    if (options.locationId) {
      filtered = filtered.filter(
        ({ schedule }) => schedule.locationId === options.locationId,
      )
    }

    // Re-sort after in-memory filter (preserves chronological order)
    filtered.sort((a, b) => a.session.startsAt.getTime() - b.session.startsAt.getTime())

    // Query 4: batch fetch instructor names & status for effective instructorIds
    const effectiveInstructorIds = [
      ...new Set(
        filtered.map(
          ({ session, schedule }) =>
            session.overrideInstructorProfileId ??
            schedule.instructorProfileId,
        ).filter(Boolean) as string[],
      ),
    ]
    const instructorClient = (this.db as any).instructorProfile ?? (this.db as any).teacher
    const instructors = effectiveInstructorIds.length > 0 && instructorClient
      ? await instructorClient.findMany({
          where: { id: { in: effectiveInstructorIds }, organizationId: ctx.organizationId, deletedAt: null },
          select: {
            id: true,
            fullName: true,
            status: true,
            ...((this.db as any).instructorProfile ? { staffProfile: { select: { fullName: true } } } : {}),
          },
        })
      : []
    const instructorMap = new Map<string, { fullName: string; status: string }>(
      instructors.map((i: any) => [
        i.id,
        {
          fullName: i.fullName || i.staffProfile?.fullName || '',
          status: i.status,
        },
      ]),
    )

    return filtered.map(({ session, schedule }) => {
      const effectiveId =
        session.overrideInstructorProfileId ??
        schedule.instructorProfileId ??
        ''
      const info = instructorMap.get(effectiveId)
      return {
        id: session.id,
        classScheduleId: session.classScheduleId,
        className: schedule.name,
        instructorProfileId: effectiveId,
        instructorName: info?.fullName,
        instructorStatus: info?.status,
        overrideInstructorProfileId: session.overrideInstructorProfileId,
        teacherId: effectiveId,
        teacherName: info?.fullName,
        teacherStatus: info?.status,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        overrideTeacherId: session.overrideInstructorProfileId,
        roomId: session.overrideRoomId ?? schedule.roomId,
        locationId: schedule.locationId,
        maxCapacity: schedule.maxCapacity,
        enrolledCount: countMap.get(session.classScheduleId) ?? 0,
      }
    })

  }

  /**
   * promoteWaitlistedEnrollment — atomic WAITLISTED → ACTIVE transition.
   *
   * Uses Serializable transaction to prevent race condition when two
   * concurrent promotions both see capacity available.
   *
   * Caller (ClassService) is responsible for:
   * - Permission check (class.write)
   * - Publishing WaitlistPromotedPayload + EnrollmentActivatedPayload events
   *
   * Throws:
   * - Error('ENROLLMENT_NOT_FOUND') if enrollment doesn't exist or wrong tenant
   * - Error('ENROLLMENT_NOT_WAITLISTED') if status !== WAITLISTED
   * - Error('CLASS_NOT_FOUND') if classSchedule doesn't exist
   * - Error('NO_CAPACITY') if class is full (race-safe check)
   */
  async promoteWaitlistedEnrollment(
    ctx: TenantContext,
    enrollmentId: string,
  ): Promise<import('./class.types.ts').Enrollment> {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ctx.organizationId}, true)`
        // 1. Fetch enrollment — tenant-scoped (cross-tenant = 404-equivalent)
        const enrollment = await (tx as unknown as typeof this.db).enrollment.findFirst({
          where: { id: enrollmentId, organizationId: ctx.organizationId },
        })
        if (!enrollment) throw new Error('ENROLLMENT_NOT_FOUND')
        if (enrollment.status !== 'WAITLISTED') throw new Error(`ENROLLMENT_NOT_WAITLISTED:${enrollment.status}`)

        // 2. Fetch classSchedule for capacity + pricing
        const schedule = await (tx as unknown as typeof this.db).classSchedule.findFirst({
          where: { id: enrollment.classScheduleId, organizationId: ctx.organizationId },
        })
        if (!schedule) throw new Error('CLASS_NOT_FOUND')

        const lockKey = `org:${ctx.organizationId}:session:${enrollment.classSessionId || enrollment.classScheduleId}`
        await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`

        // 3. Count occurrence-level capacity-consuming enrollments
        const activeCount = await (tx as unknown as typeof this.db).enrollment.count({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: enrollment.classSessionId,
            status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED'] },
            deletedAt: null,
          },
        })

        const activeHolds = await (tx as unknown as typeof this.db).onlineCheckoutSession.count({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: enrollment.classSessionId,
            status: 'HELD',
            holdExpiresAt: { gt: new Date() },
          },
        })

        const totalOccupied = activeCount + activeHolds

        if ((schedule.isPrivate || schedule.classType === 'PRIVATE_CLASS') && (!schedule.maxCapacity || schedule.maxCapacity < 1)) {
          throw new Error('PRIVATE_CLASS_CAPACITY_REQUIRED')
        }

        // 4. Capacity check — null maxCapacity = unlimited for public classes only
        if (schedule.maxCapacity !== null && totalOccupied >= schedule.maxCapacity) {
          throw new Error('NO_CAPACITY')
        }

        const classSession = enrollment.classSessionId
          ? await (tx as unknown as typeof this.db).classSession.findFirst({
              where: { id: enrollment.classSessionId, classScheduleId: schedule.id, organizationId: ctx.organizationId, deletedAt: null },
            })
          : null
        if (enrollment.classSessionId && !classSession) throw new Error('CLASS_SESSION_NOT_FOUND')
        if (classSession && classSession.status !== 'SCHEDULED') throw new Error('CLASS_SESSION_NOT_BOOKABLE')
        const sessionStartTime = classSession?.startsAt ?? schedule.startAt
        const sessionEndTime = classSession?.endsAt ?? schedule.endAt
        if (sessionStartTime.getTime() <= Date.now()) throw new Error('CLASS_ALREADY_STARTED')

        const guardians = await (tx as unknown as typeof this.db).customerRelationship.findMany({
          where: {
            organizationId: ctx.organizationId,
            relatedCustomerId: enrollment.customerProfileId,
            relationshipType: { in: ['PARENT', 'GUARDIAN'] },
            status: 'ACTIVE',
            deletedAt: null,
          },
          select: { customerId: true },
        })
        const entitlementOwners = [enrollment.customerProfileId, ...guardians.map((guardian) => guardian.customerId)]
        const entitlements = await (tx as unknown as typeof this.db).entitlement.findMany({
          where: {
            organizationId: ctx.organizationId,
            customerId: { in: entitlementOwners },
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

        // 5. Build pricing snapshot (same logic as enrollStudent ACTIVE path)
        const now = new Date()
        const pricingSnapshot =
          schedule.enrollmentFeeAmount != null
            ? {
                enrollmentFeeAmountSnapshot: schedule.enrollmentFeeAmount,
                enrollmentFeeCurrencySnapshot: schedule.enrollmentFeeCurrency ?? 'VND',
                pricingSourceType: 'CLASS_SCHEDULE',
                pricingSourceId: schedule.id,
                activatedAt: now,
              }
            : { activatedAt: now }

        // 6. Commit the seat, credit debit, audit and notification outbox together.
        const promoted = await (tx as unknown as typeof this.db).enrollment.update({
          where: { id: enrollmentId, organizationId: ctx.organizationId },
          data: {
            status: 'ACTIVE',
            waitlistPosition: null,
            entitlementId: entitlement.id,
            ...pricingSnapshot,
          } as never,
        })
        const remainingWaitlist = await (tx as unknown as typeof this.db).enrollment.findMany({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            classSessionId: enrollment.classSessionId,
            status: 'WAITLISTED',
            deletedAt: null,
          },
          orderBy: [{ waitlistPosition: 'asc' }, { enrolledAt: 'asc' }],
        })
        for (let index = 0; index < remainingWaitlist.length; index++) {
          const waiting = remainingWaitlist[index]
          if (waiting && waiting.waitlistPosition !== index + 1) {
            await (tx as unknown as typeof this.db).enrollment.update({
              where: { id: waiting.id, organizationId: ctx.organizationId },
              data: { waitlistPosition: index + 1 },
            })
          }
        }
        await (tx as unknown as typeof this.db).auditLogBusiness.create({
          data: {
            organizationId: ctx.organizationId,
            entity: 'Enrollment',
            entityId: enrollment.id,
            action: 'waitlist_promoted',
            actorId: ctx.userId,
            before: { status: 'WAITLISTED', waitlistPosition: enrollment.waitlistPosition },
            after: { status: 'ACTIVE', waitlistPosition: null, entitlementId: entitlement.id },
            metadata: { classScheduleId: schedule.id, classSessionId: enrollment.classSessionId },
          },
        })
        await (tx as unknown as typeof this.db).outboxEvent.create({
          data: {
            organizationId: ctx.organizationId,
            eventType: 'class.waitlist_promoted',
            aggregateType: 'ENROLLMENT',
            aggregateId: enrollment.id,
            idempotencyKey: `waitlist:staff:${ctx.organizationId}:${enrollment.id}`,
            payload: {
              enrollmentId: enrollment.id,
              classScheduleId: schedule.id,
              classSessionId: enrollment.classSessionId,
              customerProfileId: enrollment.customerProfileId,
              className: schedule.name,
              classTime: sessionStartTime.toISOString(),
              promotedAt: now.toISOString(),
            },
          },
        })
        return promoted
      },
      { isolationLevel: 'Serializable' },
    )
  }

  /**
   * getClassRoster — Lấy danh sách lớp & điểm danh theo chuẩn STUVIN UX
   */
  async getClassRoster(ctx: TenantContext, classSessionId: string): Promise<ClassRosterResult> {
    // 1. Fetch ClassSession
    const session = await this.db.classSession.findFirst({
      where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
    })
    if (!session) {
      throw new Error(`ClassSession not found: ${classSessionId}`)
    }

    // 2. Fetch ClassSchedule with Room and Location
    const schedule = await this.db.classSchedule.findFirst({
      where: { id: session.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
      include: { room: true },
    })
    if (!schedule) {
      throw new Error(`ClassSchedule not found: ${session.classScheduleId}`)
    }

    // 3. Fetch effective Instructor / Teacher
    const effectiveInstructorId =
      session.overrideInstructorProfileId ??
      schedule.instructorProfileId
    let instructor: { id: string; fullName: string; avatarUrl?: string | null } | null = null
    const instructorClient = (this.db as any).instructorProfile ?? (this.db as any).teacher
    if (effectiveInstructorId && instructorClient) {
      const inst = await instructorClient.findFirst({
        where: { id: effectiveInstructorId, organizationId: ctx.organizationId, deletedAt: null },
        select: {
          id: true,
          fullName: true,
          ...((this.db as any).instructorProfile
            ? { staffProfile: { select: { fullName: true, avatarUrl: true } } }
            : { avatarUrl: true }),
        },
      })
      if (inst) {
        instructor = {
          id: inst.id,
          fullName: inst.fullName || inst.staffProfile?.fullName || '',
          avatarUrl: inst.staffProfile?.avatarUrl ?? inst.avatarUrl ?? null,
        }
      }
    }

    // 4. Fetch effective Room & Location
    const effectiveRoomId = session.overrideRoomId ?? schedule.roomId
    let room: { id: string; name: string; locationId?: string | null } | null = null
    if (effectiveRoomId) {
      const r = await (this.db as unknown as { room: { findFirst: (args: unknown) => Promise<{ id: string; name: string; locationId?: string | null } | null> } }).room.findFirst({
        where: { id: effectiveRoomId, organizationId: ctx.organizationId, deletedAt: null },
        select: { id: true, name: true, locationId: true },
      })
      if (r) room = r
    }

    const effectiveLocationId = room?.locationId ?? schedule.locationId
    let location: { id: string; name: string } | null = null
    if (effectiveLocationId) {
      const l = await (this.db as unknown as { location: { findFirst: (args: unknown) => Promise<{ id: string; name: string } | null> } }).location.findFirst({
        where: { id: effectiveLocationId, organizationId: ctx.organizationId, deletedAt: null },
        select: { id: true, name: true },
      })
      if (l) location = l
    }

    // 5. Fetch all Enrollments associated with this session (session-level OR schedule-level)
    const enrollments = await (this.db as unknown as {
      enrollment: {
        findMany: (args: unknown) => Promise<Array<Enrollment & {
          entitlement?: {
            id: string
            remainingCredits: number | null
            status: string
            offering?: { name: string; type: string }
          } | null
          attendanceRecords?: Array<{
            id: string
            status: string
            checkInTime?: Date | null
            checkInMethod?: string | null
          }>
        }>>
      }
    }).enrollment.findMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [
          { classSessionId: session.id },
          { classScheduleId: session.classScheduleId, classSessionId: null },
        ],
        deletedAt: null,
      },
      include: {
        entitlement: {
          include: {
            offering: {
              select: { name: true, type: true },
            },
          },
        },
        attendanceRecords: {
          where: { classSessionId: session.id, deletedAt: null },
        },
      },
      orderBy: { enrolledAt: 'asc' },
    })

    // 6. Fetch CustomerProfile details
    const customerProfileIds = [...new Set(enrollments.map((e) => e.customerProfileId).filter(Boolean))] as string[]

    const customerProfiles = customerProfileIds.length > 0
      ? await (this.db as unknown as {
          customerProfile: {
            findMany: (args: unknown) => Promise<Array<{
              id: string
              fullName: string
              avatarUrl: string | null
              phone: string | null
              email: string | null
            }>>
          }
        }).customerProfile.findMany({
          where: { id: { in: customerProfileIds }, organizationId: ctx.organizationId, deletedAt: null },
          select: { id: true, fullName: true, avatarUrl: true, phone: true, email: true },
        })
      : []

    const customerMap = new Map(customerProfiles.map((c) => [c.id, c]))

    // 7. Transform to ClassRosterItem
    const allItems: ClassRosterItem[] = enrollments.map((e) => {
      const attRecord = e.attendanceRecords?.[0]
      let checkInStatus: 'CHECKED_IN' | 'NO_SHOW' | 'PENDING' = 'PENDING'
      if (e.status === 'ATTENDED' || attRecord?.status === 'PRESENT') {
        checkInStatus = 'CHECKED_IN'
      } else if (e.status === 'NO_SHOW' || attRecord?.status === 'ABSENT') {
        checkInStatus = 'NO_SHOW'
      }

      const participant = e.customerProfileId ? customerMap.get(e.customerProfileId) ?? null : null

      return {
        id: e.id,
        customerProfileId: e.customerProfileId,
        studentId: e.customerProfileId,
        student: participant,
        status: e.status,
        enrolledAt: e.enrolledAt,
        waitlistPosition: e.waitlistPosition ?? null,
        entitlement: e.entitlement
          ? {
              id: e.entitlement.id,
              offeringName: e.entitlement.offering?.name || 'Thẻ tập',
              offeringType: e.entitlement.offering?.type ?? null,
              remainingCredits: e.entitlement.remainingCredits,
              status: e.entitlement.status,
            }
          : null,
        checkInStatus,
        checkInTime: attRecord?.checkInTime ?? null,
        checkInMethod: attRecord?.checkInMethod ?? null,
        notes: e.notes ?? null,
        cancelledAt: e.cancelledAt ?? null,
        cancelReason: e.cancelReason ?? null,
      }
    })

    // 8. Group into Main, Waitlist, Cancelled
    const mainStatuses = ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW']
    const cancelledStatuses = ['CANCELLED', 'CANCELLED_EARLY', 'CANCELLED_LATE', 'CANCELLED_BY_STUDIO']

    const main = allItems
      .filter((i) => mainStatuses.includes(i.status))
      .sort((a, b) => a.enrolledAt.getTime() - b.enrolledAt.getTime())

    const waitlist = allItems
      .filter((i) => i.status === 'WAITLISTED')
      .sort((a, b) => {
        const posA = a.waitlistPosition ?? 9999
        const posB = b.waitlistPosition ?? 9999
        if (posA !== posB) return posA - posB
        return a.enrolledAt.getTime() - b.enrolledAt.getTime()
      })

    const cancelled = allItems
      .filter((i) => cancelledStatuses.includes(i.status))
      .sort((a, b) => {
        const timeA = a.cancelledAt?.getTime() ?? a.enrolledAt.getTime()
        const timeB = b.cancelledAt?.getTime() ?? b.enrolledAt.getTime()
        return timeB - timeA
      })

    // 9. Compute capacity numbers
    const maxCapacity = schedule.maxCapacity ?? null
    const bookedCount = main.filter((i) => ['BOOKED', 'ACTIVE'].includes(i.status)).length
    const attendedCount = main.filter((i) => i.status === 'ATTENDED' || i.checkInStatus === 'CHECKED_IN').length
    const noShowCount = main.filter((i) => i.status === 'NO_SHOW' || i.checkInStatus === 'NO_SHOW').length
    const waitlistCount = waitlist.length
    const cancelledCount = cancelled.length
    const activeParticipants = bookedCount + attendedCount
    const availableSlots = maxCapacity !== null ? Math.max(0, maxCapacity - activeParticipants) : null

    return {
      session: {
        id: session.id,
        classScheduleId: session.classScheduleId,
        className: schedule.name,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        overrideNote: session.overrideNote ?? null,
        teacher: instructor,
        instructor,
        room: room ? { id: room.id, name: room.name } : null,
        location,
        capacity: {
          maxCapacity,
          bookedCount,
          attendedCount,
          noShowCount,
          waitlistCount,
          cancelledCount,
          availableSlots,
        },
      },
      roster: {
        main,
        waitlist,
        cancelled,
      },
    }
  }
}
