import { z } from 'zod'
import type { TenantContext } from '../types.ts'
import { isAutomationTimeZone } from './local-time-schedule.ts'

// Re-export tenant context type
export type { TenantContext }

// -------------------------------------------------------------
// Approved Trigger Registry
// -------------------------------------------------------------
export const APPROVED_TRIGGERS = [
  'lead.created',
  'lead.stage_changed',
  'lead.converted',
  'customer.created',
  'customer.tag_added',
  'membership.started',
  'membership.expiring',
  'class.booking_created',
  'class.booking_cancelled',
  'appointment.confirmed',
  'appointment.cancelled',
  'invoice.overdue',
  'payment.received',
] as const

export type ApprovedTriggerType = (typeof APPROVED_TRIGGERS)[number]

export const TriggerDefinitionSchema = z.object({
  type: z.enum(APPROVED_TRIGGERS),
  conditions: z.record(z.unknown()).optional(),
})

export type TriggerDefinition = z.infer<typeof TriggerDefinitionSchema>

// -------------------------------------------------------------
// Entry Filter Schema
// -------------------------------------------------------------
export const EntryFilterDefinitionSchema = z
  .object({
    lifecycleStatus: z.array(z.string()).optional(),
    sources: z.array(z.string()).optional(),
    pipelineStageIds: z.array(z.string()).optional(),
    tags: z.array(z.string()).optional(),
    createdAfter: z.string().datetime().optional(),
    createdBefore: z.string().datetime().optional(),
    hasConsentChannel: z.enum(['EMAIL', 'SMS', 'PHONE', 'ZALO']).optional(),
  })
  .passthrough()

export type EntryFilterDefinition = z.infer<typeof EntryFilterDefinitionSchema>

// -------------------------------------------------------------
// Approved Step Action Schemas
// -------------------------------------------------------------
export const WaitDurationActionSchema = z.object({
  actionType: z.literal('WAIT_DURATION'),
  durationMinutes: z.number().int().min(1).max(525600), // Max 1 year in minutes
})

export const WaitUntilLocalTimeActionSchema = z.object({
  actionType: z.literal('WAIT_UNTIL_LOCAL_TIME'),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'timeOfDay must be HH:mm (24h)'),
  timezone: z.string().refine(isAutomationTimeZone, 'timezone must be a valid timezone name').optional(),
})

export const SendEmailActionSchema = z.object({
  actionType: z.literal('SEND_EMAIL'),
  templateId: z.string().min(1).optional(),
  subject: z.string().min(1).max(200).optional(),
  content: z.string().max(51200).optional(),
  format: z.enum(['HTML', 'TEXT']).default('HTML').optional(),
})

export const AddCustomerTagActionSchema = z.object({
  actionType: z.literal('ADD_CUSTOMER_TAG'),
  tag: z.string().min(1).max(50),
})

export const RemoveCustomerTagActionSchema = z.object({
  actionType: z.literal('REMOVE_CUSTOMER_TAG'),
  tag: z.string().min(1).max(50),
})

export const CreateStaffTaskActionSchema = z.object({
  actionType: z.literal('CREATE_STAFF_TASK'),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  assigneeStaffProfileId: z.string().min(1).max(100).optional(),
  dueInMinutes: z.number().int().min(0).max(525600).optional(),
})

export const StepActionSchema = z.discriminatedUnion('actionType', [
  WaitDurationActionSchema,
  WaitUntilLocalTimeActionSchema,
  SendEmailActionSchema,
  AddCustomerTagActionSchema,
  RemoveCustomerTagActionSchema,
  CreateStaffTaskActionSchema,
])

export type StepAction = z.infer<typeof StepActionSchema>

export const StepDefinitionListSchema = z
  .array(StepActionSchema)
  .min(1, 'Journey must have at least 1 step')
  .max(25, 'Journey cannot have more than 25 steps')
  .refine(
    (steps) => {
      const waitSteps = steps.filter(
        (s) => s.actionType === 'WAIT_DURATION' || s.actionType === 'WAIT_UNTIL_LOCAL_TIME',
      )
      return waitSteps.length <= 5
    },
    'Journey cannot contain more than 5 WAIT steps',
  )
  .refine(
    (steps) => {
      for (const s of steps) {
        if (s.actionType === 'SEND_EMAIL') {
          if (!s.templateId && (!s.subject || !s.content)) {
            return false
          }
        }
      }
      return true
    },
    'SEND_EMAIL action must provide either templateId or both subject and content',
  )

export type StepDefinitionList = z.infer<typeof StepDefinitionListSchema>

// -------------------------------------------------------------
// DTO Schemas
// -------------------------------------------------------------
export const CreateJourneySchema = z.object({
  name: z.string().min(1).max(120),
  subjectType: z.enum(['LEAD', 'CUSTOMER'] as const),
  triggerDefinition: TriggerDefinitionSchema,
  entryFilterDefinition: EntryFilterDefinitionSchema.optional(),
  steps: StepDefinitionListSchema.optional(),
})

