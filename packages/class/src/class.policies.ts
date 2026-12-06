/**
 * class.policies.ts — Business rules and permission policies for Class domain
 *
 * Rule: This is where domain-specific business rules live.
 * NOT for generic permission check (that's PermissionEngine in packages/auth).
 *
 * ClassSchedule Status Transition Rules
 * -----------------------------------------
 * SCHEDULED → ONGOING   : cho phép — lớp đã bắt đầu
 * SCHEDULED → CANCELLED : cho phép — hủy trước khi bắt đầu
 * ONGOING   → COMPLETED : cho phép — lớp đã kết thúc bình thường
 * ONGOING   → CANCELLED : cho phép — hủy khẩn cấp khi đang diễn ra
 * COMPLETED → *         : KHÔNG cho phép — terminal state
 * CANCELLED → *         : KHÔNG cho phép — terminal state (tạo lớp mới nếu cần)
 *
 * Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06.
 * Nếu cần đổi rule này, phải cập nhật đồng thời cả bảng này và
 * ARCHITECTURE.md § 12 Business Rules.
 */

import type { ClassSchedule, Enrollment, TenantContext } from './class.types.ts'
import type { PermissionEngine } from '@stuvin/auth'

export class ClassPolicies {
  constructor(private readonly permissionEngine: PermissionEngine) {}

  // ----------------------------------------------------------------
  // Permission checks — always use permissionKey, NOT role directly
  // ----------------------------------------------------------------

  async requireRead(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'class.read')
  }

  async requireWrite(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'class.write')
  }

  async requireDelete(ctx: TenantContext): Promise<void> {
    await this.permissionEngine.require(ctx, 'class.delete')
  }

  // ----------------------------------------------------------------
  // Business invariants
  // ----------------------------------------------------------------

  /**
   * Validate ClassSchedule status transition.
   * COMPLETED và CANCELLED là terminal states — không thể thay đổi.
   */
  isValidScheduleStatusTransition(from: string, to: string): boolean {
    const allowed: Record<string, string[]> = {
      SCHEDULED: ['ONGOING', 'CANCELLED'],
      ONGOING: ['COMPLETED', 'CANCELLED'],
      COMPLETED: [], // terminal — không cho phép bất kỳ transition nào
      CANCELLED: [], // terminal — không cho phép bất kỳ transition nào
    }
    return allowed[from]?.includes(to) ?? false
  }

  /**
   * Check nếu lớp còn chỗ để đăng ký thêm.
   * Trả về { canEnroll: true } nếu maxCapacity null (không giới hạn)
   * hoặc currentCount < maxCapacity.
   * Trả về { canEnroll: false, waitlist: true } nếu đầy chỗ — caller quyết định có cho vào waitlist không.
   */
  canEnroll(
    classSchedule: ClassSchedule,
    currentEnrollmentCount: number,
  ): { canEnroll: boolean; waitlist: boolean } {
    if (classSchedule.status !== 'SCHEDULED' && classSchedule.status !== 'ONGOING') {
      return { canEnroll: false, waitlist: false }
    }

    if (classSchedule.maxCapacity === null || classSchedule.maxCapacity === undefined) {
      return { canEnroll: true, waitlist: false } // không giới hạn
    }

    if (currentEnrollmentCount < classSchedule.maxCapacity) {
      return { canEnroll: true, waitlist: false }
    }

    const isWaitlistEnabled = (classSchedule as any).enableWaitlist === true
    return { canEnroll: false, waitlist: isWaitlistEnabled }
  }

  /**
   * Validate nếu có thể soft-delete lớp học.
   * Lớp ONGOING hoặc COMPLETED không nên xóa — nên dùng CANCEL thay thế.
   */
  canDelete(classSchedule: ClassSchedule): { allowed: boolean; reason?: string } {
    if (classSchedule.status === 'ONGOING') {
      return {
        allowed: false,
        reason: 'Cannot delete an ONGOING class. Cancel it first.',
      }
    }
    if (classSchedule.status === 'COMPLETED') {
      return {
        allowed: false,
        reason: 'Cannot delete a COMPLETED class. Completed classes are permanent records.',
      }
    }
    return { allowed: true }
  }

  /**
   * Enrollment Status Transition Rules
   * -------------------------------------------
   * ACTIVE     → WAITLISTED  : KHÔNG cho phép — nếu lớp đầy, enrollment đã không được tạo
   *                             ở trạng thái ACTIVE ngay từ đầu. Không có path downgrade.
   * ACTIVE     → CANCELLED   : cho phép — học viên tự hủy hoặc admin hủy
   * ACTIVE     → COMPLETED   : cho phép — kết thúc khóa học (thường set tự động khi lớp COMPLETED)
   * WAITLISTED → ACTIVE      : cho phép — WaitlistPromoted (khi có chỗ trống)
   * WAITLISTED → CANCELLED   : cho phép — học viên hủy trong khi chờ
   * WAITLISTED → COMPLETED   : KHÔNG cho phép — không thể hoàn thành khi chưa được xếp vào lớp
   * CANCELLED  → *           : KHÔNG cho phép — terminal state.
   *                            Lý do: CANCELLED gắn với thời điểm hủy (cancelledAt, cancelledBy)
   *                            là bản ghi kế toán — không thể sửa lại. Muốn học lại phải tạo
   *                            Enrollment mới (có thể liên kết membership/gói khác).
   * COMPLETED  → *           : KHÔNG cho phép — terminal state.
   *                            Lý do: Enrollment COMPLETED là bằng chứng học viên đã hoàn thành
   *                            — ảnh hưởng tới payroll giáo viên, certificate, lịch sử học.
   *                            Không thể hoàn tác sau khi đã phát sinh nghiệp vụ tài chính.
   *
   * Quyết định nghiệp vụ xác nhận bởi founder ngày 2026-08-06.
   * Nếu cần đổi rule này, phải cập nhật ARCHITECTURE.md § 12 Business Rules đồng thời.
   */
  canCancelEnrollment(enrollment: Enrollment): { allowed: boolean; reason?: string } {
    if (enrollment.status === 'COMPLETED' || enrollment.status === 'ATTENDED') {
      return {
        allowed: false,
        reason: `Cannot cancel a ${enrollment.status} enrollment. ${enrollment.status} is a permanent record.`,
      }
    }
    if (
      enrollment.status === 'CANCELLED' ||
      enrollment.status === 'CANCELLED_EARLY' ||
      enrollment.status === 'CANCELLED_LATE' ||
      enrollment.status === 'CANCELLED_BY_STUDIO'
    ) {
      return {
        allowed: false,
        reason: 'Enrollment is already CANCELLED. Create a new Enrollment if the student wants to re-enroll.',
      }
    }
    return { allowed: true }
  }
}
