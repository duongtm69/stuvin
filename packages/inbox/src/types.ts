import { z } from 'zod'
import type {
  InboxSubjectType,
  InboxChannel,
  InboxConversationStatus,
  InboxParticipantType,
  InboxParticipantRole,
  InboxParticipantStatus,
  InboxSenderType,
  InboxMessageDirection,
  InboxMessagePurpose,
  InboxDeliveryState,
  InboxConversationEventType,
} from '@stuvin/db'

export type {
  InboxSubjectType,
  InboxChannel,
  InboxConversationStatus,
  InboxParticipantType,
  InboxParticipantRole,
  InboxParticipantStatus,
  InboxSenderType,
  InboxMessageDirection,
  InboxMessagePurpose,
  InboxDeliveryState,
  InboxConversationEventType,
}

// -------------------------------------------------------------
// Tenant Context
// -------------------------------------------------------------
export interface TenantContext {
  organizationId: string
  userId: string
  role?: string | undefined
  permissions?: string[] | undefined
}

// -------------------------------------------------------------
// DTO Schemas
// -------------------------------------------------------------
export const CreateConversationSchema = z.object({
  subjectType: z.enum(['CUSTOMER', 'LEAD', 'TEACHER'] as const),
  subjectId: z.string().min(1),
  channel: z.enum(['IN_APP', 'EMAIL', 'SMS'] as const).default('EMAIL'),
  assignedStaffProfileId: z.string().optional(),
  initialMessage: z
    .object({
      body: z.string().min(1).max(20000),
      purpose: z.enum(['SUPPORT', 'TRANSACTIONAL', 'INTERNAL'] as const).default('SUPPORT'),
      direction: z.enum(['OUTBOUND', 'INTERNAL'] as const).default('OUTBOUND'),
      idempotencyKey: z.string().min(1),
    })
    .optional(),
})

export type CreateConversationDTO = z.infer<typeof CreateConversationSchema>

export const SendMessageSchema = z.object({
  direction: z.enum(['OUTBOUND', 'INTERNAL'] as const).default('OUTBOUND'),
  channel: z.enum(['IN_APP', 'EMAIL', 'SMS'] as const).default('EMAIL'),
  purpose: z.enum(['SUPPORT', 'TRANSACTIONAL', 'INTERNAL'] as const).default('SUPPORT'),
  body: z.string().min(1).max(20000),
  idempotencyKey: z.string().min(1),
})

export type SendMessageDTO = z.infer<typeof SendMessageSchema>

export const AssignStaffSchema = z.object({
  staffProfileId: z.string().nullable(),
  expectedVersion: z.number().int().min(1),
})

export type AssignStaffDTO = z.infer<typeof AssignStaffSchema>

export const UpdateStatusSchema = z.object({
  status: z.enum(['OPEN', 'PENDING', 'CLOSED', 'ARCHIVED'] as const),
  expectedVersion: z.number().int().min(1),
  reopenReason: z.string().optional(),
})

export type UpdateStatusDTO = z.infer<typeof UpdateStatusSchema>

export const AdvanceReadCursorSchema = z.object({
  messageId: z.string().min(1),
})

export type AdvanceReadCursorDTO = z.infer<typeof AdvanceReadCursorSchema>

export const RedactMessageSchema = z.object({
  reason: z.string().min(1).max(500),
})

export type RedactMessageDTO = z.infer<typeof RedactMessageSchema>

export const ReconcileDeliverySchema = z.object({
  resolution: z.enum(['MARK_SENT', 'FORCE_RETRY', 'MARK_FAILED'] as const),
  note: z.string().optional(),
})

export type ReconcileDeliveryDTO = z.infer<typeof ReconcileDeliverySchema>

export const InboundEmailWebhookSchema = z.object({
  providerEventId: z.string().min(1),
  from: z.string().email(),
  to: z.string().email(),
  subject: z.string().min(1),
  body: z.string().min(1),
  providerMessageId: z.string().min(1),
  inReplyToProviderMessageId: z.string().optional(),
  timestamp: z.string(),
  signature: z.string(),
})

export type InboundEmailWebhookDTO = z.infer<typeof InboundEmailWebhookSchema>

