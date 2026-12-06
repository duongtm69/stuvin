/**
 * packages/payroll/src/payroll.repository.ts
 *
 * Data access layer cho payroll domain.
 * Tất cả queries đều scoped theo organizationId từ ctx (tenant isolation).
 *
 * Cross-domain DB access:
 * payroll/ query classSession table trực tiếp qua Prisma (shared DB).
 * Không import @stuvin/class — boundary giữ ở TypeScript package level.
 * Xem ARCHITECTURE.md § 14.
 */

import type { TenantPrismaClient } from '@stuvin/db'
import { createTenantDb, prisma, withTenantContext } from '@stuvin/db'
import type { TenantContext, TeacherPayConfig, PayrollPeriod, PayrollRecord, PayrollComponent } from './payroll.types'
import { PayrollPeriodStatus, parsePeriod } from './payroll.types'
import type { SessionForPayroll, ComponentDraft } from './payroll.types'
import type { CreatePayConfigInput } from './payroll.validator'

// ================================================================
// TeacherPayConfigRepository
// ================================================================

export class TeacherPayConfigRepository {
  constructor(private readonly db: TenantPrismaClient) {}
  private get anyDb() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.db as any
  }

  /**
   * findForTeacher — tìm tất cả configs của giáo viên, trả về sorted mới nhất trước.
   * Calculator sẽ tự pick config hiệu lực tại periodStart.
   */
  async findForTeacher(ctx: TenantContext, teacherId: string): Promise<TeacherPayConfig[]> {
    return this.anyDb.teacherPayConfig.findMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ instructorProfileId: teacherId }, { teacherId }, { staffProfileId: teacherId }],
      },
      orderBy: { effectiveFrom: 'desc' },
    }) as unknown as TeacherPayConfig[]
  }

  /**
   * findTeacherIdsWithConfig — danh sách giáo viên có config trong org.
   * Dùng khi calculatePeriod không có teacherIds filter (tính toàn bộ).
   */
  async findTeacherIdsWithConfig(ctx: TenantContext): Promise<string[]> {
    const configs = (await this.anyDb.teacherPayConfig.findMany({
      where: { organizationId: ctx.organizationId },
      distinct: ['teacherId'],
      select: {
        teacherId: true,
        instructorProfileId: true,
        staffProfileId: true,
      },
    })) as unknown as { teacherId?: string; instructorProfileId?: string }[]
    return configs.map((c) => c.instructorProfileId ?? c.teacherId ?? '').filter(Boolean)
  }

  async create(ctx: TenantContext, data: CreatePayConfigInput): Promise<TeacherPayConfig> {
    const instructorId = data.instructorProfileId ?? data.teacherId!
    return this.anyDb.teacherPayConfig.create({
      data: {
        organizationId: ctx.organizationId,
        teacherId: instructorId,
        instructorProfileId: instructorId,
        staffProfileId: data.staffProfileId ?? null,
        baseSalary: data.baseSalary ?? null,
        ratePerSession: data.ratePerSession ?? null,
        currency: data.currency!,

        effectiveFrom: data.effectiveFrom ?? new Date(),
        note: data.note ?? null,
      },
    }) as unknown as TeacherPayConfig
  }

  /**
   * closeCurrentConfig — set effectiveTo = effectiveFrom của config mới.
   * Gọi khi admin tạo config mới để thay thế config hiện tại.
   */
  async closeCurrentConfig(ctx: TenantContext, teacherId: string, newEffectiveFrom: Date): Promise<void> {
    await this.anyDb.teacherPayConfig.updateMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ instructorProfileId: teacherId }, { teacherId }, { staffProfileId: teacherId }],
        effectiveTo: null,
        effectiveFrom: { lt: newEffectiveFrom },
      },
      data: { effectiveTo: newEffectiveFrom },
    })
  }
}

// ================================================================
// PayrollPeriodRepository
// ================================================================

