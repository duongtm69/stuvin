import { describe, it, expect } from 'vitest'
import {
  buildPlatformInvoiceKey,
  buildPaymentAttemptKey,
  buildEntitlementGrantKey,
  buildRefundKey,
  buildProviderSubscriptionMappingKey,
} from '../src/idempotency.ts'
import {
  sanitizeFinancialMetadata,
  createFinancialAuditEntry,
} from '../src/audit-correlation.ts'

describe('Idempotency Vocabulary & Audit Correlation (R1-12 & R1-13)', () => {
  describe('Deterministic Idempotency Key Builders', () => {
    it('builds deterministic platform invoice keys from subscription and period range', () => {
      const start = new Date('2026-09-01T00:00:00.000Z')
      const end = new Date('2026-10-01T00:00:00.000Z')
      const key1 = buildPlatformInvoiceKey('sub_abc', start, end)
      const key2 = buildPlatformInvoiceKey('sub_abc', start, end)

      expect(key1).toBe('platform-invoice:sub_abc:2026-09-01T00:00:00.000Z:2026-10-01T00:00:00.000Z')
      expect(key1).toBe(key2) // Deterministic
    })

    it('builds deterministic payment attempt keys', () => {
      const key = buildPaymentAttemptKey('inv_999', 2)
      expect(key).toBe('payment-attempt:inv_999:2')
    })

    it('builds deterministic refund keys', () => {
      const key = buildRefundKey('pay_123', 'bus_req_456')
      expect(key).toBe('refund:pay_123:bus_req_456')
    })

    it('builds deterministic entitlement grant keys', () => {
      const key = buildEntitlementGrantKey('sub_123', '2026-09-01')
      expect(key).toBe('entitlement:sub_123:2026-09-01:grant')
    })

    it('builds deterministic provider mapping keys', () => {
      const key = buildProviderSubscriptionMappingKey('sub_123', 'stripe')
      expect(key).toBe('provider-sub-mapping:sub_123:STRIPE')
    })
  })

  describe('Audit Sanitization & Sensitive Data Redaction', () => {
    it('redacts raw PAN, CVV, and API secrets from financial audit logs', () => {
      const rawPayload = {
        cardNumber: '4242424242424242',
        cvv: '123',
        expMonth: 12,
        expYear: 2028,
        apiKey: 'sk_live_verysecret123',
        amount: 500000,
        currency: 'VND',
        nested: {
          token: 'tok_abc',
          customerEmail: 'studio@example.com',
        },
      }

      const sanitized: any = sanitizeFinancialMetadata(rawPayload)

      expect(sanitized.cardNumber).toBe('[REDACTED]')
      expect(sanitized.cvv).toBe('[REDACTED]')
      expect(sanitized.apiKey).toBe('[REDACTED]')
      expect(sanitized.nested.token).toBe('[REDACTED]')

      // Non-sensitive data preserved
      expect(sanitized.expMonth).toBe(12)
      expect(sanitized.expYear).toBe(2028)
      expect(sanitized.amount).toBe(500000)
      expect(sanitized.currency).toBe('VND')
      expect(sanitized.nested.customerEmail).toBe('studio@example.com')
    })

    it('creates structured audit entry with correlation identifiers', () => {
      const entry = createFinancialAuditEntry({
        operation: 'REFUND_REQUESTED',
        correlation: {
          requestId: 'req_123',
          paymentId: 'pay_456',
          organizationId: 'org_789',
          actorId: 'user_admin',
        },
        details: {
          refundAmount: 50000,
          currency: 'VND',
          cvv: '999',
        },
      })

      expect(entry.operation).toBe('REFUND_REQUESTED')
      expect(entry.correlation.paymentId).toBe('pay_456')
      expect(entry.correlation.organizationId).toBe('org_789')
      expect((entry.details as any).cvv).toBe('[REDACTED]')
      expect((entry.details as any).refundAmount).toBe(50000)
    })
  })
})
