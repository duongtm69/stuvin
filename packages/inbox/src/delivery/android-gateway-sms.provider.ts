/**
 * packages/inbox/src/delivery/android-gateway-sms.provider.ts
 *
 * Android SMS Gateway Provider — 0đ phí Platform cho SMS nội địa Việt Nam
 * Yêu cầu: Máy Android chạy ứng dụng "Android SMS Gateway" trong LAN hoặc expose HTTPS.
 *
 * Ứng dụng Android open-source: https://github.com/capcom6/android-sms-gateway
 * Cloud version: https://sms.capcom.me (free tier)
 *
 * Chi phí: 0đ phí platform — chỉ tốn tiền gói cước SIM nội địa (~50.000đ/tháng)
 */

import type { InboxDeliveryPort } from './inbox-delivery.port'
import type { SendSmsInput, InboxDeliveryResult } from '../types'
import type { InboxChannel } from '@stuvin/db'

// ─── Android Gateway API types ─────────────────────────────────────────────

interface AndroidGatewayResponse {
  id?: string
  state?: string          // "Pending" | "Sent" | "Failed" | "Delivered"
  message?: string        // error message nếu thất bại
  error?: string
}

interface AndroidGatewayStatusResponse {
  isOnline?: boolean
  battery?: number        // 0-100
  signal?: number         // 0-5
  carrier?: string
  phoneNumber?: string
}

// ─── Provider ────────────────────────────────────────────────────────────────

export class AndroidGatewayProvider implements InboxDeliveryPort {
  readonly providerName = 'android_gateway'
  readonly isIdempotent = false
  readonly supportedChannels: InboxChannel[] = ['SMS', 'ANDROID_GW']

  constructor(
    private readonly gatewayUrl: string,  // VD: http://192.168.1.10:8080
    private readonly apiKey: string,      // API Key cài trong ứng dụng Android
    private readonly timeoutMs = 10000,   // 10s timeout (LAN nên nhanh)
  ) {}

  async sendSms(input: SendSmsInput): Promise<InboxDeliveryResult> {
    const url = `${this.gatewayUrl.replace(/\/$/, '')}/api/v1/message`

    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.timeoutMs)

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: input.body,
          phoneNumbers: [input.recipientPhone],
          simNumber: 1,
        }),
        signal: controller.signal,
      })

      clearTimeout(timer)

      const responseData = (await response.json()) as AndroidGatewayResponse | AndroidGatewayResponse[]

      // Response có thể là array hoặc object tuỳ version app
      const firstResult = Array.isArray(responseData) ? responseData[0] : responseData

      if (response.ok && firstResult?.id) {
        return {
          success: true,
          provider: 'android_gateway',
          providerMessageId: firstResult.id,
          deliveryState: 'SENT',
          metadata: {
            sentAt: new Date().toISOString(),
            provider: 'android_gateway',
            state: firstResult.state,
          },
        }
      }

      const errorMsg = firstResult?.message ?? firstResult?.error ?? `HTTP ${response.status}`
      console.error(`[AndroidGatewayProvider] Send failed: ${errorMsg}`)

      return {
        success: false,
        provider: 'android_gateway',
        errorCode: errorMsg,
        // Nếu gateway online nhưng gửi thất bại → thường là TRANSIENT (mạng SIM yếu)
        errorCategory: response.status >= 500 ? 'TRANSIENT' : 'PERMANENT',
        deliveryState: 'FAILED',
      }
    } catch (err: unknown) {
      // Timeout hoặc gateway offline — đây là lỗi TRANSIENT điển hình
      const errorMsg = err instanceof Error ? err.message : String(err)
      const isTimeout = err instanceof Error && err.name === 'AbortError'
      console.error('[AndroidGatewayProvider] Error:', errorMsg)
      return {
        success: false,
        provider: 'android_gateway',
        errorCode: isTimeout ? 'GATEWAY_TIMEOUT' : errorMsg,
        errorCategory: 'TRANSIENT', // Gateway offline → thử lại sau
        deliveryState: 'FAILED',
      }
    }
  }

  /**
   * Kiểm tra máy Android có online không — dùng cho health check trong Admin UI
   */
  async checkHealth(): Promise<{
    isOnline: boolean
    battery?: number
    signal?: number
    carrier?: string
    phoneNumber?: string
    error?: string
  }> {
    try {
      const url = `${this.gatewayUrl.replace(/\/$/, '')}/api/v1/health`
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)

      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (!response.ok) {
        return { isOnline: false, error: `HTTP ${response.status}` }
      }

      const data = (await response.json()) as AndroidGatewayStatusResponse
      return {
        isOnline: data.isOnline ?? true,
        ...(data.battery !== undefined ? { battery: data.battery } : {}),
        ...(data.signal !== undefined ? { signal: data.signal } : {}),
        ...(data.carrier !== undefined ? { carrier: data.carrier } : {}),
        ...(data.phoneNumber !== undefined ? { phoneNumber: data.phoneNumber } : {}),
      }
    } catch (err: unknown) {
      return {
        isOnline: false,
        error: err instanceof Error ? err.message : 'Unreachable',
      }
    }
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export function createAndroidGatewayProvider(config: {
  url: string
  apiKey: string
}): AndroidGatewayProvider {
  return new AndroidGatewayProvider(config.url, config.apiKey)
}
