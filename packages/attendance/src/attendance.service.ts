/**
 * attendance.service.ts — Business logic for the Attendance domain
 *
 * Cross-domain dependencies (Option C' pattern — ARCHITECTURE.md § 12):
 *   ClassService.isSessionValid()    → check session hành chính (SCHEDULED/ONGOING)
 *   ClassService.isStudentEnrolled() → check enrollment ACTIVE
 *
 * Permission check ở TẦM GỌI (đây), không ở class/ service.
 * Xem ARCHITECTURE.md § 12: "permission luôn check ở tầng gọi vào (caller)".
 *
 * recordAttendance() — luồng chính Phase 2:
 *   [1] isSessionValid()      → check ADMINISTRATIVE lock (class domain)
 *   [2] isStudentEnrolled()   → check enrollment status (class domain)
 *   [3] findExistingRecord()  → tìm record hiện tại
 *   [4] canModifyRecord()     → check FINANCIAL lock (attendance domain)
 *   [5] create hoặc update   → không dùng Prisma upsert() thô
 *   [6] publish event         → CHỈ KHI oldStatus !== newStatus (idempotency)
 */

import type { ClassService } from '@stuvin/class'
import { AttendanceRepository } from './attendance.repository.ts'
import type { AttendancePolicies } from './attendance.policies.ts'
import type { AttendanceEventPublisher } from './attendance.events.ts'
import { prisma, Prisma } from '@stuvin/db'
import type {
  TenantContext,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceWriteResult,
  RecordAttendanceInput,
  BulkPrepareInput,
  LockSessionAttendanceInput,
  MarkAttendanceOptions,
  MarkAttendanceResult,
  QuickWalkInBookingOptions,
  QuickWalkInBookingResult,
  TransitionAttendanceInput,
  TransitionAttendanceResult,
} from './attendance.types.ts'
import { projectAttendanceToEnrollmentStatus } from './attendance.types.ts'
import { validateCheckInWindow } from './attendance.window.ts'
import {
  recordAttendanceSchema,
  bulkPrepareSchema,
  lockSessionAttendanceSchema,
} from './attendance.validator.ts'
import {
  signSessionQrToken,
  verifySessionQrToken,
  QrTokenExpiredError,
} from '@stuvin/crypto'
import type { SessionQrPayload } from '@stuvin/crypto'

export class AttendanceService {
  constructor(
    private readonly repo: AttendanceRepository,
    private readonly policies: AttendancePolicies,
    private readonly events: AttendanceEventPublisher,
    /**
     * classService — cross-domain dependency.
     * Inject qua constructor để testable (mockable trong unit tests).
     * Chỉ gọi public contracts: isSessionValid(), isStudentEnrolled().
     */
    private readonly classService: ClassService,
  ) {}

  private async runInTx<T>(fn: (repo: AttendanceRepository, tx?: any) => Promise<T>, organizationId?: string): Promise<T> {
    if (typeof this.repo.withTransaction === 'function') {
      return (this.repo as any).withTransaction(fn, organizationId)
    }
    return fn(this.repo, (this.repo as any).db ?? prisma)
  }

  // ----------------------------------------------------------------
  // Canonical Attendance Transition & Projection Authority (D07-S02)
  // ----------------------------------------------------------------

