/**
 * packages/inbox/src/delivery/telnyx-sms.provider.ts
 *
 * Telnyx SMS Provider — Primary cho SMS Quốc tế
 * Giá: ~$0.004/SMS (~100đ) — rẻ hơn Twilio 40-50%
 * Hỗ trợ: Unicode (tiếng Việt), MMS, Long SMS tự động chia
 *
 * Docs: https://developers.telnyx.com/docs/api/v2/messaging
 */

import type { InboxDeliveryPort } from './inbox-delivery.port'
import type { SendSmsInput, InboxDeliveryResult } from '../types'
import type { InboxChannel } from '@stuvin/db'

// ─── Telnyx API types ─────────────────────────────────────────────────────────

interface TelnyxSendResponse {
  data?: {
    id?: string
    to?: { status?: string }[]
    errors?: { code?: string; detail?: string }[]
  }
  errors?: { code?: string; detail?: string }[]
}

// ─── Provider ────────────────────────────────────────────────────────────────

export class TelnyxSmsProvider implements InboxDeliveryPort {
  readonly providerName = 'telnyx'
  readonly isIdempotent = false // Telnyx không hỗ trợ idempotency key cho SMS
  readonly supportedChannels: InboxChannel[] = ['SMS']

  constructor(
    private readonly apiKey: string,
    private readonly fromPhoneNumber: string, // E.164: +12015550123
  ) {}

  async sendSms(input: SendSmsInput): Promise<InboxDeliveryResult> {
    const url = 'https://api.telnyx.com/v2/messages'

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.fromPhoneNumber,
          to: input.recipientPhone,
          text: input.body,
          messaging_profile_id: undefined, // Optional: dùng profile mặc định
          webhook_url: undefined,           // Inbound webhooks cấu hình trong Telnyx portal
          use_profile_webhooks: true,
        }),
      })

      const responseData = (await response.json()) as TelnyxSendResponse

      if (response.ok && responseData.data?.id) {
        const toStatus = responseData.data.to?.[0]?.status
        return {
          success: true,
          provider: 'telnyx',
          providerMessageId: responseData.data.id,
          deliveryState: 'SENT',
          metadata: {
            sentAt: new Date().toISOString(),
            provider: 'telnyx',
            toStatus,
          },
        }
      }

      // Phân tích lỗi
      const errors = responseData.data?.errors ?? responseData.errors ?? []
      const errorDetail = errors.map((e) => `[${e.code}] ${e.detail}`).join('; ')
      const errorCode = errors[0]?.code ?? `HTTP_${response.status}`

      // 40xxx = permanent (bad number, invalid params), 50xxx = transient (Telnyx server)
      const isPermanent =
        response.status === 400 || response.status === 422 || response.status === 403
      const errorCategory = isPermanent ? 'PERMANENT' : 'TRANSIENT'

      console.error(`[TelnyxSmsProvider] Send failed (${response.status}): ${errorDetail}`)
      return {
        success: false,
        provider: 'telnyx',
        errorCode,
        errorCategory,
        deliveryState: 'FAILED',
        metadata: { errors, statusCode: response.status },
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      console.error('[TelnyxSmsProvider] Network error:', errorMsg)
      return {
        success: false,
        provider: 'telnyx',
        errorCode: errorMsg,
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
      }
    }
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

/** Tạo provider từ env vars (dùng cho system-level fallback, không phải BYO) */
export function createTelnyxProviderFromEnv(): TelnyxSmsProvider | null {
  const apiKey = process.env.TELNYX_API_KEY
  const phoneNumber = process.env.TELNYX_PHONE_NUMBER
  if (!apiKey || !phoneNumber) return null
  return new TelnyxSmsProvider(apiKey, phoneNumber)
}
