/**
 * teacher.policies.ts — Business rules and permission policies for Teacher domain
 *
 * Rule: This is where domain-specific business rules live.
 * NOT for generic permission check (that's PermissionEngine in packages/auth).
 * Use this for domain invariants: "teacher ON_LEAVE cannot be assigned to a new class".
 */

import type { Teacher } from './teacher.types.ts'
import type { TenantContext } from './teacher.types.ts'
import type { PermissionEngine } from '@stuvin/auth'

export class TeacherPolicies {
  constructor(private readonly permissionEngine: PermissionEngine) {}

  // ----------------------------------------------------------------
  // Permission checks — always use permissionKey, NOT role directly
  // ----------------------------------------------------------------

  async requireRead(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'teacher.read')
  }

  async requireWrite(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'teacher.write')
  }

  async requireDelete(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'teacher.delete')
  }

  // ----------------------------------------------------------------
  // Business invariants
  // ----------------------------------------------------------------

  /**
   * Validate that a teacher can be soft-deleted.
   * Business rule: teacher với status ON_LEAVE hoặc INACTIVE có thể xóa.
   * Teacher ACTIVE nên chuyển sang INACTIVE trước (khuyến nghị) nhưng không bắt buộc.
   *
   * TODO Phase 2 (class domain): kiểm tra teacher có đang được phân công lịch học trong tương lai không.
   * Hiện tại cho phép xóa — soft delete luôn an toàn.
   */
  async canDelete(_teacher: Teacher): Promise<{ allowed: boolean; reason?: string }> {
    // TODO Phase 2: check active class assignments via Event Bus query
    return { allowed: true }
  }

  /**
   * Teacher Status Transition Rules
   * ---------------------------------
   * ACTIVE    -> ON_LEAVE   : cho phép — đang dạy, xin nghỉ phép tạm thời
   * ACTIVE    -> INACTIVE   : cho phép — nghỉ việc / chấm dứt hợp tác
   * ON_LEAVE  -> ACTIVE     : cho phép — hết phép, quay lại dạy
   * ON_LEAVE  -> INACTIVE   : cho phép — đang nghỉ phép thì nghỉ việc luôn
   * INACTIVE  -> ACTIVE     : cho phép — thuê lại (rehire), coi như quay lại chính thức
   * INACTIVE  -> ON_LEAVE   : KHÔNG cho phép — "nghỉ phép" chỉ có nghĩa khi đang là
   *                           nhân viên hoạt động. Nếu cần sửa lỗi đánh dấu nhầm
   *                           INACTIVE, chuyển thẳng về ACTIVE (rehire), không đi
   *                           qua ON_LEAVE.
   *
   * Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06.
   * Nếu cần đổi rule này, phải cập nhật đồng thời cả bảng này và
   * ARCHITECTURE.md § Business Rules.
   */
  isValidStatusTransition(from: string, to: string): boolean {
    const allowed: Record<string, string[]> = {
      ACTIVE: ['ON_LEAVE', 'INACTIVE'],
      ON_LEAVE: ['ACTIVE', 'INACTIVE'],
      INACTIVE: ['ACTIVE'],
    }
    return allowed[from]?.includes(to) ?? false
  }

  /**
   * Check quota: can this organization add another teacher?
   * Enforced at service layer, NOT just UI.
   */
  async checkTeacherQuota(
    _ctx: TenantContext,
    _currentCount: number,
    _limit: number,
  ): Promise<void> {
    // TODO Phase 2: integrate with UsageCounter from packages/db
    // Throw QuotaExceededError if currentCount >= limit
  }
}
