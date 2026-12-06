/**
 * zalo.adapter.ts — Zalo ZNS (Zalo Notification Service) Production Adapter
 *
 * Docs: https://developers.zalo.me/docs/api/zns-api/
 *
 * Rules:
 * 1. Implement ChannelAdapter contract for ZALO channel, providerName = ZALO_ZNS.
 * 2. In production:
 *    - Requires ZALO_ZNS_ACCESS_TOKEN.
 *    - Throws ProductionProviderError if access token is missing.
 *    - Real HTTP POST to https://business.openapi.zalo.me/message/template.
 * 3. Missing configuration or provider evidence must never become a simulated success.
 */

import type { ChannelAdapter, SendPayload, SendResult } from '../notification.types.ts'
import { ProductionProviderError, NotificationSendRejectedError } from '../notification.types.ts'

interface ZNSResponse {
  error: number // 0 = Success
  message: string
  data?: {
    msg_id?: string
    sent_time?: string
  }
}

export class ZaloZnsAdapter implements ChannelAdapter {
  readonly channel = 'ZALO' as const
  readonly providerName = 'ZALO_ZNS' as const

  private readonly ZNS_ENDPOINT = 'https://business.openapi.zalo.me/message/template'

  constructor(
    private readonly accessToken?: string,
    private readonly defaultTemplateId?: string,
    _isProduction = process.env.NODE_ENV === 'production',
  ) {
    const token = this.accessToken || process.env.ZALO_ZNS_ACCESS_TOKEN
    if (!token) {
      throw new ProductionProviderError('ZALO_ZNS_ACCESS_TOKEN is missing but required for Zalo ZNS')
    }
  }

  async send(payload: SendPayload): Promise<SendResult> {
    const token = this.accessToken || process.env.ZALO_ZNS_ACCESS_TOKEN

    const templateData = (payload.data && typeof payload.data === 'object')
      ? (payload.data as Record<string, string>)
      : { message: payload.body }

    const templateId = (payload as { templateId?: string }).templateId || this.defaultTemplateId || process.env.ZALO_ZNS_TEMPLATE_ID
    if (!templateId) throw new NotificationSendRejectedError('ZALO_ZNS_TEMPLATE_ID is required')
    const trackingId = payload.idempotencyKey
    if (!trackingId) throw new NotificationSendRejectedError('Zalo delivery-specific tracking ID is required')

    // Format phone: ensure 84 prefix (Vietnam international format)
    let phone = payload.destination.replace(/\D/g, '')
    if (phone.startsWith('0')) {
      phone = '84' + phone.slice(1)
    }

    const body = {
      phone,
      template_id: templateId,
      template_data: templateData,
      tracking_id: trackingId,
    }

    const response = await fetch(this.ZNS_ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        access_token: token!,
      },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 && response.status !== 408) {
        throw new NotificationSendRejectedError(`Zalo ZNS rejected request (HTTP ${response.status})`)
      }
      throw new Error(`Zalo ZNS HTTP error: status ${response.status}`)
    }

    const result = (await response.json()) as ZNSResponse
    if (typeof result.error !== 'number') {
      throw new Error('Zalo acceptance response is missing the provider result code')
    }
    if (result.error !== 0) {
      throw new NotificationSendRejectedError(`Zalo ZNS API rejected request (${result.error})`)
    }
    if (typeof result.data?.msg_id !== 'string' || !result.data.msg_id.trim()) throw new Error('Zalo acceptance response is missing the provider message ID')
    return { providerMessageId: result.data.msg_id }
  }
}

/**
 * Backward compatibility alias
 */
export class ZaloAdapter extends ZaloZnsAdapter {}

