/**
 * packages/events/src/audit-subscriber.ts
 *
 * Subscribe tất cả business events → ghi AuditLogBusiness tự động.
 * Chỉ cần gọi registerAuditSubscriber(prisma) một lần khi app khởi động.
 *
 * Pattern: event.type → entity + action
 * ví dụ: "student.enrolled" → entity="Student", action="enrolled"
 */

import type { AnyDomainEvent } from './domain-events'
import { eventBus } from './event-bus'

// Minimal interface — tránh import từ @stuvin/db hoặc @prisma/client
// (sẽ tạo circular dependency: events → db → events)
// Bất kỳ object nào có auditLogBusiness.create() đều thoả mãn interface này
interface AuditLogWriter {
  auditLogBusiness: {
    create: (args: {
      data: {
        entity: string
        entityId: string
        action: string
        actorId: string
        organizationId: string
        after?: Record<string, unknown>
        metadata: Record<string, unknown>
      }
    }) => Promise<unknown>
  }
}

// Map event type → { entity, action }
const EVENT_TO_AUDIT: Record<
  string,
  { entity: string; action: string; entityIdKey: string }
> = {
  'student.enrolled':   { entity: 'Student',   action: 'created',  entityIdKey: 'studentId' },
  'student.deleted':    { entity: 'Student',   action: 'deleted',  entityIdKey: 'studentId' },
  'student.updated':    { entity: 'Student',   action: 'updated',  entityIdKey: 'studentId' },
  'member.registered':  { entity: 'Membership', action: 'created',  entityIdKey: 'userId' },
  'member.revoked':     { entity: 'Membership', action: 'deleted',  entityIdKey: 'userId' },
  'member.invitation_accepted': { entity: 'Membership', action: 'invitation_accepted', entityIdKey: 'invitationId' },
  'payment.succeeded':  { entity: 'Payment',   action: 'succeeded', entityIdKey: 'referenceId' },
  'payment.failed':     { entity: 'Payment',   action: 'failed',    entityIdKey: 'referenceId' },
  'membership_plan.expired': { entity: 'Subscription', action: 'expired', entityIdKey: 'planId' },
  'attendance.recorded': { entity: 'Attendance', action: 'recorded', entityIdKey: 'classScheduleId' },
}

export function registerAuditSubscriber(prisma: AuditLogWriter): () => void {
  const unsubscribe = eventBus.subscribe('*', async (event: AnyDomainEvent) => {
    const mapping = EVENT_TO_AUDIT[event.type]
    if (!mapping) {
      // Organization events (created/updated) không log vào AuditLogBusiness
      // — chỉ dùng cho cache invalidation
      return
    }

    const payload = (event as AnyDomainEvent & { payload: Record<string, unknown> }).payload ?? {}
    const entityId = String(payload[mapping.entityIdKey] ?? 'unknown')

    try {
      await prisma.auditLogBusiness.create({
        data: {
          entity: mapping.entity,
          entityId,
          action: mapping.action,
          actorId: event.actorId,
          organizationId: event.organizationId,
          after: payload,
          metadata: event.metadata ?? {},
        },
      })
    } catch (err) {
      // Audit log failure không được làm crash business logic
      console.error('[AuditSubscriber] Failed to write audit log:', err)
    }
  })

  return unsubscribe
}
