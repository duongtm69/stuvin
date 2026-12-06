/**
 * packages/finance/src/stripe-connect.adapter.ts
 *
 * STUVIN Parity — International Studio Payment Processing via Stripe Connect
 *
 * Decision Reference (2026-09-05):
 *   - Vietnam Market (VND / VN): VietQR / SePay / VNPay
 *   - International Studios (USD / EUR / SGD / AUD etc.): Stripe Connect (Destination Charges)
 *
 * Key Architecture:
 *   1. Each international studio connects their own Stripe Express/Custom Account (`acct_xxxx`)
 *   2. Charges flow directly into the studio's Stripe Account via `transfer_data.destination`
 *   3. Platform application fees are automatically deducted at checkout
 *   4. Zero co-mingling of funds between studios
 */

import crypto from 'node:crypto'
import type { PaymentProviderAdapter, VerifiedPayment } from './finance.types.ts'
import { fromGatewayMinorUnits } from './money.ts'

export interface StripeConnectAccountConfig {
  organizationId: string
  stripeAccountId: string
  accountStatus: 'pending' | 'active' | 'restricted'
  chargesEnabled: boolean
  payoutsEnabled: boolean
  defaultCurrency: string
}

export interface StripeCheckoutSessionInput {
  organizationId: string
  stripeAccountId: string
  invoiceId: string
  amount: number
  currency: string
  title: string
  customerEmail: string
  successUrl: string
  cancelUrl: string
  applicationFeePercent?: number // Default 2% platform fee
}

export interface StripeCheckoutSessionResult {
  sessionId: string
  checkoutUrl: string
  amount: number
  currency: string
  applicationFeeAmount: number
}

export type StripeConnectCapabilityStatus = 'NOT_CONFIGURED' | 'UNAVAILABLE' | 'PRODUCTION'

export class StripeConnectUnavailableError extends Error {
  constructor(
    message = 'Stripe Connect is currently UNAVAILABLE / NOT_CONFIGURED. Synthetic checkout URLs have been removed.',
  ) {
    super(message)
    this.name = 'StripeConnectUnavailableError'
  }
}

export class StripeConnectAdapter implements PaymentProviderAdapter {
  readonly providerName = 'STRIPE' as const

  /**
   * Capability Truth (GAP-006 / R0-3 Containment)
   */
  static getCapabilityStatus(): StripeConnectCapabilityStatus {
    const hasKey =
      !!process.env.STRIPE_SECRET_KEY &&
      !process.env.STRIPE_SECRET_KEY.includes('placeholder')
    const hasClientId = !!process.env.STRIPE_CONNECT_CLIENT_ID
    if (!hasKey || !hasClientId) {
      return 'NOT_CONFIGURED'
    }
    // Until official Stripe SDK integration is completed in R1+:
    return 'UNAVAILABLE'
  }

  /**
   * Evaluates if an organization is an international studio requiring Stripe Connect.
   */
  static isInternational(org: { country?: string | null; currency?: string | null }): boolean {
    const country = (org.country || '').toUpperCase()
    const currency = (org.currency || '').toUpperCase()
    return country !== 'VN' || (currency !== 'VND' && currency !== '')
  }

  /**
   * Generates a Stripe Connect Express onboarding URL for an international studio owner.
   */
  async createOnboardingLink(params: {
    organizationId: string
    studioName?: string
    email?: string
    returnUrl: string
    refreshUrl?: string
  }): Promise<{ accountId: string; onboardingUrl: string }> {
    void params
    throw new StripeConnectUnavailableError(
      'Stripe Connect onboarding is currently UNAVAILABLE. Official Stripe SDK integration is required.',
    )
  }

  /**
   * Creates a Stripe Checkout Session using Destination Charges.
   * Synthetic checkout URL generation is disabled until official Stripe SDK is integrated.
   */
  async createCheckoutSession(
    input: StripeCheckoutSessionInput,
  ): Promise<StripeCheckoutSessionResult> {
    void input
    throw new StripeConnectUnavailableError(
      'Stripe Connect checkout is currently UNAVAILABLE. Synthetic checkout URL generation has been disabled.',
    )
  }

  /**
   * Verifies and parses incoming Stripe webhooks with HMAC-SHA256 signature verification.
   */
  verifyAndParse(
    rawBody: Buffer,
    headers: Record<string, string>,
    secret: string,
    encryptionKey: Buffer,
    accountId: string,
    organizationId: string,
  ): VerifiedPayment {
    void encryptionKey
    void accountId
    void organizationId
    const sigHeader = headers['stripe-signature'] || ''
    if (!sigHeader) {
      throw new Error('Missing stripe-signature header')
    }

    // Extract t=... and v1=... from signature header
    const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, part) => {
      const [k, v] = part.split('=')
      if (k && v) acc[k.trim()] = v.trim()
      return acc
    }, {})

    const timestamp = parts['t']
    const signature = parts['v1']

    if (!timestamp || !signature) {
      throw new Error('Malformed stripe-signature header')
    }

    // Replay protection (5 minutes window)
    const now = Math.floor(Date.now() / 1000)
    if (Math.abs(now - parseInt(timestamp, 10)) > 300) {
      throw new Error('Stripe webhook timestamp outside acceptable 300s window')
    }

    // Verify HMAC-SHA256
    const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`
    const expectedSig = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex')

    if (!crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      throw new Error('Invalid Stripe webhook signature')
    }

    const event = JSON.parse(rawBody.toString('utf8'))
    const obj = event.data?.object || {}

    const currency = (obj.currency || 'usd').toUpperCase()
    const rawAmount = obj.amount_total ?? obj.amount ?? 0
    const parsedAmount = fromGatewayMinorUnits(rawAmount, currency).toNumber()

    return {
      externalTransactionId: obj.id || `tx_${Date.now()}`,
      amount: parsedAmount,
      currency,
      receivedAt: new Date((obj.created || now) * 1000),
      paymentCode: obj.metadata?.paymentCode || obj.client_reference_id || null,
      providerReferenceCode: obj.id || `ref_${Date.now()}`,
      rawPayload: event,
    }
  }
}
