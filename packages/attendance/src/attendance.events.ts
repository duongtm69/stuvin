/**
 * attendance.events.ts — Domain Events for the Attendance domain
 *
 * Events:
 *   attendance.recorded  → khi status thay đổi (mới tạo hoặc cập nhật)
 *   attendance.locked    → khi payroll/ lock bản ghi (Phase 3+)
 *
 * QUAN TRỌNG — Idempotency:
 *   AttendanceRecordedEvent chỉ được publish khi oldStatus !== newStatus.
 *   Logic này nằm ở AttendanceService.recordAttendance(), KHÔNG phải ở đây.
 *   Publisher chỉ publish unconditionally — caller quyết định có gọi không.
 *
 *   Lý do: payroll/ subscribe event này để tính lương.
 *   Publish trùng (double-click, client retry) = tính lương trùng = lỗi tài chính thật.
 *
 * Subscribers dự kiến:
 *   AttendanceRecordedEvent → audit/, (payroll/ Phase 3 — subscribe để trigger tính lương)
 *   AttendanceLockedEvent   → audit/, notification/ (báo admin biết lock đã xảy ra)
 */

import type { EventBus } from '@stuvin/events'
import { z } from 'zod'

// ----------------------------------------------------------------
// Zod schemas for payloads
// ----------------------------------------------------------------

const attendanceStatusZ = z.enum(['PENDING', 'PRESENT', 'ABSENT', 'LATE', 'EXCUSED'])

export const AttendanceRecordedPayload = z.object({
  attendanceRecordId: z.string(),
  classSessionId: z.string(),
  classScheduleId: z.string(),
  studentId: z.string().optional(),
  customerProfileId: z.string().optional(),
  organizationId: z.string(),
  /**
   * oldStatus: null nghĩa là bản ghi mới được tạo (không có trạng thái cũ).
   * Payload mang cả 2 giá trị để subscriber (audit, payroll) phân biệt:
   *   - null → PRESENT: lần đầu điểm danh
   *   - PRESENT → ABSENT: sửa sau điểm danh ban đầu
   */
  oldStatus: attendanceStatusZ.nullable(),
  newStatus: attendanceStatusZ,
  recordedBy: z.string(),
})

export const AttendanceLockedPayload = z.object({
  classSessionId: z.string(),
  organizationId: z.string(),
  lockedBy: z.string(),
  lockedAt: z.date(),
  /** Số bản ghi bị lock — để audit biết scope */
  recordCount: z.number().int().nonnegative(),
})

// ----------------------------------------------------------------
// Event name constants
// ----------------------------------------------------------------
export const ATTENDANCE_EVENTS = {
  RECORDED: 'attendance.recorded',
  LOCKED: 'attendance.locked',
} as const

export type AttendanceEventName = (typeof ATTENDANCE_EVENTS)[keyof typeof ATTENDANCE_EVENTS]

// ----------------------------------------------------------------
// Event Publisher
// ----------------------------------------------------------------
export class AttendanceEventPublisher {
  constructor(private readonly eventBus: EventBus) {}

  /**
   * publishAttendanceRecorded — gọi SAU KHI đã xác nhận statusChanged = true.
   * Caller (AttendanceService) chịu trách nhiệm không gọi hàm này nếu status không đổi.
   */
  async publishAttendanceRecorded(payload: z.infer<typeof AttendanceRecordedPayload>) {
    const validated = AttendanceRecordedPayload.parse(payload)
    await this.eventBus.publish({
      type: ATTENDANCE_EVENTS.RECORDED,
      organizationId: validated.organizationId,
      actorId: validated.recordedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishAttendanceLocked(payload: z.infer<typeof AttendanceLockedPayload>) {
    const validated = AttendanceLockedPayload.parse(payload)
    await this.eventBus.publish({
      type: ATTENDANCE_EVENTS.LOCKED,
      organizationId: validated.organizationId,
      actorId: validated.lockedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }
}
