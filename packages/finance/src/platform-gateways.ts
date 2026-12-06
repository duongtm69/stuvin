import { createHmac, timingSafeEqual } from 'node:crypto'

export type GatewayEnvironment = 'sandbox' | 'live'

export type PlanCycleKey =
  | 'STARTER_MONTHLY'
  | 'STARTER_YEARLY'
  | 'PRO_MONTHLY'
  | 'PRO_YEARLY'
  | 'SCALE_MONTHLY'
  | 'SCALE_YEARLY'

export function buildPlanCycleKey(
  tier: string,
  billingCycle: 'MONTHLY' | 'YEARLY',
): PlanCycleKey | null {
  const normalizedTier = tier.toUpperCase()
  const canonicalTier =
    normalizedTier === 'PROFESSIONAL' || normalizedTier === 'BUSINESS'
      ? 'PRO'
      : normalizedTier === 'ENTERPRISE'
        ? 'SCALE'
        : normalizedTier
  if (canonicalTier !== 'STARTER' && canonicalTier !== 'PRO' && canonicalTier !== 'SCALE') {
    return null
  }
  return `${canonicalTier}_${billingCycle}` as PlanCycleKey
}

// ============================================================================
// 1. PAYPAL REST API v2 (Orders + Subscriptions + Webhook Verification)
// ============================================================================

export interface PayPalPlatformConfig {
  environment: GatewayEnvironment
  clientId: string
  clientSecret: string
  webhookId?: string | null
  planIds?: Partial<Record<PlanCycleKey, string>>
}

function getPayPalBaseUrl(env: GatewayEnvironment): string {
  return env === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com'
}

