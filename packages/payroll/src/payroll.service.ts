/**
 * packages/payroll/src/payroll.service.ts
 *
 * Payroll domain service — orchestrate các bước tính lương.
 *
 * Canonical flow calculatePeriod() — Phase 1 (ARCHITECTURE.md § 13, § 14):
 * [1] requireProcess()             — permission gate
 * [2] findOrCreateDraft()          — idempotency: LOCKED/PROCESSING → return early
 * [3] updateStatus → PROCESSING    — concurrent lock (worker-retry-safe)
 * [4] findCompletedInPeriod()      — query ClassSession.status=COMPLETED (cross-domain DB §14)
 *                                    KHÔNG gọi lockSessionAttendance() ở Phase 1 — xem ghi chú §14
 * [5] findTeacherIdsWithConfig()   — danh sách giáo viên cần tính
 * [6] findRateForPeriod(periodStart) — snapshot rate tại ngày ĐẦU KỲ (deterministic, §14)
 * [7] calculator.*                 — pure functions (calculateBaseSalary, calculatePerSession)
 * [8] findOrCreate records          — idempotency mỗi giáo viên
 * [9] updateStatus → PROCESSED     — mở lock
 * [10] publish PayrollPeriodCalculatedEvent
 *
 * Phase 2: khi COMMISSION được implement (dựa vào AttendanceRecord.PRESENT),
 *          bước [4b] sẽ thêm lockSessionAttendance() trước khi đọc dữ liệu chi tiết.
 */

import { prisma, withTenantContext } from '@stuvin/db'
import { OverlapValidator } from '@stuvin/location'
import type {
  TenantContext,
  TeacherPayConfig,
  PayrollWriteResult,
  AllowanceResult,
  ApproveResult,
  PayrollRecord,
  PayrollPeriod,
  SessionPayrollRecord,
  CalculateSessionPayrollResult,
  SubstituteInstructorInput,
  SubstituteInstructorResult,
} from './payroll.types'
import { parsePeriod, PayrollPeriodStatus } from './payroll.types'
import type {
  CalculatePeriodInput,
  AddAllowanceInput,
  ApprovePeriodInput,
  CreatePayConfigInput,
} from './payroll.validator'
import { PayrollPolicies } from './payroll.policies'
import { PayrollEvents } from './payroll.events'

export class PayrollCurrencyMismatchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayrollCurrencyMismatchError'
  }
}

export class MissingPayrollCurrencyError extends Error {
  constructor(message = 'Tenant context or input must provide an explicit currency code.') {
    super(message)
    this.name = 'MissingPayrollCurrencyError'
  }
}


import {
  TeacherPayConfigRepository,
  PayrollPeriodRepository,
  PayrollRecordRepository,
  PayrollComponentRepository,
  SessionRepository,
  OrganizationRepository,
} from './payroll.repository'
import {
  findRateForPeriod,
  calculateBaseSalary,
  calculatePerSession,
  sumComponents,
  buildPeriodLabel,
} from './payroll.calculator'
import type { ComponentDraft } from './payroll.types'

export class PayrollService {
  constructor(
    private readonly policies: PayrollPolicies,
    private readonly events: PayrollEvents,
    private readonly payConfigRepo: TeacherPayConfigRepository,
    private readonly periodRepo: PayrollPeriodRepository,
    private readonly recordRepo: PayrollRecordRepository,
    private readonly componentRepo: PayrollComponentRepository,
    private readonly sessionRepo: SessionRepository,
    private readonly orgRepo?: OrganizationRepository,
  ) {}

  // ----------------------------------------------------------------
  // calculatePeriod — luồng tính lương chính
  // ----------------------------------------------------------------

