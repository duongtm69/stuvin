import { z } from 'zod'
import {
  type CommunityTierStatus,
  type CommunityRuleType,
  type CommunityRuleStatus,
  type CommunityGrantSource,
  type CommunityGrantStatus,
  type CommunityPostStatus,
  type CommunityBodyFormat,
  type CommunityAudienceType,
  type CommunityCommentStatus,
  type CommunityReactionType,
  type CommunityModerationEntityType,
  type CommunityModerationAction,
} from '@stuvin/db'

export {
  type CommunityTierStatus,
  type CommunityRuleType,
  type CommunityRuleStatus,
  type CommunityGrantSource,
  type CommunityGrantStatus,
  type CommunityPostStatus,
  type CommunityBodyFormat,
  type CommunityAudienceType,
  type CommunityCommentStatus,
  type CommunityReactionType,
  type CommunityModerationEntityType,
  type CommunityModerationAction,
}

// -------------------------------------------------------------
// Domain Context
// -------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId?: string
  staffProfileId?: string
  customerProfileId?: string
  customerProfileIds?: string[]
  isStaff?: boolean
}

// -------------------------------------------------------------
// Custom Domain Error Classes
// -------------------------------------------------------------
export class CommunityAccessDeniedError extends Error {
  readonly code = 'COMMUNITY_ACCESS_DENIED'
  readonly status = 404 // Strict requirement: customer without access receives 404 with zero metadata leakage
  constructor(message = 'Resource not found or access denied') {
    super(message)
    this.name = 'CommunityAccessDeniedError'
  }
}

export class PostNotFoundError extends Error {
  readonly code = 'POST_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Community post not found') {
    super(message)
    this.name = 'PostNotFoundError'
  }
}

export class PostArchivedError extends Error {
  readonly code = 'POST_ARCHIVED'
  readonly status = 400
  constructor(message = 'Community post is archived and cannot receive new content, comments, or reactions') {
    super(message)
    this.name = 'PostArchivedError'
  }
}

export class TierNotFoundError extends Error {
  readonly code = 'TIER_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Community access tier not found') {
    super(message)
    this.name = 'TierNotFoundError'
  }
}

export class TierArchivedError extends Error {
  readonly code = 'TIER_ARCHIVED'
  readonly status = 400
  constructor(message = 'Community access tier is archived and cannot accept new rules, grants, or posts') {
    super(message)
    this.name = 'TierArchivedError'
  }
}

export class RevisionImmutableError extends Error {
  readonly code = 'REVISION_IMMUTABLE'
  readonly status = 400
  constructor(message = 'Published or scheduled post revisions are immutable; create a new revision to make changes') {
    super(message)
    this.name = 'RevisionImmutableError'
  }
}

export class ConcurrencyConflictError extends Error {
  readonly code = 'CONCURRENCY_CONFLICT'
  readonly status = 409
  constructor(message = 'Expected version does not match current version') {
    super(message)
    this.name = 'ConcurrencyConflictError'
  }
}

export class IdempotencyConflictError extends Error {
  readonly code = 'IDEMPOTENCY_CONFLICT'
  readonly status = 409
  constructor(message = 'Idempotency key has already been used with a different payload') {
    super(message)
    this.name = 'IdempotencyConflictError'
  }
}

export class InvalidReplyDepthError extends Error {
  readonly code = 'INVALID_REPLY_DEPTH'
  readonly status = 400
  constructor(message = 'Comments support a maximum of 1 nesting level (no replies to replies)') {
    super(message)
    this.name = 'InvalidReplyDepthError'
  }
}

export class InvalidParentCommentError extends Error {
  readonly code = 'INVALID_PARENT_COMMENT'
  readonly status = 400
  constructor(message = 'Parent comment does not belong to the targeted post or organization') {
    super(message)
    this.name = 'InvalidParentCommentError'
  }
}

export class RateLimitExceededError extends Error {
  readonly code = 'RATE_LIMIT_EXCEEDED'
  readonly status = 429
  constructor(message = 'Rate limit threshold exceeded. Please try again later.') {
    super(message)
    this.name = 'RateLimitExceededError'
  }
}

export class XSSValidationError extends Error {
  readonly code = 'XSS_VALIDATION_ERROR'
  readonly status = 400
  constructor(message = 'Content contains disallowed HTML tags or unsafe script attributes') {
    super(message)
    this.name = 'XSSValidationError'
  }
}

export class CustomerPortalAccessInactiveError extends Error {
  readonly code = 'PORTAL_ACCESS_INACTIVE'
  readonly status = 403
  constructor(message = 'Customer portal access is not active or has been revoked') {
    super(message)
    this.name = 'CustomerPortalAccessInactiveError'
  }
}