// -------------------------------------------------------------
// Delivery Interfaces
// -------------------------------------------------------------
export interface SendInboxMessageInput {
  deliveryId: string
  idempotencyKey: string
  recipientId: string
  recipientEmail: string
  recipientName?: string | undefined
  subject: string
  content: string
  format: 'HTML' | 'TEXT'
  organizationId: string
  conversationId: string
  messageId: string
}

/**
 * Input cho SMS delivery (kênh SMS qua Telnyx/Twilio hoặc ANDROID_GW)
 */
export interface SendSmsInput {
  deliveryId: string
  idempotencyKey: string
  recipientId: string
  recipientPhone: string    // E.164 format: +84987654321 hoặc +12015550123
  recipientName?: string | undefined
  body: string              // Nội dung SMS (tự động chia nhỏ nếu > 160 ký tự)
  organizationId: string
  conversationId: string
  messageId: string
}

/**
 * Input cho Zalo OA 2 chiều
 */
export interface SendZaloMessageInput {
  deliveryId: string
  idempotencyKey: string
  recipientId: string
  recipientPhone: string    // Số điện thoại để map tới Zalo User ID
  recipientZaloUserId?: string | undefined
  recipientName?: string | undefined
  body: string
  organizationId: string
  conversationId: string
  messageId: string
  /** OA credentials được truyền từ config — provider không đọc env trực tiếp */
  oaId: string
  accessToken: string
}

export interface InboxDeliveryResult {
  success: boolean
  provider: string
  providerMessageId?: string | undefined
  errorCode?: string | undefined
  errorCategory?: 'TRANSIENT' | 'PERMANENT' | 'UNCERTAIN' | undefined
  deliveryState?: InboxDeliveryState | undefined
  metadata?: Record<string, unknown> | undefined
}

// -------------------------------------------------------------
// Inbound Webhook Schemas — SMS
// -------------------------------------------------------------
export const InboundSmsWebhookSchema = z.object({
  providerEventId: z.string().min(1),
  provider: z.enum(['TELNYX', 'TWILIO', 'ANDROID_GW'] as const),
  from: z.string().min(1),                // E.164 số người gửi (khách)
  to: z.string().min(1),                  // E.164 số nhận (Studio's number)
  body: z.string().min(1),
  timestamp: z.string(),
  signature: z.string().optional(),        // HMAC để xác thực (optional cho Android GW)
  providerMessageId: z.string().optional(),
  mediaUrls: z.array(z.string()).optional(), // MMS attachments (Telnyx/Twilio)
})

export type InboundSmsWebhookDTO = z.infer<typeof InboundSmsWebhookSchema>

// -------------------------------------------------------------
// Inbound Webhook Schemas — Zalo OA
// -------------------------------------------------------------
export const InboundZaloWebhookSchema = z.object({
  eventName: z.string().min(1),           // "user_send_text" | "follow" | "unfollow" etc.
  timestamp: z.number(),
  oaId: z.string().min(1),
  sender: z.object({
    id: z.string(),
    displayName: z.string().optional(),
    avatar: z.string().optional(),
  }),
  recipient: z.object({
    id: z.string(),
  }),
  message: z.object({
    msgId: z.string(),
    text: z.string().optional(),
    attachments: z.array(z.object({ type: z.string(), payload: z.unknown() })).optional(),
  }).optional(),
  signature: z.string().optional(),
})

export type InboundZaloWebhookDTO = z.infer<typeof InboundZaloWebhookSchema>

// -------------------------------------------------------------
// Domain Errors
// -------------------------------------------------------------
export class InboxPermissionDeniedError extends Error {
  readonly code = 'INBOX_PERMISSION_DENIED'
  readonly status = 403
  constructor(permission = 'inbox.read') {
    super(`Permission denied: "${permission}" required`)
    this.name = 'InboxPermissionDeniedError'
  }
}

export class FeatureInboxDisabledError extends Error {
  readonly code = 'FEATURE_INBOX_DISABLED'
  readonly status = 403
  constructor() {
    super('Unified Inbox feature is not enabled for this organization')
    this.name = 'FeatureInboxDisabledError'
  }
}

export class ConversationNotFoundError extends Error {
  readonly code = 'CONVERSATION_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Inbox conversation not found') {
    super(message)
    this.name = 'ConversationNotFoundError'
  }
}

