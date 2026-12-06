/**
 * class.types.ts — Type definitions for the Class domain
 *
 * Rule: Types live here. No business logic.
 * All IDs are strings (cuid). All dates are Date objects (not strings).
 *
 * Cross-domain note:
 * - teacherId và studentId lưu dưới dạng string reference (không có Prisma relation).
 * - class/ import TeacherService từ @stuvin/teacher để validate isTeacherAssignable().
 *   Đây là exception duy nhất được phép trong boundary rule — xem ARCHITECTURE.md § 10.
 */

import type {
  ClassSchedule as PrismaClassSchedule,
  ClassSession as PrismaClassSession,
  Enrollment as PrismaEnrollment,
  ClassScheduleStatus,
  ClassSessionStatus,
  EnrollmentStatus,
} from '@stuvin/db'

// ----------------------------------------------------------------
// Context passed to every service method
// ----------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
  currency?: string
}


// ----------------------------------------------------------------
// Re-export Prisma types as domain entities
// ----------------------------------------------------------------
export type ClassSchedule = PrismaClassSchedule
export type ClassSession = PrismaClassSession
export type Enrollment = PrismaEnrollment
export type { ClassScheduleStatus, ClassSessionStatus, EnrollmentStatus }

// ----------------------------------------------------------------
// Public contract types — consumed by other domains (e.g. attendance/)
// See ARCHITECTURE.md § 12 for permission boundary rules.
// ----------------------------------------------------------------

/**
 * Returned by ClassService.isSessionValid()
 * attendance/ calls này để biết "có được ghi điểm danh vào buổi này không?"
 * Chỉ kiểm tra trạng thái hành chính (class domain) — không liên quan payroll.
 */
export type SessionValidity =
  | { valid: true }
  | { valid: false; reason: 'NOT_FOUND' | 'CANCELLED' | 'COMPLETED' }

/**
 * Returned by ClassService.isStudentEnrolled()
 * attendance/ calls này để biết "học viên có enrollment hợp lệ cho lớp này không?"
 */
export type StudentEnrollmentStatus =
  | { enrolled: true }
  | { enrolled: false; reason: 'NOT_FOUND' | 'CANCELLED' | 'WAITLISTED' | 'COMPLETED' }


// ----------------------------------------------------------------
// Input types — validated by Zod in class.validator.ts
// ----------------------------------------------------------------
export interface CreateClassScheduleInput {
  instructorProfileId?: string
  teacherId?: string
  name: string
  description?: string
  startAt: Date
  endAt: Date
  /**
   * RRULE format (RFC 5545). VD: "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T170000Z"
   * null hoặc undefined = buổi học 1 lần (không recurring).
   * Parse/compute dates: dùng thư viện `rrule` (npm) — không tự implement.
   */
  recurringRule?: string
  maxCapacity?: number
  locationId?: string
  roomId?: string
  enrollmentFeeAmount?: string   // Decimal string, VD: "500000"
  enrollmentFeeCurrency?: string // "VND"
  classType?: 'CLASS' | 'WORKSHOP' | 'PRIVATE_CLASS' | 'COURSE' | 'SEMESTER'
  scheduleType?: 'ONE_OFF' | 'RECURRING' | 'SINGLE'
  isPrivate?: boolean
  enableWaitlist?: boolean
  allowPayLater?: boolean
  priceType?: string
  payRateAmount?: string
  bannerImageUrl?: string
  photoOfHostUrl?: string
  deliveryMode?: 'IN_PERSON' | 'ONLINE'
  onlineMeetingUrl?: string
  manuallySendLocation?: boolean
  tags?: string[]
  bookingWindowDays?: number
  cancellationCutoffHours?: number
  skillLevel?: string
  ageRestriction?: string
  specialInstructions?: string
  occurrences?: Array<{
    startAt: Date | string
    endAt: Date | string
  }>
}

