/**
 * teacher.events.ts — Domain Events for the Teacher domain
 *
 * Rule: Domain events are published via Event Bus (packages/events).
 * Subscribers (payroll, notification, audit) react to events independently.
 * Do NOT call other domain services from here — publish event and return.
 *
 * QUAN TRỌNG — TeacherStatusChangedEvent:
 * Khi teacher đổi status (ACTIVE → ON_LEAVE → INACTIVE), subscriber liên quan
 * (payroll, class) phải phản ứng ngay lập tức — không chờ TTL.
 * Pattern này giống member.role_changed trong packages/auth.
 */

import type { EventBus } from '@stuvin/events'
import { z } from 'zod'

// ----------------------------------------------------------------
// Event Zod schemas — consumers validate incoming events with these
// ----------------------------------------------------------------

export const TeacherCreatedPayload = z.object({
  teacherId: z.string(),
  organizationId: z.string(),
  fullName: z.string(),
  createdAt: z.date(),
})

export const TeacherUpdatedPayload = z.object({
  teacherId: z.string(),
  organizationId: z.string(),
  updatedBy: z.string(),
  changedFields: z.array(z.string()),
  before: z.record(z.unknown()),
  after: z.record(z.unknown()),
})

export const TeacherDeletedPayload = z.object({
  teacherId: z.string(),
  organizationId: z.string(),
  deletedBy: z.string(),
  deletedAt: z.date(),
})

/**
 * TeacherStatusChangedPayload — bắn khi status thay đổi (UPDATE trực tiếp, không phải revoke/register).
 * Không giống với TeacherDeleted — teacher vẫn tồn tại nhưng không active.
 * Subscriber phải xử lý ngay, không đợi TTL.
 */
export const TeacherStatusChangedPayload = z.object({
  teacherId: z.string(),
  organizationId: z.string(),
  oldStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE']),
  newStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE']),
  changedBy: z.string(),
})

// ----------------------------------------------------------------
// Event name constants — use these, do NOT hardcode strings
// ----------------------------------------------------------------
export const TEACHER_EVENTS = {
  CREATED: 'teacher.created',
  UPDATED: 'teacher.updated',
  DELETED: 'teacher.deleted',
  STATUS_CHANGED: 'teacher.status_changed',
} as const

export type TeacherEventName = (typeof TEACHER_EVENTS)[keyof typeof TEACHER_EVENTS]

// ----------------------------------------------------------------
// Publisher — injected into TeacherService
// ----------------------------------------------------------------
export class TeacherEventPublisher {
  constructor(private readonly eventBus: EventBus) {}

  async publishCreated(payload: z.infer<typeof TeacherCreatedPayload>) {
    const validated = TeacherCreatedPayload.parse(payload)
    await this.eventBus.publish({
      type: TEACHER_EVENTS.CREATED,
      organizationId: validated.organizationId,
      actorId: validated.teacherId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishUpdated(payload: z.infer<typeof TeacherUpdatedPayload>) {
    const validated = TeacherUpdatedPayload.parse(payload)
    await this.eventBus.publish({
      type: TEACHER_EVENTS.UPDATED,
      organizationId: validated.organizationId,
      actorId: validated.updatedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishDeleted(payload: z.infer<typeof TeacherDeletedPayload>) {
    const validated = TeacherDeletedPayload.parse(payload)
    await this.eventBus.publish({
      type: TEACHER_EVENTS.DELETED,
      organizationId: validated.organizationId,
      actorId: validated.deletedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  /**
   * publishStatusChanged — bắn TeacherStatusChangedEvent.
   * Subscriber liên quan (payroll, class) phải invalidate cache và cập nhật trạng thái ngay,
   * không được dựa vào TTL timeout.
   */
  async publishStatusChanged(payload: z.infer<typeof TeacherStatusChangedPayload>) {
    const validated = TeacherStatusChangedPayload.parse(payload)
    await this.eventBus.publish({
      type: TEACHER_EVENTS.STATUS_CHANGED,
      organizationId: validated.organizationId,
      actorId: validated.changedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }
}
