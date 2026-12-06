/**
 * packages/finance/src/subscription/provider-capabilities.ts
 *
 * Provider capability vocabulary & merchant boundary enforcement (R4A-11, R4A-12, R4A-13, R4A-24).
 */

import {
  type ProviderCapabilities,
  type BillingExecutionMode,
  type CollectionMode,
  InvalidProviderCapabilityError,
  MerchantBoundaryViolationError,
} from './member-subscription.types.ts'

export const PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID = 'acct_1UEofCL4yEZUbQRF'
export const KNOWN_PLATFORM_STRIPE_ACCOUNT_IDS = [
  'acct_1PCJyB082ytBYCNE',
  'acct_1QSGt6Gk1GiL58Cn',
  'acct_1UEofCL4yEZUbQRF',
]

export const PROVIDER_CAPABILITY_MAP: Record<string, ProviderCapabilities> = {
  SEPAY: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: false,
    supportsMerchantRecurringSubscription: false,
    supportsTokenizedCharge: false,
    supportsRefund: false,
    supportsWebhook: true,
    supportsInvoice: true,
    supportsConnectedMerchant: false,
  },
  VIETQR: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: false,
    supportsMerchantRecurringSubscription: false,
    supportsTokenizedCharge: false,
    supportsRefund: false,
    supportsWebhook: true,
    supportsInvoice: true,
    supportsConnectedMerchant: false,
  },
  VNPAY: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: false,
    supportsMerchantRecurringSubscription: false,
    supportsTokenizedCharge: false,
    supportsRefund: true,
    supportsWebhook: true,
    supportsInvoice: true,
    supportsConnectedMerchant: false,
  },
  MANUAL: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: false,
    supportsMerchantRecurringSubscription: false,
    supportsTokenizedCharge: false,
    supportsRefund: true,
    supportsWebhook: false,
    supportsInvoice: true,
    supportsConnectedMerchant: false,
  },
  CASH: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: false,
    supportsMerchantRecurringSubscription: false,
    supportsTokenizedCharge: false,
    supportsRefund: true,
    supportsWebhook: false,
    supportsInvoice: true,
    supportsConnectedMerchant: false,
  },
  STRIPE: {
    supportsOneTimePayment: true,
    supportsStoredPaymentMethod: true,
    supportsMerchantRecurringSubscription: true,
    supportsTokenizedCharge: true,
    supportsRefund: true,
    supportsWebhook: true,
    supportsInvoice: true,
    supportsConnectedMerchant: true,
  },
}

/**
 * Validates whether a given provider supports the required execution and collection modes.
 * Fails closed if an invalid pairing is configured.
 */
export function validateProviderCapability(
  provider: string,
  executionMode: BillingExecutionMode,
  collectionMode: CollectionMode,
): void {
  const normalizedProvider = provider.toUpperCase()
  const capabilities = PROVIDER_CAPABILITY_MAP[normalizedProvider]

  if (!capabilities) {
    throw new InvalidProviderCapabilityError(provider, 'known_provider', executionMode)
  }

  // AUTO_CHARGE requires tokenized charge capability
  if (collectionMode === 'AUTO_CHARGE' && !capabilities.supportsTokenizedCharge) {
    throw new InvalidProviderCapabilityError(provider, 'supportsTokenizedCharge', collectionMode)
  }

  // PROVIDER_MANAGED requires native merchant recurring subscription capability
  if (executionMode === 'PROVIDER_MANAGED' && !capabilities.supportsMerchantRecurringSubscription) {
    throw new InvalidProviderCapabilityError(
      provider,
      'supportsMerchantRecurringSubscription',
      executionMode,
    )
  }

  // Conflict Guard (R4A-13): Exactly one execution authority
  // PROVIDER_MANAGED cannot pair with AUTO_CHARGE (which is STUVIN-managed)
  if (executionMode === 'PROVIDER_MANAGED' && collectionMode === 'AUTO_CHARGE') {
    throw new InvalidProviderCapabilityError(
      provider,
      'exclusive_execution_authority',
      'PROVIDER_MANAGED_WITH_AUTO_CHARGE',
    )
  }

  // MANUAL execution cannot auto charge
  if (executionMode === 'MANUAL' && collectionMode === 'AUTO_CHARGE') {
    throw new InvalidProviderCapabilityError(
      provider,
      'supportsTokenizedCharge',
      'MANUAL_WITH_AUTO_CHARGE',
    )
  }

  // BANK_TRANSFER cannot be AUTO_CHARGE
  if (collectionMode === 'BANK_TRANSFER' && executionMode === 'STUVIN_MANAGED') {
    throw new InvalidProviderCapabilityError(
      provider,
      'automated_bank_transfer',
      'STUVIN_MANAGED',
    )
  }
}

/**
 * Generic & Deterministic Merchant Boundary Guard (R4A-1, R4A-24):
 * Ensures that Domain A member commerce resolves from Studio merchant configuration only.
 * Generic platform credentials, wrong merchant domain, and cross-organization credentials fail closed.
 */
export function assertDomainAMerchantBoundary(options: {
  organizationId?: string | null | undefined
  credentialOrganizationId?: string | null | undefined
  isPlatformOwned?: boolean | null | undefined
  merchantDomain?: 'MEMBER_COMMERCE' | 'PLATFORM_BILLING' | null | undefined
  stripeAccountId?: string | null | undefined
  providerAccountId?: string | null | undefined
}): void {
  // 1. Generic rejection of platform-owned credentials in Domain A
  if (options.isPlatformOwned === true) {
    throw new MerchantBoundaryViolationError(
      'Platform-owned Domain B credentials cannot be used for Domain A member commerce',
    )
  }

  // 2. Generic rejection if merchant domain is PLATFORM_BILLING
  if (options.merchantDomain === 'PLATFORM_BILLING') {
    throw new MerchantBoundaryViolationError(
      'Domain A member operation cannot execute under PLATFORM_BILLING merchant domain',
    )
  }

  // 3. Cross-tenant credential isolation: credentials must belong to the same studio organization
  if (
    options.organizationId &&
    options.credentialOrganizationId &&
    options.organizationId !== options.credentialOrganizationId
  ) {
    throw new MerchantBoundaryViolationError(
      `Cross-organization credential violation: credential belongs to ${options.credentialOrganizationId}, operation belongs to ${options.organizationId}`,
    )
  }

  // 4. Defense-in-depth: explicit check for known STUVIN Australian Stripe Platform accounts
  if (
    options.stripeAccountId &&
    (options.stripeAccountId === PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID ||
      KNOWN_PLATFORM_STRIPE_ACCOUNT_IDS.includes(options.stripeAccountId))
  ) {
    throw new MerchantBoundaryViolationError(
      `Domain A member checkout cannot use Domain B platform Stripe merchant account (${options.stripeAccountId})`,
    )
  }
}
