import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { ProductionProviderError, type DeliveryResult, type SendMarketingEmailInput } from '../types.ts'
import type { MarketingDeliveryProviderPort } from './marketing-delivery.port.ts'

export function marketingDeliveryKey(organizationId: string, deliveryId: string) {
  return `marketing-${createHash('sha256').update(JSON.stringify([organizationId, deliveryId])).digest('hex')}`
}

export class ResendMarketingDeliveryProvider implements MarketingDeliveryProviderPort {
  readonly providerName = 'RESEND'
  constructor(private readonly options: { apiKey?: string; from?: string; webhookSecret?: string; fetchImpl?: typeof fetch } = {}) {}

  assertConfigured() {
    if ((process.env.MARKETING_EMAIL_PROVIDER ?? 'resend').toLowerCase() !== 'resend') throw new ProductionProviderError('MARKETING_EMAIL_PROVIDER must be resend')
    if (!(this.options.apiKey ?? process.env.RESEND_API_KEY)?.trim()) throw new ProductionProviderError('RESEND_API_KEY is required for marketing delivery')
    const from = this.options.from ?? (process.env.MARKETING_EMAIL_FROM?.trim() || process.env.EMAIL_FROM)
    if (!from?.trim() || /[\r\n]/.test(from) || !from.includes('@')) throw new ProductionProviderError('A configured marketing sender address is required')
  }

  async sendEmail(input: SendMarketingEmailInput): Promise<DeliveryResult> {
    this.assertConfigured()
    const key = input.idempotencyKey
    if (!key || key.length > 256 || !input.deliveryId || !input.organizationId || !input.to.includes('@') || !input.content || !input.subject) {
      return { success: false, provider: this.providerName, errorCode: 'INVALID_DELIVERY_INPUT', errorCategory: 'PERMANENT', deliveryState: 'FAILED' }
    }
    let response: Response
    try {
      response = await (this.options.fetchImpl ?? fetch)('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${this.options.apiKey ?? process.env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': key },
        body: JSON.stringify({
          from: this.options.from ?? (process.env.MARKETING_EMAIL_FROM?.trim() || process.env.EMAIL_FROM),
          to: [input.to], subject: input.subject,
          ...(input.format === 'TEXT' ? { text: input.content } : { html: input.content }),
          tags: [{ name: 'stuvin_delivery', value: marketingDeliveryKey(input.organizationId, input.deliveryId) }],
        }),
      })
    } catch {
      return this.uncertain('PROVIDER_TRANSPORT_UNCERTAIN')
    }
    if (!response.ok) {
      // Timeout, conflict and server responses do not prove that acceptance did not occur.
      if (response.status >= 500 || [408, 409].includes(response.status)) return this.uncertain(`PROVIDER_HTTP_${response.status}`)
      let quotaExceeded = false
      if (response.status === 429) {
        try {
          const error = await response.json() as { name?: unknown }
          quotaExceeded = error.name === 'daily_quota_exceeded' || error.name === 'monthly_quota_exceeded'
        } catch { /* The explicit HTTP rejection is still safe to classify. */ }
      }
      const seconds = response.headers.get('retry-after'), delay = seconds && /^\d+(\.\d+)?$/.test(seconds) ? Math.ceil(Number(seconds) * 1000) : undefined
      const retryAfterMs = delay !== undefined && Number.isSafeInteger(delay) && delay >= 0 && delay < 8.64e15 - Date.now() ? delay : undefined
      return { success: false, provider: this.providerName, errorCode: quotaExceeded ? 'PROVIDER_QUOTA_EXCEEDED' : `PROVIDER_HTTP_${response.status}`, errorCategory: response.status === 429 && !quotaExceeded ? 'TRANSIENT' : 'PERMANENT', deliveryState: 'FAILED', ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) }
    }
    try {
      const body = await response.json() as { id?: unknown }
      if (typeof body.id !== 'string' || !body.id.trim()) return this.uncertain('PROVIDER_ACCEPTANCE_ID_MISSING')
      return { success: true, provider: this.providerName, providerMessageId: body.id, deliveryState: 'SENT', metadata: { acceptanceOnly: true } }
    } catch { return this.uncertain('PROVIDER_ACCEPTANCE_INVALID') }
  }

  private uncertain(errorCode: string): DeliveryResult {
    return { success: false, provider: this.providerName, errorCode, errorCategory: 'UNCERTAIN', deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' }
  }

  verifyWebhookSignature(payload: string, signature: string, timestamp: string, eventId?: string): boolean {
    const secret = this.options.webhookSecret ?? process.env.MARKETING_RESEND_WEBHOOK_SECRET
    if (!secret?.startsWith('whsec_')) throw new ProductionProviderError('MARKETING_RESEND_WEBHOOK_SECRET is required')
    if (!eventId || eventId.length > 255 || !/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
    const key = Buffer.from(secret.slice(6), 'base64')
    if (key.length < 16) throw new ProductionProviderError('Marketing webhook signing secret is invalid')
    const expected = createHmac('sha256', key).update(`${eventId}.${timestamp}.${payload}`).digest()
    return signature.split(' ').some(part => {
      const [version, encoded] = part.split(',')
      if (version !== 'v1' || !encoded) return false
      const actual = Buffer.from(encoded, 'base64')
      return actual.length === expected.length && timingSafeEqual(actual, expected)
    })
  }
}
