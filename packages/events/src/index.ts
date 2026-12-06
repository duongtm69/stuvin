/**
 * packages/events — Domain Event Bus
 *
 * Exports:
 * - eventBus: singleton EventBus instance
 * - EventBus: class (nếu cần test với instance riêng)
 * - All domain event types
 * - registerAuditSubscriber: gọi khi app khởi động
 */

export { eventBus, EventBus } from './event-bus'
export type { AnyDomainEvent, DomainEvent } from './domain-events'
export type {
  OrganizationCreatedEvent,
  OrganizationUpdatedEvent,
  MemberRegisteredEvent,
  MembershipRevokedEvent,
  MemberRoleChangedEvent,
  InvitationAcceptedEvent,
  StudentEnrolledEvent,
  StudentDeletedEvent,
  StudentUpdatedEvent,
  TeacherCreatedEvent,
  TeacherUpdatedEvent,
  TeacherDeletedEvent,
  TeacherStatusChangedEvent,
  InstructorCreatedEvent,
  InstructorUpdatedEvent,
  InstructorDeletedEvent,
  InstructorStatusChangedEvent,
  ClassScheduleCreatedEvent,
  ClassScheduleStatusChangedEvent,
  StudentEnrolledInClassEvent,
  EnrollmentActivatedEvent,
  EnrollmentCancelledEvent,
  BookingCancelledEvent,
  WaitlistPromotedEvent,
  InvoiceCreatedEvent,
  InvoiceCancelledEvent,
  PaymentReceivedEvent,
  RefundProcessedEvent,
  PayrollPeriodLockedEvent,
  AttendanceRecordedEvent,
  MarketingTrialBookedEvent,
} from './domain-events'
export { registerAuditSubscriber } from './audit-subscriber'
