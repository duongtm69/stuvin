/**
 * src/index.ts — Public API of the class domain package
 *
 * Hai hàm public contract (không có permission gate — xem ARCHITECTURE.md § 12):
 *   ClassService.isSessionValid()    → attendance/ gọi trước khi ghi điểm danh
 *   ClassService.isStudentEnrolled() → attendance/ gọi trước khi ghi điểm danh
 */

// Service
export { ClassService } from './class.service.ts'

// Handlers
export { BookingCancelledHandler, type WaitlistPromotionResult } from './booking-cancelled.handler.ts'

// Repository
export { ClassRepository } from './class.repository.ts'

// Events
export {
  ClassEventPublisher,
  CLASS_EVENTS,
  ClassScheduleCreatedPayload,
  ClassScheduleStatusChangedPayload,
  StudentEnrolledInClassPayload,
  EnrollmentCancelledPayload,
  BookingCancelledPayload,
  WaitlistPromotedPayload,
  ClassSessionCreatedPayload,
  ClassSessionStatusChangedPayload,
  type ClassEventName,
} from './class.events.ts'

// Validators
export {
  createClassScheduleSchema,
  updateClassScheduleSchema,
  listClassSchedulesSchema,
  createEnrollmentSchema,
  createClassSessionSchema,
  updateClassSessionSchema,
  listSessionsByDateRangeSchema,
  type CreateClassScheduleSchema,
  type UpdateClassScheduleSchema,
  type ListClassSchedulesSchema,
  type CreateEnrollmentSchema,
  type CreateClassSessionSchema,
  type UpdateClassSessionSchema,
  type ListSessionsByDateRangeSchema,
} from './class.validator.ts'

// Types
export type {
  ClassSchedule,
  ClassSession,
  Enrollment,
  ClassScheduleStatus,
  ClassSessionStatus,
  EnrollmentStatus,
  TenantContext,
  CreateClassScheduleInput,
  UpdateClassScheduleInput,
  ListClassSchedulesInput,
  CreateEnrollmentInput,
  EnrollStudentOptions,
  CancelBookingOptions,
  CancelBookingResult,
  CreateClassSessionInput,
  UpdateClassSessionInput,
  PaginatedResult,
  // Public cross-domain contract types (consumed by attendance/)
  SessionValidity,
  StudentEnrollmentStatus,
  // Calendar DTO
  ClassSessionCalendarItem,
  ListSessionsByDateRangeInput,
  // Class Roster & Attendance DTOs
  ClassRosterResult,
  ClassRosterItem,
  ClassRosterStudent,
  ClassRosterEntitlement,
  // Waitlist Operations DTOs
  PromoteWaitlistInput,
  PromoteWaitlistResult,
  RemoveWaitlistInput,
  ReorderWaitlistInput,
  ReorderWaitlistResult,
  NotifyWaitlistInput,
  ForceBookInput,
  MaterializedOccurrencesResult,
  SkippedOccurrence,
} from './class.types.ts'

// Policies
export { ClassPolicies } from './class.policies.ts'

// Recurrence
export { computeScheduleOccurrences, type OccurrenceSlot, type ComputeOccurrencesOptions } from './recurrence.ts'

// Canonical Booking Authority
export {
  CAPACITY_CONSUMING_BOOKING_STATES,
  CANONICAL_INITIAL_BOOKING_STATE,
  type CapacityConsumingBookingState,
  type OccurrenceCapacityInfo,
  type FinalizeBookingResult,
  acquireSessionLock,
  validateSessionBookability,
  getOccurrenceOccupancyAndCapacity,
  checkDuplicateBooking,
  expireStaleSeatHolds,
  finalizeBookingPayment,
} from './canonical-booking.ts'

export { retryClassCheckoutReview, ClassCheckoutReviewError, fulfillSettledClassInvoice, CLASS_CHECKOUT_FULFILLMENT_EVENT, CLASS_CHECKOUT_REVIEW_EVENT, type PaidCheckoutFulfillmentResult } from './paid-checkout-fulfillment.ts'
export { getClassInvoiceFulfillmentProjection, type ClassInvoiceFulfillmentStatus } from './invoice-fulfillment-projection.ts'

export { listClassCheckoutReviews, getClassCheckoutReview, getClassCheckoutReviewCommand } from './checkout-review-query.ts'
