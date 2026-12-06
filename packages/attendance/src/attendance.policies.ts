/**
 * attendance.policies.ts
 *
 * Business rules / policy checks cho Attendance domain.
 *
 * QUAN TRỌNG — phân biệt 2 loại "khóa" trong hệ thống:
 *
 * 1. ADMINISTRATIVE LOCK (class domain):
 *    ClassSession.status = CANCELLED hoặc COMPLETED
 *    → Buổi học đã bị hủy hoặc kết thúc về mặt hành chính
 *    → Check qua class/isSessionValid() TRƯỚC khi vào attendance/
 *    → Không phải trách nhiệm của attendance.policies.ts
 *
 * 2. FINANCIAL LOCK (attendance domain — nội bộ):
 *    AttendanceRecord.lockedAt !== null
 *    → Payroll đã tính lương dựa trên bản ghi này
 *    → Không được sửa, cần quy trình "payroll amendment" (Phase 4)
 *    → ĐÂY mới là trách nhiệm của canModifyRecord()
 *
 * Phân biệt rõ 2 lý do trong discriminated union để UI hiển thị đúng thông báo.
 */

import type { AttendanceRecord, RecordLockability, TenantContext } from './attendance.types.ts'

export class AttendancePolicies {
  // ----------------------------------------------------------------
  // Permission gates — check tại tầng gọi (attendance/ service)
  // Xem ARCHITECTURE.md § 12: permission thuộc về caller
  // ----------------------------------------------------------------

  requireRead(ctx: TenantContext): void {
    if (!ctx.permissions.includes('attendance.read')) {
      throw new Error(
        `Permission denied: 'attendance.read' required (role: ${ctx.role})`,
      )
    }
  }

  requireWrite(ctx: TenantContext): void {
    if (!ctx.permissions.includes('attendance.write')) {
      throw new Error(
        `Permission denied: 'attendance.write' required (role: ${ctx.role})`,
      )
    }
  }

  /**
   * requireLock — quyền đặc biệt chỉ dành cho payroll admin / system
   * để khóa bản ghi sau khi đã tính lương.
   * Không phải lễ tân hay giáo viên thường có quyền này.
   */
  requireLock(ctx: TenantContext): void {
    if (
      !ctx.permissions.includes('attendance.lock') &&
      !ctx.permissions.includes('payroll.write')
    ) {
      throw new Error(
        `Permission denied: 'attendance.lock' or 'payroll.write' required (role: ${ctx.role})`,
      )
    }
  }

  // ----------------------------------------------------------------
  // Business rule: có thể sửa bản ghi này không?
  //
  // Trả về RecordLockability (discriminated union) thay vì throw ngay —
  // để caller (service) có thể format thông báo lỗi phù hợp với context.
  //
  // Chỉ check FINANCIAL LOCK (lockedAt).
  // Administrative lock (session CANCELLED/COMPLETED) đã được check
  // trước đó qua isSessionValid() từ class/ domain.
  // ----------------------------------------------------------------

  canModifyRecord(
    record: Pick<AttendanceRecord, 'lockedAt'> & Partial<Pick<AttendanceRecord, 'lockedBy'>>,
  ): RecordLockability {
    if (record.lockedAt !== null && record.lockedAt !== undefined) {
      return {
        modifiable: false,
        reason: 'FINANCIAL_LOCK',
        lockedAt: record.lockedAt,
        lockedBy: record.lockedBy ?? 'unknown',
      }
    }
    return { modifiable: true }
  }

  /**
   * canLockRecord — record đã bị lock chưa? (idempotency check)
   * Nếu đã lock rồi thì skip, không throw error — lock là idempotent.
   */
  isAlreadyLocked(record: Pick<AttendanceRecord, 'lockedAt'>): boolean {
    return record.lockedAt !== null && record.lockedAt !== undefined
  }
}
