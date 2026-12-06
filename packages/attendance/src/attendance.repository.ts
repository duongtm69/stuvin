/**
 * attendance.repository.ts
 *
 * Data access layer cho Attendance domain.
 *
 * NGUYÊN TẮC bắt buộc (giống mọi domain trong codebase):
 *   1. organizationId LUÔN lấy từ ctx, không bao giờ từ user input
 *   2. Mọi query đều filter theo organizationId (tenant isolation)
 *   3. Soft delete: set deletedAt/deletedBy, không dùng DELETE SQL
 *   4. tenant-client.ts đã inject organizationId tự động nếu dùng createTenantDb(),
 *      nhưng repository vẫn luôn truyền rõ ràng để tránh nhầm lẫn khi không dùng tenant client
 */

import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import type {
  TenantContext,
  AttendanceRecord,
  AttendanceStatus,
} from './attendance.types.ts'

// ----------------------------------------------------------------
// Internal create/update input types (không expose ra ngoài)
// ----------------------------------------------------------------
export interface CreateRecordData {
  classSessionId: string
  /** classScheduleId không lưu vào AttendanceRecord — chỉ dùng để validate enrollment ở service */
  studentId?: string | undefined
  customerProfileId?: string | undefined
  enrollmentId?: string | null | undefined
  checkInTime?: Date | null | undefined
  checkInMethod?: string | null | undefined
  status: AttendanceStatus
  note?: string | null | undefined
  temperature?: number | null | undefined
  recordedBy: string
}

export interface UpdateRecordData {
  status?: AttendanceStatus | undefined
  enrollmentId?: string | null | undefined
  checkInTime?: Date | null | undefined
  checkInMethod?: string | null | undefined
  note?: string | null | undefined
  temperature?: number | null | undefined
  lastModifiedBy?: string | undefined
}

export interface LockRecordData {
  lockedAt: Date
  lockedBy: string
}

