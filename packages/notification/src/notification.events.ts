/**
 * notification.events.ts — Domain Event Subscribers for Notification Domain
 *
 * Rules:
 * 1. Financial events (finance.invoice_created, finance.payment_received) are financial facts only.
 * 2. Never infer domain side effects like slot release or class cancellation from financial events.
 * 3. Never throw errors in event subscribers to crash event dispatcher; log & record SKIPPED delivery.
 */

import type {
  EventBus,
  DomainEvent,
  ClassScheduleStatusChangedEvent,
  EnrollmentActivatedEvent,
  WaitlistPromotedEvent,
  InvoiceCreatedEvent,
  PaymentReceivedEvent,
  PayrollPeriodLockedEvent,
} from '@stuvin/events'
import type { NotificationService } from './notification.service.ts'
import type { TenantContext } from './notification.types.ts'

function getEventId(event: DomainEvent): string {
  return (event as { id?: string }).id ?? `${event.type}_${event.timestamp.getTime()}_${event.actorId}`
}

export function registerNotificationSubscribers(
  eventBus: EventBus,
  service: NotificationService,
) {
  // 1. Class Schedule Status Changed (Cancelled)
  eventBus.subscribe('class.schedule_status_changed', async (event: ClassScheduleStatusChangedEvent) => {
    if (event.payload.newStatus !== 'CANCELLED') return

    const eventId = getEventId(event)
    const ctx: TenantContext = {
      organizationId: event.payload.organizationId,
      userId: event.payload.changedBy,
      role: 'SYSTEM',
      permissions: [],
    }

    try {
      await service.createNotification(ctx, {
        organizationId: event.payload.organizationId,
        type: 'class_schedule_cancelled',
        title: 'Thông báo hủy lịch học',
        templateVariables: {
          className: event.payload.classScheduleId,
          reason: 'Lớp học đã bị hủy theo quyết định của trung tâm',
        },
        sourceEventId: eventId,
        sourceEventType: event.type,
      })
    } catch (err) {
      console.error(`[notification] Error processing class.schedule_status_changed event ${eventId}:`, err)
    }
  })

  // 2. Class Enrollment Activated
  eventBus.subscribe('class.enrollment_activated', async (event: EnrollmentActivatedEvent) => {
    const eventId = getEventId(event)
    const ctx: TenantContext = {
      organizationId: event.payload.organizationId,
      userId: event.payload.studentId,
      role: 'STUDENT',
      permissions: [],
    }

    try {
      await service.createNotification(ctx, {
        organizationId: event.payload.organizationId,
        recipientStudentId: event.payload.studentId,
        type: 'enrollment_activated',
        title: 'Xác nhận đăng ký môn học thành công',
        templateVariables: {
          className: event.payload.classScheduleId,
        },
        sourceEventId: eventId,
        sourceEventType: event.type,
      })
    } catch (err) {
      console.error(`[notification] Error processing class.enrollment_activated event ${eventId}:`, err)
    }
  })

  // 3. Class Waitlist Promoted
  eventBus.subscribe('class.waitlist_promoted', async (event: WaitlistPromotedEvent) => {
    try {
      const payload = event.payload as Record<string, unknown>
      await service.sendWaitlistPromotionNotification({
        organizationId: event.payload.organizationId,
        studentId: event.payload.studentId,
        studentName: typeof payload.studentName === 'string' ? payload.studentName : undefined,
        className: typeof payload.className === 'string' ? payload.className : event.payload.classScheduleId,
        classTime: typeof payload.classTime === 'string' || payload.classTime instanceof Date ? (payload.classTime as Date | string) : undefined,
        enrollmentId: event.payload.enrollmentId,
      })
    } catch (err) {
      console.error(`[notification] Error processing class.waitlist_promoted event:`, err)
    }
  })

  // 4. Finance Invoice Created
  eventBus.subscribe('finance.invoice_created', async (event: InvoiceCreatedEvent) => {
    const eventId = getEventId(event)
    const ctx: TenantContext = {
      organizationId: event.payload.organizationId,
      userId: event.payload.studentId,
      role: 'STUDENT',
      permissions: [],
    }

    try {
      await service.createNotification(ctx, {
        organizationId: event.payload.organizationId,
        recipientStudentId: event.payload.studentId,
        type: 'invoice_created',
        title: 'Thông báo học phí mới',
        templateVariables: {
          paymentCode: event.payload.paymentCode,
          amount: event.payload.amount,
          currency: event.payload.currency,
          description: `Phiếu thu học phí (${event.payload.sourceType})`,
        },
        sourceEventId: eventId,
        sourceEventType: event.type,
      })
    } catch (err) {
      console.error(`[notification] Error processing finance.invoice_created event ${eventId}:`, err)
    }
  })

  // 5. Finance Payment Received
  eventBus.subscribe('finance.payment_received', async (event: PaymentReceivedEvent) => {
    const eventId = getEventId(event)
    const ctx: TenantContext = {
      organizationId: event.payload.organizationId,
      userId: event.payload.studentId,
      role: 'STUDENT',
      permissions: [],
    }

    try {
      await service.createNotification(ctx, {
        organizationId: event.payload.organizationId,
        recipientStudentId: event.payload.studentId,
        type: 'payment_received',
        title: 'Xác nhận thanh toán thành công',
        templateVariables: {
          amount: event.payload.amount,
          currency: event.payload.currency,
          provider: event.payload.provider,
        },
        sourceEventId: eventId,
        sourceEventType: event.type,
      })
    } catch (err) {
      console.error(`[notification] Error processing finance.payment_received event ${eventId}:`, err)
    }
  })

  // 6. Payroll Period Locked
  eventBus.subscribe('payroll.period.locked', async (event: PayrollPeriodLockedEvent) => {
    const eventId = getEventId(event)
    const ctx: TenantContext = {
      organizationId: event.payload.organizationId,
      userId: event.payload.approvedBy,
      role: 'ADMIN',
      permissions: [],
    }

    try {
      await service.createNotification(ctx, {
        organizationId: event.payload.organizationId,
        recipientUserId: event.payload.approvedBy,
        type: 'payroll_period_locked',
        title: 'Phiếu lương kỳ đã khóa',
        templateVariables: {
          period: event.payload.period,
          totalAmount: '0',
        },
        sourceEventId: eventId,
        sourceEventType: event.type,
      })
    } catch (err) {
      console.error(`[notification] Error processing payroll.period.locked event ${eventId}:`, err)
    }
  })
}