  /**
   * calculatePeriod — tính lương toàn bộ (hoặc selective) giáo viên cho 1 kỳ.
   *
   * Idempotent: có thể gọi nhiều lần, chỉ tính 1 lần thực sự.
   * → Kỳ LOCKED: return PERIOD_LOCKED (không throw, caller tự xử lý)
   * → Kỳ PROCESSING: return ALREADY_PROCESSING (concurrent lock)
   * → Kỳ DRAFT/PROCESSED: tính lại (admin muốn recalculate)
   */
  async calculatePeriod(
    ctx: TenantContext,
    input: CalculatePeriodInput,
  ): Promise<PayrollWriteResult> {
    // [1] Permission gate
    this.policies.requireProcess(ctx)

    const processedBy = input.processedBy || ctx.userId

    // [2] Idempotency + find or create draft
    const payrollPeriod = await this.periodRepo.findOrCreateDraft(ctx, input.period)
    const modifiable = this.policies.canModifyPeriod(payrollPeriod)

    if (!modifiable.modifiable) {
      if (modifiable.reason === 'LOCKED') {
        return { success: false, reason: 'PERIOD_LOCKED', period: input.period }
      }
      if (modifiable.reason === 'PROCESSING') {
        return { success: false, reason: 'ALREADY_PROCESSING', period: input.period }
      }
    }

    // [3] Lock để tránh concurrent execution & lưu previousStatus để rollback chính xác khi có lỗi
    const lockResult = await this.periodRepo.acquireProcessingLock(ctx, payrollPeriod.id)
    if (!lockResult.acquired) {
      return { success: false, reason: 'ALREADY_PROCESSING', period: input.period }
    }

    const previousStatus = lockResult.previousStatus ?? PayrollPeriodStatus.DRAFT

    try {
      // Resolve studio timezone (ctx.timezone -> Organization.timezone -> default Asia/Ho_Chi_Minh)
      const timezone = ctx.timezone ?? (await this.orgRepo?.getOrganizationTimezone(ctx)) ?? 'Asia/Ho_Chi_Minh'
      const { periodStartUtc, nextPeriodStartUtc } = parsePeriod(input.period, timezone)
      const periodLabel = buildPeriodLabel(input.period)

      // [4] Query ClassSession.status = COMPLETED trong local timezone interval [periodStartUtc, nextPeriodStartUtc)
      const completedSessions = await this.sessionRepo.findCompletedInPeriod(
        ctx,
        periodStartUtc,
        nextPeriodStartUtc,
      )

      // [5] Xác định danh sách giáo viên cần tính
      const teacherIds =
        (input.instructorProfileIds?.length ? input.instructorProfileIds : null) ??
        (input.staffProfileIds?.length ? input.staffProfileIds : null) ??
        (input.teacherIds?.length ? input.teacherIds : null) ??
        (await this.payConfigRepo.findTeacherIdsWithConfig(ctx))

      const calculatedRecordsData: Array<{
        teacherId: string
        totalAmount: number
        currency: string
        calculatedBy: string
        components: ComponentDraft[]
      }> = []

      let totalOrgAmount = 0

      // [6] Tính từng giáo viên
      for (const teacherId of teacherIds) {
        const configs = await this.payConfigRepo.findForTeacher(ctx, teacherId)

        let rateSnapshot
        try {
          const currencies = new Set(configs.map((c) => c.currency))
          if (currencies.size > 1) {
            throw new PayrollCurrencyMismatchError(
              `Teacher ${teacherId} has pay configs in multiple currencies (${Array.from(currencies).join(', ')}). Cross-currency payroll is forbidden.`
            )
          }

          // [5] Snapshot rate tại periodStartUtc — deterministic
          rateSnapshot = findRateForPeriod(
            configs.map((c) => ({
              baseSalary: c.baseSalary != null ? Number(c.baseSalary) : null,
              ratePerSession: c.ratePerSession != null ? Number(c.ratePerSession) : null,
              currency: c.currency,
              effectiveFrom: c.effectiveFrom,
              effectiveTo: c.effectiveTo,
            })),
            periodStartUtc,
          )
        } catch (err) {
          if (err instanceof PayrollCurrencyMismatchError) throw err
          // Giáo viên không có config tại thời điểm này → skip
          continue
        }

        // [6] Tính từng component bằng pure functions
        const baseSalaryComp = calculateBaseSalary(rateSnapshot, periodLabel)
        const perSessionComp = calculatePerSession(
          completedSessions,
          teacherId,
          rateSnapshot,
          periodLabel,
        )

        const components = [baseSalaryComp, perSessionComp].filter(
          (c): c is NonNullable<typeof c> => c !== null,
        )

        if (components.length === 0) continue

        const totalAmount = sumComponents(components)

        calculatedRecordsData.push({
          teacherId,
          totalAmount,
          currency: rateSnapshot.currency,
          calculatedBy: processedBy,
          components,
        })

        totalOrgAmount += totalAmount
      }

      const processedAt = new Date()

      // [7] ATOMIC TRANSACTION: Replace components, update totals & set status = PROCESSED
      await this.periodRepo.saveCalculatedResultsAtomic(
        ctx,
        payrollPeriod.id,
        calculatedRecordsData,
        { processedBy, processedAt },
      )

      // [8] Publish event
      await this.events.publishPeriodCalculated({
        organizationId: ctx.organizationId,
        periodId: payrollPeriod.id,
        period: input.period,
        recordCount: calculatedRecordsData.length,
        totalAmount: totalOrgAmount,
        processedBy,
        calculatedAt: processedAt.toISOString(),
      })

      return {
        success: true,
        periodId: payrollPeriod.id,
        recordCount: calculatedRecordsData.length,
      }
    } catch (err) {
      // Guarded rollback: restore exact previousStatus (DRAFT or PROCESSED) if status is still PROCESSING
      await this.periodRepo.restorePreviousStatus(ctx, payrollPeriod.id, previousStatus)
      throw err
    }
  }

