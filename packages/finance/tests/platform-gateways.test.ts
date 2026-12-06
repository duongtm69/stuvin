import { createHmac } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  PolarPlatformGateway,
  VNPayPlatformGateway,
  PayPalPlatformGateway,
  buildPlanCycleKey,
} from '../src/platform-gateways.ts'

describe('Platform Payment Gateways — Cryptographic & Protocol Verification', () => {
  it('maps canonical tiers and cycles to PlanCycleKey', () => {
    expect(buildPlanCycleKey('STARTER', 'MONTHLY')).toBe('STARTER_MONTHLY')
    expect(buildPlanCycleKey('PRO', 'YEARLY')).toBe('PRO_YEARLY')
    expect(buildPlanCycleKey('PROFESSIONAL', 'MONTHLY')).toBe('PRO_MONTHLY')
    expect(buildPlanCycleKey('ENTERPRISE', 'YEARLY')).toBe('SCALE_YEARLY')
    expect(buildPlanCycleKey('FREE', 'MONTHLY')).toBeNull()
  })

  it('VNPay 2.1.0 signs payment URL with HMAC-SHA512 and verifies valid/tampered IPN', () => {
    const hashSecret = 'STUVIN_TEST_VNPAY_SECRET_KEY_123456'
    const url = VNPayPlatformGateway.buildPaymentUrl(
      { environment: 'sandbox', tmnCode: 'STUVIN01', hashSecret },
      {
        txnRef: 'STV9988776',
        amountVND: 599000,
        orderInfo: 'STUVIN Studio Pro Plan - 1 Month',
        returnUrl: 'http://pusw.localhost:4000/billing?checkout=vnpay',
        ipAddress: '127.0.0.1',
        now: new Date('2026-11-30T07:00:00Z'),
      },
    )

    expect(url.startsWith('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?')).toBe(true)
    const parsed = new URL(url)
    const params: Record<string, string> = {}
    parsed.searchParams.forEach((v, k) => {
      params[k] = v
    })
    expect(params.vnp_Amount).toBe('59900000')
    expect(params.vnp_TxnRef).toBe('STV9988776')
    expect(VNPayPlatformGateway.verifySignature(params, hashSecret)).toBe(true)

    // Tampered amount MUST fail closed
    expect(
      VNPayPlatformGateway.verifySignature({ ...params, vnp_Amount: '10000' }, hashSecret),
    ).toBe(false)
    // Wrong secret MUST fail closed
    expect(VNPayPlatformGateway.verifySignature(params, 'WRONG_SECRET')).toBe(false)
  })

  it('Polar Standard Webhooks HMAC-SHA256 verifies valid signatures and rejects tampered/stale payloads', () => {
    const rawKey = Buffer.from('stuvin_polar_webhook_secret_test').toString('base64')
    const secret = `whsec_${rawKey}`
    const rawBody = JSON.stringify({ type: 'order.paid', data: { id: 'ord_123', total_amount: 4900 } })
    const webhookId = 'msg_test_001'
    const timestamp = String(Math.floor(Date.now() / 1000))
    const sig = createHmac('sha256', Buffer.from(rawKey, 'base64'))
      .update(`${webhookId}.${timestamp}.${rawBody}`, 'utf8')
      .digest('base64')

    const validHeaders = {
      'webhook-id': webhookId,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${sig}`,
    }

    expect(PolarPlatformGateway.verifyWebhookSignature(rawBody, validHeaders, secret)).toBe(true)
    // Tampered body fails closed
    expect(
      PolarPlatformGateway.verifyWebhookSignature(`${rawBody} `, validHeaders, secret),
    ).toBe(false)
    // Replay (> 5 min stale timestamp) fails closed
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 600)
    const staleSig = createHmac('sha256', Buffer.from(rawKey, 'base64'))
      .update(`${webhookId}.${staleTimestamp}.${rawBody}`, 'utf8')
      .digest('base64')
    expect(
      PolarPlatformGateway.verifyWebhookSignature(
        rawBody,
        {
          'webhook-id': webhookId,
          'webhook-timestamp': staleTimestamp,
          'webhook-signature': `v1,${staleSig}`,
        },
        secret,
      ),
    ).toBe(false)
  })

  it('PayPal webhook verification fails closed when webhookId or required headers are missing', async () => {
    const ok = await PayPalPlatformGateway.verifyWebhookSignature(
      { environment: 'sandbox', clientId: 'test_client_id', clientSecret: 'test_secret' },
      {},
      { event_type: 'PAYMENT.CAPTURE.COMPLETED' },
    )
    expect(ok).toBe(false)
  })
})
