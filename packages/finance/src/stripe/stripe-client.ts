import Stripe from 'stripe'

export class StripeConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StripeConfigurationError'
  }
}

export class StripeModeMismatchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StripeModeMismatchError'
  }
}

/**
 * Mask secrets for safe logging without PII/credential leaks.
 */
export function maskSecret(secret?: string | null): string {
  if (!secret) return '<empty>'
  if (secret.length <= 10) return '***'
  return `${secret.slice(0, 7)}...${secret.slice(-4)}`
}

/**
 * Server-only Stripe secret key validation.
 * Fails closed on missing, placeholder, or invalid format keys.
 */
export function validateStripeSecretKey(key?: string | null): { secretKey: string; isLiveMode: boolean } {
  if (typeof window !== 'undefined') {
    throw new StripeConfigurationError('Stripe secret key must never be accessed in a client-side/browser context')
  }

  if (!key || typeof key !== 'string' || !key.trim()) {
    throw new StripeConfigurationError('STRIPE_SECRET_KEY is missing or empty. Fail-closed.')
  }

  const trimmed = key.trim()

  if (trimmed.includes('placeholder')) {
    throw new StripeConfigurationError('STRIPE_SECRET_KEY contains placeholder text. Real or test secret key required.')
  }

  const isTest = trimmed.startsWith('sk_test_') || trimmed.startsWith('rk_test_')
  const isLive = trimmed.startsWith('sk_live_') || trimmed.startsWith('rk_live_')

  if (!isTest && !isLive) {
    throw new StripeConfigurationError(
      `STRIPE_SECRET_KEY has invalid format (${maskSecret(trimmed)}). Must start with sk_test_, rk_test_, sk_live_, or rk_live_.`
    )
  }

  return {
    secretKey: trimmed,
    isLiveMode: isLive,
  }
}

/**
 * Server-only Stripe webhook secret validation.
 * Fails closed on missing, placeholder, or invalid format secrets.
 */
export function validateStripeWebhookSecret(secret?: string | null): string {
  if (typeof window !== 'undefined') {
    throw new StripeConfigurationError('Stripe webhook secret must never be accessed in a client-side/browser context')
  }

  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    throw new StripeConfigurationError('STRIPE_WEBHOOK_SECRET is not configured. Webhooks fail-closed.')
  }

  const trimmed = secret.trim()
  if (trimmed.includes('placeholder')) {
    throw new StripeConfigurationError('STRIPE_WEBHOOK_SECRET contains placeholder text.')
  }

  if (!trimmed.startsWith('whsec_')) {
    throw new StripeConfigurationError(
      `STRIPE_WEBHOOK_SECRET has invalid format (${maskSecret(trimmed)}). Must start with whsec_.`
    )
  }

  return trimmed
}

/**
 * Guard against test/live mode mismatch.
 */
export function assertStripeModeCompatibility(isLiveMode: boolean, providerEntityId?: string | null): void {
  if (!providerEntityId) return
  if (isLiveMode && providerEntityId.startsWith('clock_')) {
    throw new StripeModeMismatchError('Cannot use Stripe Test Clock in live mode.')
  }
}

let _stripeClientInstance: Stripe | null = null
let _stripeClientKey: string | null = null

/**
 * Resolves singleton or custom Stripe client.
 */
export function getStripeClient(customKey?: string): Stripe {
  const envKey = customKey || process.env.STRIPE_SECRET_KEY
  const { secretKey } = validateStripeSecretKey(envKey)

  if (!_stripeClientInstance || _stripeClientKey !== secretKey) {
    _stripeClientInstance = new Stripe(secretKey, {
      apiVersion: '2025-02-24.acacia',
      typescript: true,
    })
    _stripeClientKey = secretKey
  }

  return _stripeClientInstance
}

/**
 * Verifies webhook signature fail-closed.
 */
export function verifyStripeWebhookSignature(
  body: string | Buffer,
  signature: string | null,
  webhookSecret?: string,
): Stripe.Event {
  if (!signature) {
    throw new StripeConfigurationError('Missing stripe-signature header')
  }

  const secret = validateStripeWebhookSecret(webhookSecret || process.env.STRIPE_WEBHOOK_SECRET)
  const client = getStripeClient()

  return client.webhooks.constructEvent(body, signature, secret)
}
