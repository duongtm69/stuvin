/**
 * teacher.service.ts — Business logic for the Teacher domain
 *
 * Pattern (follow this for ALL domain services):
 * 1. Check permission (via policies)
 * 2. Validate input (via Zod schema)
 * 3. Execute business logic (via repository)
 * 4. Publish domain event (via event publisher)
 * 5. Return result
 *
 * Rule: NO direct imports from other domain packages.
 * Cross-domain effects happen via events in step 4.
 *
 * QUAN TRỌNG — Status changes:
 * Khi teacher thay đổi status, publishStatusChanged() phải được gọi ngay sau khi update DB.
 * Subscriber (payroll, class) phải nhận event và invalidate cache ngay lập tức.
 * Không được phụ thuộc vào TTL để đảm bảo tính nhất quán.
 */

import type {
  TenantContext,
  CreateTeacherInput,
  UpdateTeacherInput,
  ListTeachersInput,
  TeacherAssignability,
} from './teacher.types.ts'
import type { TeacherRepository } from './teacher.repository.ts'
import type { TeacherPolicies } from './teacher.policies.ts'
import type { TeacherEventPublisher } from './teacher.events.ts'
import {
  createTeacherSchema,
  updateTeacherSchema,
  listTeachersSchema,
} from './teacher.validator.ts'

export class TeacherService {
  constructor(
    private readonly repo: TeacherRepository,
    private readonly policies: TeacherPolicies,
    private readonly events: TeacherEventPublisher,
  ) {}

  // ----------------------------------------------------------------
  // READ operations
  // ----------------------------------------------------------------

  async getTeacher(ctx: TenantContext, id: string) {
    await this.policies.requireRead(ctx)
    const teacher = await this.repo.findById(ctx, id)
    if (!teacher) throw new Error(`Teacher not found: ${id}`)
    return teacher
  }

  async listTeachers(ctx: TenantContext, input: ListTeachersInput) {
    await this.policies.requireRead(ctx)
    const validated = listTeachersSchema.parse(input)
    const safe = Object.fromEntries(
      Object.entries(validated).filter(([, v]) => v !== undefined),
    ) as unknown as ListTeachersInput
    return this.repo.findMany(ctx, safe)
  }

  /**
   * isTeacherAssignable — nguồn sự thật duy nhất cho câu hỏi:
   * "Giáo viên này có khả dụng để được phân công lớp không?"
   *
   * PUBLIC API — export từ index.ts để domain khác (class/) gọi trực tiếp.
   * Domain class/ KHÔNG được tự viết raw query kiểm tra status === 'ACTIVE',
   * vì logic đó thuộc về teacher domain (xem ARCHITECTURE.md § 12 Business Rules).
   *
   * Điều kiện: teacher tồn tại (chưa bị xóa) VÀ status === 'ACTIVE'.
   * ON_LEAVE và INACTIVE đều không được phân công — dù ON_LEAVE có thể quay lại,
   * việc xếp lớp trước vẫn cần phê duyệt rõ ràng từ trạng thái ACTIVE.
   *
   * Kiểu trả về dùng discriminated union để caller (class/, UI) có thể
   * hiển thị đúng thông báo:
   *   NOT_FOUND  → "Giáo viên không tồn tại trong tổ chức này"
   *   INACTIVE   → "Giáo viên đã ngừng hợp tác — không thể xếp lịch mới"
   *   ON_LEAVE   → "Giáo viên đang nghỉ phép — khi quay lại mới có thể xếp lớp"
   * KHÔNG có permission gate trong hàm này — chủ đích (xem ARCHITECTURE.md § 12).
   * Lý do: đây là internal contract giữa class/ và teacher/, không phải public API.
   * Permission (class.write) đã được check tại ClassService trước khi gọi hàm này.
   * Thêm teacher.read check vào đây sẽ gây cross-domain permission confusion.
   */
  async isTeacherAssignable(
    ctx: TenantContext,
    teacherId: string,
  ): Promise<TeacherAssignability> {
    const teacher = await this.repo.findById(ctx, teacherId)

    if (!teacher) {
      return { assignable: false, reason: 'NOT_FOUND' }
    }

    if (teacher.status === 'INACTIVE') {
      return { assignable: false, reason: 'INACTIVE' }
    }

    if (teacher.status === 'ON_LEAVE') {
      return { assignable: false, reason: 'ON_LEAVE' }
    }

    return { assignable: true }
  }

