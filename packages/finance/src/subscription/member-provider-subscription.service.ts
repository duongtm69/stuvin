/**
 * packages/finance/src/subscription/member-provider-subscription.service.ts
 *
 * Domain A (Studio -> Member) Provider-Managed Recurring Execution Engine (Gate R4B-2).
 *
 * Invariants & Architectural Rules:
 * 1. Merchant Boundary: Studio is the merchant; Platform Stripe AU account is strictly forbidden.
 * 2. Provider Authority: Payment provider schedules renewals and retries; STUVIN local charge calls = 0.
 * 3. Manual Scheduler Isolation: R4B-1 manual scheduler completely ignores PROVIDER_MANAGED subscriptions.
 * 4. Token-Only Payment Methods: No raw PAN/CVV; tokens are tenant- and customer-bound.
 * 5. Business Operation Idempotency: member-provider-subscription-create:{businessOperationId}.
 * 6. Period Identity: Provider current_period_start/end are canonical.
 * 7. Separation of Settlement vs Effectiveness: settledAt recorded on payment, activatedAt at periodStart.
 * 8. Non-Destructive Reconciliation: Zero synthetic payments; flags MANUAL_REVIEW on ambiguity.
 */

import type Stripe from 'stripe'
import { MemberStripeCommands } from './member-stripe-commands.service.ts'
import { getStripeClient } from '../stripe/stripe-client.ts'
import {
  prisma,
  type BillingIntervalUnit,
} from '@stuvin/db'
import {
  MemberSubscriptionDomainError,
  MerchantBoundaryViolationError,
} from './member-subscription.types.ts'
import {
  PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID,
  KNOWN_PLATFORM_STRIPE_ACCOUNT_IDS,
  assertDomainAMerchantBoundary,
} from './provider-capabilities.ts'

// ----------------------------------------------------------------
// Domain Errors
// ----------------------------------------------------------------

export class StudioMerchantNotConfiguredError extends MemberSubscriptionDomainError {
  constructor(organizationId: string) {
    super(
      `Studio ${organizationId} has no active connected merchant account. Domain A provider-managed recurring execution requires a valid Studio merchant account.`,
      'STUDIO_MERCHANT_NOT_CONFIGURED',
      400,
    )
    this.name = 'StudioMerchantNotConfiguredError'
  }
}

export class CrossTenantCustomerError extends MemberSubscriptionDomainError {
  constructor(message = 'Customer profile does not belong to the specified studio organization') {
    super(message, 'CROSS_TENANT_CUSTOMER_VIOLATION', 403)
    this.name = 'CrossTenantCustomerError'
  }
}

export class InvalidPaymentMethodError extends MemberSubscriptionDomainError {
  constructor(message = 'Invalid payment method: only provider-tokenized payment methods are permitted') {
    super(message, 'INVALID_PAYMENT_METHOD', 400)
    this.name = 'InvalidPaymentMethodError'
  }
}

export class ProviderPriceMismatchError extends MemberSubscriptionDomainError {
  constructor(message = 'Provider price does not match canonical Studio offering price') {
    super(message, 'PROVIDER_PRICE_MISMATCH', 400)
    this.name = 'ProviderPriceMismatchError'
  }
}

export class ProviderApiTimeoutError extends MemberSubscriptionDomainError {
  constructor(message = 'Provider API call timed out. Status remains UNKNOWN.') {
    super(message, 'PROVIDER_TIMEOUT_UNKNOWN', 504)
    this.name = 'ProviderApiTimeoutError'
  }
}

// ----------------------------------------------------------------
// 1. Studio Merchant Service
// ----------------------------------------------------------------

export interface StudioMerchantConfig {
  organizationId: string
  provider: 'STRIPE'
  stripeAccountId: string
  accountStatus: 'active' | 'restricted' | 'pending'
  chargesEnabled: boolean
  payoutsEnabled: boolean
  defaultCurrency: string
}