export class ConversationClosedError extends Error {
  readonly code = 'CONVERSATION_CLOSED'
  readonly status = 400
  constructor(message = 'Cannot reply to a closed conversation. Explicit reopen required.') {
    super(message)
    this.name = 'ConversationClosedError'
  }
}

export class ConversationArchivedError extends Error {
  readonly code = 'CONVERSATION_ARCHIVED'
  readonly status = 400
  constructor(message = 'Cannot modify an archived conversation.') {
    super(message)
    this.name = 'ConversationArchivedError'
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

export class CrossTenantSubjectError extends Error {
  readonly code = 'SUBJECT_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Customer or Lead not found') {
    super(message)
    this.name = 'CrossTenantSubjectError'
  }
}

export class ConcurrencyConflictError extends Error {
  readonly code = 'CONCURRENCY_CONFLICT'
  readonly status = 409
  constructor(message = 'Optimistic lock conflict: conversation was modified by another operation') {
    super(message)
    this.name = 'ConcurrencyConflictError'
  }
}

export class IdempotencyConflictError extends Error {
  readonly code = 'IDEMPOTENCY_CONFLICT'
  readonly status = 409
  constructor(message = 'Idempotency key reused with different payload') {
    super(message)
    this.name = 'IdempotencyConflictError'
  }
}

export class InvalidCommunicationPurposeError extends Error {
  readonly code = 'INVALID_COMMUNICATION_PURPOSE'
  readonly status = 400
  constructor(message = 'Marketing content is not permitted in Unified Inbox. Use marketing campaign or automation.') {
    super(message)
    this.name = 'InvalidCommunicationPurposeError'
  }
}

export class InvalidCursorProgressionError extends Error {
  readonly code = 'INVALID_CURSOR_PROGRESSION'
  readonly status = 400
  constructor(message = 'Read cursor cannot move backward or target a message from another conversation') {
    super(message)
    this.name = 'InvalidCursorProgressionError'
  }
}

export class MessageNotFoundError extends Error {
  readonly code = 'MESSAGE_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Message not found') {
    super(message)
    this.name = 'MessageNotFoundError'
  }
}

export class DeliveryNotFoundError extends Error {
  readonly code = 'DELIVERY_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Inbox delivery record not found') {
    super(message)
    this.name = 'DeliveryNotFoundError'
  }
}

export class RateLimitExceededError extends Error {
  readonly code = 'RATE_LIMIT_EXCEEDED'
  readonly status = 429
  constructor(message = 'Direct message rate limit exceeded for this subject') {
    super(message)
    this.name = 'RateLimitExceededError'
  }
}

export class WebhookTimestampExpiredError extends Error {
  readonly code = 'WEBHOOK_TIMESTAMP_EXPIRED'
  readonly status = 401
  constructor(message = 'Webhook timestamp has expired (exceeds 5-minute replay window)') {
    super(message)
    this.name = 'WebhookTimestampExpiredError'
  }
}

export class WebhookTimestampFutureError extends Error {
  readonly code = 'WEBHOOK_TIMESTAMP_FUTURE'
  readonly status = 401
  constructor(message = 'Webhook timestamp is excessively in the future') {
    super(message)
    this.name = 'WebhookTimestampFutureError'
  }
}

export class UnauthorizedMailboxError extends Error {
  readonly code = 'UNAUTHORIZED_MAILBOX'
  readonly status = 404
  constructor(message = 'Destination recipient address is not an authorized mailbox for this organization') {
    super(message)
    this.name = 'UnauthorizedMailboxError'
  }
}

export class ThreadHijackAttemptError extends ConversationNotFoundError {
  readonly code = 'CONVERSATION_NOT_FOUND'
  readonly status = 404
  constructor(message = 'Sender is not an authorized participant in the referenced thread') {
    super(message)
    this.name = 'ThreadHijackAttemptError'
  }
}

export class ProductionProviderError extends Error {
  readonly code = 'PRODUCTION_PROVIDER_PROHIBITED'
  readonly status = 500
  constructor(message = 'Mock/Fake providers are strictly prohibited in production') {
    super(message)
    this.name = 'ProductionProviderError'
  }
}

