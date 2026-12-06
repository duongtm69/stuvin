/**
 * student.events.ts — Domain Events for the Student domain
 *
 * Rule: Domain events are published via Event Bus (packages/events).
 * Subscribers (payroll, notification, audit) react to events independently.
 * This file: defines event classes + publishes them.
 * Do NOT call other domain services from here — publish event and return.
 */

import type { EventBus } from '@stuvin/events'
import { z } from 'zod'

// ----------------------------------------------------------------
// Event Zod schemas — consumers validate incoming events with these
// ----------------------------------------------------------------

export const StudentEnrolledPayload = z.object({
  studentId: z.string(),
  organizationId: z.string(),
  studentName: z.string(),
  enrolledAt: z.date(),
})

export const StudentDeletedPayload = z.object({
  studentId: z.string(),
  organizationId: z.string(),
  deletedBy: z.string(),
  deletedAt: z.date(),
})

export const StudentUpdatedPayload = z.object({
  studentId: z.string(),
  organizationId: z.string(),
  updatedBy: z.string(),
  changedFields: z.array(z.string()),
  before: z.record(z.unknown()),
  after: z.record(z.unknown()),
})

// ----------------------------------------------------------------
// Event name constants — use these, do NOT hardcode strings
// ----------------------------------------------------------------
export const STUDENT_EVENTS = {
  ENROLLED: 'student.enrolled',
  DELETED: 'student.deleted',
  UPDATED: 'student.updated',
} as const

export type StudentEventName = (typeof STUDENT_EVENTS)[keyof typeof STUDENT_EVENTS]

// ----------------------------------------------------------------
// Publisher — injected into StudentService
// ----------------------------------------------------------------
export class StudentEventPublisher {
  constructor(private readonly eventBus: EventBus) {}

  async publishEnrolled(payload: z.infer<typeof StudentEnrolledPayload>) {
    const validated = StudentEnrolledPayload.parse(payload)
    await this.eventBus.publish({
      type: STUDENT_EVENTS.ENROLLED,
      organizationId: validated.organizationId,
      actorId: validated.studentId,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishDeleted(payload: z.infer<typeof StudentDeletedPayload>) {
    const validated = StudentDeletedPayload.parse(payload)
    await this.eventBus.publish({
      type: STUDENT_EVENTS.DELETED,
      organizationId: validated.organizationId,
      actorId: validated.deletedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }

  async publishUpdated(payload: z.infer<typeof StudentUpdatedPayload>) {
    const validated = StudentUpdatedPayload.parse(payload)
    await this.eventBus.publish({
      type: STUDENT_EVENTS.UPDATED,
      organizationId: validated.organizationId,
      actorId: validated.updatedBy,
      timestamp: new Date(),
      payload: validated,
    } as unknown as Parameters<typeof this.eventBus.publish>[0])
  }
}
