/**
 * packages/events/src/domain-events.ts
 *
 * Tất cả Domain Events của hệ thống STUVIN.
 * Mỗi event có type literal + payload schema rõ ràng.
 *
 * Convention:
 * - type: "{entity}.{past_tense}"  e.g. "student.enrolled"
 * - Mọi event đều có: type, organizationId, actorId, timestamp
 *
 * Khi thêm domain mới (teacher, class...) → thêm events tương ứng ở đây.
 */

// ----------------------------------------------------------------
// Base event
// ----------------------------------------------------------------
export interface DomainEvent {
  readonly type: string
  readonly organizationId: string
  readonly actorId: string
  readonly timestamp: Date
  readonly metadata?: Record<string, unknown>
}

// ----------------------------------------------------------------
// Organization events
// ----------------------------------------------------------------
export interface OrganizationCreatedEvent extends DomainEvent {
  readonly type: 'organization.created'
  readonly payload: {
    readonly organizationId: string
    readonly slug: string
    readonly name: string
    readonly planTier: string
  }
}

export interface OrganizationUpdatedEvent extends DomainEvent {
  readonly type: 'organization.updated'
  readonly payload: {
    readonly organizationId: string
    readonly slug: string
    readonly changes: Record<string, unknown>
  }
}

// ----------------------------------------------------------------
// Membership events
// ----------------------------------------------------------------
export interface MemberRegisteredEvent extends DomainEvent {
  readonly type: 'member.registered'
  readonly payload: {
    readonly userId: string
    readonly role: string
  }
}

export interface MembershipRevokedEvent extends DomainEvent {
  readonly type: 'member.revoked'
  readonly payload: {
    readonly userId: string
    readonly role: string
    readonly revokedBy: string
  }
}

export interface MemberRoleChangedEvent extends DomainEvent {
  readonly type: 'member.role_changed'
  readonly payload: {
    readonly userId: string
    readonly oldRole: string
    readonly newRole: string
    readonly changedBy: string
  }
}

export interface InvitationAcceptedEvent extends DomainEvent {
  readonly type: 'member.invitation_accepted'
  readonly payload: {
    readonly invitationId: string
    readonly userId: string
    readonly role: string
  }
}

// ----------------------------------------------------------------
// Student events
// ----------------------------------------------------------------
export interface StudentEnrolledEvent extends DomainEvent {
  readonly type: 'student.enrolled'
  readonly payload: {
    readonly studentId: string
    readonly fullName: string
  }
}

export interface StudentDeletedEvent extends DomainEvent {
  readonly type: 'student.deleted'
  readonly payload: {
    readonly studentId: string
    readonly deletedBy: string
  }
}

export interface StudentUpdatedEvent extends DomainEvent {
  readonly type: 'student.updated'
  readonly payload: {
    readonly studentId: string
    readonly updatedBy: string
    readonly changedFields: string[]
    readonly before: Record<string, unknown>
    readonly after: Record<string, unknown>
  }
}

// ----------------------------------------------------------------
// Teacher / Instructor events
// ----------------------------------------------------------------
export interface TeacherCreatedEvent extends DomainEvent {
  readonly type: 'teacher.created'
  readonly payload: {
    readonly teacherId: string
    readonly fullName: string
    readonly organizationId: string
  }
}

export interface TeacherUpdatedEvent extends DomainEvent {
  readonly type: 'teacher.updated'
  readonly payload: {
    readonly teacherId: string
    readonly updatedBy: string
    readonly changedFields: string[]
    readonly before: Record<string, unknown>
    readonly after: Record<string, unknown>
  }
}

export interface TeacherDeletedEvent extends DomainEvent {
  readonly type: 'teacher.deleted'
  readonly payload: {
    readonly teacherId: string
    readonly deletedBy: string
    readonly deletedAt: Date
  }
}

export interface TeacherStatusChangedEvent extends DomainEvent {
  readonly type: 'teacher.status_changed'
  readonly payload: {
    readonly teacherId: string
    readonly oldStatus: string
    readonly newStatus: string
    readonly changedBy: string
  }
}