  // ----------------------------------------------------------------
  // addAllowance — thêm phụ cấp thủ công
  // ----------------------------------------------------------------

  /**
   * addAllowance — admin thêm ALLOWANCE thủ công cho 1 giáo viên trong kỳ.
   *
   * Use case: bồi thường hủy sát giờ, phụ cấp điều phối sub-teacher,
   *           các khoản đặc biệt không tự động hóa Phase 1.
   */
  async addAllowance(
    ctx: TenantContext,
    input: AddAllowanceInput,
  ): Promise<AllowanceResult> {
    this.policies.requireProcess(ctx)

    const period = await this.periodRepo.findById(ctx, input.periodId)
    if (!period) throw new Error(`PayrollPeriod not found: ${input.periodId}`)

    const modifiable = this.policies.canModifyPeriod(period)
    if (!modifiable.modifiable && modifiable.reason === 'LOCKED') {
      return { success: false, reason: 'PERIOD_LOCKED', periodId: input.periodId }
    }

    const payeeId = input.instructorProfileId ?? input.staffProfileId ?? input.teacherId ?? ''
    const record = await this.recordRepo.findByTeacherAndPeriod(
      ctx,
      payeeId,
      input.periodId,
    )
    if (!record) {
      return { success: false, reason: 'RECORD_NOT_FOUND', teacherId: payeeId }
    }

    const { component, newTotal } = await this.componentRepo.addAllowanceAtomic(ctx, {
      periodId: input.periodId,
      recordId: record.id,
      amount: input.amount,
      description: input.description,
      actorId: ctx.userId,
    })

    return {
      success: true,
      componentId: component.id,
      newTotal,
    }
  }

  // ----------------------------------------------------------------
  // approvePeriod — duyệt kỳ lương → LOCKED
  // ----------------------------------------------------------------