export class AttendanceRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  // ----------------------------------------------------------------
  // Core queries
  // ----------------------------------------------------------------

  async findById(ctx: TenantContext, id: string): Promise<AttendanceRecord | null> {
    return this.db.attendanceRecord.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    })
  }

  /**
   * findIncludingDeletedForRestore — dedicated lookup cho guard logic create/update/restore.
   * Cho phép tìm cả bản ghi đã soft-deleted nhằm restore,
   * tránh gây lỗi P2002 Unique Constraint Conflict khi gọi createRecord.
   */
  async findIncludingDeletedForRestore(
    ctx: TenantContext,
    classSessionId: string,
    studentId: string,
  ): Promise<AttendanceRecord | null> {
    return this.db.attendanceRecord.findFirst({
      where: {
        classSessionId,
        organizationId: ctx.organizationId,
        customerProfileId: studentId,
      },
    })
  }

  /** Alias cho backward compatibility */
  async findExistingRecord(
    ctx: TenantContext,
    classSessionId: string,
    studentId: string,
  ) {
    return this.findIncludingDeletedForRestore(ctx, classSessionId, studentId)
  }

  /**
   * findSessionAttendance — lấy toàn bộ bản ghi điểm danh chưa xóa của 1 buổi học.
   * Dùng cho: hiển thị danh sách điểm danh, tính thống kê, payroll/.
   */
  async findSessionAttendance(
    ctx: TenantContext,
    classSessionId: string,
  ): Promise<Array<AttendanceRecord & { studentName?: string | undefined }>> {
    const records = await this.db.attendanceRecord.findMany({
      where: { classSessionId, organizationId: ctx.organizationId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    })

    const customerProfileIds = [
      ...new Set(records.map((r) => r.customerProfileId).filter(Boolean)),
    ] as string[]

    const customerProfiles =
      customerProfileIds.length > 0 && (this.db as any).customerProfile
        ? await (this.db as any).customerProfile.findMany({
            where: {
              organizationId: ctx.organizationId,
              id: { in: customerProfileIds },
              deletedAt: null,
            },
            select: { id: true, fullName: true },
          })
        : []

    const nameMap = new Map<string, string>(
      customerProfiles.map((s: { id: string; fullName: string }) => [s.id, s.fullName]),
    )

    return records.map((r) => ({
      ...r,
      studentName: nameMap.get(r.customerProfileId || ''),
    }))
  }

  /**
   * findStudentAttendance — lịch sử điểm danh của 1 học viên.
   * Dùng cho: profile học viên, báo cáo chuyên cần.
   */
  async findStudentAttendance(
    ctx: TenantContext,
    studentId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<AttendanceRecord[]> {
    return this.db.attendanceRecord.findMany({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
        customerProfileId: studentId,
      },
      orderBy: { createdAt: 'desc' },
      take: options?.limit ?? 50,
      skip: options?.offset ?? 0,
    })
  }

  // ----------------------------------------------------------------
  // Write operations
  // ----------------------------------------------------------------

  async createRecord(
    ctx: TenantContext,
    data: CreateRecordData,
  ): Promise<AttendanceRecord> {
    const customerProfileId = data.customerProfileId ?? data.studentId

    return this.db.attendanceRecord.create({
      data: {
        organizationId: ctx.organizationId,
        classSessionId: data.classSessionId,
        customerProfileId: customerProfileId!,
        status: data.status,
        recordedBy: data.recordedBy,
        ...(data.enrollmentId !== undefined ? { enrollmentId: data.enrollmentId } : {}),
        ...(data.checkInTime !== undefined ? { checkInTime: data.checkInTime } : {}),
        ...(data.checkInMethod !== undefined ? { checkInMethod: data.checkInMethod as any } : {}),
        ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
      },
    })
  }

  async updateRecord(
    ctx: TenantContext,
    id: string,
    data: UpdateRecordData,
  ): Promise<AttendanceRecord> {
    return this.db.attendanceRecord.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.enrollmentId !== undefined ? { enrollmentId: data.enrollmentId } : {}),
        ...(data.checkInTime !== undefined ? { checkInTime: data.checkInTime } : {}),
        ...(data.checkInMethod !== undefined ? { checkInMethod: data.checkInMethod as any } : {}),
        ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(data.lastModifiedBy !== undefined ? { lastModifiedBy: data.lastModifiedBy } : {}),
      },
    })
  }

  async restoreRecord(
    ctx: TenantContext,
    id: string,
    data: UpdateRecordData,
  ): Promise<AttendanceRecord> {
    return this.db.attendanceRecord.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.enrollmentId !== undefined ? { enrollmentId: data.enrollmentId } : {}),
        ...(data.checkInTime !== undefined ? { checkInTime: data.checkInTime } : {}),
        ...(data.checkInMethod !== undefined ? { checkInMethod: data.checkInMethod as any } : {}),
        ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(data.lastModifiedBy !== undefined ? { lastModifiedBy: data.lastModifiedBy } : {}),
        deletedAt: null,
        deletedBy: null,
      },
    })
  }

  /**
   * lockRecord — set lockedAt + lockedBy.
   * Chỉ được gọi bởi payroll/ workflow (Phase 3).
   * Một khi locked, record KHÔNG được update thêm
   * nếu không đi qua "payroll amendment" workflow.
   */
  async lockRecord(
    ctx: TenantContext,
    id: string,
    data: LockRecordData,
  ): Promise<AttendanceRecord> {
    return this.db.attendanceRecord.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        lockedAt: data.lockedAt,
        lockedBy: data.lockedBy,
      },
    })
  }

  /**
   * lockSessionRecords — lock tất cả bản ghi của 1 buổi học.
   * Dùng bởi lockSessionAttendance() trong service sau khi payroll xử lý.
   * Trả về số bản ghi đã lock (dùng cho event payload).
   */
  async lockSessionRecords(
    ctx: TenantContext,
    classSessionId: string,
    lockedAt: Date,
    lockedBy: string,
  ): Promise<number> {
    const result = await this.db.attendanceRecord.updateMany({
      where: {
        classSessionId,
        organizationId: ctx.organizationId,
        lockedAt: null, // Chỉ lock những record chưa bị lock (idempotent)
        deletedAt: null,
      },
      data: { lockedAt, lockedBy },
    })
    return result.count
  }

  async findSessionWithSchedule(ctx: TenantContext, classSessionId: string) {
    let session = await this.db.classSession.findFirst({
      where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
    })

    if (!session && typeof withTenantContext === 'function') {
      session = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.classSession.findFirst({
          where: { id: classSessionId, organizationId: ctx.organizationId, deletedAt: null },
        })
      }).catch(() => null)
    }

    if (!session) return null

    let classSchedule: { id: string; locationId: string | null; status: string } | null = null
    if (session.classScheduleId) {
      classSchedule = await this.db.classSchedule.findFirst({
        where: { id: session.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
        select: {
          id: true,
          locationId: true,
          status: true,
        },
      })
      if (!classSchedule && typeof withTenantContext === 'function') {
        classSchedule = await withTenantContext(ctx.organizationId, async (tx) => {
          return tx.classSchedule.findFirst({
            where: { id: session.classScheduleId, organizationId: ctx.organizationId, deletedAt: null },
            select: {
              id: true,
              locationId: true,
              status: true,
            },
          })
        }).catch(() => null)
      }
    }

    return {
      ...session,
      classSchedule,
    }
  }

  async findCustomerStudentIds(ctx: TenantContext, userId: string): Promise<string[]> {
    let profile = await this.db.customerProfile.findFirst({
      where: { userId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    })

    if (!profile && typeof withTenantContext === 'function') {
      profile = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.customerProfile.findFirst({
          where: { userId, organizationId: ctx.organizationId, deletedAt: null },
          select: { id: true },
        })
      }).catch(() => null)
    }

    if (!profile) return []

    const authorizedIds = new Set<string>([profile.id])

    // Query CustomerRelationship (new canonical model)
    if ((this.db as any).customerRelationship) {
      const relationships = await (this.db as any).customerRelationship.findMany({
        where: {
          customerId: profile.id,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        select: { relatedCustomerId: true },
      })
      for (const r of relationships) {
        if (r.relatedCustomerId) authorizedIds.add(r.relatedCustomerId)
      }
    }

    return Array.from(authorizedIds)
  }

  async isFeatureFlagEnabled(organizationId: string, key: string): Promise<boolean> {
    const dbWithFlags = this.db as unknown as {
      featureFlag?: {
        findFirst: (args: { where: { organizationId: string; key: string } }) => Promise<{ enabled: boolean } | null>
      }
    }
    let flag = await dbWithFlags.featureFlag?.findFirst({
      where: { organizationId, key },
    })
    if (!flag && typeof withTenantContext === 'function') {
      flag = await withTenantContext(organizationId, async (tx) => {
        return tx.featureFlag.findFirst({
          where: { organizationId, key },
        })
      }).catch(() => null)
    }
    return flag ? flag.enabled : true
  }

  async acquireAdvisoryLock(lockString: string): Promise<void> {
    const rawDb = this.db as unknown as {
      $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown>
    }
    if (typeof rawDb.$executeRawUnsafe === 'function') {
      await rawDb.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, lockString).catch(() => {
        // Non-Postgres fallback
      })
    }
  }

  async withTransaction<T>(
    fn: (repo: AttendanceRepository, tx: TenantPrismaClient) => Promise<T>,
    organizationId?: string,
  ): Promise<T> {
    const txDb = this.db as unknown as {
      $transaction?: (
        callback: (tx: TenantPrismaClient) => Promise<T>,
        options?: { maxWait?: number; timeout?: number },
      ) => Promise<T>
    }
    if (typeof txDb.$transaction === 'function') {
      return txDb.$transaction(
        async (tx: TenantPrismaClient) => {
          if (organizationId && typeof (tx as any).$executeRawUnsafe === 'function') {
            await (tx as any).$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId).catch(() => {})
          }
          const txRepo = new AttendanceRepository(tx)
          return fn(txRepo, tx)
        },
        {
          maxWait: 20000,
          timeout: 20000,
        },
      )
    }
    return fn(this, this.db)
  }

  async softDelete(ctx: TenantContext, id: string): Promise<AttendanceRecord> {
    return this.db.attendanceRecord.update({
      where: { id, organizationId: ctx.organizationId },
      data: { deletedAt: new Date(), deletedBy: ctx.userId },
    })
  }
}
