/**
 * packages/inbox/src/delivery/zalo-oa.provider.ts
 *
 * Zalo Official Account 2 Chiều Provider
 * - Gửi tin nhắn text từ OA tới User (đã follow OA)
 * - Nhận tin nhắn từ User qua webhook (xử lý ở InboundService)
 * - Tỷ lệ đọc >95% so với SMS thông thường ~30-40%
 * - 0đ phí với OA verified — chỉ tốn phí ZNS template nếu dùng ZNS
 *
 * Docs: https://developers.zalo.me/docs/api/oa-api/
 */

import type { InboxDeliveryPort } from './inbox-delivery.port'
import type { SendZaloMessageInput, InboxDeliveryResult } from '../types'
import type { InboxChannel } from '@stuvin/db'

// ─── Zalo OA API v3 types ─────────────────────────────────────────────────────

interface ZaloSendTextResponse {
  error: number         // 0 = success
  message: string       // "Success" hoặc error message
  data?: {
    message_id?: string
  }
}

interface ZaloGetUserByPhoneResponse {
  error: number
  message: string
  data?: {
    user_id?: string
    display_name?: string
    avatar?: string
  }
}

// ─── Provider ────────────────────────────────────────────────────────────────

export class ZaloOaProvider implements InboxDeliveryPort {
  readonly providerName = 'zalo_oa'
  readonly isIdempotent = false
  readonly supportedChannels: InboxChannel[] = ['ZALO']

  private readonly ZALO_OA_API = 'https://openapi.zalo.me/v3.0'

  async sendZaloMessage(input: SendZaloMessageInput): Promise<InboxDeliveryResult> {
    // 1. Lấy Zalo User ID từ số điện thoại nếu chưa có
    let zaloUserId = input.recipientZaloUserId
    if (!zaloUserId) {
      const resolved = await this.resolveZaloUserIdByPhone(
        input.recipientPhone,
        input.accessToken,
      )
      if (!resolved) {
        return {
          success: false,
          provider: 'zalo_oa',
          errorCode: 'ZALO_USER_NOT_FOUND',
          errorCategory: 'PERMANENT',
          deliveryState: 'FAILED',
          metadata: {
            reason:
              'Khách hàng chưa follow Zalo OA của Studio hoặc số điện thoại không liên kết Zalo',
            phone: input.recipientPhone,
          },
        }
      }
      zaloUserId = resolved
    }

    // 2. Gửi tin nhắn text
    return this.sendTextMessage(zaloUserId, input.body, input.accessToken, input.oaId)
  }

  /**
   * Lấy Zalo User ID qua số điện thoại — yêu cầu người dùng đã follow OA
   */
  private async resolveZaloUserIdByPhone(
    phone: string,
    accessToken: string,
  ): Promise<string | null> {
    try {
      // Chuẩn hoá số điện thoại → dạng 0987654321 (không có +84)
      const normalizedPhone = phone.startsWith('+84')
        ? '0' + phone.slice(3)
        : phone.replace(/^\+/, '')

      const url = `${this.ZALO_OA_API}/oa/getuserbyphonenumber`
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'access_token': accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phone: normalizedPhone }),
      })

      if (!response.ok) return null
      const data = (await response.json()) as ZaloGetUserByPhoneResponse
      if (data.error !== 0 || !data.data?.user_id) return null
      return data.data.user_id
    } catch {
      return null
    }
  }

  /**
   * Gửi tin nhắn text tới Zalo User ID
   */
  private async sendTextMessage(
    zaloUserId: string,
    text: string,
    accessToken: string,
    oaId: string,
  ): Promise<InboxDeliveryResult> {
    try {
      const url = `${this.ZALO_OA_API}/oa/message/cs`
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'access_token': accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recipient: { user_id: zaloUserId },
          message: { text },
        }),
      })

      const data = (await response.json()) as ZaloSendTextResponse

      if (data.error === 0 && data.data?.message_id) {
        return {
          success: true,
          provider: 'zalo_oa',
          providerMessageId: data.data.message_id,
          deliveryState: 'SENT',
          metadata: {
            sentAt: new Date().toISOString(),
            provider: 'zalo_oa',
            oaId,
            zaloUserId,
          },
        }
      }

      // -201 = Access token hết hạn, -216 = User chưa follow OA
      const errorCode = String(data.error)
      const isTokenExpired = data.error === -201
      const isUserNotFollowed = data.error === -216

      console.error(
        `[ZaloOaProvider] Send failed: error=${data.error} message="${data.message}"`,
      )
      return {
        success: false,
        provider: 'zalo_oa',
        errorCode,
        errorCategory: isTokenExpired
          ? 'TRANSIENT'
          : isUserNotFollowed
            ? 'PERMANENT'
            : 'UNCERTAIN',
        deliveryState: 'FAILED',
        metadata: { zaloError: data.error, zaloMessage: data.message, zaloUserId },
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      console.error('[ZaloOaProvider] Network error:', errorMsg)
      return {
        success: false,
        provider: 'zalo_oa',
        errorCode: errorMsg,
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
      }
    }
  }

  /**
   * Lấy thông tin OA (số follower, tên, logo) — dùng để hiển thị trong Admin UI
   */
  async getOaInfo(accessToken: string, _oaId?: string): Promise<{
    name?: string
    avatar?: string
    followerCount?: number
    error?: string
  }> {
    try {
      const url = `${this.ZALO_OA_API}/oa/getoa`
      const response = await fetch(url, {
        headers: { 'access_token': accessToken },
      })
      if (!response.ok) return { error: `HTTP ${response.status}` }
      const data = (await response.json()) as {
        error: number
        data?: { name?: string; avatar?: string; num_follower?: number }
      }
      if (data.error !== 0) return { error: String(data.error) }
      return {
        ...(data.data?.name !== undefined ? { name: data.data.name } : {}),
        ...(data.data?.avatar !== undefined ? { avatar: data.data.avatar } : {}),
        ...(data.data?.num_follower !== undefined ? { followerCount: data.data.num_follower } : {}),
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Unknown error' }
    }
  }
}

// Singleton stateless — credentials được truyền per-request từ OrgMessagingConfig
export const zaloOaProvider = new ZaloOaProvider()