export interface InstructorCreatedEvent extends DomainEvent {
  readonly type: 'instructor.created'
  readonly payload: {
    readonly instructorProfileId: string
    readonly staffProfileId: string
    readonly fullName: string
    readonly organizationId: string
  }
}

export interface InstructorUpdatedEvent extends DomainEvent {
  readonly type: 'instructor.updated'
  readonly payload: {
    readonly instructorProfileId: string
    readonly staffProfileId: string
    readonly updatedBy: string
    readonly changedFields: string[]
    readonly before: Record<string, unknown>
    readonly after: Record<string, unknown>
  }
}

export interface InstructorDeletedEvent extends DomainEvent {
  readonly type: 'instructor.deleted'
  readonly payload: {
    readonly instructorProfileId: string
    readonly staffProfileId: string
    readonly deletedBy: string
    readonly deletedAt: Date
  }
}

export interface InstructorStatusChangedEvent extends DomainEvent {
  readonly type: 'instructor.status_changed'
  readonly payload: {
    readonly instructorProfileId: string
    readonly staffProfileId: string
    readonly oldStatus: string
    readonly newStatus: string
    readonly changedBy: string
  }
}

// ----------------------------------------------------------------
// Class events
// ----------------------------------------------------------------
export interface ClassScheduleCreatedEvent extends DomainEvent {
  readonly type: 'class.schedule_created'
  readonly payload: {
    readonly classScheduleId: string
    readonly instructorProfileId?: string
    readonly teacherId?: string
    readonly name: string
    readonly startAt: Date
    readonly organizationId: string
  }
}

/**
 * ClassScheduleStatusChangedEvent — bắn ngay khi status thay đổi.
 * COMPLETED và CANCELLED là terminal states.
 * Subscriber: notification (báo học viên), payroll (tính lương), audit.
 */
export interface ClassScheduleStatusChangedEvent extends DomainEvent {
  readonly type: 'class.schedule_status_changed'
  readonly payload: {
    readonly classScheduleId: string
    readonly oldStatus: string
    readonly newStatus: string
    readonly changedBy: string
    readonly organizationId: string
  }
}

export interface StudentEnrolledInClassEvent extends DomainEvent {
  readonly type: 'class.student_enrolled'
  readonly payload: {
    readonly enrollmentId: string
    readonly classScheduleId: string
    readonly studentId: string
    readonly enrolledAt: Date
    readonly organizationId: string
  }
}

export interface EnrollmentCancelledEvent extends DomainEvent {
  readonly type: 'class.enrollment_cancelled'
  readonly payload: {
    readonly enrollmentId: string
    readonly classScheduleId: string
    readonly classSessionId?: string
    readonly studentId: string
    readonly cancelledBy: string
    readonly organizationId: string
    readonly cancellationType?: 'CANCELLED_EARLY' | 'CANCELLED_LATE' | 'CANCELLED_BY_STUDIO' | 'CANCELLED'
    readonly hoursUntilClass?: number
    readonly creditRefunded?: boolean
    readonly reason?: string
  }
}

export interface BookingCancelledEvent extends DomainEvent {
  readonly type: 'class.booking_cancelled'
  readonly payload: {
    readonly bookingId: string
    readonly enrollmentId: string
    readonly classScheduleId: string
    readonly classSessionId?: string
    readonly studentId: string
    readonly organizationId: string
    readonly cancellationType: 'CANCELLED_EARLY' | 'CANCELLED_LATE' | 'CANCELLED_BY_STUDIO' | 'CANCELLED'
    readonly hoursUntilClass: number
    readonly creditRefunded: boolean
    readonly cancelledBy: string
    readonly reason?: string
  }
}

/**
 * WaitlistPromotedEvent — khi học viên chờ được chuyển lên ACTIVE.
 * Subscriber: notification (báo học viên có chỗ), audit.
 * Logic promote chưa implement (Phase 3+), event định nghĩa sẵn.
 */
export interface WaitlistPromotedEvent extends DomainEvent {
  readonly type: 'class.waitlist_promoted'
  readonly payload: {
    readonly enrollmentId: string
    readonly classScheduleId: string
    readonly studentId: string
    readonly promotedAt: Date
    readonly organizationId: string
  }
}