export class CrossTenantReferenceError extends Error {
  readonly code = 'CROSS_TENANT_REFERENCE'
  readonly status = 404
  constructor(message = 'Referenced entity belongs to another tenant or does not exist') {
    super(message)
    this.name = 'CrossTenantReferenceError'
  }
}

// -------------------------------------------------------------
// Zod Schemas & DTOs
// -------------------------------------------------------------

export const CreateCommunityTierSchema = z.object({
  name: z.string().min(1, 'Tier name is required').max(100),
  description: z.string().max(500).optional(),
})
export type CreateCommunityTierDTO = z.input<typeof CreateCommunityTierSchema>

export const UpdateCommunityTierSchema = z.object({
  expectedVersion: z.number().int().min(1),
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
})
export type UpdateCommunityTierDTO = z.input<typeof UpdateCommunityTierSchema>

export const CreateCommunityTierRuleSchema = z.object({
  ruleType: z.enum(['OFFERING_ENTITLEMENT', 'MEMBERSHIP_STATUS', 'CUSTOMER_TAG']),
  referenceId: z.string().min(1, 'Reference ID is required'),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullable().optional(),
})
export type CreateCommunityTierRuleDTO = z.input<typeof CreateCommunityTierRuleSchema>

export const CreateCommunityGrantSchema = z.object({
  customerProfileId: z.string().min(1, 'Customer Profile ID is required'),
  source: z.enum(['MANUAL', 'IMPORT', 'SYSTEM']).default('MANUAL'),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullable().optional(),
  idempotencyKey: z.string().optional(),
})
export type CreateCommunityGrantDTO = z.input<typeof CreateCommunityGrantSchema>

export const AudienceInputSchema = z.object({
  audienceType: z.enum(['ALL_ACTIVE_CUSTOMERS', 'ACCESS_TIER', 'STAFF_ONLY']),
  accessTierId: z.string().nullable().optional(),
})
export type AudienceInputDTO = z.input<typeof AudienceInputSchema>

export const CreateCommunityPostSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200, 'Title cannot exceed 200 characters'),
  body: z.string().min(1, 'Body is required').max(50000, 'Body cannot exceed 50,000 bytes'),
  bodyFormat: z.enum(['TEXT', 'SANITIZED_HTML']).default('TEXT'),
  audiences: z.array(AudienceInputSchema).min(1, 'At least one audience target is required'),
  publishAt: z.string().datetime().nullable().optional(),
  timezone: z.string().default('UTC'),
})
export type CreateCommunityPostDTO = z.input<typeof CreateCommunityPostSchema>

export const CreatePostRevisionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: z.string().min(1, 'Title is required').max(200),
  body: z.string().min(1, 'Body is required').max(50000),
  bodyFormat: z.enum(['TEXT', 'SANITIZED_HTML']).default('TEXT'),
  audiences: z.array(AudienceInputSchema).optional(),
})
export type CreatePostRevisionDTO = z.input<typeof CreatePostRevisionSchema>

export const SchedulePostSchema = z.object({
  expectedVersion: z.number().int().min(1),
  publishAt: z.string().datetime(),
  timezone: z.string().default('UTC'),
})
export type SchedulePostDTO = z.input<typeof SchedulePostSchema>

export const CreateCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(5000, 'Comment cannot exceed 5,000 characters'),
  parentCommentId: z.string().nullable().optional(),
  idempotencyKey: z.string().min(1, 'Idempotency key is required').max(100),
})
export type CreateCommentDTO = z.input<typeof CreateCommentSchema>

export const ToggleReactionSchema = z.object({
  type: z.enum(['LIKE', 'LOVE', 'CELEBRATE']).nullable().optional(),
})
export type ToggleReactionDTO = z.input<typeof ToggleReactionSchema>

export const ModerateCommentSchema = z.object({
  action: z.enum(['HIDE', 'RESTORE', 'REMOVE']),
  reason: z.string().min(1, 'Moderation reason is required').max(500),
})
export type ModerateCommentDTO = z.input<typeof ModerateCommentSchema>

export const ModeratePostSchema = z.object({
  action: z.enum(['HIDE', 'RESTORE', 'ARCHIVE']),
  reason: z.string().min(1, 'Moderation reason is required').max(500),
})
export type ModeratePostDTO = z.input<typeof ModeratePostSchema>
export type ModerateContentDTO = ModerateCommentDTO | ModeratePostDTO

export const FeedPaginationSchema = z.object({
  cursor: z.string().optional(), // Base64 encoded JSON { publishedAt: string, id: string }
  limit: z.coerce.number().int().min(1).max(50).default(20),
})
export type FeedPaginationDTO = z.infer<typeof FeedPaginationSchema>
