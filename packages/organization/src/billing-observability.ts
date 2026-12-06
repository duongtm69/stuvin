/**
 * packages/organization/src/billing-observability.ts
 *
 * Structured Observability Signals for Gate R2 Platform Billing.
 * STRICT SECURITY INVARIANT: Sensitive payment data (PAN, CVV, passwords, bank tokens)
 * must NEVER be logged or included in observability telemetry.
 */

export type BillingObservabilitySignal =
  | 'ANOMALY_CANONICAL_SUBSCRIPTION_MISSING'
  | 'AUDIT_LEGACY_BILLING_READ'
  | 'SECURITY_LEGACY_BILLING_WRITE_ATTEMPTED'
  | 'AUDIT_PROJECTION_DRIFT_DETECTED'
  | 'BACKFILL_FAILURE'
  | 'PARITY_MISMATCH'
  | 'MANUAL_REVIEW_MIGRATION_CONFLICT'
  | 'STALE_PLAN_INVOICE_SETTLED'
  | 'ANOMALY_STALE_PLAN_INVOICE_SETTLED'

export interface BillingSignalPayload {
  signal: BillingObservabilitySignal
  organizationId?: string
  details?: Record<string, unknown>
  error?: string
}

export function emitBillingSignal(
  signal: BillingObservabilitySignal,
  payload: {
    organizationId?: string
    details?: Record<string, unknown>
    error?: string
  },
) {
  // Sanitize any potential sensitive fields in details
  const sanitizedDetails = { ...(payload.details || {}) }
  const sensitiveKeys = ['cardNumber', 'pan', 'cvv', 'cvc', 'securityCode', 'token', 'secret', 'password']
  for (const key of Object.keys(sanitizedDetails)) {
    if (sensitiveKeys.some((s) => key.toLowerCase().includes(s))) {
      sanitizedDetails[key] = '[REDACTED]'
    }
  }

  const structuredEvent = {
    signal,
    timestamp: new Date().toISOString(),
    organizationId: payload.organizationId ?? 'unknown',
    details: sanitizedDetails,
    error: payload.error ?? null,
  }

  console.warn(`[OBSERVABILITY] ${signal}:`, JSON.stringify(structuredEvent))
  return structuredEvent
}