export interface ClassSessionCreatedEvent extends DomainEvent {
  readonly type: 'class.session_created'
  readonly payload: {
    readonly classSessionId: string
    readonly classScheduleId: string
    readonly organizationId: string
    readonly startsAt: Date
    readonly endsAt: Date
    readonly overrideTeacherId?: string
  }
}

export interface ClassSessionStatusChangedEvent extends DomainEvent {
  readonly type: 'class.session_status_changed'
  readonly payload: {
    readonly classSessionId: string
    readonly classScheduleId: string
    readonly organizationId: string
    readonly oldStatus: string
    readonly newStatus: string
    readonly changedBy: string
    readonly overrideNote?: string
  }
}

// ----------------------------------------------------------------
// Finance events
// ----------------------------------------------------------------
export interface PaymentSucceededEvent extends DomainEvent {
  readonly type: 'payment.succeeded'
  readonly payload: {
    readonly amount: number
    readonly currency: string
    readonly paymentMethod: string
    readonly referenceId: string
  }
}

export interface PaymentFailedEvent extends DomainEvent {
  readonly type: 'payment.failed'
  readonly payload: {
    readonly amount: number
    readonly reason: string
  }
}

export interface MembershipExpiredEvent extends DomainEvent {
  readonly type: 'membership_plan.expired'
  readonly payload: {
    readonly planId: string
    readonly expiredAt: Date
  }
}

// ----------------------------------------------------------------
// Attendance events
// ----------------------------------------------------------------
export interface AttendanceRecordedEvent extends DomainEvent {
  readonly type: 'attendance.recorded'
  readonly payload: {
    readonly classSessionId: string
    readonly presentCount: number
    readonly absentCount: number
    readonly lateCount: number
    readonly excusedCount: number
  }
}

export interface AttendanceUpdatedEvent extends DomainEvent {
  readonly type: 'attendance.updated'
  readonly payload: {
    readonly attendanceRecordId: string
    readonly classSessionId: string
    readonly studentId: string
    readonly oldStatus: string
    readonly newStatus: string
    readonly organizationId: string
  }
}

export interface AttendanceLockedEvent extends DomainEvent {
  readonly type: 'attendance.locked'
  readonly payload: {
    readonly classSessionId: string
    readonly organizationId: string
    readonly lockedBy: string
  }
}

export interface PayrollPeriodCalculatedEvent extends DomainEvent {
  readonly type: 'payroll.period.calculated'
  readonly payload: {
    readonly organizationId: string
    readonly periodId: string
    readonly period: string
    readonly recordCount: number
    readonly totalAmount: number
    readonly processedBy: string
    readonly calculatedAt: string
  }
}

export interface PayrollPeriodLockedEvent extends DomainEvent {
  readonly type: 'payroll.period.locked'
  readonly payload: {
    readonly organizationId: string
    readonly periodId: string
    readonly period: string
    readonly approvedBy: string
    readonly lockedAt: string
  }
}

// ----------------------------------------------------------------
// Class — Enrollment Activated (finance trigger)
// ----------------------------------------------------------------

/**
 * EnrollmentActivatedEvent — bắn KHI VÀ CHỈ KHI enrollment trở thành ACTIVE.
 * Fires từ 2 paths: direct ACTIVE enrollment, và WAITLISTED → ACTIVE promotion.
 * Không bắn cho WAITLISTED, CANCELLED, COMPLETED.
 *
 * Subscriber chính: finance/ (tạo Invoice idempotently qua sourceKey).
 * Payload mang immutable pricing snapshot — finance/ KHÔNG query lại giá.
 *
 * Nếu enrollmentFeeAmount = null → chưa cấu hình → finance/ bỏ qua (log warning).
 * Nếu enrollmentFeeAmount = "0" → miễn phí → finance/ tạo Invoice PAID ngay.
 */
