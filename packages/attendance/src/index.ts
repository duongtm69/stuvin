/**
 * src/index.ts — Public API of the attendance domain package
 *
 * attendance/ phụ thuộc vào class/ public API:
 *   ClassService.isSessionValid()    → check administrative session status
 *   ClassService.isStudentEnrolled() → check enrollment ACTIVE
 *
 * Xem ARCHITECTURE.md § 12 về permission boundary và cross-domain contracts.
 */

// Service
export { AttendanceService } from './attendance.service.ts'

// Repository
export { AttendanceRepository } from './attendance.repository.ts'

// Events
export {
  AttendanceEventPublisher,
  ATTENDANCE_EVENTS,
  AttendanceRecordedPayload,
  AttendanceLockedPayload,
  type AttendanceEventName,
} from './attendance.events.ts'

// Validators
export {
  recordAttendanceSchema,
  bulkPrepareSchema,
  lockSessionAttendanceSchema,
  attendanceStatusEnum,
  type RecordAttendanceSchema,
  type BulkPrepareSchema,
  type LockSessionAttendanceSchema,
} from './attendance.validator.ts'

// Types
export type {
  AttendanceRecord,
  AttendanceStatus,
  TenantContext,
  AttendanceWriteResult,
  RecordLockability,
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

export { projectAttendanceToEnrollmentStatus } from './attendance.types.ts'

// Window Authority
export {
  validateCheckInWindow,
  CANONICAL_EARLIEST_BUFFER_MS,
  CANONICAL_LATEST_BUFFER_MS,
  CANONICAL_LATE_THRESHOLD_MS,
  type CheckInWindowValidationResult,
  type CheckInWindowOptions,
} from './attendance.window.ts'

// Policies
export { AttendancePolicies } from './attendance.policies.ts'