  /**
   * transitionAttendance — Canonical attendance transition authority (D07-S02).
   *
   * Single entrypoint for writing AttendanceRecord and projecting Enrollment status.
   * Enforces:
   *   1. Organization & Tenant Isolation
   *   2. Advisory Locks (session + participant)
   *   3. Customer lifecycle validation (cannot attend if customer deleted/inactive)
   *   4. Administrative session validity
   *   5. Financial lock check (cannot mutate payroll-locked records)
   *   6. Upsert/Update/Restore AttendanceRecord
   *   7. Atomic projection to Enrollment status (projectAttendanceToEnrollmentStatus)
   *   8. Domain event emission
   */
  async transitionAttendance(
    ctx: TenantContext,
    input: TransitionAttendanceInput,
    externalTxOrRepo?: any,
    options?: { skipPermissionCheck?: boolean },
  ): Promise<TransitionAttendanceResult> {
    if (!options?.skipPermissionCheck) {
      this.policies.requireWrite(ctx)
    }

    const participantId = input.customerProfileId

    const executeInContext = async (txRepo: AttendanceRepository, tx?: any) => {
      const activeTx = (externalTxOrRepo && !externalTxOrRepo.findExistingRecord)
        ? externalTxOrRepo
        : (tx ?? (txRepo as any).db ?? prisma)

      // 1. Deterministic advisory locks (session first, then participant)
      if (typeof txRepo.acquireAdvisoryLock === 'function') {
        await txRepo.acquireAdvisoryLock(`session_lock:${ctx.organizationId}:${input.classSessionId}`)
        await txRepo.acquireAdvisoryLock(`att_lock:${ctx.organizationId}:${input.classSessionId}:${participantId}`)
      } else if (activeTx?.$executeRaw) {
        await activeTx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`session_lock:${ctx.organizationId}:${input.classSessionId}`}))`
        )
        await activeTx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`att_lock:${ctx.organizationId}:${input.classSessionId}:${participantId}`}))`
        )
      }

      // 2. Customer lifecycle: require a current active, non-deleted and non-archived profile.
      if (activeTx?.customerProfile?.findFirst) {
        const customer = await activeTx.customerProfile.findFirst({
          where: {
            id: participantId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
          select: { id: true, status: true, deletedAt: true, archivedAt: true },
        })
        if (!customer || customer.status !== 'ACTIVE' || customer.deletedAt != null || customer.archivedAt != null) {
          throw new Error(
            `CUSTOMER_INACTIVE_OR_DELETED: Customer ${participantId} is not active (${customer?.status ?? 'UNAVAILABLE'}) or deleted/archived in organization ${ctx.organizationId}`,
          )
        }
      }

      // 3. Administrative session validation
      const sessionValidity = await this.classService.isSessionValid(ctx, input.classSessionId)
      if (!sessionValidity.valid) {
        if (sessionValidity.reason === 'NOT_FOUND') {
          throw new Error(`SESSION_NOT_FOUND: Class session ${input.classSessionId} not found`)
        }
        if (sessionValidity.reason === 'CANCELLED') {
          throw new Error(`SESSION_CANCELLED: Cannot record attendance for cancelled session ${input.classSessionId}`)
        }
        if (sessionValidity.reason === 'COMPLETED') {
          throw new Error(`SESSION_COMPLETED: Cannot record attendance for completed session ${input.classSessionId}`)
        }
      }

      // 4. Find existing attendance record (active or soft-deleted)
      const existing = typeof txRepo.findIncludingDeletedForRestore === 'function'
        ? await txRepo.findIncludingDeletedForRestore(ctx, input.classSessionId, participantId)
        : await txRepo.findExistingRecord(ctx, input.classSessionId, participantId)

      // 5. Financial lock check
      if (existing) {
        const lockability = this.policies.canModifyRecord(existing as AttendanceRecord)
        if (!lockability.modifiable) {
          throw new Error(
            `RECORD_LOCKED: Attendance record for session '${input.classSessionId}' and customer '${participantId}' is financially locked by payroll`,
          )
        }
      }

      const oldStatus = existing && !existing.deletedAt ? existing.status : null
      const statusChanged = oldStatus !== input.status

      const checkInTime = input.status === 'PRESENT' || input.status === 'LATE'
        ? (input.checkInTime ? new Date(input.checkInTime) : (existing?.checkInTime ?? new Date()))
        : (existing?.checkInTime ?? null)

      // 6. Upsert / Update / Restore AttendanceRecord
      let record: AttendanceRecord
      if (existing) {
        if (existing.deletedAt) {
          record = await txRepo.restoreRecord(ctx, existing.id, {
            status: input.status,
            checkInTime,
            checkInMethod: input.checkInMethod ?? existing.checkInMethod ?? 'MANUAL',
            lastModifiedBy: input.markedBy ?? ctx.userId,
            ...(input.note !== undefined ? { note: input.note } : {}),
            ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
            ...(input.enrollmentId ? { enrollmentId: input.enrollmentId } : {}),
          })
        } else {
          record = await txRepo.updateRecord(ctx, existing.id, {
            status: input.status,
            checkInTime,
            checkInMethod: input.checkInMethod ?? existing.checkInMethod ?? 'MANUAL',
            lastModifiedBy: input.markedBy ?? ctx.userId,
            ...(input.note !== undefined ? { note: input.note } : {}),
            ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
            ...(input.enrollmentId ? { enrollmentId: input.enrollmentId } : {}),
          })
        }
      } else {
        try {
          record = await txRepo.createRecord(ctx, {
            classSessionId: input.classSessionId,
            customerProfileId: participantId,
            studentId: participantId,
            enrollmentId: input.enrollmentId ?? undefined,
            status: input.status,
            checkInTime,
            checkInMethod: input.checkInMethod ?? 'MANUAL',
            recordedBy: input.markedBy ?? ctx.userId,
            ...(input.note !== undefined ? { note: input.note } : {}),
            ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
          })
        } catch (err: unknown) {
          // Concurrency race fallback (P2002)
          const concurrentWinner = await txRepo.findExistingRecord(ctx, input.classSessionId, participantId)
          if (concurrentWinner) {
            record = await txRepo.updateRecord(ctx, concurrentWinner.id, {
              status: input.status,
              checkInTime,
              checkInMethod: input.checkInMethod ?? concurrentWinner.checkInMethod ?? 'MANUAL',
              lastModifiedBy: input.markedBy ?? ctx.userId,
              ...(input.note !== undefined ? { note: input.note } : {}),
              ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
              ...(input.enrollmentId ? { enrollmentId: input.enrollmentId } : {}),
            })
          } else {
            throw err
          }
        }
      }

      // 7. Atomic Projection to Enrollment
      let updatedEnrollment: unknown = null
      if (activeTx?.enrollment?.findFirst && activeTx?.enrollment?.update) {
        let targetEnrollmentId = input.enrollmentId ?? record.enrollmentId
        let targetEnrollment: any = null
        if (!targetEnrollmentId) {
          targetEnrollment = await activeTx.enrollment.findFirst({
            where: {
              organizationId: ctx.organizationId,
              customerProfileId: participantId,
              OR: [
                { classSessionId: input.classSessionId },
                {
                  classScheduleId: input.classScheduleId ?? undefined,
                  classSessionId: null,
                },
              ],
              deletedAt: null,
            },
            orderBy: { createdAt: 'desc' },
          })
          if (targetEnrollment) {
            targetEnrollmentId = targetEnrollment.id
          }
        } else if (activeTx.enrollment.findUnique) {
          targetEnrollment = await activeTx.enrollment.findUnique({
            where: { id: targetEnrollmentId },
          })
        }

        if (targetEnrollmentId) {
          // A schedule-level enrollment spans every occurrence of a recurring class.
          // Its attendance belongs to AttendanceRecord, not to one ClassSession.
          const recurringSchedule = targetEnrollment?.classSessionId === null && input.classScheduleId
            ? await activeTx.classSchedule.findFirst({
                where: { id: input.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
                select: { recurringRule: true },
              })
            : null
          const isRecurringCourseEnrollment = Boolean(recurringSchedule?.recurringRule)

          // If the enrollment is currently legacy BOOKED and transitioning to attendance (PRESENT/LATE/ABSENT/EXCUSED),
          // capture structured provenance in immutable AuditLogBusiness authority (NOT in free-text note)
          if (!isRecurringCourseEnrollment && targetEnrollment?.status === 'BOOKED' && input.status !== 'PENDING') {
            if (activeTx?.auditLogBusiness?.create) {
              const existingAudit = await activeTx.auditLogBusiness.findFirst?.({
                where: {
                  organizationId: ctx.organizationId,
                  entity: 'Enrollment',
                  entityId: targetEnrollmentId,
                  action: 'ATTENDANCE_LEGACY_PROVENANCE',
                },
              })
              if (!existingAudit) {
                await activeTx.auditLogBusiness.create({
                  data: {
                    organizationId: ctx.organizationId,
                    entity: 'Enrollment',
                    entityId: targetEnrollmentId,
                    action: 'ATTENDANCE_LEGACY_PROVENANCE',
                    actorId: input.markedBy ?? ctx.userId,
                    before: { status: 'BOOKED' },
                    after: { status: input.status },
                    metadata: {
                      legacyBookingState: 'BOOKED',
                      classSessionId: input.classSessionId,
                      attendanceRecordId: record.id,
                    },
                  },
                })
              }
            }
          }

          let isLegacyProvenance = false
          if (input.status === 'PENDING') {
            if (targetEnrollment?.status === 'BOOKED') {
              isLegacyProvenance = true
            } else if (activeTx?.auditLogBusiness?.findFirst) {
              const auditLog = await activeTx.auditLogBusiness.findFirst({
                where: {
                  organizationId: ctx.organizationId,
                  entity: 'Enrollment',
                  entityId: targetEnrollmentId,
                  action: 'ATTENDANCE_LEGACY_PROVENANCE',
                },
              })
              isLegacyProvenance = Boolean(auditLog)
            }
          }

          const projectedStatus = isRecurringCourseEnrollment
            ? targetEnrollment.status
            : projectAttendanceToEnrollmentStatus(
                input.status,
                targetEnrollment?.status,
                isLegacyProvenance,
              )

          updatedEnrollment = await activeTx.enrollment.update({
            where: { id: targetEnrollmentId },
            data: {
              status: projectedStatus,
              classSessionId: isRecurringCourseEnrollment ? null : input.classSessionId,
            },
          })

          if (!record.enrollmentId) {
            record = await txRepo.updateRecord(ctx, record.id, {
              enrollmentId: targetEnrollmentId,
            })
          }
        }
      }

      // 8. Publish domain event if status changed
      if (statusChanged) {
        await this.events.publishAttendanceRecorded({
          attendanceRecordId: record.id,
          classSessionId: input.classSessionId,
          classScheduleId: input.classScheduleId ?? (existing as any)?.classScheduleId,
          customerProfileId: participantId,
          studentId: participantId,
          organizationId: ctx.organizationId,
          oldStatus,
          newStatus: input.status,
          recordedBy: input.markedBy ?? ctx.userId,
        })
      }

      return {
        success: true,
        attendanceRecord: record,
        enrollment: updatedEnrollment,
        statusChanged,
      }
    }

    if (externalTxOrRepo) {
      if (typeof externalTxOrRepo.findExistingRecord === 'function') {
        return executeInContext(externalTxOrRepo, (externalTxOrRepo as any).db ?? prisma)
      }
      const txRepo = new AttendanceRepository(externalTxOrRepo)
      return executeInContext(txRepo, externalTxOrRepo)
    }

    return this.runInTx(executeInContext, ctx.organizationId)
  }

  // ----------------------------------------------------------------
  // recordAttendance — Main operation
  // ----------------------------------------------------------------

  /**
   * recordAttendance — ghi điểm danh cho 1 học viên trong 1 buổi học.
   *
   * Trả về AttendanceWriteResult (discriminated union) thay vì throw —
   * để caller (API route) có thể xử lý từng failure case và trả về
   * HTTP status code + message phù hợp mà không cần try/catch nhiều tầng.
   *
   * Permission: attendance.write — check ở tầng này (caller), không ở class/ service.
   *
   * Failure reasons và nghĩa tương ứng:
   *   SESSION_NOT_FOUND   → "Buổi học không tồn tại"
   *   SESSION_CANCELLED   → "Buổi học đã bị hủy" (administrative, từ class/)
   *   SESSION_COMPLETED   → "Buổi học đã kết thúc" (administrative, từ class/)
   *   NOT_ENROLLED        → "Học viên không có trong danh sách lớp"
   *   WAITLISTED          → "Học viên đang trong danh sách chờ"
   *   ENROLLMENT_CANCELLED → "Enrollment của học viên đã bị hủy"
   *   ENROLLMENT_COMPLETED → "Enrollment đã hoàn thành"
   *   RECORD_LOCKED       → "Bản ghi đã khóa (payroll đã tính lương)"
   */
  async recordAttendance(
    ctx: TenantContext,
    input: RecordAttendanceInput,
  ): Promise<AttendanceWriteResult> {
    // Permission gate — attendance/ tự check, không nhờ class/
    this.policies.requireWrite(ctx)

    // Validate input
    const data = recordAttendanceSchema.parse(input)
    const participantId = (data.customerProfileId || data.studentId)!

    return this.runInTx(async (txRepo: AttendanceRepository) => {
      // Deterministic lock order:
      // 1. Session-level lock
      if (typeof txRepo.acquireAdvisoryLock === 'function') {
        await txRepo.acquireAdvisoryLock(`session_lock:${ctx.organizationId}:${data.classSessionId}`)
        // 2. Student attendance lock
        await txRepo.acquireAdvisoryLock(`att_lock:${ctx.organizationId}:${data.classSessionId}:${participantId}`)
      }

      // ---- [1] Check ADMINISTRATIVE lock: session còn hợp lệ không? ----
      const sessionValidity = await this.classService.isSessionValid(
        ctx,
        data.classSessionId,
      )
      if (!sessionValidity.valid) {
        if (sessionValidity.reason === 'NOT_FOUND') {
          return { success: false, reason: 'SESSION_NOT_FOUND' }
        }
        if (sessionValidity.reason === 'CANCELLED') {
          return { success: false, reason: 'SESSION_CANCELLED' }
        }
        if (sessionValidity.reason === 'COMPLETED') {
          return { success: false, reason: 'SESSION_COMPLETED' }
        }
      }

      // ---- [2] Check enrollment: học viên có trong lớp này không? ----
      const enrollmentStatus = await this.classService.isStudentEnrolled(
        ctx,
        participantId,
        data.classScheduleId,
      )
      if (!enrollmentStatus.enrolled) {
        if (enrollmentStatus.reason === 'NOT_FOUND') {
          return { success: false, reason: 'NOT_ENROLLED' }
        }
        if (enrollmentStatus.reason === 'WAITLISTED') {
          return { success: false, reason: 'WAITLISTED' }
        }
        if (enrollmentStatus.reason === 'CANCELLED') {
          return { success: false, reason: 'ENROLLMENT_CANCELLED' }
        }
        if (enrollmentStatus.reason === 'COMPLETED') {
          return { success: false, reason: 'ENROLLMENT_COMPLETED' }
        }
      }

      // ---- [3] Dedicated restore lookup: inspects active + soft-deleted records ----
      const existing = typeof txRepo.findIncludingDeletedForRestore === 'function'
        ? await txRepo.findIncludingDeletedForRestore(ctx, data.classSessionId, participantId)
        : await txRepo.findExistingRecord(ctx, data.classSessionId, participantId)

      // ---- [4] Check FINANCIAL lock: payroll đã tính chưa? ----
      if (existing) {
        const lockability = this.policies.canModifyRecord(existing as AttendanceRecord)
        if (!lockability.modifiable) {
          return { success: false, reason: 'RECORD_LOCKED' }
        }
      }

      // Delegate write and enrollment projection to canonical transitionAttendance
      const transitionResult = await this.transitionAttendance(
        ctx,
        {
          classSessionId: data.classSessionId,
          customerProfileId: participantId,
          status: data.status,
          classScheduleId: data.classScheduleId,
          note: data.note,
          markedBy: ctx.userId,
        },
        txRepo,
        { skipPermissionCheck: true },
      )

      return {
        success: true,
        record: transitionResult.attendanceRecord,
        statusChanged: transitionResult.statusChanged,
      }
    }, ctx.organizationId)
  }

  // ----------------------------------------------------------------
  // Query operations
  // ----------------------------------------------------------------

  async getRecord(ctx: TenantContext, id: string): Promise<AttendanceRecord> {
    this.policies.requireRead(ctx)
    return this.runInTx(async (txRepo: AttendanceRepository) => {
      const record = await txRepo.findById(ctx, id)
      if (!record) throw new Error(`AttendanceRecord not found: ${id}`)
      return record
    }, ctx.organizationId)
  }

  async getSessionAttendance(
    ctx: TenantContext,
    classSessionId: string,
  ): Promise<AttendanceRecord[]> {
    this.policies.requireRead(ctx)
    return this.runInTx(async (txRepo: AttendanceRepository) => {
      return txRepo.findSessionAttendance(ctx, classSessionId)
    }, ctx.organizationId)
  }

  async getStudentAttendance(
    ctx: TenantContext,
    studentId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<AttendanceRecord[]> {
    this.policies.requireRead(ctx)
    return this.runInTx(async (txRepo: AttendanceRepository) => {
      return txRepo.findStudentAttendance(ctx, studentId, options)
    }, ctx.organizationId)
  }

  /**
   * deleteRecord — xóa mềm 1 bản ghi điểm danh.
   *
   * Bắt buộc check lock TRƯỚC KHI xóa — đúng quy trình như recordAttendance().
   * Lý do: record đã lock (payroll đã tính) thì không được xóa,
   * cũng giống không được update — xóa còn nguy hiểm hơn vì không thể undo.
   *
   * Nếu record đã lock → throw error rõ ràng với lý do tài chính.
   */
  async deleteRecord(ctx: TenantContext, id: string): Promise<void> {
    this.policies.requireWrite(ctx)

    return this.runInTx(async (txRepo: AttendanceRepository, tx?: any) => {
      // Fetch đầy đủ record để check lock (cần lockedAt, lockedBy)
      const record = await txRepo.findById(ctx, id)
      if (!record) throw new Error(`AttendanceRecord not found: ${id}`)

      // Check financial lock TRƯỚC KHI xóa — không thể bypass bằng delete
      const lockability = this.policies.canModifyRecord(record)
      if (!lockability.modifiable) {
        throw new Error(
          `Cannot delete: AttendanceRecord '${id}' is financially locked ` +
          `(lockedAt: ${lockability.lockedAt.toISOString()}, lockedBy: ${lockability.lockedBy}). ` +
          `Requires payroll amendment workflow (Phase 4).`,
        )
      }

      await txRepo.softDelete(ctx, id)

      // Project enrollment back to valid pre-attendance booking state (ACTIVE for modern, BOOKED for legacy)
      const activeTx = tx ?? (txRepo as any).db
      if (activeTx?.enrollment) {
        let enrollmentId = record.enrollmentId
        let targetEnrollment: any = null
        if (enrollmentId && activeTx.enrollment.findUnique) {
          targetEnrollment = await activeTx.enrollment.findUnique({
            where: { id: enrollmentId },
          })
        } else if (record.classSessionId && record.customerProfileId && activeTx.enrollment.findFirst) {
          targetEnrollment = await activeTx.enrollment.findFirst({
            where: {
              organizationId: ctx.organizationId,
              classSessionId: record.classSessionId,
              customerProfileId: record.customerProfileId,
              status: { in: ['ATTENDED', 'NO_SHOW'] },
              deletedAt: null,
            },
          })
          enrollmentId = targetEnrollment?.id
        }

        let isLegacyBooked = targetEnrollment?.status === 'BOOKED'
        if (!isLegacyBooked && enrollmentId && activeTx?.auditLogBusiness?.findFirst) {
          const auditLog = await activeTx.auditLogBusiness.findFirst({
            where: {
              organizationId: ctx.organizationId,
              entity: 'Enrollment',
              entityId: enrollmentId,
              action: 'ATTENDANCE_LEGACY_PROVENANCE',
            },
          })
          isLegacyBooked = Boolean(auditLog)
        }
        const restoredStatus = isLegacyBooked ? 'BOOKED' : 'ACTIVE'

        if (enrollmentId && activeTx.enrollment.update) {
          await activeTx.enrollment.update({
            where: { id: enrollmentId },
            data: { status: restoredStatus },
          })
        } else if (activeTx.enrollment.updateMany) {
          if (record.enrollmentId) {
            await activeTx.enrollment.updateMany({
              where: { id: record.enrollmentId, organizationId: ctx.organizationId },
              data: { status: restoredStatus },
            })
          } else if (record.classSessionId && record.customerProfileId) {
            await activeTx.enrollment.updateMany({
              where: {
                organizationId: ctx.organizationId,
                classSessionId: record.classSessionId,
                customerProfileId: record.customerProfileId,
                status: { in: ['ATTENDED', 'NO_SHOW'] },
              },
              data: { status: restoredStatus },
            })
          }
        }
      }
    }, ctx.organizationId)
  }

  // ----------------------------------------------------------------
  // Bulk prepare (optional — Phase 2 tùy chọn)
  // Tạo PENDING records cho toàn bộ học viên trước buổi học.
  // Lễ tân chỉ cần "update" thay vì "create" từng bản ghi.
  // ----------------------------------------------------------------

  /**
   * bulkPrepareSession — tạo PENDING records cho danh sách học viên.
   *
   * Chỉ tạo cho những học viên chưa có record (idempotent).
   * Không validate từng enrollment — caller đã cung cấp studentIds đã được
   * lọc ACTIVE enrollment từ class/ (responsibility of the API layer).
   *
   * Trả về { created, skipped } để caller biết kết quả.
   */
  async bulkPrepareSession(
    ctx: TenantContext,
    input: BulkPrepareInput,
  ): Promise<{ created: number; skipped: number }> {
    this.policies.requireWrite(ctx)
    const data = bulkPrepareSchema.parse(input)

    // Check session valid trước khi bulk create
    const sessionValidity = await this.classService.isSessionValid(ctx, data.classSessionId)
    if (!sessionValidity.valid) {
      throw new Error(`Cannot prepare attendance: session is ${sessionValidity.reason}`)
    }

    let created = 0
    let skipped = 0

    const participantIds = data.customerProfileIds && data.customerProfileIds.length > 0
      ? data.customerProfileIds
      : (data.studentIds ?? [])

    for (const participantId of participantIds) {
      const existing = await this.repo.findExistingRecord(
        ctx,
        data.classSessionId,
        participantId,
      )
      if (existing) {
        skipped++
        continue
      }
      await this.repo.createRecord(ctx, {
        classSessionId: data.classSessionId,
        customerProfileId: data.customerProfileIds ? participantId : undefined,
        studentId: data.studentIds ? participantId : undefined,
        status: 'PENDING',
        recordedBy: ctx.userId,
      })
      created++
    }

    return { created, skipped }
  }

  // ----------------------------------------------------------------
  // Lock operations — Phase 3 (payroll workflow)
  // ----------------------------------------------------------------

  /**
   * lockSessionAttendance — lock tất cả bản ghi của 1 buổi học.
   *
   * Được gọi bởi payroll/ sau khi đã tính lương cho session.
   * Sau khi lock, recordAttendance() sẽ return { success: false, reason: 'RECORD_LOCKED' }.
   * Sửa sau lock cần "payroll amendment" workflow (Phase 4).
   *
   * Idempotent: chỉ lock những record chưa bị lock (lockedAt = null).
   * Nếu gọi 2 lần → lần 2 lock 0 records, vẫn publish event với recordCount=0.
   */
  async lockSessionAttendance(
    ctx: TenantContext,
    input: LockSessionAttendanceInput,
  ): Promise<{ lockedCount: number }> {
    this.policies.requireLock(ctx)
    const data = lockSessionAttendanceSchema.parse(input)

    return this.runInTx(async (txRepo: AttendanceRepository) => {
      // Deterministic session-level lock
      if (typeof txRepo.acquireAdvisoryLock === 'function') {
        await txRepo.acquireAdvisoryLock(`session_lock:${ctx.organizationId}:${data.classSessionId}`)
      }

      const lockedAt = new Date()
      const lockedCount = await txRepo.lockSessionRecords(
        ctx,
        data.classSessionId,
        lockedAt,
        data.lockedBy,
      )

      await this.events.publishAttendanceLocked({
        classSessionId: data.classSessionId,
        organizationId: ctx.organizationId,
        lockedBy: data.lockedBy,
        lockedAt,
        recordCount: lockedCount,
      })

      return { lockedCount }
    }, ctx.organizationId)
  }

  // ----------------------------------------------------------------
  // QR Self Check-In Operations — Phase 4.4
  // ----------------------------------------------------------------

  private getQrSecretKey(options?: { secretKey?: string }): string {
    if (options?.secretKey) return options.secretKey
    const envSecret = process.env.QR_SIGNING_SECRET || process.env.ATTENDANCE_QR_SECRET
    if (envSecret) return envSecret
    if (process.env.NODE_ENV === 'production') {
      throw new Error('[Security] QR_SIGNING_SECRET is required in production')
    }
    return 'stuvin_qr_default_dev_secret_key_32bytes'
  }

  async generateSessionQr(
    ctx: TenantContext,
    classSessionId: string,
    options?: { ttlSeconds?: number; secretKey?: string; keyVersion?: string },
  ) {
    // 1. Feature flag check
    const isFeatureEnabled = await this.repo.isFeatureFlagEnabled(
      ctx.organizationId,
      'feature_mobile_qr_attendance_enabled',
    )
    if (!isFeatureEnabled) {
      throw new Error('QR Attendance feature is disabled for this organization')
    }

    // 2. Permission check: attendance.write OR instructor assigned to session
    const hasWritePermission = ctx.permissions?.includes('attendance.write') || ctx.role === 'ADMIN' || ctx.role === 'OWNER'
    const session = await this.repo.findSessionWithSchedule(ctx, classSessionId)
    if (!session) {
      throw new Error('Class session not found')
    }

    if (!hasWritePermission) {
      // Check bounded instructor permission
      const sessionDetails = session as unknown as { teacherId?: string | null; teacher?: { userId?: string } | null }
      const isTeacherOfSession = sessionDetails.teacherId && sessionDetails.teacher?.userId === ctx.userId
      if (!isTeacherOfSession) {
        this.policies.requireWrite(ctx)
      }
    }

    const secretKey = this.getQrSecretKey(options)
    const keyVersion = options?.keyVersion ?? 'v1'
    const ttlSeconds = options?.ttlSeconds ?? 60

    const sessionWithVer = session as unknown as { version?: number }
    const { token, expiresAt, nonce, payload } = signSessionQrToken(
      {
        organizationId: ctx.organizationId,
        classSessionId,
        locationId: session.classSchedule?.locationId ?? 'default_location',
        sessionVersion: sessionWithVer.version ?? 1,
      },
      secretKey,
      { keyVersion, ttlSeconds },
    )

    return { token, expiresAt, nonce, payload }
  }

  // Idempotency memory map for payload conflict checking in unit/race tests
  private static idempotencyRegistry = new Map<string, { studentId: string; classSessionId: string }>()

  async selfCheckIn(
    ctx: TenantContext,
    input: { qrToken: string; idempotencyKey?: string | undefined; studentId?: string | undefined; customerProfileId?: string | undefined },
    options?: {
      keyResolver?: (ver: string) => string | null
      customerStudentResolver?: (ctx: TenantContext, userId: string) => Promise<string[]>
      now?: Date
    },
  ): Promise<AttendanceWriteResult> {
    const keyResolver =
      options?.keyResolver ??
      ((_ver: string) => this.getQrSecretKey())

    // 1. Verify QR token signature, expiration and format
    let qrPayload: SessionQrPayload
    try {
      qrPayload = verifySessionQrToken(input.qrToken, keyResolver)
    } catch (err: unknown) {
      if (
        err instanceof QrTokenExpiredError ||
        (err as any)?.code === 'QR_TOKEN_EXPIRED' ||
        (err as any)?.name === 'QrTokenExpiredError' ||
        ((err as Error)?.message && (err as Error).message.toLowerCase().includes('expired'))
      ) {
        return { success: false, reason: 'QR_TOKEN_EXPIRED' }
      }
      return { success: false, reason: 'QR_TOKEN_INVALID' }
    }

    // 2. Tenant isolation: QR organization must match caller tenant
    if (qrPayload.organizationId !== ctx.organizationId) {
      return { success: false, reason: 'CROSS_TENANT_REJECTED' }
    }

    // 3. Execute inside transactional boundary with deterministic advisory locking
    return this.runInTx(async (txRepo: AttendanceRepository) => {
      // 1. Acquire deterministic session-level lock first
      if (typeof txRepo.acquireAdvisoryLock === 'function') {
        await txRepo.acquireAdvisoryLock(`session_lock:${ctx.organizationId}:${qrPayload.classSessionId}`)
      }

      // Feature flag check inside tenant
      const isFeatureEnabled = await txRepo.isFeatureFlagEnabled(
        ctx.organizationId,
        'feature_mobile_qr_attendance_enabled',
      )
      if (!isFeatureEnabled) {
        return { success: false, reason: 'FEATURE_FLAG_DISABLED' }
      }

      // Administrative session validation
      const session = await txRepo.findSessionWithSchedule(ctx, qrPayload.classSessionId)
      if (!session) {
        return { success: false, reason: 'SESSION_NOT_FOUND' }
      }
      if (session.status === 'CANCELLED') {
        return { success: false, reason: 'SESSION_CANCELLED' }
      }
      if (session.status === 'COMPLETED') {
        return { success: false, reason: 'SESSION_COMPLETED' }
      }

      // Session version validation (must match token session version)
      const sessionWithVer = session as unknown as { version?: number }
      const currentSessionVersion = sessionWithVer.version ?? 1
      if (qrPayload.sessionVersion !== currentSessionVersion) {
        return { success: false, reason: 'SESSION_VERSION_MISMATCH' }
      }

      // Resolve active customer/student relationships
      let studentIds: string[]
      if (options?.customerStudentResolver) {
        studentIds = await options.customerStudentResolver(ctx, ctx.userId)
      } else {
        studentIds = await txRepo.findCustomerStudentIds(ctx, ctx.userId)
      }

      if (!studentIds || studentIds.length === 0) {
        return { success: false, reason: 'NO_AUTHORIZED_STUDENT' }
      }

      const requestedId = input.customerProfileId || input.studentId
      // If client supplied studentId/customerProfileId, verify authorization
      if (requestedId && !studentIds.includes(requestedId)) {
        return { success: false, reason: 'STUDENT_NOT_AUTHORIZED' }
      }

      // Verify active enrollment in this class schedule for any linked student
      let eligibleStudentId: string | null = null
      const candidateStudentIds = requestedId ? [requestedId] : studentIds

      for (const sId of candidateStudentIds) {
        const enrollment = await this.classService.isStudentEnrolled(
          ctx,
          sId,
          session.classScheduleId,
        )
        if (enrollment.enrolled) {
          eligibleStudentId = sId
          break
        }
      }

      if (!eligibleStudentId) {
        return { success: false, reason: 'NOT_ENROLLED' }
      }

      // Idempotency Key validation & conflict check
      if (input.idempotencyKey) {
        const fullIdemKey = `${ctx.organizationId}:${input.idempotencyKey}`
        const existingIdem = AttendanceService.idempotencyRegistry.get(fullIdemKey)
        if (existingIdem) {
          if (
            existingIdem.studentId !== eligibleStudentId ||
            existingIdem.classSessionId !== qrPayload.classSessionId
          ) {
            return { success: false, reason: 'IDEMPOTENCY_CONFLICT' }
          }
        } else {
          AttendanceService.idempotencyRegistry.set(fullIdemKey, {
            studentId: eligibleStudentId,
            classSessionId: qrPayload.classSessionId,
          })
        }
      }

      // Acquire deterministic PostgreSQL advisory lock for organization + session + student
      const lockKey = `att_lock:${ctx.organizationId}:${qrPayload.classSessionId}:${eligibleStudentId}`
      if (typeof txRepo.acquireAdvisoryLock === 'function') {
        await txRepo.acquireAdvisoryLock(lockKey)
      }

      // Server time window validation using canonical authority
      const now = options?.now ?? new Date()
      const windowCheck = validateCheckInWindow(session.startsAt, session.endsAt, now)
      if (!windowCheck.allowed) {
        return { success: false, reason: windowCheck.reason! }
      }
      const determinedStatus: AttendanceStatus = windowCheck.status!

      // Check financial / payroll lock state & canonical attendance
      const existing = await txRepo.findExistingRecord(
        ctx,
        qrPayload.classSessionId,
        eligibleStudentId,
      )

      if (existing) {
        const lockCheck = this.policies.canModifyRecord(existing)
        if (!lockCheck.modifiable) {
          return { success: false, reason: 'RECORD_LOCKED' }
        }

        if (existing.status === 'PRESENT' || existing.status === 'LATE') {
          const fullRecord = await txRepo.findById(ctx, existing.id)
          if (fullRecord) {
            return { success: true, record: fullRecord, statusChanged: false }
          }
        }
      }

      const transitionResult = await this.transitionAttendance(
        ctx,
        {
          classSessionId: qrPayload.classSessionId,
          customerProfileId: eligibleStudentId,
          classScheduleId: session.classScheduleId,
          status: determinedStatus,
          checkInMethod: 'QR',
          checkInTime: now,
          markedBy: ctx.userId,
        },
        txRepo,
        { skipPermissionCheck: true },
      )

      return {
        success: true,
        record: transitionResult.attendanceRecord,
        statusChanged: transitionResult.statusChanged,
      }
    }, ctx.organizationId)
  }

  /**
   * markAttendance — Điểm danh học viên từ danh sách lớp (Class Roster Check-in / No-Show)
   * Theo chuẩn STUVIN UX
   */
  async markAttendance(
    ctx: TenantContext,
    enrollmentId: string,
    status: 'ATTENDED' | 'NO_SHOW',
    markedBy: string,
    options: MarkAttendanceOptions = {},
  ): Promise<MarkAttendanceResult> {
    // 1. Kiểm tra quyền hạn
    this.policies.requireWrite(ctx)

    // 2. Validate input status
    if (status !== 'ATTENDED' && status !== 'NO_SHOW') {
      throw new Error(`INVALID_STATUS: Attendance status must be either 'ATTENDED' or 'NO_SHOW', got '${status}'`)
    }

    // 3. Thực thi Transaction đảm bảo tính nhất quán giữa Enrollment và AttendanceRecord
    return prisma.$transaction(async (tx) => {
      await (tx as any).$executeRawUnsafe?.("SELECT set_config('app.current_organization_id', $1, true)", ctx.organizationId)

      // 3.1 Tìm Enrollment
      const enrollment = await tx.enrollment.findUnique({
        where: { id: enrollmentId, organizationId: ctx.organizationId },
        include: { classSession: true, classSchedule: true },
      })

      if (!enrollment) {
        throw new Error(`ENROLLMENT_NOT_FOUND: Enrollment not found: ${enrollmentId}`)
      }

      const participantId = enrollment.customerProfileId!

      // 3.2 Kiểm tra trạng thái Booking: Phải ở trạng thái BOOKED, ACTIVE, ATTENDED, hoặc NO_SHOW
      const allowedStatuses = ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW']
      if (!allowedStatuses.includes(enrollment.status)) {
        throw new Error(
          `CANNOT_MARK_ATTENDANCE: Cannot mark attendance for enrollment in status '${enrollment.status}'. ` +
          `Only BOOKED or ACTIVE enrollments can be checked in.`
        )
      }

      // 3.3 Xác định Session ID
      let sessionId = enrollment.classSessionId
      if (!sessionId) {
        // Tìm session gần nhất của classSchedule
        const activeSession = await tx.classSession.findFirst({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: enrollment.classScheduleId,
            status: { in: ['SCHEDULED', 'ONGOING'] },
            deletedAt: null,
          },
          orderBy: { startsAt: 'asc' },
        })
        if (activeSession) {
          sessionId = activeSession.id
        }
      }

      if (!sessionId) {
        throw new Error('NO_CLASS_SESSION: Cannot find a valid ClassSession associated with this enrollment')
      }

      const attStatus: AttendanceStatus = status === 'ATTENDED' ? 'PRESENT' : 'ABSENT'

      // 3.4 Delegate to canonical transitionAttendance
      const transitionResult = await this.transitionAttendance(
        ctx,
        {
          classSessionId: sessionId,
          customerProfileId: participantId,
          enrollmentId: enrollment.id,
          classScheduleId: enrollment.classScheduleId,
          status: attStatus,
          checkInMethod: options.checkInMethod ?? 'MANUAL',
          checkInTime: options.checkInTime,
          markedBy,
          note: options.note,
        },
        tx,
      )

      return {
        success: true,
        enrollment: transitionResult.enrollment ?? enrollment,
        attendanceRecord: transitionResult.attendanceRecord,
      }
    })
  }

  /**
   * quickWalkInBooking — Điểm danh Nhanh cho Khách Walk-in (Sát giờ học tại Studio)
   *
   * Quy trình xử lý toàn bộ trong 1 Transaction duy nhất:
   * 1. Xác thực ClassSession (đang SCHEDULED/ONGOING, chưa bị hủy/kết thúc).
   * 2. Phân giải customerProfileId và gói tập khả dụng (FEFO).
   * 3. Ủy quyền hoàn toàn việc đặt chỗ cho Canonical Booking Writer (ClassService.enrollStudent)
   *    với trạng thái ban đầu chuẩn tắc là 'ACTIVE' và khấu trừ credit nguyên tử dưới session lock.
   * 4. Transition AttendanceRecord với status = 'PRESENT', checkInMethod = 'WALK_IN',
   *    đồng thời project enrollment status = 'ATTENDED'.
   * 5. Bắn Domain Event qua transitionAttendance.
   */
  async quickWalkInBooking(
    ctx: TenantContext,
    studentId: string,
    classSessionId: string,
    markedBy: string,
    options: QuickWalkInBookingOptions = {},
  ): Promise<QuickWalkInBookingResult> {
    this.policies.requireWrite(ctx)

    // 1. Kiểm tra session qua ClassService contract
    const sessionValidity = await this.classService.isSessionValid(ctx, classSessionId)
    if (!sessionValidity.valid) {
      if (sessionValidity.reason === 'CANCELLED') {
        throw new Error('SESSION_CANCELLED: Cannot walk-in to a cancelled class session')
      }
      if (sessionValidity.reason === 'COMPLETED') {
        throw new Error('SESSION_COMPLETED: Cannot walk-in to a completed class session')
      }
      throw new Error(`ClassSession not found: ${classSessionId}`)
    }

    return this.runInTx(async (txRepo: AttendanceRepository, tx?: any) => {
      const activeTx = tx ?? (txRepo as any).db ?? prisma

      const session = await activeTx.classSession.findFirst({
        where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
      })

      if (!session) {
        throw new Error(`ClassSession not found: ${classSessionId}`)
      }

      // 2. Resolve customerProfileId
      let customerProfileId = studentId
      const customer = await activeTx.customerProfile.findFirst({
        where: { id: studentId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!customer) {
        const student = await (activeTx as any).student?.findFirst?.({
          where: { id: studentId, organizationId: ctx.organizationId, deletedAt: null },
        })
        if (student?.customerProfileId) {
          customerProfileId = student.customerProfileId
        }
      }

      // 3. Resolve candidate Entitlement if applicable (FEFO)
      const now = options.checkInTime ? new Date(options.checkInTime) : new Date()
      let entitlement = null

      if (options.entitlementId) {
        entitlement = await activeTx.entitlement.findFirst({
          where: {
            id: options.entitlementId,
            organizationId: ctx.organizationId,
            status: 'ACTIVE',
          },
        })
        if (!entitlement) {
          throw new Error(`ENTITLEMENT_NOT_FOUND: Gói tập ${options.entitlementId} không tồn tại trong studio.`)
        }
      } else if (customerProfileId) {
        entitlement = await activeTx.entitlement.findFirst({
          where: {
            organizationId: ctx.organizationId,
            customerId: customerProfileId,
            status: 'ACTIVE',
            remainingCredits: { gt: 0 },
            OR: [{ validUntil: null }, { validUntil: { gt: now } }],
          },
          orderBy: { validUntil: 'asc' },
        })
      }

      if (!entitlement && !options.allowDropInWithoutEntitlement) {
        throw new Error('NO_VALID_ENTITLEMENT: Student does not have any active package or available credits')
      }

      // 4. Delegate booking creation to Canonical Booking Authority (ClassService.enrollStudent)
      // Passing shared tx context and disallowWaitlist: true for atomic execution without transient waitlists
      const bookingCtx: TenantContext = {
        ...ctx,
        permissions: Array.from(new Set([...(ctx.permissions || []), 'class.write'])),
      }

      if (typeof this.classService.enrollStudent !== 'function') {
        throw new Error('CANONICAL_BOOKING_AUTHORITY_UNAVAILABLE: classService.enrollStudent is required')
      }

      const createdEnrollment = await (this.classService as any).enrollStudent(
        bookingCtx,
        {
          classScheduleId: session.classScheduleId,
          classSessionId: session.id,
          customerProfileId,
          studentId: customerProfileId,
          entitlementId: entitlement?.id,
          notes: options.notes || 'Khách walk-in tại quầy',
        },
        { tx: activeTx, disallowWaitlist: true },
      )

      // Fallback check if caller passed mock without disallowWaitlist support
      if (createdEnrollment.status === 'WAITLISTED') {
        throw new Error('CLASS_FULL: Class session is at full capacity')
      }

      // 5. Canonical Attendance Transition: write PRESENT and project Enrollment to ATTENDED within same transaction
      const transitionResult = await this.transitionAttendance(
        ctx,
        {
          classSessionId: session.id,
          customerProfileId,
          enrollmentId: createdEnrollment.id,
          classScheduleId: session.classScheduleId,
          status: 'PRESENT',
          checkInMethod: 'WALK_IN',
          checkInTime: now,
          markedBy,
          note: options.notes || 'Khách walk-in tại quầy',
        },
        activeTx,
      )

      // 6. Query remaining credits from certified entitlement state within same transaction
      let remainingCredits: number | null = null
      if (entitlement) {
        const freshEnt = await activeTx.entitlement?.findUnique?.({
          where: { id: entitlement.id },
          select: { remainingCredits: true },
        })
        remainingCredits = freshEnt?.remainingCredits ?? null
      }

      return {
        success: true,
        enrollment: transitionResult.enrollment ?? createdEnrollment,
        attendanceRecord: transitionResult.attendanceRecord,
        entitlementId: entitlement?.id ?? null,
        remainingCredits,
      }
    }, ctx.organizationId)
  }
}


