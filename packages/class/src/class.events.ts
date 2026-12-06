/**
 * class.events.ts — Domain Events for the Class domain
 *
 * Rule: Domain events are published via Event Bus (packages/events).
 * Subscribers (notification, payroll, audit) react independently.
 * Do NOT call other domain services from here — publish event and return.
 *
 * ClassScheduleStatus transitions (xem ARCHITECTURE.md § 12):
 * SCHEDULED → ONGOING | CANCELLED
 * ONGOING   → COMPLETED | CANCELLED
 * COMPLETED → (terminal, không đổi được)
 * CANCELLED → (terminal, không đổi được)
 */

import type { EventBus } from '@stuvin/events'
import { z } from 'zod'

// ----------------------------------------------------------------
// Event Zod schemas
// ----------------------------------------------------------------

export const ClassScheduleCreatedPayload = z.object({
  classScheduleId: z.string(),
  organizationId: z.string(),
  instructorProfileId: z.string().optional(),
  teacherId: z.string().optional(),
  name: z.string(),
  startAt: z.date(),
})

export const ClassScheduleStatusChangedPayload = z.object({
  classScheduleId: z.string(),
  organizationId: z.string(),
  oldStatus: z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']),
  newStatus: z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']),
  changedBy: z.string(),
})

export const StudentEnrolledInClassPayload = z.object({
  enrollmentId: z.string(),
  classScheduleId: z.string(),
  studentId: z.string(),
  organizationId: z.string(),
  enrolledAt: z.date(),
})

export const EnrollmentCancelledPayload = z.object({
  enrollmentId: z.string(),
  classScheduleId: z.string(),
  classSessionId: z.string().optional(),
  studentId: z.string(),
  customerProfileId: z.string().optional(),
  organizationId: z.string(),
  cancelledBy: z.string(),
  cancellationType: z.enum(['CANCELLED_EARLY', 'CANCELLED_LATE', 'CANCELLED_BY_STUDIO', 'CANCELLED']).optional(),
  hoursUntilClass: z.number().optional(),
  creditRefunded: z.boolean().optional(),
  reason: z.string().optional(),
})

export const BookingCancelledPayload = z.object({
  bookingId: z.string(),
  enrollmentId: z.string(),
  classScheduleId: z.string(),
  classSessionId: z.string().optional(),
  studentId: z.string(),
  customerProfileId: z.string().optional(),
  organizationId: z.string(),
  cancellationType: z.enum(['CANCELLED_EARLY', 'CANCELLED_LATE', 'CANCELLED_BY_STUDIO', 'CANCELLED']),
  hoursUntilClass: z.number(),
  creditRefunded: z.boolean(),
  cancelledBy: z.string(),
  reason: z.string().optional(),
})

export const WaitlistPromotedPayload = z.object({
  enrollmentId: z.string(),
  classScheduleId: z.string(),
  classSessionId: z.string().optional(),
  studentId: z.string(),
  customerProfileId: z.string().optional(),
  organizationId: z.string(),
  promotedAt: z.date(),
})

export const EnrollmentActivatedPayload = z.object({
  enrollmentId: z.string(),
  classScheduleId: z.string(),
  studentId: z.string(),
  customerProfileId: z.string().optional(),
  organizationId: z.string(),
  activatedAt: z.date(),
  activationReason: z.enum(['DIRECT_ENROLLMENT', 'WAITLIST_PROMOTION']),
  pricing: z.object({
    amount: z.string(),           // Decimal string from Prisma
    currency: z.string().length(3),
    description: z.string(),
    pricingSourceType: z.literal('CLASS_SCHEDULE'),
    pricingSourceId: z.string(),
  }).nullable(),
})

export const ClassSessionCreatedPayload = z.object({
  classSessionId: z.string(),
  classScheduleId: z.string(),
  organizationId: z.string(),
  startsAt: z.date(),
  endsAt: z.date(),
  overrideInstructorProfileId: z.string().optional(),
  overrideTeacherId: z.string().optional(),
})

export const ClassSessionStatusChangedPayload = z.object({
  classSessionId: z.string(),
  classScheduleId: z.string(),
  organizationId: z.string(),
  oldStatus: z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']),
  newStatus: z.enum(['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED']),
  changedBy: z.string(),
  overrideNote: z.string().optional(),
})

export const WaitlistNotifiedPayload = z.object({
  enrollmentId: z.string(),
  studentId: z.string(),
  customerProfileId: z.string().optional(),
  classScheduleId: z.string(),
  classSessionId: z.string().optional(),
  organizationId: z.string(),
  waitlistPosition: z.number(),
  notifiedAt: z.date(),
})