export class StudioMerchantService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Resolves the Studio's merchant account and strictly enforces tenant/merchant boundaries.
   */
  async resolveStudioMerchant(options: {
    organizationId: string
    requestedStripeAccountId?: string | undefined
    isPlatformOwned?: boolean | undefined
  }): Promise<StudioMerchantConfig> {
    const { organizationId, requestedStripeAccountId, isPlatformOwned } = options

    // 1. Generic merchant boundary guard
    assertDomainAMerchantBoundary({
      organizationId,
      isPlatformOwned: isPlatformOwned ?? false,
      merchantDomain: 'MEMBER_COMMERCE',
      stripeAccountId: requestedStripeAccountId,
    })

    // 2. Fetch organization to inspect settings
    const org = await this.db.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, settings: true, country: true, currency: true },
    })

    if (!org) {
      throw new MemberSubscriptionDomainError(`Organization ${organizationId} not found`, 'ORG_NOT_FOUND', 404)
    }

    const settings = org.settings as { finance?: { stripeConnectedAccountId?: string; stripeAccountStatus?: 'active' | 'restricted' | 'pending'; chargesEnabled?: boolean; payoutsEnabled?: boolean } } | null
    const financeSettings = settings?.finance || {}
    const stripeConnectedAccountId: string | undefined = financeSettings.stripeConnectedAccountId

    if (!stripeConnectedAccountId) {
      throw new StudioMerchantNotConfiguredError(organizationId)
    }

    // Explicit defense: reject STUVIN Platform account ID
    if (
      stripeConnectedAccountId === PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID ||
      KNOWN_PLATFORM_STRIPE_ACCOUNT_IDS.includes(stripeConnectedAccountId)
    ) {
      throw new MerchantBoundaryViolationError(
        `Studio ${organizationId} cannot use Domain B Platform Stripe account (${stripeConnectedAccountId}) for Domain A member commerce`,
      )
    }

    // Client override guard: client cannot choose an arbitrary account ID
    if (requestedStripeAccountId && requestedStripeAccountId !== stripeConnectedAccountId) {
      throw new MerchantBoundaryViolationError(
        `Client-requested Stripe account ${requestedStripeAccountId} does not match server-resolved studio merchant account ${stripeConnectedAccountId}`,
      )
    }

    return {
      organizationId,
      provider: 'STRIPE',
      stripeAccountId: stripeConnectedAccountId,
      accountStatus: financeSettings.stripeAccountStatus || 'pending',
      chargesEnabled: financeSettings.chargesEnabled === true,
      payoutsEnabled: financeSettings.payoutsEnabled === true,
      defaultCurrency: org.currency,
    }
  }
}

// ----------------------------------------------------------------
// 2. Member Provider Customer Service
// ----------------------------------------------------------------

export interface GetOrCreateMemberCustomerOptions {
  organizationId: string
  customerProfileId: string
  email?: string | undefined
  name?: string | undefined
  businessOperationId?: string | undefined
}

export class MemberProviderCustomerService {
  private readonly commands: MemberStripeCommands
  constructor(db: typeof prisma = prisma, stripeFactory: () => Stripe = getStripeClient) {
    this.commands = new MemberStripeCommands(db, stripeFactory)
  }

  async getOrCreateMemberCustomer(options: GetOrCreateMemberCustomerOptions) {
    return this.commands.customer(options)
  }
}

// ----------------------------------------------------------------
// 3. Payment Method Tokenization Guard
// ----------------------------------------------------------------

export function validatePaymentMethodToken(token?: string | null): void {
  if (!token) return

  // Reject PAN (13 to 19 digits)
  const digitsOnly = token.replace(/[\s-]/g, '')
  if (/^\d{13,19}$/.test(digitsOnly)) {
    throw new InvalidPaymentMethodError('Raw card numbers (PAN) are strictly forbidden. Only provider tokens allowed.')
  }

  // Reject CVV patterns
  if (/^\d{3,4}$/.test(token.trim())) {
    throw new InvalidPaymentMethodError('CVV codes are strictly forbidden.')
  }

  // Member subscriptions require a customer-bound Stripe PaymentMethod.
  if (!/^pm_[A-Za-z0-9]+$/.test(token)) {
    throw new InvalidPaymentMethodError(
      'A valid customer-bound Stripe PaymentMethod is required.',
    )
  }
}

// ----------------------------------------------------------------
// 4. Provider Price Resolution
// ----------------------------------------------------------------

export interface ResolvedProviderPrice {
  priceId: string
  amount: number
  currency: string
  intervalUnit: BillingIntervalUnit
  intervalCount: number
  externalPriceId: string
}