export interface EnrollmentActivatedEvent extends DomainEvent {
  readonly type: 'class.enrollment_activated'
  readonly payload: {
    readonly enrollmentId: string
    readonly classScheduleId: string
    readonly studentId: string
    readonly customerProfileId?: string
    readonly organizationId: string
    readonly activatedAt: Date
    readonly activationReason: 'DIRECT_ENROLLMENT' | 'WAITLIST_PROMOTION'
    /**
     * Immutable pricing snapshot từ ClassSchedule tại thời điểm activation.
     * null nếu enrollmentFeeAmount chưa được cấu hình trên ClassSchedule.
     */
    readonly pricing: {
      readonly amount: string          // Decimal string, VD: "500000.0000"
      readonly currency: string        // "VND"
      readonly description: string     // VD: "Học phí lớp Yoga sáng thứ 2"
      readonly pricingSourceType: 'CLASS_SCHEDULE'
      readonly pricingSourceId: string // classScheduleId
    } | null
  }
}

// ----------------------------------------------------------------
// Finance events
// ----------------------------------------------------------------

export interface InvoiceCreatedEvent extends DomainEvent {
  readonly type: 'finance.invoice_created'
  readonly payload: {
    readonly invoiceId: string
    readonly organizationId: string
    readonly studentId: string
    readonly customerProfileId?: string
    readonly amount: string          // Decimal string
    readonly currency: string
    readonly paymentCode: string     // STV + 10 chars — for QR generation
    readonly sourceType: string
    readonly sourceId: string
  }
}

export interface PaymentReceivedEvent extends DomainEvent {
  readonly type: 'finance.payment_received'
  readonly payload: {
    readonly invoiceId: string
    readonly paymentId: string
    readonly organizationId: string
    readonly studentId: string
    readonly customerProfileId?: string
    readonly amount: string          // Decimal string
    readonly currency: string
    readonly provider: 'SEPAY' | 'MANUAL'
    readonly sourceType: string
    readonly sourceId: string
  }
}

export interface RefundProcessedEvent extends DomainEvent {
  readonly type: 'finance.refund_processed'
  readonly payload: {
    readonly invoiceId: string
    readonly paymentId: string
    readonly organizationId: string
    readonly studentId: string
    readonly customerProfileId?: string
    readonly amount: string          // Decimal string (positive number representing refund)
    readonly currency: string
  }
}

export interface InvoiceCancelledEvent extends DomainEvent {
  readonly type: 'finance.invoice_cancelled'
  readonly payload: {
    readonly invoiceId: string
    readonly organizationId: string
    readonly studentId: string
    readonly customerProfileId?: string
    readonly sourceKey: string
  }
}

// ----------------------------------------------------------------
// Marketing events
// ----------------------------------------------------------------
export interface MarketingTrialBookedEvent extends DomainEvent {
  readonly type: 'marketing.trial_booked'
  readonly payload: {
    readonly organizationId: string
    readonly leadId: string
    readonly studentId: string
    readonly enrollmentId: string
    readonly classSessionId: string
    readonly fullName: string
    readonly phoneNumber: string
    readonly trialSource?: string
    readonly bookedAt: Date
  }
}

// ----------------------------------------------------------------
// Union type — tất cả events
// ----------------------------------------------------------------
export type AnyDomainEvent =
  | OrganizationCreatedEvent
  | OrganizationUpdatedEvent
  | MemberRegisteredEvent
  | MembershipRevokedEvent
  | MemberRoleChangedEvent
  | InvitationAcceptedEvent
  | StudentEnrolledEvent
  | StudentDeletedEvent
  | StudentUpdatedEvent
  | TeacherCreatedEvent
  | TeacherUpdatedEvent
  | TeacherDeletedEvent
  | TeacherStatusChangedEvent
  | InstructorCreatedEvent
  | InstructorUpdatedEvent
  | InstructorDeletedEvent
  | InstructorStatusChangedEvent
  | ClassScheduleCreatedEvent
  | ClassScheduleStatusChangedEvent
  | StudentEnrolledInClassEvent
  | EnrollmentCancelledEvent
  | BookingCancelledEvent
  | WaitlistPromotedEvent
  | EnrollmentActivatedEvent
  | ClassSessionCreatedEvent
  | ClassSessionStatusChangedEvent
  | AttendanceRecordedEvent
  | AttendanceUpdatedEvent
  | AttendanceLockedEvent
  | PayrollPeriodCalculatedEvent
  | PayrollPeriodLockedEvent
  | InvoiceCreatedEvent
  | PaymentReceivedEvent
  | RefundProcessedEvent
  | InvoiceCancelledEvent
  | MarketingTrialBookedEvent

