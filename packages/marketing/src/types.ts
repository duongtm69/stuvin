import { z } from 'zod'

// ============================================================
// TENANT CONTEXT
// ============================================================

export interface TenantContext {
  organizationId: string
  userId: string
  permissions: string[]
}

// ============================================================
// ERROR HIERARCHY
// ============================================================

export class MarketingDomainError extends Error {
  readonly code: string
  readonly statusCode: number

  constructor(message: string, code = 'MARKETING_ERROR', statusCode = 400) {
    super(message)
    this.name = this.constructor.name
    this.code = code
    this.statusCode = statusCode
  }
}

export class LeadNotFoundError extends MarketingDomainError {
  constructor(message = 'Lead not found') {
    super(message, 'LEAD_NOT_FOUND', 404)
  }
}

export class PipelineNotFoundError extends MarketingDomainError {
  constructor(message = 'Lead pipeline not found') {
    super(message, 'PIPELINE_NOT_FOUND', 404)
  }
}

export class StageNotFoundError extends MarketingDomainError {
  constructor(message = 'Pipeline stage not found') {
    super(message, 'STAGE_NOT_FOUND', 404)
  }
}

export class MarketingConcurrencyError extends MarketingDomainError {
  constructor(message = 'Concurrent modification detected. Please refresh and try again.') {
    super(message, 'CONCURRENCY_CONFLICT', 409)
  }
}

export class InvalidStageTransitionError extends MarketingDomainError {
  constructor(message = 'Invalid stage transition.') {
    super(message, 'INVALID_STAGE_TRANSITION', 400)
  }
}

export class LeadAlreadyConvertedError extends MarketingDomainError {
  constructor(message = 'Lead has already been converted and cannot be converted again.') {
    super(message, 'LEAD_ALREADY_CONVERTED', 400)
  }
}

export class IdempotencyConflictError extends MarketingDomainError {
  constructor(message = 'Idempotency conflict: same key provided with different payload.') {
    super(message, 'IDEMPOTENCY_CONFLICT', 409)
  }
}

export class ConsentDomainError extends MarketingDomainError {
  constructor(message = 'Marketing consent error.') {
    super(message, 'CONSENT_ERROR', 400)
  }
}

export class MarketingPermissionDeniedError extends MarketingDomainError {
  constructor(message = 'Permission denied for marketing operation.') {
    super(message, 'PERMISSION_DENIED', 403)
  }
}

export class SegmentNotFoundError extends MarketingDomainError {
  constructor(message = 'Marketing segment not found') {
    super(message, 'SEGMENT_NOT_FOUND', 404)
  }
}

export class TemplateNotFoundError extends MarketingDomainError {
  constructor(message = 'Marketing template not found') {
    super(message, 'TEMPLATE_NOT_FOUND', 404)
  }
}

export class CampaignNotFoundError extends MarketingDomainError {
  constructor(message = 'Marketing campaign not found') {
    super(message, 'CAMPAIGN_NOT_FOUND', 404)
  }
}

export class InvalidCampaignStateError extends MarketingDomainError {
  constructor(message = 'Campaign is in an invalid state for this operation') {
    super(message, 'INVALID_CAMPAIGN_STATE', 400)
  }
}

export class CampaignImmutableError extends MarketingDomainError {
  constructor(message = 'Scheduled or active campaigns are immutable and cannot be modified') {
    super(message, 'CAMPAIGN_IMMUTABLE', 400)
  }
}

export class SuppressedRecipientError extends MarketingDomainError {
  constructor(message = 'Recipient destination is suppressed') {
    super(message, 'RECIPIENT_SUPPRESSED', 400)
  }
}

export class InvalidFilterDslError extends MarketingDomainError {
  constructor(message = 'Invalid filter DSL definition') {
    super(message, 'INVALID_FILTER_DSL', 400)
  }
}

export class WebhookSignatureError extends MarketingDomainError {
  constructor(message = 'Invalid webhook signature or expired timestamp') {
    super(message, 'WEBHOOK_SIGNATURE_INVALID', 401)
  }
}

// ============================================================
// FILTER DSL SCHEMAS
// ============================================================

export const LeadFilterDslSchema = z
  .object({
    lifecycleStatus: z.array(z.enum(['OPEN', 'CONVERTED', 'LOST', 'ARCHIVED'])).optional(),
    pipelineStageIds: z.array(z.string()).optional(),
    sources: z.array(z.string()).optional(),
    createdAfter: z.string().datetime().optional(),
    createdBefore: z.string().datetime().optional(),
    hasConsentChannel: z.enum(['EMAIL', 'SMS', 'PHONE', 'ZALO']).optional(),
  })
  .strict()