export class PayPalPlatformGateway {
  static async getAccessToken(config: Pick<PayPalPlatformConfig, 'environment' | 'clientId' | 'clientSecret'>): Promise<string> {
    const baseUrl = getPayPalBaseUrl(config.environment)
    const authHeader = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')
    const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    })
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string }
    if (!res.ok || !data.access_token) {
      throw new Error(`PAYPAL_AUTH_FAILED: ${data.error_description || data.error || res.status}`)
    }
    return data.access_token
  }

  static async createOrder(
    config: PayPalPlatformConfig,
    params: {
      invoiceId: string
      amountUSD: number
      description: string
      returnUrl: string
      cancelUrl: string
    },
  ): Promise<{ orderId: string; approveUrl: string }> {
    const accessToken = await this.getAccessToken(config)
    const baseUrl = getPayPalBaseUrl(config.environment)
    const res = await fetch(`${baseUrl}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: params.invoiceId,
            custom_id: params.invoiceId,
            description: params.description.slice(0, 127),
            amount: {
              currency_code: 'USD',
              value: params.amountUSD.toFixed(2),
            },
          },
        ],
        application_context: {
          brand_name: 'STUVIN',
          landing_page: 'LOGIN',
          shipping_preference: 'NO_SHIPPING',
          user_action: 'PAY_NOW',
          return_url: params.returnUrl,
          cancel_url: params.cancelUrl,
        },
      }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      id?: string
      links?: Array<{ rel?: string; href?: string }>
      message?: string
      details?: Array<{ description?: string }>
    }
    const approveLink = data.links?.find((l) => l.rel === 'approve' || l.rel === 'payer-action')?.href
    if (!res.ok || !data.id || !approveLink) {
      const detail = data.details?.[0]?.description || data.message || String(res.status)
      throw new Error(`PAYPAL_CREATE_ORDER_FAILED: ${detail}`)
    }
    return { orderId: data.id, approveUrl: approveLink }
  }

  static async captureOrder(
    config: PayPalPlatformConfig,
    orderId: string,
  ): Promise<{
    status: string
    captureId: string | null
    amount: string | null
    currency: string | null
    customId: string | null
    raw: Record<string, unknown>
  }> {
    const accessToken = await this.getAccessToken(config)
    const baseUrl = getPayPalBaseUrl(config.environment)
    const res = await fetch(`${baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
    })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new Error(`PAYPAL_CAPTURE_FAILED: ${String(data.message || res.status)}`)
    }
    const purchaseUnits = Array.isArray(data.purchase_units)
      ? (data.purchase_units as Array<Record<string, unknown>>)
      : []
    const firstUnit = purchaseUnits[0] ?? {}
    const payments = (firstUnit.payments as Record<string, unknown> | undefined) ?? {}
    const captures = Array.isArray(payments.captures)
      ? (payments.captures as Array<Record<string, unknown>>)
      : []
    const firstCapture = captures[0] ?? {}
    const amountObj = (firstCapture.amount as Record<string, unknown> | undefined) ?? {}

    return {
      status: String(firstCapture.status || data.status || ''),
      captureId: typeof firstCapture.id === 'string' ? firstCapture.id : null,
      amount: typeof amountObj.value === 'string' ? amountObj.value : null,
      currency: typeof amountObj.currency_code === 'string' ? amountObj.currency_code.toUpperCase() : null,
      customId:
        typeof firstCapture.custom_id === 'string'
          ? firstCapture.custom_id
          : typeof firstUnit.custom_id === 'string'
            ? firstUnit.custom_id
            : typeof firstUnit.reference_id === 'string'
              ? firstUnit.reference_id
              : null,
      raw: data,
    }
  }

  static async createSubscription(
    config: PayPalPlatformConfig,
    params: {
      planId: string
      invoiceId: string
      subscriberEmail?: string | null
      returnUrl: string
      cancelUrl: string
    },
  ): Promise<{ subscriptionId: string; approveUrl: string }> {
    const accessToken = await this.getAccessToken(config)
    const baseUrl = getPayPalBaseUrl(config.environment)
    const res = await fetch(`${baseUrl}/v1/billing/subscriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        plan_id: params.planId,
        custom_id: params.invoiceId,
        ...(params.subscriberEmail ? { subscriber: { email_address: params.subscriberEmail } } : {}),
        application_context: {
          brand_name: 'STUVIN',
          shipping_preference: 'NO_SHIPPING',
          user_action: 'SUBSCRIBE_NOW',
          return_url: params.returnUrl,
          cancel_url: params.cancelUrl,
        },
      }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      id?: string
      links?: Array<{ rel?: string; href?: string }>
      message?: string
      details?: Array<{ description?: string }>
    }
    const approveLink = data.links?.find((l) => l.rel === 'approve')?.href
    if (!res.ok || !data.id || !approveLink) {
      const detail = data.details?.[0]?.description || data.message || String(res.status)
      throw new Error(`PAYPAL_CREATE_SUBSCRIPTION_FAILED: ${detail}`)
    }
    return { subscriptionId: data.id, approveUrl: approveLink }
  }

  static async verifyWebhookSignature(
    config: PayPalPlatformConfig,
    headers: Record<string, string | undefined>,
    webhookEvent: Record<string, unknown>,
  ): Promise<boolean> {
    if (!config.webhookId?.trim()) return false
    const authAlgo = headers['paypal-auth-algo']
    const certUrl = headers['paypal-cert-url']
    const transmissionId = headers['paypal-transmission-id']
    const transmissionSig = headers['paypal-transmission-sig']
    const transmissionTime = headers['paypal-transmission-time']
    if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) {
      return false
    }

    const accessToken = await this.getAccessToken(config)
    const baseUrl = getPayPalBaseUrl(config.environment)
    const res = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        auth_algo: authAlgo,
        cert_url: certUrl,
        transmission_id: transmissionId,
        transmission_sig: transmissionSig,
        transmission_time: transmissionTime,
        webhook_id: config.webhookId.trim(),
        webhook_event: webhookEvent,
      }),
    })
    if (!res.ok) return false
    const data = (await res.json().catch(() => ({}))) as { verification_status?: string }
    return data.verification_status === 'SUCCESS'
  }
}

// ============================================================================
// 2. POLAR.SH REST API v1 + Standard Webhooks (HMAC-SHA256)
// ============================================================================

export interface PolarPlatformConfig {
  environment: GatewayEnvironment
  accessToken: string
  webhookSecret?: string | null
  organizationSlug?: string | null
  productIds?: Partial<Record<PlanCycleKey, string>>
}

function getPolarBaseUrl(env: GatewayEnvironment): string {
  return env === 'live' ? 'https://api.polar.sh' : 'https://sandbox-api.polar.sh'
}

export class PolarPlatformGateway {
  static async createCheckoutSession(
    config: PolarPlatformConfig,
    params: {
      productId: string
      successUrl: string
      customerEmail?: string | null
      externalCustomerId?: string | null
      metadata: Record<string, string>
    },
  ): Promise<{ checkoutId: string; checkoutUrl: string }> {
    const baseUrl = getPolarBaseUrl(config.environment)
    const res = await fetch(`${baseUrl}/v1/checkouts/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        products: [params.productId],
        success_url: params.successUrl,
        ...(params.customerEmail ? { customer_email: params.customerEmail } : {}),
        ...(params.externalCustomerId ? { external_customer_id: params.externalCustomerId } : {}),
        metadata: params.metadata,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      id?: string
      url?: string
      detail?: unknown
      error?: string
    }
    if (!res.ok || !data.id || !data.url) {
      throw new Error(
        `POLAR_CREATE_CHECKOUT_FAILED: ${
          typeof data.detail === 'string'
            ? data.detail
            : data.error || JSON.stringify(data.detail ?? res.status)
        }`,
      )
    }
    return { checkoutId: data.id, checkoutUrl: data.url }
  }

  /**
   * Standard Webhooks HMAC-SHA256 verification (used by Polar.sh).
   * Fail-closed on missing secret, stale timestamp (> 5 min), or invalid signature.
   */
  static verifyWebhookSignature(
    rawBody: string,
    headers: Record<string, string | undefined>,
    webhookSecret: string,
    toleranceSeconds = 300,
  ): boolean {
    const trimmedSecret = webhookSecret.trim()
    if (!trimmedSecret) return false

    const webhookId = headers['webhook-id']?.trim()
    const webhookTimestamp = headers['webhook-timestamp']?.trim()
    const webhookSignature = headers['webhook-signature']?.trim()
    if (!webhookId || !webhookTimestamp || !webhookSignature) return false

    const tsNum = Number(webhookTimestamp)
    if (!Number.isFinite(tsNum)) return false
    const nowSec = Math.floor(Date.now() / 1000)
    if (Math.abs(nowSec - tsNum) > toleranceSeconds) return false

    const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`
    // Standard Webhooks keys prefixed with `whsec_` are base64-encoded.
    // Polar's `polar_whs_...` secrets are signed using raw UTF-8 bytes per @polar-sh/sdk.
    const candidateKeys: Buffer[] = trimmedSecret.startsWith('whsec_')
      ? [Buffer.from(trimmedSecret.slice('whsec_'.length), 'base64')]
      : [Buffer.from(trimmedSecret, 'utf8')]

    const signatures = webhookSignature
      .split(/\s+/)
      .map((part) => part.trim())
      .filter(Boolean)

    for (const keyBuf of candidateKeys) {
      const expected = createHmac('sha256', keyBuf).update(signedContent, 'utf8').digest('base64')
      const expectedBuf = Buffer.from(expected, 'utf8')
      for (const sigEntry of signatures) {
        const [version, value] = sigEntry.split(',', 2)
        if (version !== 'v1' || !value) continue
        const actualBuf = Buffer.from(value, 'utf8')
        if (actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)) {
          return true
        }
      }
    }
    return false
  }
}

// ============================================================================
// 3. VNPAY 2.1.0 API (HMAC-SHA512 Payment URL & IPN Verification)
// ============================================================================

export interface VNPayPlatformConfig {
  environment: GatewayEnvironment
  tmnCode: string
  hashSecret: string
  paymentUrl?: string | null
}

function getVNPayDefaultUrl(env: GatewayEnvironment): string {
  return env === 'live'
    ? 'https://pay.vnpayment.vn/vpcpay.html'
    : 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html'
}

function formatVNPayDateGMT7(date: Date): string {
  const gmt7 = new Date(date.getTime() + 7 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${gmt7.getUTCFullYear()}${pad(gmt7.getUTCMonth() + 1)}${pad(gmt7.getUTCDate())}` +
    `${pad(gmt7.getUTCHours())}${pad(gmt7.getUTCMinutes())}${pad(gmt7.getUTCSeconds())}`
  )
}