export class PayrollPeriodRepository {
  constructor(private readonly db: TenantPrismaClient) {}
  private get anyDb() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.db as any
  }

  /**
   * findOrCreateDraft — idempotency guard cho calculatePeriod().
   * Nếu kỳ chưa tồn tại → tạo DRAFT mới.
   * Nếu đã tồn tại → trả về kỳ hiện có (caller kiểm tra status).
   */
  async findOrCreateDraft(ctx: TenantContext, period: string): Promise<PayrollPeriod> {
    const existing = (await this.anyDb.payrollPeriod.findUnique({
      where: {
        organizationId_period: {
          organizationId: ctx.organizationId,
          period,
        },
      },
    })) as unknown as PayrollPeriod | null
    if (existing) return existing

    return this.anyDb.payrollPeriod.create({
      data: {
        organizationId: ctx.organizationId,
        period,
        status: PayrollPeriodStatus.DRAFT,
      },
    }) as unknown as PayrollPeriod
  }

  async findById(ctx: TenantContext, id: string): Promise<PayrollPeriod | null> {
    return this.anyDb.payrollPeriod.findFirst({
      where: { id, organizationId: ctx.organizationId },
    }) as unknown as PayrollPeriod | null
  }

  async findByPeriod(ctx: TenantContext, period: string): Promise<PayrollPeriod | null> {
    return this.anyDb.payrollPeriod.findUnique({
      where: {
        organizationId_period: {
          organizationId: ctx.organizationId,
          period,
        },
      },
    }) as unknown as PayrollPeriod | null
  }

  async listPeriods(ctx: TenantContext, limit = 20): Promise<PayrollPeriod[]> {
    return this.anyDb.payrollPeriod.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { period: 'desc' },
      take: limit,
    }) as unknown as PayrollPeriod[]
  }

  async updateStatus(
    _ctx: TenantContext,
    id: string,
    status: PayrollPeriodStatus,
    meta?: { processedBy?: string; processedAt?: Date },
  ): Promise<PayrollPeriod> {
    return this.anyDb.payrollPeriod.update({
      where: { id },
      data: {
        status,
        ...(meta?.processedBy !== undefined && {
          processedBy: meta.processedBy,
        }),
        ...(meta?.processedAt !== undefined && {
          processedAt: meta.processedAt,
        }),
      },
    }) as unknown as PayrollPeriod
  }

  /**
   * Finalize a payroll period and freeze its attendance ground truth in one
   * tenant-scoped transaction. A concurrent finalizer can never create a
   * LOCKED period whose attendance rows remain mutable.
   */
  async lockPeriodAndAttendance(
    ctx: TenantContext,
    periodId: string,
    period: string,
    approvedBy: string,
    lockedAt: Date,
  ): Promise<{ attendanceLockedCount: number }> {
    const { periodStartUtc, nextPeriodStartUtc } = parsePeriod(period)

    return withTenantContext(
      ctx.organizationId,
      async (tx) => {
        const transition = await tx.payrollPeriod.updateMany({
          where: {
            id: periodId,
            organizationId: ctx.organizationId,
            status: PayrollPeriodStatus.PROCESSED,
          },
          data: {
            status: PayrollPeriodStatus.LOCKED,
            processedBy: approvedBy,
            processedAt: lockedAt,
          },
        })

        if (transition.count !== 1) {
          throw new Error(`PAYROLL_PERIOD_LOCK_CONFLICT: ${periodId}`)
        }

        const sessions = await tx.classSession.findMany({
          where: {
            organizationId: ctx.organizationId,
            startsAt: { gte: periodStartUtc, lt: nextPeriodStartUtc },
            deletedAt: null,
          },
          select: { id: true },
        })

        const attendanceLock =
          sessions.length > 0
            ? await tx.attendanceRecord.updateMany({
                where: {
                  organizationId: ctx.organizationId,
                  classSessionId: { in: sessions.map((session) => session.id) },
                  lockedAt: null,
                  deletedAt: null,
                },
                data: { lockedAt, lockedBy: approvedBy },
              })
            : { count: 0 }

        await tx.auditLogBusiness.create({
          data: {
            organizationId: ctx.organizationId,
            entity: 'PayrollPeriod',
            entityId: periodId,
            action: 'payroll_period_locked',
            actorId: approvedBy,
            before: { status: PayrollPeriodStatus.PROCESSED },
            after: {
              status: PayrollPeriodStatus.LOCKED,
              lockedAt: lockedAt.toISOString(),
            },
            metadata: { period, attendanceLockedCount: attendanceLock.count },
          },
        })

        return { attendanceLockedCount: attendanceLock.count }
      },
      prisma,
    )
  }

  /**
   * acquireProcessingLock — Atomic status transition DRAFT/PROCESSED -> PROCESSING.
   * Preserves previous stable status so failure recovery can restore DRAFT or PROCESSED.
   * Supports Phase 1 stale PROCESSING lock recovery after STALE_LOCK_TIMEOUT_MS (5 mins).
   */
  async acquireProcessingLock(
    ctx: TenantContext,
    periodId: string,
    now: Date = new Date(),
  ): Promise<{ acquired: boolean; previousStatus?: PayrollPeriodStatus }> {
    const STALE_LOCK_TIMEOUT_MS = 5 * 60 * 1000 // 5 minutes

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (this.db as any).$transaction(async (tx: any) => {
      const period = await tx.payrollPeriod.findFirst({
        where: { id: periodId, organizationId: ctx.organizationId },
        select: { id: true, status: true, updatedAt: true, processedAt: true },
      })
      if (!period) return { acquired: false }

      let targetStatus = period.status as PayrollPeriodStatus

      if (period.status === PayrollPeriodStatus.PROCESSING) {
        const isStale = now.getTime() - new Date(period.updatedAt).getTime() > STALE_LOCK_TIMEOUT_MS
        if (!isStale) {
          // Fresh PROCESSING lock: cannot steal lock
          return {
            acquired: false,
            previousStatus: PayrollPeriodStatus.PROCESSING,
          }
        }

        // Lock is STALE! Infer previous status from processedAt timestamp marker
        const recoveredStatus = period.processedAt != null ? PayrollPeriodStatus.PROCESSED : PayrollPeriodStatus.DRAFT

        // Guarded recovery: update status from PROCESSING to recoveredStatus
        const recoveryRes = await tx.payrollPeriod.updateMany({
          where: {
            id: periodId,
            organizationId: ctx.organizationId,
            status: PayrollPeriodStatus.PROCESSING,
            updatedAt: period.updatedAt, // optimistic concurrency guard
          },
          data: {
            status: recoveredStatus,
          },
        })

        if (recoveryRes.count === 0) {
          // Another worker recovered or updated it concurrently
          return {
            acquired: false,
            previousStatus: PayrollPeriodStatus.PROCESSING,
          }
        }

        targetStatus = recoveredStatus
      }

      if (targetStatus !== PayrollPeriodStatus.DRAFT && targetStatus !== PayrollPeriodStatus.PROCESSED) {
        return { acquired: false, previousStatus: targetStatus }
      }

      const res = await tx.payrollPeriod.updateMany({
        where: {
          id: periodId,
          organizationId: ctx.organizationId,
          status: targetStatus,
        },
        data: {
          status: PayrollPeriodStatus.PROCESSING,
        },
      })

      if (res.count === 0) {
        return { acquired: false, previousStatus: targetStatus }
      }

      return { acquired: true, previousStatus: targetStatus }
    })
  }

  /**
   * restorePreviousStatus — Guarded status rollback to previousStatus if status is still PROCESSING.
   * Prevents overwriting a newer valid state.
   */
  async restorePreviousStatus(
    ctx: TenantContext,
    periodId: string,
    previousStatus: PayrollPeriodStatus,
  ): Promise<boolean> {
    const res = await this.anyDb.payrollPeriod.updateMany({
      where: {
        id: periodId,
        organizationId: ctx.organizationId,
        status: PayrollPeriodStatus.PROCESSING,
      },
      data: {
        status: previousStatus,
      },
    })
    return res.count > 0
  }

  /**
   * saveCalculatedResultsAtomic — Atomically replaces components, updates record totals & transitions period to PROCESSED.
   * If any step fails, the entire transaction is rolled back.
   */
  async saveCalculatedResultsAtomic(
    ctx: TenantContext,
    periodId: string,
    recordsData: Array<{
      teacherId: string
      totalAmount: number
      currency: string
      calculatedBy: string
      components: ComponentDraft[]
    }>,
    meta: { processedBy: string; processedAt: Date },
  ): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (this.db as any).$transaction(async (tx: any) => {
      for (const item of recordsData) {
        let staffProfileId: string | null = null
        let instructorProfileId: string | null = (item as any).instructorProfileId ?? item.teacherId
        if (tx.instructorProfile) {
          const instructor = await tx.instructorProfile.findFirst({
            where: {
              organizationId: ctx.organizationId,
              id: instructorProfileId,
            },
            select: { id: true, staffProfileId: true },
          })
          if (instructor) {
            staffProfileId = instructor.staffProfileId
            instructorProfileId = instructor.id
          }
        }

        const targetStaffId = staffProfileId ?? (item as any).staffProfileId ?? item.teacherId
        let record: any
        try {
          record = await tx.payrollRecord.upsert({
            where: {
              organizationId_periodId_staffProfileId: {
                organizationId: ctx.organizationId,
                periodId,
                staffProfileId: targetStaffId,
              },
            },
            create: {
              organizationId: ctx.organizationId,
              periodId,
              instructorProfileId,
              staffProfileId: targetStaffId,
              totalAmount: item.totalAmount,
              currency: item.currency,
              calculatedAt: meta.processedAt,
              calculatedBy: item.calculatedBy,
            },
            update: {
              instructorProfileId,
              staffProfileId: targetStaffId,
              totalAmount: item.totalAmount,
              currency: item.currency,
              calculatedAt: meta.processedAt,
              calculatedBy: item.calculatedBy,
            },
          })
        } catch {
          record = await tx.payrollRecord.upsert({
            where: {
              organizationId_periodId_teacherId: {
                organizationId: ctx.organizationId,
                periodId,
                teacherId: item.teacherId,
              },
            },
            create: {
              organizationId: ctx.organizationId,
              periodId,
              teacherId: item.teacherId,
              instructorProfileId,
              staffProfileId: targetStaffId,
              totalAmount: item.totalAmount,
              currency: item.currency,
              calculatedAt: meta.processedAt,
              calculatedBy: item.calculatedBy,
            },
            update: {
              instructorProfileId,
              staffProfileId: targetStaffId,
              totalAmount: item.totalAmount,
              currency: item.currency,
              calculatedAt: meta.processedAt,
              calculatedBy: item.calculatedBy,
            },
          })
        }

        await tx.payrollComponent.deleteMany({
          where: {
            organizationId: ctx.organizationId,
            recordId: record.id,
          },
        })

        if (item.components.length > 0) {
          await tx.payrollComponent.createMany({
            data: item.components.map((c) => ({
              organizationId: ctx.organizationId,
              recordId: record.id,
              type: c.type,
              amount: c.amount,
              sessionCount: c.sessionCount ?? null,
              ratePerSession: c.ratePerSession ?? null,
              description: c.description,
            })),
          })
        }
      }

      await tx.payrollPeriod.update({
        where: { id: periodId },
        data: {
          status: PayrollPeriodStatus.PROCESSED,
          processedBy: meta.processedBy,
          processedAt: meta.processedAt,
        },
      })
    })
  }
}