export type LeadFilterDsl = z.infer<typeof LeadFilterDslSchema>

export const CustomerFilterDslSchema = z
  .object({
    tags: z.array(z.string()).optional(),
    membershipStatus: z.array(z.enum(['ACTIVE', 'EXPIRED', 'CANCELLED', 'PAUSED'])).optional(),
    locationIds: z.array(z.string()).optional(),
    createdAfter: z.string().datetime().optional(),
    createdBefore: z.string().datetime().optional(),
    hasConsentChannel: z.enum(['EMAIL', 'SMS', 'PHONE', 'ZALO']).optional(),
  })
  .strict()

export type CustomerFilterDsl = z.infer<typeof CustomerFilterDslSchema>

// ============================================================
// ZOD SCHEMAS & DTOs
// ============================================================

export const CreatePipelineSchema = z.object({
  name: z.string().min(1).max(255),
  isDefault: z.boolean().optional(),
})
export type CreatePipelineDTO = z.input<typeof CreatePipelineSchema>

export const UpdatePipelineSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  isDefault: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type UpdatePipelineDTO = z.input<typeof UpdatePipelineSchema>

export const CreateStageSchema = z.object({
  pipelineId: z.string().min(1),
  name: z.string().min(1).max(255),
  position: z.number().int().positive().optional(),
  terminalType: z.enum(['NONE', 'WON', 'LOST']).optional().default('NONE'),
})
export type CreateStageDTO = z.input<typeof CreateStageSchema>

export const UpdateStageSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  position: z.number().int().positive().optional(),
  terminalType: z.enum(['NONE', 'WON', 'LOST']).optional(),
  archived: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type UpdateStageDTO = z.input<typeof UpdateStageSchema>

export const ReorderStagesSchema = z.object({
  pipelineId: z.string().min(1),
  stageIds: z.array(z.string()).min(1),
  expectedPipelineVersion: z.number().int().positive().optional(),
})
export type ReorderStagesDTO = z.input<typeof ReorderStagesSchema>

export const CreateLeadSchema = z.object({
  source: z.string().min(1).max(100).default('DIRECT'),
  sourceKey: z.string().max(255).optional(),
  displayName: z.string().min(1).max(255),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(8).max(20).nullable().optional(),
  pipelineStageId: z.string().optional(),
  assigneeStaffProfileId: z.string().nullable().optional(),
  initialNote: z.string().max(2000).optional(),
  idempotencyKey: z.string().max(255).optional(),
})
export type CreateLeadDTO = z.input<typeof CreateLeadSchema>

export const UpdateLeadSchema = z.object({
  displayName: z.string().min(1).max(255).optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(8).max(20).nullable().optional(),
  source: z.string().min(1).max(100).optional(),
  sourceKey: z.string().max(255).nullable().optional(),
  expectedVersion: z.number().int().positive(),
})
export type UpdateLeadDTO = z.input<typeof UpdateLeadSchema>

export const TransitionLeadStageSchema = z.object({
  stageId: z.string().min(1),
  reason: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive(),
  idempotencyKey: z.string().max(255).optional(),
})
export type TransitionLeadStageDTO = z.input<typeof TransitionLeadStageSchema>

export const AssignLeadSchema = z.object({
  assigneeStaffProfileId: z.string().nullable(),
  reason: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive(),
  idempotencyKey: z.string().max(255).optional(),
})
export type AssignLeadDTO = z.input<typeof AssignLeadSchema>

export const AddLeadActivitySchema = z.object({
  type: z.enum(['NOTE', 'CALL', 'EMAIL', 'MEETING']),
  payload: z.record(z.unknown()),
  idempotencyKey: z.string().max(255).optional(),
})
export type AddLeadActivityDTO = z.input<typeof AddLeadActivitySchema>

export const RecordMarketingConsentSchema = z.object({
  subjectType: z.enum(['LEAD', 'CUSTOMER']),
  subjectId: z.string().min(1),
  channel: z.enum(['EMAIL', 'SMS', 'PHONE', 'ZALO']),
  status: z.enum(['GRANTED', 'WITHDRAWN']),
  source: z.string().min(1).max(100),
  policyVersion: z.string().max(50).optional().default('1.0'),
  evidence: z.record(z.unknown()).optional().default({}),
  idempotencyKey: z.string().max(255).optional(),
})
export type RecordMarketingConsentDTO = z.input<typeof RecordMarketingConsentSchema>