// ----------------------------------------------------------------
// Event name constants
// ----------------------------------------------------------------
export const CLASS_EVENTS = {
  SCHEDULE_CREATED: 'class.schedule_created',
  SCHEDULE_STATUS_CHANGED: 'class.schedule_status_changed',
  STUDENT_ENROLLED: 'class.student_enrolled',
  ENROLLMENT_CANCELLED: 'class.enrollment_cancelled',
  BOOKING_CANCELLED: 'class.booking_cancelled',
  WAITLIST_PROMOTED: 'class.waitlist_promoted',
  WAITLIST_NOTIFIED: 'class.waitlist_notified',
  ENROLLMENT_ACTIVATED: 'class.enrollment_activated',
  SESSION_CREATED: 'class.session_created',
  SESSION_STATUS_CHANGED: 'class.session_status_changed',
} as const

export type ClassEventName = (typeof CLASS_EVENTS)[keyof typeof CLASS_EVENTS]

// ----------------------------------------------------------------
// Publisher — injected into ClassService
// ----------------------------------------------------------------
export class ClassEventPublisher {
  constructor(private readonly eventBus: EventBus) {}

  async publishScheduleCreated(payload: z.infer<typeof ClassScheduleCreatedPayload>) {
    const validated = ClassScheduleCreatedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.SCHEDULE_CREATED,
      organizationId: validated.organizationId,
      actorId: validated.instructorProfileId ?? validated.teacherId ?? validated.classScheduleId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  /**
   * publishScheduleStatusChanged — bắn ngay khi status thay đổi.
   * CANCELLED phải bắn event này để subscriber (notification) báo học viên ngay.
   */
  async publishScheduleStatusChanged(payload: z.infer<typeof ClassScheduleStatusChangedPayload>) {
    const validated = ClassScheduleStatusChangedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.SCHEDULE_STATUS_CHANGED,
      organizationId: validated.organizationId,
      actorId: validated.changedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishStudentEnrolled(payload: z.infer<typeof StudentEnrolledInClassPayload>) {
    const validated = StudentEnrolledInClassPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.STUDENT_ENROLLED,
      organizationId: validated.organizationId,
      actorId: validated.studentId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishEnrollmentCancelled(payload: z.infer<typeof EnrollmentCancelledPayload>) {
    const validated = EnrollmentCancelledPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.ENROLLMENT_CANCELLED,
      organizationId: validated.organizationId,
      actorId: validated.cancelledBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishBookingCancelled(payload: z.infer<typeof BookingCancelledPayload>) {
    const validated = BookingCancelledPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.BOOKING_CANCELLED,
      organizationId: validated.organizationId,
      actorId: validated.cancelledBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishWaitlistPromoted(payload: z.infer<typeof WaitlistPromotedPayload>) {
    const validated = WaitlistPromotedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.WAITLIST_PROMOTED,
      organizationId: validated.organizationId,
      actorId: validated.studentId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishWaitlistNotified(payload: z.infer<typeof WaitlistNotifiedPayload>) {
    const validated = WaitlistNotifiedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.WAITLIST_NOTIFIED,
      organizationId: validated.organizationId,
      actorId: validated.studentId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  /**
   * publishEnrollmentActivated — bắn KHI VÀ CHỈ KHI enrollment trở thành ACTIVE.
   * Finance/ subscribe event này để tạo Invoice.
   * KHÔNG bắn cho WAITLISTED, CANCELLED, COMPLETED.
   */
  async publishEnrollmentActivated(
    payload: z.infer<typeof EnrollmentActivatedPayload>,
  ) {
    const validated = EnrollmentActivatedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.ENROLLMENT_ACTIVATED,
      organizationId: validated.organizationId,
      actorId: validated.studentId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishSessionCreated(payload: z.infer<typeof ClassSessionCreatedPayload>) {
    const validated = ClassSessionCreatedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.SESSION_CREATED,
      organizationId: validated.organizationId,
      actorId:
        validated.overrideInstructorProfileId ??
        validated.overrideTeacherId ??
        validated.classScheduleId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  /**
   * publishSessionStatusChanged — bắn khi buổi học bị hủy/hoàn thành.
   * CANCELLED bắn ngay để notification/ có thể báo học viên bị ảnh hưởng.
   */
  async publishSessionStatusChanged(payload: z.infer<typeof ClassSessionStatusChangedPayload>) {
    const validated = ClassSessionStatusChangedPayload.parse(payload)
    await this.eventBus.publish({
      type: CLASS_EVENTS.SESSION_STATUS_CHANGED,
      organizationId: validated.organizationId,
      actorId: validated.changedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }
}