// ================================================================
// OrganizationRepository
// ================================================================

export class OrganizationRepository {
  constructor(private readonly db: TenantPrismaClient) {}
  private get anyDb() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.db as any
  }

  async getOrganizationTimezone(ctx: TenantContext): Promise<string> {
    if (ctx.timezone) return ctx.timezone
    const org = await this.anyDb.organization.findUnique({
      where: { id: ctx.organizationId },
      select: { timezone: true },
    })
    return org?.timezone ?? 'Asia/Ho_Chi_Minh'
  }
}

// ================================================================
// PayrollRecordRepository
// ================================================================

export class PayrollRecordRepository {
  constructor(private readonly db: TenantPrismaClient) {}
  private get anyDb() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.db as any
  }

  /**
   * findOrCreate — idempotency: 1 giáo viên chỉ có 1 record/kỳ.
   * Nếu đã có → trả về record hiện có (không ghi đè).
   * Worker retry-safe.
   */
  async findOrCreate(
    ctx: TenantContext,
    data: {
      periodId: string
      teacherId: string
      totalAmount: number
      currency: string
      calculatedBy: string
    },
  ): Promise<{ record: PayrollRecord; created: boolean }> {
    const existing = (await this.anyDb.payrollRecord.findUnique({
      where: {
        organizationId_periodId_teacherId: {
          organizationId: ctx.organizationId,
          periodId: data.periodId,
          teacherId: data.teacherId,
        },
      },
    })) as unknown as PayrollRecord | null

    if (existing) return { record: existing, created: false }

    const record = (await this.anyDb.payrollRecord.create({
      data: {
        organizationId: ctx.organizationId,
        periodId: data.periodId,
        teacherId: data.teacherId,
        totalAmount: data.totalAmount,
        currency: data.currency,
        calculatedAt: new Date(),
        calculatedBy: data.calculatedBy,
      },
    })) as unknown as PayrollRecord

    return { record, created: true }
  }

  async updateTotal(_ctx: TenantContext, id: string, totalAmount: number): Promise<PayrollRecord> {
    return this.anyDb.payrollRecord.update({
      where: { id },
      data: { totalAmount },
    }) as unknown as PayrollRecord
  }

  async findByPeriod(ctx: TenantContext, periodId: string): Promise<PayrollRecord[]> {
    return this.anyDb.payrollRecord.findMany({
      where: { organizationId: ctx.organizationId, periodId },
      include: { components: true },
    }) as unknown as PayrollRecord[]
  }

  async findByTeacherAndPeriod(ctx: TenantContext, teacherId: string, periodId: string): Promise<PayrollRecord | null> {
    try {
      const rec = await this.anyDb.payrollRecord.findFirst({
        where: {
          organizationId: ctx.organizationId,
          periodId,
          OR: [{ staffProfileId: teacherId }, { instructorProfileId: teacherId }],
        },
        include: { components: true },
      })
      if (rec) return rec as unknown as PayrollRecord
    } catch {
      // Fallback for mock db
    }

    return this.anyDb.payrollRecord.findUnique({
      where: {
        organizationId_periodId_teacherId: {
          organizationId: ctx.organizationId,
          periodId,
          teacherId,
        },
      },
      include: { components: true },
    }) as unknown as PayrollRecord | null
  }
}