export async function resolveProviderPriceForOffering(
  db: typeof prisma,
  offeringId: string,
  priceId?: string,
  organizationId?: string,
): Promise<ResolvedProviderPrice> {
  if (!organizationId) throw new MemberSubscriptionDomainError('Tenant context is required to resolve provider prices', 'ORGANIZATION_REQUIRED', 400)
  const resolved = await new MemberStripeCommands(db).price(organizationId, offeringId, priceId)
  return { priceId: resolved.price.id, amount: Number(resolved.price.amount), currency: resolved.price.currency, intervalUnit: resolved.offering.intervalUnit!, intervalCount: resolved.offering.intervalCount!, externalPriceId: resolved.externalPriceId }
}

// ----------------------------------------------------------------
// 5. Member Provider Subscription Service
// ----------------------------------------------------------------

export interface CreateProviderSubscriptionInput {
  organizationId: string
  customerProfileId: string
  offeringId: string
  priceId?: string | undefined
  paymentMethodToken?: string | undefined
  businessOperationId: string
  requestedStripeAccountId?: string | undefined
}

export interface ProviderWebhookEventInput {
  expectedLivemode?: boolean | undefined
  organizationId?: string | undefined
  id: string
  type: string
  providerAccountId: string // Studio connected account ID
  externalSubscriptionId: string
  externalInvoiceId?: string | undefined
  amount?: number | undefined
  currency?: string | undefined
  periodStart?: Date | undefined
  periodEnd?: Date | undefined
  status?: string | undefined
  settledAt?: Date | undefined
  cancelAtPeriodEnd?: boolean | undefined
  newPriceId?: string | undefined
  newOfferingId?: string | undefined
}

export class MemberProviderSubscriptionService {
  private readonly commands: MemberStripeCommands

  constructor(db: typeof prisma = prisma, stripeFactory: () => Stripe = getStripeClient) {
    this.commands = new MemberStripeCommands(db, stripeFactory)
  }

  /**
   * Creates a provider-managed member subscription (Domain A).
   * - Validates Studio merchant configuration (fails closed if missing).
   * - Enforces business operation idempotency key.
   * - Validates token-only payment method.
   * - Uses provider billing; no local PaymentIntent charge is issued.
   */
  async createProviderManagedSubscription(input: CreateProviderSubscriptionInput) {
    validatePaymentMethodToken(input.paymentMethodToken)
    return this.commands.create(input)
  }

  /**
   * Ingests provider webhook events durably and updates local projection.
   * - Enforces merchant account ownership (Studio A event cannot mutate Studio B).
   * - Deduplicates across 20 duplicate deliveries.
   * - Maps provider period boundaries into MemberSubscriptionPeriod.
   * - Preserves settlement vs effectiveness separation (settledAt vs activatedAt).
   */
  async handleProviderWebhook(event: ProviderWebhookEventInput) {
    return this.commands.webhook(event)
  }

  /**
   * Records a canonical Refund from provider without mutating original Payment.
   */
  async handleProviderRefund(input: {
    organizationId: string
    paymentId: string
    amount: number
    currency: string
    providerRefundId: string
    idempotencyKey: string
    reason?: string | undefined
  }) {
    return this.commands.refund(input)
  }

  /**
   * Reconciles provider subscription state against canonical local projection.
   * Compares provider status, period bounds, and invoice status.
   * Repairs safe state drift; flags MANUAL_REVIEW on financial ambiguity.
   * Zero synthetic payments fabricated.
   */
  async reconcileProviderSubscription(options: {
    organizationId?: string | undefined
    subscriptionId: string
    providerStatus: string
    providerCurrentPeriodStart: Date
    providerCurrentPeriodEnd: Date
    providerCancelAtPeriodEnd?: boolean | undefined
  }) {
    return this.commands.reconcile(options)
  }

  /**
   * Cancels through the provider and records only the confirmed lifecycle change.
   * Concurrency-safe via pg_advisory_xact_lock.
   */
  async cancelProviderSubscription(input: {
    organizationId?: string | undefined
    subscriptionId: string
    immediately?: boolean | undefined
    reason?: string | undefined
    businessOperationId?: string | undefined
  }) {
    return this.commands.cancel(input)
  }

  /**
   * Schedules or applies a plan change for a provider-managed subscription.
   * Concurrency-safe via pg_advisory_xact_lock.
   */
  async changeProviderSubscriptionPlan(input: {
    organizationId?: string | undefined
    subscriptionId: string
    newOfferingId: string
    newPriceId: string
    immediate?: boolean | undefined
    businessOperationId?: string | undefined
  }) {
    return this.commands.changePlan(input)
  }
}