export type CreateJourneyDTO = z.infer<typeof CreateJourneySchema>

export const UpdateJourneySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  triggerDefinition: TriggerDefinitionSchema.optional(),
  entryFilterDefinition: EntryFilterDefinitionSchema.optional(),
  expectedVersion: z.number().int().min(1).optional(),
})

export type UpdateJourneyDTO = z.infer<typeof UpdateJourneySchema>

export const SetStepsSchema = z.object({
  steps: StepDefinitionListSchema,
  expectedVersion: z.number().int().min(1).optional(),
})

export type SetStepsDTO = z.infer<typeof SetStepsSchema>

export const PublishJourneySchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
})

export type PublishJourneyDTO = z.infer<typeof PublishJourneySchema>

export const MAX_RECURSION_DEPTH = 10

export const IngestEventSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.enum(APPROVED_TRIGGERS),
  subjectType: z.enum(['LEAD', 'CUSTOMER'] as const),
  subjectId: z.string().min(1),
  occurredAt: z.string().datetime().optional(),
  payload: z.record(z.unknown()).optional().default({}),
  correlationId: z.string().optional(),
  causationId: z.string().optional(),
  originJourneyId: z.string().optional(),
  originJourneyRunId: z.string().optional(),
  visitedJourneyIds: z.array(z.string()).optional(),
  causationPath: z.array(z.string()).optional(),
})

export type IngestEventDTO = z.infer<typeof IngestEventSchema>

export const RetryStepSchema = z.object({
  idempotencyKey: z.string().min(1).optional(),
  runImmediately: z.boolean().optional(),
})

export type RetryStepDTO = z.infer<typeof RetryStepSchema>

// -------------------------------------------------------------
// Domain Error Classes
// -------------------------------------------------------------
export class JourneyNotFoundError extends Error {
  readonly code = 'JOURNEY_NOT_FOUND'
  constructor(message = 'Marketing automation journey not found') {
    super(message)
    this.name = 'JourneyNotFoundError'
  }
}

export class JourneyVersionNotFoundError extends Error {
  readonly code = 'JOURNEY_VERSION_NOT_FOUND'
  constructor(message = 'Journey version not found') {
    super(message)
    this.name = 'JourneyVersionNotFoundError'
  }
}

export class JourneyImmutableError extends Error {
  readonly code = 'JOURNEY_IMMUTABLE'
  constructor(message = 'Published journey versions are immutable') {
    super(message)
    this.name = 'JourneyImmutableError'
  }
}

export class InvalidTriggerError extends Error {
  readonly code = 'INVALID_TRIGGER'
  constructor(message = 'Invalid trigger definition') {
    super(message)
    this.name = 'InvalidTriggerError'
  }
}

export class InvalidStepError extends Error {
  readonly code = 'INVALID_STEP'
  constructor(message = 'Invalid step action or structure') {
    super(message)
    this.name = 'InvalidStepError'
  }
}

export class InvalidJourneyStateError extends Error {
  readonly code = 'INVALID_JOURNEY_STATE'
  constructor(message = 'Journey is not in a valid state for this operation') {
    super(message)
    this.name = 'InvalidJourneyStateError'
  }
}

export class EnrollmentNotFoundError extends Error {
  readonly code = 'ENROLLMENT_NOT_FOUND'
  constructor(message = 'Automation enrollment not found') {
    super(message)
    this.name = 'EnrollmentNotFoundError'
  }
}

export class StepExecutionNotFoundError extends Error {
  readonly code = 'STEP_EXECUTION_NOT_FOUND'
  constructor(message = 'Step execution not found') {
    super(message)
    this.name = 'StepExecutionNotFoundError'
  }
}

export class RecursionDetectedError extends Error {
  readonly code = 'RECURSION_DETECTED'
  constructor(message = 'Self-trigger recursion detected: event originated from this journey run') {
    super(message)
    this.name = 'RecursionDetectedError'
  }
}

export class AutomationConcurrencyError extends Error {
  readonly code = 'AUTOMATION_CONCURRENCY_ERROR'
  constructor(message = 'Journey was concurrently modified') {
    super(message)
    this.name = 'AutomationConcurrencyError'
  }
}

export class AutomationPermissionDeniedError extends Error {
  readonly code = 'AUTOMATION_PERMISSION_DENIED'
  constructor(message = 'Permission denied for marketing automation operation') {
    super(message)
    this.name = 'AutomationPermissionDeniedError'
  }
}

export class AutomationIdempotencyConflictError extends Error {
  readonly code = 'AUTOMATION_IDEMPOTENCY_CONFLICT'
  constructor(message = 'Idempotency key reused with different payload') {
    super(message)
    this.name = 'AutomationIdempotencyConflictError'
  }
}

export class CrossTenantAssigneeError extends Error {
  readonly code = 'STAFF_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Staff profile not found') {
    super(message)
    this.name = 'CrossTenantAssigneeError'
  }
}