// ================================================================
// PayrollComponentRepository
// ================================================================

export class PayrollComponentRepository {
  constructor(private readonly db: TenantPrismaClient) {}
  private get anyDb() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.db as any
  }

  async createMany(ctx: TenantContext, recordId: string, components: ComponentDraft[]): Promise<PayrollComponent[]> {
    await this.anyDb.payrollComponent.createMany({
      data: components.map((c) => ({
        organizationId: ctx.organizationId,
        recordId,
        type: c.type,
        amount: c.amount,
        sessionCount: c.sessionCount ?? null,
        ratePerSession: c.ratePerSession ?? null,
        description: c.description,
      })),
    })

    return this.anyDb.payrollComponent.findMany({
      where: { recordId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'asc' },
    }) as unknown as PayrollComponent[]
  }

  async createOne(
    ctx: TenantContext,
    data: {
      recordId: string
      type: 'BASE_SALARY' | 'PER_SESSION' | 'ALLOWANCE'
      amount: number
      description: string
    },
  ): Promise<PayrollComponent> {
    return this.anyDb.payrollComponent.create({
      data: {
        organizationId: ctx.organizationId,
        recordId: data.recordId,
        type: data.type,
        amount: data.amount,
        description: data.description,
      },
    }) as unknown as PayrollComponent
  }

  async addAllowanceAtomic(
    ctx: TenantContext,
    data: {
      periodId: string
      recordId: string
      amount: number
      description: string
      actorId: string
    },
  ): Promise<{ component: PayrollComponent; newTotal: number }> {
    return withTenantContext(
      ctx.organizationId,
      async (tx) => {
        const period = await tx.payrollPeriod.findFirst({
          where: { id: data.periodId, organizationId: ctx.organizationId },
          select: { status: true },
        })
        if (!period || period.status === PayrollPeriodStatus.LOCKED) {
          throw new Error(`PAYROLL_PERIOD_NOT_MODIFIABLE: ${data.periodId}`)
        }

        const record = await tx.payrollRecord.findFirst({
          where: {
            id: data.recordId,
            organizationId: ctx.organizationId,
            periodId: data.periodId,
          },
          select: { id: true, totalAmount: true },
        })
        if (!record) throw new Error(`PayrollRecord not found: ${data.recordId}`)

        const component = await tx.payrollComponent.create({
          data: {
            organizationId: ctx.organizationId,
            recordId: data.recordId,
            type: 'ALLOWANCE',
            amount: data.amount,
            description: data.description,
          },
        })
        const updated = await tx.payrollRecord.update({
          where: { id: record.id },
          data: { totalAmount: { increment: data.amount } },
          select: { totalAmount: true },
        })

        await tx.auditLogBusiness.create({
          data: {
            organizationId: ctx.organizationId,
            entity: 'PayrollRecord',
            entityId: record.id,
            action: 'payroll_allowance_added',
            actorId: data.actorId,
            before: { totalAmount: Number(record.totalAmount) },
            after: { totalAmount: Number(updated.totalAmount) },
            metadata: {
              periodId: data.periodId,
              componentId: component.id,
              amount: data.amount,
              description: data.description,
            },
          },
        })

        return {
          component: component as unknown as PayrollComponent,
          newTotal: Number(updated.totalAmount),
        }
      },
      prisma,
    )
  }

  async findByRecord(ctx: TenantContext, recordId: string): Promise<PayrollComponent[]> {
    return this.anyDb.payrollComponent.findMany({
      where: { recordId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'asc' },
    }) as unknown as PayrollComponent[]
  }
}