  /**
   * approvePeriod — admin duyệt kỳ lương sau khi review.
   * Sau khi LOCKED, không có operation nào được phép sửa kỳ này.
   */
  async approvePeriod(
    ctx: TenantContext,
    input: ApprovePeriodInput,
    approvedBy: string,
  ): Promise<ApproveResult> {
    this.policies.requireProcess(ctx)

    const period = await this.periodRepo.findById(ctx, input.periodId)
    if (!period) throw new Error(`PayrollPeriod not found: ${input.periodId}`)

    const approvable = this.policies.canApprovePeriod(period)
    if (!approvable.approvable) {
      if (approvable.reason === 'ALREADY_LOCKED') {
        return { success: false, reason: 'ALREADY_LOCKED' }
      }
      return {
        success: false,
        reason: 'NOT_PROCESSED',
        currentStatus: approvable.currentStatus,
      }
    }

    const lockedAt = new Date()
    await this.periodRepo.lockPeriodAndAttendance(
      ctx,
      input.periodId,
      period.period,
      approvedBy,
      lockedAt,
    )

    await this.events.publishPeriodLocked({
      organizationId: ctx.organizationId,
      periodId: input.periodId,
      period: period.period,
      approvedBy,
      lockedAt: lockedAt.toISOString(),
    })

    return { success: true, periodId: input.periodId }
  }

  // ----------------------------------------------------------------
  // createPayConfig — tạo config lương mới cho giáo viên
  // ----------------------------------------------------------------

  async createPayConfig(
    ctx: TenantContext,
    input: CreatePayConfigInput,
  ): Promise<TeacherPayConfig> {
    this.policies.requireProcess(ctx)

    const currency = input.currency ?? ctx.currency
    if (!currency) {
      throw new MissingPayrollCurrencyError()
    }
    const effectiveFrom = input.effectiveFrom ?? new Date()

    // Đóng config cũ (set effectiveTo) trước khi tạo config mới
    const payeeId = input.instructorProfileId ?? input.staffProfileId ?? input.teacherId ?? ''
    await this.payConfigRepo.closeCurrentConfig(ctx, payeeId, effectiveFrom)

    return this.payConfigRepo.create(ctx, { ...input, effectiveFrom, currency })


  }

  // ----------------------------------------------------------------
  // Query operations
  // ----------------------------------------------------------------

  async getPeriodSummary(
    ctx: TenantContext,
    periodOrId: string,
  ): Promise<Record<string, unknown> | null> {
    this.policies.requireRead(ctx)

    const payrollPeriod =
      (await this.periodRepo.findById(ctx, periodOrId)) ??
      (await this.periodRepo.findByPeriod(ctx, periodOrId))

    if (!payrollPeriod) return null

    const records = await this.recordRepo.findByPeriod(ctx, payrollPeriod.id)

    const lines = await Promise.all(
      records.map(async (r) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const teacher = await (this.periodRepo as any).anyDb?.teacher?.findUnique({
          where: { id: r.teacherId },
          select: { fullName: true },
        })
        const components = await this.componentRepo.findByRecord(ctx, r.id)

        const baseSalaryComp = components.find((c) => c.type === 'BASE_SALARY')
        const perSessionComp = components.find((c) => c.type === 'PER_SESSION')
        const allowances = components.filter((c) => c.type === 'ALLOWANCE')

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const psComp = perSessionComp as any

        return {
          teacherId: r.teacherId,
          teacherName: teacher?.fullName ?? r.teacherId,
          baseSalary: baseSalaryComp?.amount ? Number(baseSalaryComp.amount) : 0,
          ratePerSession: psComp?.ratePerSession ? Number(psComp.ratePerSession) : psComp?.rate ? Number(psComp.rate) : 0,
          sessionCount: psComp?.sessionCount ? Number(psComp.sessionCount) : psComp?.quantity ? Number(psComp.quantity) : 0,
          allowances: allowances.map((a) => ({ amount: Number(a.amount), description: a.description })),
          totalAmount: Number(r.totalAmount),
          currency: r.currency,
          components,
        }
      }),
    )

