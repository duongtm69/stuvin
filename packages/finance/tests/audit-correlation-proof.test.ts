import { describe, it, expect } from 'vitest'
import {
  createFinancialAuditEntry,
  sanitizeFinancialMetadata,
  FinancialCorrelationContext,
} from '../src/index.ts'

describe('Audit Correlation & Data Redaction Proof (R1-20)', () => {
  it('propagates full distributed tracing context across representative operations', () => {
    // 1. Member Settlement
    const memberSettlementContext: FinancialCorrelationContext = {
      traceId: 'tr_member_123',
      correlationId: 'corr_member_456',
      causationId: 'evt_checkout_completed_789',
      actorId: 'usr_student_1',
      organizationId: 'org_studio_1',
      invoiceId: 'inv_mem_1',
      paymentId: 'pay_mem_1',
      paymentAttemptId: 'att_mem_1',
    }

    const memberAudit = createFinancialAuditEntry({
      operation: 'MEMBER_SETTLEMENT',
      correlation: memberSettlementContext,
      details: { amount: '150.00', currency: 'AUD', method: 'STRIPE_CONNECT' },
    })

    expect(memberAudit.correlation.traceId).toBe('tr_member_123')
    expect(memberAudit.correlation.correlationId).toBe('corr_member_456')
    expect(memberAudit.correlation.causationId).toBe('evt_checkout_completed_789')
    expect(memberAudit.correlation.actorId).toBe('usr_student_1')
    expect(memberAudit.correlation.organizationId).toBe('org_studio_1')
    expect(memberAudit.correlation.invoiceId).toBe('inv_mem_1')
    expect(memberAudit.correlation.paymentId).toBe('pay_mem_1')

    // 2. Platform Settlement
    const platformSettlementContext: FinancialCorrelationContext = {
      traceId: 'tr_platform_001',
      correlationId: 'corr_platform_002',
      causationId: 'evt_stripe_webhook_003',
      actorId: 'system_webhook_worker',
      organizationId: 'org_studio_b2b',
      subscriptionId: 'sub_platform_004',
      invoiceId: 'inv_platform_005',
      paymentId: 'pay_platform_006',
      providerEventId: 'evt_stripe_in_123',
    }

    const platformAudit = createFinancialAuditEntry({
      operation: 'PLATFORM_SETTLEMENT',
      correlation: platformSettlementContext,
      details: { amount: '49.00', currency: 'AUD' },
    })

    expect(platformAudit.correlation.traceId).toBe('tr_platform_001')
    expect(platformAudit.correlation.subscriptionId).toBe('sub_platform_004')
    expect(platformAudit.correlation.providerEventId).toBe('evt_stripe_in_123')

    // 3. Refund Request
    const refundContext: FinancialCorrelationContext = {
      traceId: 'tr_refund_999',
      correlationId: 'corr_refund_888',
      causationId: 'req_admin_refund_777',
      actorId: 'usr_admin_finance',
      organizationId: 'org_studio_1',
      paymentId: 'pay_platform_006',
    }

    const refundAudit = createFinancialAuditEntry({
      operation: 'REFUND_REQUESTED',
      correlation: refundContext,
      details: { refundAmount: '20.00', currency: 'AUD', reason: 'Customer requested' },
    })

    expect(refundAudit.correlation.paymentId).toBe('pay_platform_006')
    expect(refundAudit.correlation.actorId).toBe('usr_admin_finance')

    // 4. Provider Webhook
    const webhookContext: FinancialCorrelationContext = {
      traceId: 'tr_webhook_555',
      correlationId: 'corr_webhook_444',
      causationId: 'http_req_webhook_333',
      providerEventId: 'sepay_tx_987654',
      invoiceId: 'inv_platform_005',
    }

    const webhookAudit = createFinancialAuditEntry({
      operation: 'WEBHOOK_PROCESSED',
      correlation: webhookContext,
      details: { gateway: 'Vietcombank', transferAmount: 799000 },
    })

    expect(webhookAudit.correlation.providerEventId).toBe('sepay_tx_987654')

    // 5. Payment Attempt
    const attemptContext: FinancialCorrelationContext = {
      traceId: 'tr_att_111',
      correlationId: 'corr_att_222',
      causationId: 'btn_pay_clicked_333',
      paymentAttemptId: 'att_card_444',
      invoiceId: 'inv_mem_1',
    }

    const attemptAudit = createFinancialAuditEntry({
      operation: 'ATTEMPT_INITIATED',
      correlation: attemptContext,
      details: { provider: 'STRIPE_CONNECT', attemptNumber: 1 },
    })

    expect(attemptAudit.correlation.paymentAttemptId).toBe('att_card_444')
  })

  it('rigorously redacts raw PAN, CVV, and webhook secrets from audit logs', () => {
    const dirtyPayload = {
      orderId: 'ord_123',
      cardNumber: '4242424242424242',
      pan: '4000123456789010',
      cvv: '123',
      cvc: '999',
      securityCode: '456',
      secret: 'sk_live_secret_key_12345',
      webhookSecret: 'whsec_secret_key_67890',
      apiKey: 'key_live_abcdef',
      customer: {
        name: 'Jane Doe',
        card: {
          pan: '5500000000000004',
          cvv: '888',
        },
      },
    }

    const cleaned = sanitizeFinancialMetadata(dirtyPayload) as Record<string, any>

    // Unsensitive fields preserved
    expect(cleaned.orderId).toBe('ord_123')
    expect(cleaned.customer.name).toBe('Jane Doe')

    // Sensitive fields redacted
    expect(cleaned.cardNumber).toBe('[REDACTED]')
    expect(cleaned.pan).toBe('[REDACTED]')
    expect(cleaned.cvv).toBe('[REDACTED]')
    expect(cleaned.cvc).toBe('[REDACTED]')
    expect(cleaned.securityCode).toBe('[REDACTED]')
    expect(cleaned.secret).toBe('[REDACTED]')
    expect(cleaned.webhookSecret).toBe('[REDACTED]')
    expect(cleaned.apiKey).toBe('[REDACTED]')
    expect(cleaned.customer.card.pan).toBe('[REDACTED]')
    expect(cleaned.customer.card.cvv).toBe('[REDACTED]')
  })
})
