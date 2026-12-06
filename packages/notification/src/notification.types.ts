/**
 * notification.types.ts — Domain types & Interfaces for Notification domain
 *
 * Rules:
 * - Recipient XOR: logical recipient must be recipientUserId XOR recipientStudentId
 * - RecipientResolver: port interface for resolving concrete delivery destinations
 * - ChannelAdapter: contract interface for delivery adapters
 */

import type {
  Notification as PrismaNotification,
  NotificationDelivery as PrismaNotificationDelivery,
  NotificationTemplate as PrismaNotificationTemplate,
  UserNotificationPreference as PrismaUserNotificationPreference,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationProvider,
} from '@stuvin/db'

export type Notification = PrismaNotification
export type NotificationDelivery = PrismaNotificationDelivery
export type NotificationTemplate = PrismaNotificationTemplate
export type UserNotificationPreference = PrismaUserNotificationPreference
export type { NotificationChannel, NotificationDeliveryStatus, NotificationProvider }

export interface TenantContext {
  organizationId: string
  userId: string
  role: string
  permissions: string[]
}

// ----------------------------------------------------------------
// Recipient Resolution Port
// ----------------------------------------------------------------

export interface ResolvedRecipient {
  userId?: string
  studentId?: string
  email?: string
  phone?: string
  inAppEligible: boolean
  emailEligible: boolean
  pushEligible?: boolean
  pushTokens?: string[]
}

export interface RecipientResolver {
  /**
   * resolveRecipient — resolves logical recipient ID into concrete destinations.
   * Does NOT make direct cross-domain calls inside notification.service;
   * provided as an injected port implementation.
   */
  resolveRecipient(
    organizationId: string,
    target: { userId?: string; studentId?: string },
  ): Promise<ResolvedRecipient>
}

// ----------------------------------------------------------------
// Channel Adapter Contract
// ----------------------------------------------------------------

export interface SendPayload {
  destination: string
  subject?: string
  body: string
  data?: unknown
  idempotencyKey?: string
}

export interface SendResult {
  providerMessageId?: string
}

export interface ChannelAdapter {
  readonly channel: NotificationChannel
  readonly providerName: NotificationProvider
  send(payload: SendPayload): Promise<SendResult>
}

// ----------------------------------------------------------------
// Service Inputs
// ----------------------------------------------------------------

export interface CreateNotificationInput {
  organizationId: string
  recipientUserId?: string
  recipientStudentId?: string
  recipientCustomerProfileId?: string
  type: string
  title?: string
  body?: string
  templateKey?: string
  templateVariables?: Record<string, unknown>
  locale?: string
  data?: Record<string, unknown>
  sourceEventId?: string
  sourceEventType?: string
}

// ----------------------------------------------------------------
// Errors
// ----------------------------------------------------------------

export class RecipientXorError extends Error {
  constructor() {
    super('Notification recipient must be exactly one of recipientUserId XOR recipientStudentId')
    this.name = 'RecipientXorError'
  }
}

export class ProductionProviderError extends Error {
  constructor(message: string) {
    super(`[Security] Production Email Configuration Error: ${message}`)
    this.name = 'ProductionProviderError'
  }
}

/** The provider explicitly rejected the request before accepting a message. */
export class NotificationSendRejectedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotificationSendRejectedError'
  }
}