  // ----------------------------------------------------------------
  // WRITE operations
  // ----------------------------------------------------------------

  async createTeacher(ctx: TenantContext, input: CreateTeacherInput) {
    // 1. Permission check
    await this.policies.requireWrite(ctx)

    // 2. Quota check (enforced at service, not just UI)
    const currentCount = await this.repo.countByOrganization(ctx)
    await this.policies.checkTeacherQuota(ctx, currentCount, Infinity) // TODO: get real limit

    // 3. Validate input
    const raw = createTeacherSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(raw).filter(([, v]) => v !== undefined),
    ) as unknown as CreateTeacherInput

    // 4. Persist
    const teacher = await this.repo.create(ctx, data)

    // 5. Publish domain event
    await this.events.publishCreated({
      teacherId: teacher.id,
      organizationId: ctx.organizationId,
      fullName: teacher.fullName,
      createdAt: teacher.createdAt,
    })

    return teacher
  }

  async updateTeacher(ctx: TenantContext, id: string, input: UpdateTeacherInput) {
    // 1. Permission
    await this.policies.requireWrite(ctx)

    // 2. Validate
    const rawData = updateTeacherSchema.parse(input)
    const data = Object.fromEntries(
      Object.entries(rawData).filter(([, v]) => v !== undefined),
    ) as unknown as UpdateTeacherInput

    // 3. Capture before state for audit + status change detection
    const before = await this.repo.findById(ctx, id)
    if (!before) throw new Error(`Teacher not found: ${id}`)

    // 4. Validate status transition (if status is being changed)
    if (data.status && data.status !== before.status) {
      const valid = this.policies.isValidStatusTransition(before.status, data.status)
      if (!valid) {
        throw new Error(
          `Invalid status transition: ${before.status} → ${data.status}. ` +
          `Allowed: ACTIVE→(INACTIVE|ON_LEAVE), ON_LEAVE→(ACTIVE|INACTIVE), INACTIVE→ACTIVE`,
        )
      }
    }

    // 5. Update
    const after = await this.repo.update(ctx, id, data)

    // 6. Publish events
    await this.events.publishUpdated({
      teacherId: id,
      organizationId: ctx.organizationId,
      updatedBy: ctx.userId,
      changedFields: Object.keys(data),
      before: before as unknown as Record<string, unknown>,
      after: after as unknown as Record<string, unknown>,
    })

    // 7. Nếu status thay đổi → bắn thêm TeacherStatusChangedEvent ngay lập tức
    // Subscriber (payroll, class) phải xử lý ngay, không dựa vào TTL.
    if (data.status && data.status !== before.status) {
      await this.events.publishStatusChanged({
        teacherId: id,
        organizationId: ctx.organizationId,
        oldStatus: before.status,
        newStatus: data.status,
        changedBy: ctx.userId,
      })
    }

    return after
  }

  async deleteTeacher(ctx: TenantContext, id: string) {
    // 1. Permission
    await this.policies.requireDelete(ctx)

    // 2. Business rule check
    const teacher = await this.repo.findById(ctx, id)
    if (!teacher) throw new Error(`Teacher not found: ${id}`)

    const { allowed, reason } = await this.policies.canDelete(teacher)
    if (!allowed) throw new Error(`Cannot delete teacher: ${reason}`)

    // 3. Soft delete
    const deleted = await this.repo.softDelete(ctx, id)

    // 4. Publish event — class/payroll/notification/audit subscribe and react
    await this.events.publishDeleted({
      teacherId: id,
      organizationId: ctx.organizationId,
      deletedBy: ctx.userId,
      deletedAt: deleted.deletedAt!,
    })

    return deleted
  }
}