function encodeVNPayParam(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, '+')
}

function buildVNPayCanonicalSignData(params: Record<string, string>): string {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${encodeVNPayParam(k)}=${encodeVNPayParam(params[k]!)}`)
    .join('&')
}

export class VNPayPlatformGateway {
  static buildPaymentUrl(
    config: VNPayPlatformConfig,
    params: {
      txnRef: string
      amountVND: number
      orderInfo: string
      returnUrl: string
      ipAddress: string
      locale?: 'vn' | 'en'
      now?: Date
    },
  ): string {
    const now = params.now ?? new Date()
    const expire = new Date(now.getTime() + 30 * 60 * 1000)
    const cleanOrderInfo = params.orderInfo
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9\s\-_.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200)

    const vnpParams: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: config.tmnCode.trim(),
      vnp_Locale: params.locale === 'en' ? 'en' : 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: params.txnRef.trim(),
      vnp_OrderInfo: cleanOrderInfo || `STUVIN Plan ${params.txnRef}`,
      vnp_OrderType: 'other',
      vnp_Amount: String(Math.round(params.amountVND * 100)),
      vnp_ReturnUrl: params.returnUrl,
      vnp_IpAddr: params.ipAddress || '127.0.0.1',
      vnp_CreateDate: formatVNPayDateGMT7(now),
      vnp_ExpireDate: formatVNPayDateGMT7(expire),
    }

    const signData = buildVNPayCanonicalSignData(vnpParams)
    const secureHash = createHmac('sha512', config.hashSecret.trim())
      .update(Buffer.from(signData, 'utf8'))
      .digest('hex')

    const baseUrl = config.paymentUrl?.trim() || getVNPayDefaultUrl(config.environment)
    return `${baseUrl}?${signData}&vnp_SecureHash=${secureHash}`
  }

  static verifySignature(rawParams: Record<string, string>, hashSecret: string): boolean {
    const secret = hashSecret.trim()
    if (!secret) return false
    const receivedHash = rawParams.vnp_SecureHash?.trim().toLowerCase()
    if (!receivedHash || !/^[a-f0-9]{128}$/.test(receivedHash)) return false

    const filtered: Record<string, string> = {}
    for (const [k, v] of Object.entries(rawParams)) {
      if (k === 'vnp_SecureHash' || k === 'vnp_SecureHashType') continue
      if (typeof v === 'string' && v !== '') {
        filtered[k] = v
      }
    }

    const signData = buildVNPayCanonicalSignData(filtered)
    const expectedHash = createHmac('sha512', secret)
      .update(Buffer.from(signData, 'utf8'))
      .digest('hex')
      .toLowerCase()

    const actualBuf = Buffer.from(receivedHash, 'utf8')
    const expectedBuf = Buffer.from(expectedHash, 'utf8')
    return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)
  }
}
