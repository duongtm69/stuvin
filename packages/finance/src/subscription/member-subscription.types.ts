/**
 * packages/finance/src/subscription/member-subscription.types.ts
 *
 * Canonical Domain Types & DTOs for Member Subscription (Domain A: Studio -> Member).
 */

import type {
  MemberSubscription,
  MemberSubscriptionPeriod,
  MemberSubscriptionStatus,
  BillingExecutionMode,
  CollectionMode,
  CommercialModel,
  BillingIntervalUnit,
  MemberEntitlementType,
  CreditRolloverPolicy,
  PaymentProvider,
  Invoice,
  Entitlement,
} from '@stuvin/db'

export type {
  MemberSubscription,
  MemberSubscriptionPeriod,
  MemberSubscriptionStatus,
  BillingExecutionMode,
  CollectionMode,
  CommercialModel,
  BillingIntervalUnit,
  MemberEntitlementType,
  CreditRolloverPolicy,
  PaymentProvider,
  Invoice,
}

// ----------------------------------------------------------------
// Domain Errors
// ----------------------------------------------------------------

export class MemberSubscriptionDomainError extends Error {
  constructor(message: string, public readonly code: string, public readonly statusCode: number = 400) {
    super(message)
    this.name = 'MemberSubscriptionDomainError'
  }
}

export class InvalidSubscriptionTransitionError extends MemberSubscriptionDomainError {
  constructor(from: MemberSubscriptionStatus, to: MemberSubscriptionStatus, reason?: string) {
    super(
      `Illegal member subscription transition from ${from} to ${to}${reason ? `: ${reason}` : ''}`,
      'INVALID_SUBSCRIPTION_TRANSITION',
      422,
    )
    this.name = 'InvalidSubscriptionTransitionError'
  }
}

export class MerchantBoundaryViolationError extends MemberSubscriptionDomainError {
  constructor(message = 'Domain A execution cannot use Domain B platform credentials') {
    super(message, 'MERCHANT_BOUNDARY_VIOLATION', 403)
    this.name = 'MerchantBoundaryViolationError'
  }
}

export class InvalidProviderCapabilityError extends MemberSubscriptionDomainError {
  constructor(provider: string, feature: string, mode: string) {
    super(
      `Provider ${provider} does not support capability ${feature} required for execution mode ${mode}`,
      'INVALID_PROVIDER_CAPABILITY',
      422,
    )
    this.name = 'InvalidProviderCapabilityError'
  }
}

export class SubscriptionNotFoundError extends MemberSubscriptionDomainError {
  constructor(id: string) {
    super(`Member subscription ${id} not found`, 'SUBSCRIPTION_NOT_FOUND', 404)
    this.name = 'SubscriptionNotFoundError'
  }
}

export class DuplicatePeriodError extends MemberSubscriptionDomainError {
  constructor(subscriptionId: string, periodStart: Date, periodEnd: Date) {
    super(
      `A period already exists for subscription ${subscriptionId} between ${periodStart.toISOString()} and ${periodEnd.toISOString()}`,
      'DUPLICATE_PERIOD',
      409,
    )
    this.name = 'DuplicatePeriodError'
  }
}

export class PlanChangeConflictError extends MemberSubscriptionDomainError {
  constructor(subscriptionId: string) {
    super(
      `Member subscription ${subscriptionId} already has an actionable pending plan change`,
      'PLAN_CHANGE_CONFLICT',
      409,
    )
    this.name = 'PlanChangeConflictError'
  }
}

// ----------------------------------------------------------------
// DTOs
// ----------------------------------------------------------------

export interface CreateInitialSubscriptionInput {
  organizationId: string
  customerProfileId: string
  offeringId: string
  canonicalPriceId?: string | undefined
  collectionMode?: CollectionMode | undefined
  billingExecutionMode?: BillingExecutionMode | undefined
  commercialModel?: CommercialModel | undefined
  billingProvider?: string | undefined
  intervalUnit?: BillingIntervalUnit | undefined
  intervalCount?: number | undefined
  paymentMethodRef?: string | undefined
  idempotencyKey?: string | undefined
  entitlementType?: MemberEntitlementType | undefined
  creditsPerPeriod?: number | undefined
  rolloverPolicy?: CreditRolloverPolicy | undefined
}

export interface SettleSubscriptionPeriodInput {
  organizationId: string
  memberSubscriptionId: string
  invoiceId: string
  paymentId?: string | undefined
  settledAt?: Date | undefined
  idempotencyKey: string
}

export interface ActivateZeroPriceSubscriptionInput {
  organizationId: string
  memberSubscriptionId: string
  invoiceId: string
  activatedAt?: Date | undefined
}

export interface RequestPlanChangeInput {
  organizationId: string
  memberSubscriptionId: string
  targetOfferingId: string
  targetPriceId?: string | undefined
  expectedVersion?: number | undefined
}

export interface PauseSubscriptionInput {
  organizationId: string
  memberSubscriptionId: string
  expectedVersion: number
  pausedAt?: Date | undefined
  resumeAt?: Date | undefined
  reason?: string | undefined
}

export interface ResumeSubscriptionInput {
  organizationId: string
  memberSubscriptionId: string
  expectedVersion: number
  resumedAt?: Date | undefined
}

export interface CancelSubscriptionInput {
  organizationId: string
  memberSubscriptionId: string
  expectedVersion?: number | undefined
  immediate?: boolean | undefined
  reason?: string | undefined
}

export interface ProviderCapabilities {
  supportsOneTimePayment: boolean
  supportsStoredPaymentMethod: boolean
  supportsMerchantRecurringSubscription: boolean
  supportsTokenizedCharge: boolean
  supportsRefund: boolean
  supportsWebhook: boolean
  supportsInvoice: boolean
  supportsConnectedMerchant: boolean
}

export interface QueryDueManualSubscriptionsInput {
  organizationId?: string | undefined
  asOf?: Date | undefined
  limit?: number | undefined
  renewalLeadDays?: number | undefined
}

export interface ProcessManualRenewalInput {
  organizationId: string
  memberSubscriptionId: string
  asOf?: Date | undefined
  idempotencyKey?: string | undefined
  renewalLeadDays?: number | undefined
}

export interface ProcessManualRenewalResult {
  outcome: 'CREATED' | 'ALREADY_EXISTS' | 'SKIPPED_CANCELED' | 'SKIPPED_PAUSED' | 'SKIPPED_NOT_DUE' | 'ZERO_PRICE_SETTLED' | 'ZERO_PRICE_ACTIVATED'
  subscription: MemberSubscription
  period?: MemberSubscriptionPeriod | undefined
  invoice?: Invoice | undefined
  reason?: string | undefined
}

export interface ActivateSettledPeriodInput {
  organizationId: string
  periodId: string
  asOf?: Date | undefined
  idempotencyKey?: string | undefined
}

export interface ActivateSettledPeriodResult {
  outcome: 'ACTIVATED' | 'ALREADY_ACTIVATED' | 'NOT_SETTLED' | 'NOT_YET_DUE' | 'NOT_FOUND'
  subscription?: MemberSubscription | undefined
  period?: MemberSubscriptionPeriod | undefined
  entitlement?: Entitlement | undefined
  reason?: string | undefined
}

export interface ActivateDueSettledPeriodsInput {
  organizationId?: string | undefined
  asOf?: Date | undefined
  limit?: number | undefined
}

export interface ActivateDueSettledPeriodsResult {
  scanned: number
  activated: number
  alreadyActivated: number
  skippedNotDue: number
  errors: number
}

