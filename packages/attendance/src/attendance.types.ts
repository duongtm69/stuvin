/**
 * attendance.types.ts
 *
 * Domain types cho Attendance domain.
 *
 * Hai loại "lock" khác nhau — xem ARCHITECTURE.md § 12:
 *   1. SESSION_CANCELLED / SESSION_COMPLETED  → ClassSession.status (class domain, hành chính)
 *   2. RECORD_LOCKED                          → AttendanceRecord.lockedAt (attendance domain, tài chính)
 *
 * Discriminated union giúp UI/caller phân biệt rõ lý do từ chối, tránh hiển thị thông báo sai.
 */

import type {
  AttendanceRecord as PrismaAttendanceRecord,
  AttendanceStatus,
} from '@stuvin/db'

export type { AttendanceStatus }

// ----------------------------------------------------------------
// Re-export Prisma types as domain entities
// ----------------------------------------------------------------
export type AttendanceRecord = PrismaAttendanceRecord

// ----------------------------------------------------------------
// TenantContext — tái sử dụng shape từ các domain khác
// ----------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
}

// ----------------------------------------------------------------
// Public contract — kết quả ghi điểm danh
//
// Discriminated union với reason codes rõ ràng để caller (API layer)
// có thể hiển thị thông báo đúng ngữ cảnh cho lễ tân:
//   SESSION_CANCELLED → "Buổi học đã bị hủy, không thể điểm danh"
//   SESSION_COMPLETED → "Buổi học đã kết thúc, không thể thêm điểm danh"
//   NOT_ENROLLED      → "Học viên không có trong danh sách lớp"
//   WAITLISTED        → "Học viên đang trong danh sách chờ, chưa được xếp lớp chính thức"
//   RECORD_LOCKED     → "Bản ghi đã được khóa sau khi tính lương, cần quy trình điều chỉnh (Phase 4)"
//   SESSION_NOT_FOUND → "Buổi học không tồn tại"
//   NOT_ENROLLED      → "Học viên không tìm thấy enrollment trong lớp này"
// ----------------------------------------------------------------
export type AttendanceWriteResult =
  | { success: true; record: AttendanceRecord; statusChanged: boolean }
  | {
      success: false
      reason:
        | 'SESSION_NOT_FOUND'
        | 'SESSION_CANCELLED'
        | 'SESSION_COMPLETED'
        | 'NOT_ENROLLED'
        | 'WAITLISTED'
        | 'ENROLLMENT_CANCELLED'
        | 'ENROLLMENT_COMPLETED'
        | 'RECORD_LOCKED'
        | 'CHECK_IN_TOO_EARLY'
        | 'CHECK_IN_TOO_LATE'
        | 'QR_TOKEN_INVALID'
        | 'QR_TOKEN_EXPIRED'
        | 'CROSS_TENANT_REJECTED'
        | 'NO_AUTHORIZED_STUDENT'
        | 'STUDENT_NOT_AUTHORIZED'
        | 'SESSION_VERSION_MISMATCH'
        | 'FEATURE_FLAG_DISABLED'
        | 'IDEMPOTENCY_CONFLICT'
    }

/**
 * RecordLockability — kết quả của policies.canModifyRecord()
 *
 * modifiable=true   → record chưa bị lock, có thể sửa
 * modifiable=false + reason FINANCIAL_LOCK → lockedAt !== null (payroll đã xử lý)
 *
 * Không có reason SESSION_LOCK ở đây — đó là trách nhiệm của class/ domain,
 * đã được check qua isSessionValid() trước khi vào đây.
 */
export type RecordLockability =
  | { modifiable: true }
  | { modifiable: false; reason: 'FINANCIAL_LOCK'; lockedAt: Date; lockedBy: string }

// ----------------------------------------------------------------
// Input types
// ----------------------------------------------------------------

export interface RecordAttendanceInput {
  classSessionId: string
  /**
   * classScheduleId — cần để gọi isStudentEnrolled(ctx, studentId, classScheduleId).
   * ClassSession thuộc về 1 ClassSchedule, attendance/ không lưu classScheduleId
   * nhưng cần biết để validate enrollment.
   */
  classScheduleId: string
  studentId?: string
  customerProfileId?: string
  status: AttendanceStatus
  note?: string
}

export interface BulkPrepareInput {
  classSessionId: string
  classScheduleId: string
  /** Danh sách participant IDs có enrollment ACTIVE — caller (service) tự resolve */
  studentIds?: string[]
  customerProfileIds?: string[]
}

export interface LockSessionAttendanceInput {
  classSessionId: string
  lockedBy: string
}

// ----------------------------------------------------------------
// Roster Check-in & Walk-in types (STUVIN & Vietnam UX)
// ----------------------------------------------------------------

export interface MarkAttendanceOptions {
  note?: string | undefined
  checkInMethod?: 'MANUAL' | 'QR' | 'KIOSK' | 'WALK_IN' | undefined
  checkInTime?: Date | string | undefined
}

export interface MarkAttendanceResult {
  success: boolean
  enrollment: unknown
  attendanceRecord: AttendanceRecord
}

export interface QuickWalkInBookingOptions {
  entitlementId?: string | undefined
  allowDropInWithoutEntitlement?: boolean | undefined
  notes?: string | undefined
  checkInTime?: Date | string | undefined
}

export interface QuickWalkInBookingResult {
  success: boolean
  enrollment: unknown
  attendanceRecord: AttendanceRecord
  entitlementId: string | null
  remainingCredits: number | null
}

// ----------------------------------------------------------------
// Canonical Attendance Transition & Projection Authority (D07-S02)
// ----------------------------------------------------------------

export interface TransitionAttendanceInput {
  classSessionId: string
  customerProfileId: string
  enrollmentId?: string | null | undefined
  status: AttendanceStatus // PENDING | PRESENT | ABSENT | LATE | EXCUSED
  checkInMethod?: 'MANUAL' | 'QR' | 'QR_CODE' | 'KIOSK' | 'WALK_IN' | 'RFID' | undefined
  checkInTime?: Date | string | null | undefined
  checkOutTime?: Date | string | null | undefined
  markedBy?: string | null | undefined
  note?: string | null | undefined
  temperature?: number | null | undefined
  classScheduleId?: string | null | undefined
}

export interface TransitionAttendanceResult {
  success: boolean
  attendanceRecord: AttendanceRecord
  enrollment?: unknown | null | undefined
  statusChanged: boolean
}

/**
 * Canonical projection mapping from AttendanceStatus to EnrollmentStatus.
 * AttendanceRecord remains the single primary attendance truth; Enrollment status
 * is projected for downstream booking compatibility.
 */
export function projectAttendanceToEnrollmentStatus(
  status: AttendanceStatus,
  priorOrCurrentEnrollmentStatus?: string | null,
  isLegacyProvenance?: boolean | null,
): 'ATTENDED' | 'NO_SHOW' | 'ACTIVE' | 'BOOKED' {
  switch (status) {
    case 'PRESENT':
    case 'LATE':
      return 'ATTENDED'
    case 'ABSENT':
    case 'EXCUSED':
      return 'NO_SHOW'
    case 'PENDING':
    default: {
      // Deterministic restoration of valid pre-attendance Booking state:
      // If historical legacy enrollment had BOOKED status or structured provenance authority, preserve BOOKED.
      // Otherwise for all modern canonical bookings, restore ACTIVE.
      const isLegacyBooked =
        priorOrCurrentEnrollmentStatus === 'BOOKED' ||
        Boolean(isLegacyProvenance)
      return isLegacyBooked ? 'BOOKED' : 'ACTIVE'
    }
  }
}