// ================================================================
// SessionRepository (cross-domain DB access — § 14)
// ================================================================

/**
 * SessionRepository — query classSession table qua shared Prisma DB.
 *
 * Đây là CROSS-DOMAIN DB ACCESS (ARCHITECTURE.md § 14):
 * - payroll/ KHÔNG import @stuvin/class
 * - Nhưng query trực tiếp classSession table qua Prisma (shared DB)
 * - Khác với service-level call (attendance/ gọi isSessionValid() từ class/)
 * - Boundary giữ ở TypeScript package level, không phải DB level
 *
 * Query: ClassSession.status = COMPLETED, startsAt trong kỳ, có classScheduleId
 */
export class SessionRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  /**
   * findCompletedInPeriod — tìm tất cả buổi học COMPLETED trong kỳ lương.
   *
   * "COMPLETED" là điều kiện đúng cho PER_SESSION (không dùng AttendanceRecord):
   * → Độc lập với việc lễ tân có ghi điểm danh không
   * → Chính xác hơn: giáo viên đã dạy = admin đã mark COMPLETED
   *
   * ClassSession lưu classScheduleId (FK), cần query ClassSchedule.teacherId riêng.
   * Để tránh include type issue (Prisma chưa generate), dùng select pattern
   * với 2 queries: sessions + schedules batchload bằng scheduleIds.
   */
  async findCompletedInPeriod(
    ctx: TenantContext,
    periodStartUtc: Date,
    nextPeriodStartUtc: Date,
  ): Promise<SessionForPayroll[]> {
    // [1] Lấy sessions COMPLETED trong kỳ (local timezone boundary: [periodStartUtc, nextPeriodStartUtc))
    const sessions = (await this.db.classSession.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: 'COMPLETED' as const,
        startsAt: {
          gte: periodStartUtc,
          lt: nextPeriodStartUtc,
        },
      },
      select: {
        id: true,
        startsAt: true,
        overrideInstructorProfileId: true,
        classScheduleId: true,
      },
    })) as unknown as Array<{
      id: string
      startsAt: Date
      overrideInstructorProfileId?: string | null
      classScheduleId: string
    }>

    if (sessions.length === 0) return []

    // [2] Batch load schedules để lấy instructorProfileId
    const scheduleIds = [...new Set(sessions.map((s) => s.classScheduleId))]
    const schedules = (await this.db.classSchedule.findMany({
      where: {
        id: { in: scheduleIds },
        organizationId: ctx.organizationId,
      },
      select: { id: true, instructorProfileId: true },
    })) as unknown as Array<{
      id: string
      instructorProfileId?: string | null
    }>

    const scheduleMap = new Map(schedules.map((s) => [s.id, s.instructorProfileId ?? '']))

    return sessions.map((s) => {
      const scheduleInstructorId = scheduleMap.get(s.classScheduleId) ?? ''
      const overrideInstructorId = s.overrideInstructorProfileId ?? null
      return {
        id: s.id,
        startsAt: s.startsAt,
        overrideTeacherId: overrideInstructorId,
        scheduleTeacherId: scheduleInstructorId,
        overrideInstructorProfileId: overrideInstructorId,
        scheduleInstructorProfileId: scheduleInstructorId,
      }
    })
  }
}

// ================================================================
// Factory — tạo tất cả repositories từ 1 ctx
// ================================================================

export function createPayrollRepositories(ctx: TenantContext) {
  const db = createTenantDb(ctx.organizationId)
  return {
    payConfig: new TeacherPayConfigRepository(db),
    period: new PayrollPeriodRepository(db),
    record: new PayrollRecordRepository(db),
    component: new PayrollComponentRepository(db),
    session: new SessionRepository(db),
  }
}
