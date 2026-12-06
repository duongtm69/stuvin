/**
 * Financial Audit & Correlation Utilities (R1-13)
 *
 * Ensures all financial operations are fully traceable while rigorously
 * scrubbing sensitive card data, secrets, and raw authentication payloads.
 */

export interface FinancialCorrelationContext {
  readonly traceId?: string
  readonly correlationId?: string
  readonly causationId?: string
  readonly requestId?: string
  readonly businessOperationId?: string
  readonly providerEventId?: string
  readonly invoiceId?: string
  readonly paymentAttemptId?: string
  readonly paymentId?: string
  readonly subscriptionId?: string
  readonly organizationId?: string
  readonly actorId?: string
}

export interface FinancialMutationEvent {
  readonly operation: string // e.g. "PAYMENT_SETTLED", "REFUND_REQUESTED", "ATTEMPT_TIMEOUT"
  readonly correlation: FinancialCorrelationContext
  readonly details: Record<string, unknown>
  readonly timestamp?: Date
}

const SENSITIVE_KEYS = new Set([
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'securitycode',
  'secret',
  'token',
  'password',
  'webhooksecret',
  'apikey',
  'authorization',
])

/**
 * Recursively redacts sensitive payment data (PAN, CVV, secrets) from audit metadata.
 */
export function sanitizeFinancialMetadata(data: unknown): unknown {
  if (data === null || data === undefined) return data
  if (typeof data !== 'object') return data

  if (Array.isArray(data)) {
    return data.map(sanitizeFinancialMetadata)
  }

  const sanitized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase()
    if (SENSITIVE_KEYS.has(lowerKey)) {
      sanitized[key] = '[REDACTED]'
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeFinancialMetadata(value)
    } else {
      sanitized[key] = value
    }
  }

  return sanitized
}

/**
 * Builds structured, audit-ready financial log entry without sensitive data.
 */
export function createFinancialAuditEntry(event: FinancialMutationEvent): {
  operation: string
  correlation: FinancialCorrelationContext
  details: unknown
  timestamp: string
} {
  return {
    operation: event.operation,
    correlation: { ...event.correlation },
    details: sanitizeFinancialMetadata(event.details),
    timestamp: (event.timestamp ?? new Date()).toISOString(),
  }
}
