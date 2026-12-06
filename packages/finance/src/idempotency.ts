/**
 * Standardized Idempotency Key Vocabulary (R1-12)
 *
 * Enforces deterministic idempotency keys across Domain A and Domain B.
 * Prohibits reliance on non-deterministic sources (Date.now(), Math.random(), arrival timestamps).
 */

function toIsoDate(date: Date | string): string {
  if (typeof date === 'string') {
    // If it's already an ISO string or timestamp, normalize to ISO Date string if valid
    const parsed = new Date(date)
    return isNaN(parsed.getTime()) ? date : parsed.toISOString()
  }
  return date.toISOString()
}

/**
 * Deterministic idempotency key for platform billing invoices.
 * Format: platform-invoice:{subscriptionId}:{periodStart}:{periodEnd}
 */
export function buildPlatformInvoiceKey(
  subscriptionId: string,
  periodStart: Date | string,
  periodEnd: Date | string,
): string {
  if (!subscriptionId) throw new Error('subscriptionId is required for platform invoice key')
  return `platform-invoice:${subscriptionId}:${toIsoDate(periodStart)}:${toIsoDate(periodEnd)}`
}

/**
 * Deterministic idempotency key for payment attempts.
 * Format: payment-attempt:{invoiceId}:{attemptNumber}
 */
export function buildPaymentAttemptKey(invoiceId: string, attemptNumber: number): string {
  if (!invoiceId) throw new Error('invoiceId is required for payment attempt key')
  if (attemptNumber < 1 || !Number.isInteger(attemptNumber)) {
    throw new Error(`attemptNumber must be a positive integer, received: ${attemptNumber}`)
  }
  return `payment-attempt:${invoiceId}:${attemptNumber}`
}

/**
 * Deterministic idempotency key for initial entitlement credit grants.
 * Format: entitlement:{subscriptionId}:{periodStart}:grant
 */
export function buildEntitlementGrantKey(
  subscriptionOrInvoiceId: string,
  periodStartOrEntitlementId: Date | string,
): string {
  if (!subscriptionOrInvoiceId) throw new Error('identifier is required for entitlement grant key')
  const suffix =
    periodStartOrEntitlementId instanceof Date
      ? toIsoDate(periodStartOrEntitlementId)
      : String(periodStartOrEntitlementId)
  return `entitlement:${subscriptionOrInvoiceId}:${suffix}:grant`
}

/**
 * Deterministic idempotency key for refund requests.
 * Format: refund:{paymentId}:{businessRequestId}
 */
export function buildRefundKey(paymentId: string, businessRequestId: string): string {
  if (!paymentId) throw new Error('paymentId is required for refund key')
  if (!businessRequestId) throw new Error('businessRequestId is required for refund key')
  return `refund:${paymentId}:${businessRequestId.trim()}`
}

/**
 * Deterministic idempotency key for provider subscription mapping.
 * Format: provider-sub-mapping:{subscriptionId}:{provider}
 */
export function buildProviderSubscriptionMappingKey(subscriptionId: string, provider: string): string {
  if (!subscriptionId) throw new Error('subscriptionId is required')
  if (!provider) throw new Error('provider is required')
  return `provider-sub-mapping:${subscriptionId}:${provider.trim().toUpperCase()}`
}