export interface UpdateClassScheduleInput {
  instructorProfileId?: string
  teacherId?: string
  name?: string
  description?: string
  startAt?: Date
  endAt?: Date
  recurringRule?: string
  maxCapacity?: number
  status?: ClassScheduleStatus
  locationId?: string
  roomId?: string
  enrollmentFeeAmount?: string | null
  enrollmentFeeCurrency?: string | null
  classType?: 'CLASS' | 'WORKSHOP' | 'PRIVATE_CLASS' | 'COURSE' | 'SEMESTER'
  scheduleType?: 'ONE_OFF' | 'RECURRING' | 'SINGLE'
  isPrivate?: boolean
  enableWaitlist?: boolean
  allowPayLater?: boolean
  priceType?: string
  payRateAmount?: string | null
  bannerImageUrl?: string | null
  photoOfHostUrl?: string | null
  deliveryMode?: 'IN_PERSON' | 'ONLINE'
  onlineMeetingUrl?: string | null
  manuallySendLocation?: boolean
  tags?: string[]
  bookingWindowDays?: number
  cancellationCutoffHours?: number
  skillLevel?: string
  ageRestriction?: string
  specialInstructions?: string | null
}

export interface ListClassSchedulesInput {
  status?: ClassScheduleStatus
  instructorProfileId?: string
  teacherId?: string
  search?: string
  dateFrom?: Date
  dateTo?: Date
  page?: number
  pageSize?: number
}

export interface CreateEnrollmentInput {
  customerProfileId?: string | undefined
  studentId?: string | undefined
  classScheduleId: string
  classSessionId?: string | undefined
  entitlementId?: string | undefined
  notes?: string | undefined
}

export interface EnrollStudentOptions {
  tx?: any
  disallowWaitlist?: boolean
}

export interface CancelBookingOptions {
  canceledByRule?: 'STUDIO' | 'CUSTOMER' | 'SYSTEM' | 'STUDENT' | undefined
  reason?: string | undefined
  customLateCancellationWindowHours?: number | undefined
  cancellationTime?: Date | string | undefined
}

export interface CancelBookingResult {
  success: boolean
  enrollment: Enrollment
  cancellationType: 'CANCELLED_EARLY' | 'CANCELLED_LATE' | 'CANCELLED_BY_STUDIO'
  hoursUntilClass: number
  creditRefunded: boolean
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  hasNextPage: boolean
}

// ----------------------------------------------------------------
// ClassSession input types
// ----------------------------------------------------------------

export interface CreateClassSessionInput {
  classScheduleId: string
  startsAt: Date
  endsAt: Date
  /**
   * Override giáo viên/huấn luyện viên cho buổi này.
   * Nếu set: phải validate qua isInstructorAssignable() trước khi lưu.
   * null hoặc undefined = dùng instructor của ClassSchedule.
   */
  overrideInstructorProfileId?: string
  overrideTeacherId?: string
  overrideRoomId?: string
  /**
   * Lý do thay đổi buổi (VD: "Nghỉ lễ Quốc khánh", "Giáo viên bệnh đột xuất")
   */
  overrideNote?: string
}

export interface UpdateClassSessionInput {
  startsAt?: Date
  endsAt?: Date
  status?: ClassSessionStatus
  overrideInstructorProfileId?: string
  overrideTeacherId?: string
  overrideRoomId?: string
  overrideNote?: string
  expectedVersion?: number
  version?: number
}

// ----------------------------------------------------------------
// Calendar DTO — for /api/class-sessions range endpoint
// Flat shape optimized for weekly calendar rendering.
// Does NOT include: Enrollment[], AttendanceRecord[], Finance data
// ----------------------------------------------------------------

export interface ClassSessionCalendarItem {
  /** ClassSession id */
  id: string
  classScheduleId: string
  /** className from ClassSchedule */
  className: string
  /** Effective instructor/teacher id */
  instructorProfileId?: string | undefined
  instructorName?: string | undefined
  instructorStatus?: string | undefined
  overrideInstructorProfileId?: string | null
  teacherId: string
  /** Full name of the effective teacher/instructor */
  teacherName?: string | undefined
  /** Status of the assigned teacher (e.g. ACTIVE, ON_LEAVE, INACTIVE) */
  teacherStatus?: string | undefined

  startsAt: Date
  endsAt: Date
  status: ClassSessionStatus
  /** Non-null when this session has a substitute teacher */
  overrideTeacherId: string | null
  /** Effective room: overrideRoomId if set, else classSchedule.roomId */
  roomId: string | null
  locationId: string | null
  maxCapacity: number | null
  /** Count of ACTIVE enrollments for the parent ClassSchedule */
  enrolledCount: number
}