export const ConvertLeadSchema = z.object({
  leadId: z.string().min(1),
  targetCustomerProfileId: z.string().optional(),
  newCustomerData: z
    .object({
      fullName: z.string().min(1).max(255).optional(),
      email: z.string().email().nullable().optional(),
      phone: z.string().min(8).max(20).nullable().optional(),
      dateOfBirth: z.string().datetime().nullable().optional(),
      gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
    })
    .optional(),
  expectedLeadVersion: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(255),
})
export type ConvertLeadDTO = z.input<typeof ConvertLeadSchema>

// ============================================================
// PHASE 3.7 DTO SCHEMAS
// ============================================================

export const CreateSegmentSchema = z.object({
  name: z.string().min(1).max(255),
  subjectType: z.enum(['LEAD', 'CUSTOMER']),
  filterDefinition: z.record(z.unknown()),
})
export type CreateSegmentDTO = z.input<typeof CreateSegmentSchema>

export const UpdateSegmentSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  filterDefinition: z.record(z.unknown()).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type UpdateSegmentDTO = z.input<typeof UpdateSegmentSchema>

export const CreateTemplateSchema = z.object({
  name: z.string().min(1).max(255),
  subject: z.string().min(1).max(500),
  content: z.string().min(1).max(50000), // Bounded 50KB
  format: z.enum(['TEXT', 'HTML']).optional().default('HTML'),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional().default('DRAFT'),
})
export type CreateTemplateDTO = z.input<typeof CreateTemplateSchema>

export const UpdateTemplateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  subject: z.string().min(1).max(500).optional(),
  content: z.string().min(1).max(50000).optional(),
  format: z.enum(['TEXT', 'HTML']).optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type UpdateTemplateDTO = z.input<typeof UpdateTemplateSchema>

export const CreateCampaignSchema = z.object({
  name: z.string().min(1).max(255),
  channel: z.enum(['EMAIL']).default('EMAIL'),
  segmentId: z.string().min(1).optional(),
  templateId: z.string().min(1).optional(),
  scheduleAt: z.string().datetime().optional(), // ISO string UTC or org-local
  timezone: z.string().max(100).optional().default('UTC'),
})
export type CreateCampaignDTO = z.input<typeof CreateCampaignSchema>

export const UpdateCampaignSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  segmentId: z.string().min(1).optional(),
  templateId: z.string().min(1).optional(),
  scheduleAt: z.string().datetime().nullable().optional(),
  timezone: z.string().max(100).optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type UpdateCampaignDTO = z.input<typeof UpdateCampaignSchema>

export const ScheduleCampaignSchema = z.object({
  campaignId: z.string().min(1),
  scheduleAt: z.string().datetime().optional(),
  timezone: z.string().max(100).optional(),
  expectedVersion: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(255),
})
export type ScheduleCampaignDTO = z.input<typeof ScheduleCampaignSchema>

export const CancelCampaignSchema = z.object({
  campaignId: z.string().min(1),
  reason: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
})
export type CancelCampaignDTO = z.input<typeof CancelCampaignSchema>

export const CreateSuppressionSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS', 'PHONE', 'ZALO']).default('EMAIL'),
  destination: z.string().min(1),
  reason: z.enum(['UNSUBSCRIBED', 'HARD_BOUNCE', 'COMPLAINT', 'MANUAL']),
})
export type CreateSuppressionDTO = z.input<typeof CreateSuppressionSchema>

export interface SendMarketingEmailInput {
  recipientId: string
  to: string
  subject: string
  content: string
  format: 'TEXT' | 'HTML'
  campaignId: string
  organizationId: string
  deliveryId?: string | undefined
  idempotencyKey?: string | undefined
}

export interface DeliveryResult {
  success: boolean
  provider: string
  providerMessageId?: string | undefined
  errorCode?: string | undefined
  errorCategory?: string | undefined
  retryAfterMs?: number | undefined
  deliveryState?: 'SENT' | 'FAILED' | 'UNKNOWN_RECONCILIATION_REQUIRED' | undefined
  metadata?: Record<string, unknown> | undefined
}

export class ProductionProviderError extends MarketingDomainError {
  constructor(message = 'Mock/Fake marketing delivery providers are strictly prohibited in production') {
    super(message, 'MARKETING_PROVIDER_UNAVAILABLE', 503)
  }
}