    const year = Number(payrollPeriod.period.split('-')[0])
    const month = Number(payrollPeriod.period.split('-')[1])

    return {
      ...payrollPeriod,
      year,
      month,
      period: payrollPeriod,
      records,
      lines,
    }
  }

  async getTeacherRecord(
    ctx: TenantContext,
    teacherId: string,
    period: string,
  ): Promise<PayrollRecord | null> {
    this.policies.requireRead(ctx)

    const payrollPeriod = await this.periodRepo.findByPeriod(ctx, period)
    if (!payrollPeriod) return null

    return this.recordRepo.findByTeacherAndPeriod(ctx, teacherId, payrollPeriod.id)
  }

  async listPeriods(
    ctx: TenantContext,
    limit = 20,
  ): Promise<PayrollPeriod[]> {
    this.policies.requireRead(ctx)
    const periods = await this.periodRepo.listPeriods(ctx, limit)
    return periods.map(p => {
      const year = Number(p.period.split('-')[0])
      const month = Number(p.period.split('-')[1])
      return {
        ...p,
        year,
        month,
      } as PayrollPeriod
    })
  }

  /**
   * calculateSessionPayroll — Tính lương tự động cho một ca dạy (ClassSession)
   * Phân loại chính xác Giáo viên dạy thay (Substitute) và Giáo viên chính
   *
   * @param organizationIdOrCtx Context hoặc Organization ID
   * @param classSessionId ID của ClassSession
   * @param calculatedBy ID người thực hiện / worker
   */
  async calculateSessionPayroll(
    organizationIdOrCtx: string | TenantContext,
    classSessionId: string,
    calculatedBy?: string,
  ): Promise<CalculateSessionPayrollResult> {
    const ctx: TenantContext =
      typeof organizationIdOrCtx === 'string'
        ? {
            organizationId: organizationIdOrCtx,
            userId: calculatedBy ?? 'system_payroll',
            permissions: ['payroll.read', 'payroll.process'],
          }
        : organizationIdOrCtx

    this.policies.requireProcess(ctx)

    return withTenantContext(ctx.organizationId, async (tx) => {
      // 1. Lấy thông tin ClassSession
      const session = await tx.classSession.findFirst({
        where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!session) {
        throw new Error(`ClassSession not found: ${classSessionId}`)
      }

      // Ca dạy phải hoàn thành (COMPLETED) mới được tính lương
      if (session.status !== 'COMPLETED') {
        throw new Error(
          `CANNOT_CALCULATE_PAYROLL: ClassSession must be COMPLETED to calculate payroll. Current status: ${session.status}`,
        )
      }

      // Check if period is LOCKED
      const sessionDate = session.startsAt
      const periodStr = `${sessionDate.getFullYear()}-${String(sessionDate.getMonth() + 1).padStart(2, '0')}`
      const lockedPeriod = tx.payrollPeriod
        ? await tx.payrollPeriod.findFirst({
            where: {
              organizationId: ctx.organizationId,
              period: periodStr,
              status: PayrollPeriodStatus.LOCKED,
            },
          })
        : null
      if (lockedPeriod) {
        throw new Error(`CANNOT_CALCULATE_PAYROLL: Period ${periodStr} is LOCKED. Session payroll is immutable.`)
      }

      // 2. Lấy thông tin ClassSchedule để xác định giáo viên gốc
      const schedule = await tx.classSchedule.findFirst({
        where: { id: session.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!schedule) {
        throw new Error(`ClassSchedule not found: ${session.classScheduleId}`)
      }

      // 3. Xác định Giáo viên thụ hưởng (Beneficiary Teacher / Instructor)
      // Nếu session có overrideInstructorProfileId (Dạy thay) -> tính cho override
      // Nếu không -> tính cho schedule.instructorProfileId
      const isSubstitute = !!session.overrideInstructorProfileId
      const beneficiaryInstructorId =
        session.overrideInstructorProfileId ??
        schedule.instructorProfileId

      if (!beneficiaryInstructorId) {
        throw new Error('NO_TEACHER_ASSIGNED: Neither overrideInstructorProfileId nor schedule.instructorProfileId is assigned')
      }

      // Look up canonical StaffProfile payee
      let staffProfileId: string | null = null
      if (tx.instructorProfile) {
        const instructor = await tx.instructorProfile.findFirst({
          where: {
            id: beneficiaryInstructorId,
            organizationId: ctx.organizationId,
          },
          select: { id: true, staffProfileId: true },
        })
        if (instructor) {
          staffProfileId = instructor.staffProfileId
        }
      }

      // 4. AttendanceRecord is the sole payroll headcount authority.
      // PRESENT and LATE both represent actual attendance; enrollment is only
      // a booking projection and must never be used as a competing source.
      const attendedAttendanceCount = await tx.attendanceRecord.count({
        where: {
          organizationId: ctx.organizationId,
          classSessionId: session.id,
          status: { in: ['PRESENT', 'LATE'] },
          deletedAt: null,
        },
      })

      const attendeeCount = attendedAttendanceCount

      // 5. Tìm PayRate của giáo viên thụ hưởng
      const payRates = await tx.payRate.findMany({
        where: {
          organizationId: ctx.organizationId,
          instructorProfileId: beneficiaryInstructorId,
          deletedAt: null,
          effectiveFrom: { lte: session.startsAt },
          AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: session.startsAt } }] }],
        },
        orderBy: { effectiveFrom: 'desc' },
      })

      const perClassRate = payRates.find((r: any) => r.type === 'PER_CLASS' || r.type === 'HOURLY')
      const perHeadRate = payRates.find((r: any) => r.type === 'PER_HEAD')

      const baseAmount = perClassRate ? Number(perClassRate.amount) : 0
      const perStudentBonus = perHeadRate ? Number(perHeadRate.amount) : 0
      const currency = 'VND'

      // 6. Tính toán thu nhập: totalPay = baseAmount + (attendeeCount * perStudentBonus)
      const basePay = baseAmount
      const bonusPay = attendeeCount * perStudentBonus
      const totalPay = basePay + bonusPay

      // 7. Upsert SessionPayrollRecord (đảm bảo tính Idempotency)
      const sessionPayroll = await tx.sessionPayrollRecord.upsert({
        where: {
          classSessionId: session.id,
        },
        create: {
          organizationId: ctx.organizationId,
          classSessionId: session.id,
          instructorProfileId: beneficiaryInstructorId,
          staffProfileId,
          isSubstitute,
          attendeeCount,
          basePay,
          bonusPay,
          totalPay,
          currency,
          calculatedAt: new Date(),
          calculatedBy: calculatedBy ?? ctx.userId,
        },
        update: {
          instructorProfileId: beneficiaryInstructorId,
          staffProfileId,
          isSubstitute,
          attendeeCount,
          basePay,
          bonusPay,
          totalPay,
          currency,
          calculatedAt: new Date(),
          calculatedBy: calculatedBy ?? ctx.userId,
        },
      })

      return {
        success: true,
        record: sessionPayroll as unknown as SessionPayrollRecord,
        teacherId: beneficiaryInstructorId,
        instructorProfileId: beneficiaryInstructorId,
        staffProfileId,
        isSubstitute,
        attendeeCount,
        basePay,
        bonusPay,
        totalPay,
        currency,
      }
    }, prisma)
  }

  /**
   * substituteInstructorAndRecalculate — Gán giáo viên dạy thay và tự động tính lại lương
   * Bảo toàn lịch sử phân công gốc (original schedule), cách ly tenant, đảm bảo Idempotency
   */
  async substituteInstructorAndRecalculate(
    organizationIdOrCtx: string | TenantContext,
    classSessionId: string,
    input: SubstituteInstructorInput,
    performedBy?: string,
  ): Promise<SubstituteInstructorResult> {
    const ctx: TenantContext =
      typeof organizationIdOrCtx === 'string'
        ? {
            organizationId: organizationIdOrCtx,
            userId: performedBy ?? 'system_payroll',
            permissions: ['payroll.process', 'classes.write'],
          }
        : organizationIdOrCtx

    // Validate permission
    const hasPerm =
      ctx.permissions?.includes('payroll.process') ||
      ctx.permissions?.includes('classes.write') ||
      ctx.permissions?.includes('admin')
    if (!hasPerm) {
      throw Object.assign(new Error('FORBIDDEN: Permission payroll.process or classes.write required'), { statusCode: 403 })
    }

    return withTenantContext(ctx.organizationId, async (tx) => {
      // 1. Fetch ClassSession with tenant isolation
      const session = await tx.classSession.findFirst({
        where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!session) {
        throw new Error(`ClassSession not found: ${classSessionId}`)
      }

      // 2. Fetch original ClassSchedule
      const schedule = await tx.classSchedule.findFirst({
        where: { id: session.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
      })
      if (!schedule) {
        throw new Error(`ClassSchedule not found: ${session.classScheduleId}`)
      }

      const originalInstructorId = schedule.instructorProfileId ?? ''
      const targetSubstituteId = input.substituteInstructorProfileId ?? input.substituteTeacherId

      // 3. If substitute provided, validate instructor belongs to THIS org and is not deleted
      if (targetSubstituteId) {
        const substituteInstructor = await tx.instructorProfile.findFirst({
          where: {
            id: targetSubstituteId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        })
        if (!substituteInstructor) {
          throw Object.assign(new Error(`Instructor ${targetSubstituteId} not found in this organization`), { statusCode: 404 })
        }

        // Validate schedule conflict using canonical OverlapValidator (ScheduleConflictEngine)
        const validator = new OverlapValidator(tx as any)
        const overlap = await validator.checkOverlaps({
          organizationId: ctx.organizationId,
          startAt: session.startsAt,
          endAt: session.endsAt,
          instructorProfileId: targetSubstituteId,
          excludeClassSessionId: session.id,
        })
        if (overlap.hasOverlap && overlap.conflictType === 'TEACHER') {
          throw Object.assign(
            new Error(`Substitute instructor has a schedule conflict: ${overlap.reason}`),
            { statusCode: 409, code: 'SCHEDULE_CONFLICT' },
          )
        }
      }

      // 4. Update ClassSession.overrideInstructorProfileId
      await tx.classSession.update({
        where: { id: session.id },
        data: {
          overrideInstructorProfileId: targetSubstituteId ?? null,
          updatedAt: new Date(),
        },
      })

      const effectiveInstructorId = targetSubstituteId ?? originalInstructorId
      if (!effectiveInstructorId) {
        throw new Error(`NO_INSTRUCTOR_ASSIGNED: Session ${session.id} has no assigned instructor`)
      }
      const isSubstitute = !!targetSubstituteId

      // 5. Check if session is COMPLETED
      if (session.status !== 'COMPLETED') {
        return {
          success: true,
          classSessionId: session.id,
          originalTeacherId: originalInstructorId,
          effectiveTeacherId: effectiveInstructorId,
          originalInstructorProfileId: originalInstructorId,
          effectiveInstructorProfileId: effectiveInstructorId,
          isSubstitute,
          payrollStatus: 'PENDING_SESSION_COMPLETION',
          warning: 'Giáo viên dạy thay đã được cập nhật. Lương sẽ được tính tự động khi buổi học hoàn thành.',
        }
      }

      // 6. If COMPLETED, check if PayrollPeriod is locked
      const sessionDate = session.startsAt
      const periodStr = `${sessionDate.getFullYear()}-${String(sessionDate.getMonth() + 1).padStart(2, '0')}`
      const lockedPeriod = await tx.payrollPeriod.findFirst({
        where: {
          organizationId: ctx.organizationId,
          period: periodStr,
          status: PayrollPeriodStatus.LOCKED,
        },
      })

      if (lockedPeriod) {
        return {
          success: true,
          classSessionId: session.id,
          originalTeacherId: originalInstructorId,
          effectiveTeacherId: effectiveInstructorId,
          originalInstructorProfileId: originalInstructorId,
          effectiveInstructorProfileId: effectiveInstructorId,
          isSubstitute,
          payrollStatus: 'LOCKED_PERIOD_WARNING',
          warning: `Kỳ lương ${periodStr} đã được khóa. Thay đổi giáo viên đã được ghi nhận nhưng bản ghi lương đã khóa không bị ghi đè tự động.`,
        }
      }

      // Look up StaffProfile payee
      let staffProfileId: string | null = null
      if (tx.instructorProfile) {
        const instructor = await tx.instructorProfile.findFirst({
          where: {
            id: effectiveInstructorId,
            organizationId: ctx.organizationId,
          },
          select: { id: true, staffProfileId: true },
        })
        if (instructor) {
          staffProfileId = instructor.staffProfileId
        }
      }

      // 7. Recalculate from the same canonical attendance authority used by
      // calculateSessionPayroll. Enrollment is never a payroll headcount source.
      const attendedAttendanceCount = await tx.attendanceRecord.count({
        where: {
          organizationId: ctx.organizationId,
          classSessionId: session.id,
          status: { in: ['PRESENT', 'LATE'] },
          deletedAt: null,
        },
      })

      const attendeeCount = attendedAttendanceCount

      const payRates = await tx.payRate.findMany({
        where: {
          organizationId: ctx.organizationId,
          instructorProfileId: effectiveInstructorId,
          deletedAt: null,
          effectiveFrom: { lte: session.startsAt },
          AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: session.startsAt } }] }],
        },
        orderBy: { effectiveFrom: 'desc' },
      })

      const perClassRate = payRates.find((r: any) => r.type === 'PER_CLASS' || r.type === 'HOURLY')
      const perHeadRate = payRates.find((r: any) => r.type === 'PER_HEAD')

      const baseAmount = perClassRate ? Number(perClassRate.amount) : 0
      const perStudentBonus = perHeadRate ? Number(perHeadRate.amount) : 0
      const currency = 'VND'
      const basePay = baseAmount
      const bonusPay = attendeeCount * perStudentBonus
      const totalPay = basePay + bonusPay

      // Upsert SessionPayrollRecord exclusively for the effective teacher
      await tx.sessionPayrollRecord.upsert({
        where: {
          classSessionId: session.id,
        },
        create: {
          organizationId: ctx.organizationId,
          classSessionId: session.id,
          instructorProfileId: effectiveInstructorId,
          staffProfileId,
          isSubstitute,
          attendeeCount,
          basePay,
          bonusPay,
          totalPay,
          currency,
          calculatedAt: new Date(),
          calculatedBy: performedBy ?? ctx.userId,
        },
        update: {
          instructorProfileId: effectiveInstructorId,
          staffProfileId,
          isSubstitute,
          attendeeCount,
          basePay,
          bonusPay,
          totalPay,
          currency,
          calculatedAt: new Date(),
          calculatedBy: performedBy ?? ctx.userId,
        },
      })

      return {
        success: true,
        classSessionId: session.id,
        originalTeacherId: originalInstructorId,
        effectiveTeacherId: effectiveInstructorId,
        originalInstructorProfileId: originalInstructorId,
        effectiveInstructorProfileId: effectiveInstructorId,
        isSubstitute,
        payrollStatus: 'RECALCULATED',
        payrollAmount: totalPay,
        currency,
      }
    }, prisma)
  }
}