export interface ListSessionsByDateRangeInput {
  /** ISO datetime — range start (inclusive) */
  from: Date
  /** ISO datetime — range end (inclusive) */
  to: Date
  /** Filter to sessions taught by this instructor or teacher (includes override) */
  instructorProfileId?: string
  teacherId?: string
  /** Filter by session status */
  status?: ClassSessionStatus
  /** Filter by locationId from classSchedule */

  locationId?: string
}

// ----------------------------------------------------------------
// Domain Errors
// ----------------------------------------------------------------

export class EnrollmentAlreadyActiveError extends Error {
  readonly code = 'ENROLLMENT_ALREADY_ACTIVE' as const
  constructor(
    public readonly studentId: string,
    public readonly classScheduleId: string,
    public readonly status: string,
  ) {
    super('Học viên đang tham gia hoặc đang trong danh sách chờ của lớp này.')
    this.name = 'EnrollmentAlreadyActiveError'
  }
}

// ----------------------------------------------------------------
// Class Roster & Attendance DTOs (STUVIN Pattern)
// ----------------------------------------------------------------

export interface ClassRosterStudent {
  id: string
  fullName: string
  avatarUrl?: string | null
  phone?: string | null
  email?: string | null
}

export interface ClassRosterEntitlement {
  id: string
  offeringName: string
  offeringType?: string | null
  remainingCredits: number | null
  status: string
}

export interface ClassRosterItem {
  id: string
  customerProfileId?: string | null
  studentId: string
  student: ClassRosterStudent | null
  status: EnrollmentStatus
  enrolledAt: Date
  waitlistPosition: number | null
  entitlement: ClassRosterEntitlement | null
  checkInStatus: 'CHECKED_IN' | 'NO_SHOW' | 'PENDING'
  checkInTime: Date | null
  checkInMethod: string | null
  notes: string | null
  cancelledAt: Date | null
  cancelReason: string | null
}

export interface ClassRosterResult {
  session: {
    id: string
    classScheduleId: string
    className: string
    startsAt: Date
    endsAt: Date
    status: ClassSessionStatus
    overrideNote?: string | null
    teacher: {
      id: string
      fullName: string
      avatarUrl?: string | null
    } | null
    instructor?: {
      id: string
      fullName: string
      avatarUrl?: string | null
    } | null
    room: {
      id: string
      name: string
    } | null
    location: {
      id: string
      name: string
    } | null
    capacity: {
      maxCapacity: number | null
      bookedCount: number
      attendedCount: number
      noShowCount: number
      waitlistCount: number
      cancelledCount: number
      availableSlots: number | null
    }
  }
  roster: {
    main: ClassRosterItem[] // BOOKED, ACTIVE, ATTENDED, NO_SHOW
    waitlist: ClassRosterItem[] // WAITLISTED (ordered by waitlistPosition ASC)
    cancelled: ClassRosterItem[] // CANCELLED_* (ordered by cancelledAt DESC)
  }
}

export interface PromoteWaitlistInput {
  enrollmentId: string
  force?: boolean | undefined
  reason?: string | undefined
}

export interface PromoteWaitlistResult {
  enrollmentId: string
  studentId: string
  status: EnrollmentStatus
  promotedAt: Date
  waitlistPosition: null
  wasForced: boolean
}

export interface RemoveWaitlistInput {
  enrollmentId: string
  reason?: string | undefined
}

export interface ReorderWaitlistInput {
  enrollmentId: string
  newPosition: number
  reason: string
}

export interface ReorderWaitlistResult {
  enrollmentId: string
  previousPosition: number
  newPosition: number
  reason: string
}

export interface NotifyWaitlistInput {
  enrollmentId: string
}

export interface ForceBookInput {
  classScheduleId: string
  classSessionId?: string | undefined
  customerProfileId?: string | undefined
  studentId?: string | undefined
  entitlementId?: string | undefined
  notes?: string | undefined
  reason: string
}

export interface SkippedOccurrence {
  startsAt: Date
  endsAt: Date
  reason: 'INSTRUCTOR_CONFLICT' | 'ROOM_CONFLICT'
}

export type MaterializedOccurrencesResult = ClassSession[] & {
  sessions: ClassSession[]
  skipped: SkippedOccurrence[]
}
