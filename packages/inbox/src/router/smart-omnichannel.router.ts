/**
 * packages/inbox/src/router/smart-omnichannel.router.ts
 *
 * Smart Omnichannel Router — Tự động chọn provider rẻ nhất & phù hợp nhất
 *
 * Priority Matrix:
 * ┌─────────────────────────────────────────────────────────────┐
 * │                    Số VN (+84)    │   Số Quốc tế           │
 * │ ─────────────────────────────────┼───────────────────────── │
 * │ Ưu tiên 1 (0đ)    │ Zalo OA*     │ Telnyx (~100đ/SMS)      │
 * │ Ưu tiên 2         │ Android Gw   │ Twilio (~190đ/SMS)      │
 * │ Ưu tiên 3 (dự phòng)│ Telnyx    │ — (báo lỗi)             │
 * └─────────────────────────────────────────────────────────────┘
 * * Chỉ khi khách đã Follow Zalo OA của Studio
 *
 * Routing Strategy:
 * - "AUTO"       : Tự động theo priority matrix ở trên
 * - "TELNYX"     : Chỉ dùng Telnyx cho tất cả
 * - "TWILIO"     : Chỉ dùng Twilio cho tất cả
 * - "ANDROID_GW" : Chỉ dùng Android Gateway
 */

import type { OrgMessagingConfig } from '@stuvin/db'
import type { SendSmsInput, SendZaloMessageInput, InboxDeliveryResult } from '../types'
import { TelnyxSmsProvider } from '../delivery/telnyx-sms.provider'
import { TwilioSmsProvider } from '../delivery/twilio-sms.provider'
import { AndroidGatewayProvider } from '../delivery/android-gateway-sms.provider'
import { ZaloOaProvider } from '../delivery/zalo-oa.provider'

// ─── AES-256 Encryption helpers ───────────────────────────────────────────────
// Keys lưu trong DB dưới dạng mã hóa, giải mã khi dùng

import { createDecipheriv, createCipheriv, randomBytes } from 'crypto'

const ALGORITHM = 'aes-256-cbc'
const ENC_KEY_ENV = 'MESSAGING_ENCRYPTION_KEY' // 32-byte hex key trong .env

function getEncryptionKey(): Buffer {
  const key = process.env[ENC_KEY_ENV]
  if (!key) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        `[SmartOmnichannelRouter] FATAL: ${ENC_KEY_ENV} environment variable is required in production`,
      )
    }
    // Dev fallback: dùng key mặc định (KHÔNG DÙNG CHO PRODUCTION)
    console.warn(
      `[SmartOmnichannelRouter] WARNING: ${ENC_KEY_ENV} not set — using insecure dev key`,
    )
    return Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
  }
  return Buffer.from(key.length === 64 ? key : key.padEnd(64, '0').slice(0, 64), 'hex')
}

export function encryptField(plaintext: string): string {
  const key = getEncryptionKey()
  const iv = randomBytes(16)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return `${iv.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptField(encrypted: string): string {
  try {
    const [ivHex, encHex] = encrypted.split(':')
    if (!ivHex || !encHex) return ''
    const key = getEncryptionKey()
    const iv = Buffer.from(ivHex, 'hex')
    const decipher = createDecipheriv(ALGORITHM, key, iv)
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ])
    return decrypted.toString('utf8')
  } catch {
    return ''
  }
}

// ─── Phone Number Utilities ────────────────────────────────────────────────────

/** Kiểm tra số điện thoại Việt Nam (E.164 hoặc local) */
export function isVietnamesePhoneNumber(phone: string): boolean {
  // E.164: +84 9xx, +84 8xx, +84 3xx, +84 5xx, +84 7xx
  const normalized = phone.replace(/\s+/g, '').replace(/-/g, '')
  return (
    /^\+84[35789]\d{8}$/.test(normalized) ||
    /^0[35789]\d{8}$/.test(normalized) ||
    /^84[35789]\d{8}$/.test(normalized)
  )
}

/** Chuẩn hoá số điện thoại về E.164 */
export function normalizeToE164(phone: string): string {
  const stripped = phone.replace(/[\s\-\(\)]/g, '')
  if (stripped.startsWith('+')) return stripped
  if (stripped.startsWith('84')) return `+${stripped}`
  if (stripped.startsWith('0')) return `+84${stripped.slice(1)}`
  return `+${stripped}`
}

// ─── Router Config from OrgMessagingConfig ────────────────────────────────────

export interface ResolvedProviderSet {
  telnyx?: TelnyxSmsProvider
  twilio?: TwilioSmsProvider
  androidGw?: AndroidGatewayProvider
  zaloOa?: ZaloOaProvider & { oaId: string; accessToken: string }
  strategy: string
}

/**
 * Giải mã config từ DB và khởi tạo providers sẵn sàng dùng
 */
export function resolveProviders(config: OrgMessagingConfig): ResolvedProviderSet {
  const result: ResolvedProviderSet = { strategy: config.routingStrategy }

  if (config.telnyxEnabled && config.telnyxApiKeyEnc && config.telnyxPhoneNumber) {
    const apiKey = decryptField(config.telnyxApiKeyEnc)
    if (apiKey) {
      result.telnyx = new TelnyxSmsProvider(apiKey, config.telnyxPhoneNumber)
    }
  }

  if (
    config.twilioEnabled &&
    config.twilioAccountSid &&
    config.twilioAuthTokenEnc &&
    config.twilioPhoneNumber
  ) {
    const authToken = decryptField(config.twilioAuthTokenEnc)
    if (authToken) {
      result.twilio = new TwilioSmsProvider(
        config.twilioAccountSid,
        authToken,
        config.twilioPhoneNumber,
      )
    }
  }

  if (config.androidGwEnabled && config.androidGwUrl && config.androidGwApiKeyEnc) {
    const apiKey = decryptField(config.androidGwApiKeyEnc)
    if (apiKey) {
      result.androidGw = new AndroidGatewayProvider(config.androidGwUrl, apiKey)
    }
  }

  if (
    config.zaloEnabled &&
    config.zaloOaId &&
    config.zaloAccessTokenEnc
  ) {
    const accessToken = decryptField(config.zaloAccessTokenEnc)
    if (accessToken) {
      const provider = new ZaloOaProvider() as ZaloOaProvider & {
        oaId: string
        accessToken: string
      }
      provider.oaId = config.zaloOaId
      provider.accessToken = accessToken
      result.zaloOa = provider
    }
  }

  return result
}

// ─── Smart Routing Engine ────────────────────────────────────────────────────

export interface RouteSmsOptions {
  smsInput: SendSmsInput
  config: OrgMessagingConfig
  /** Override channel (dùng khi nhân viên chọn thủ công) */
  forceChannel?: 'ZALO' | 'ANDROID_GW' | 'SMS_TELNYX' | 'SMS_TWILIO' | undefined
}

/**
 * Route và gửi tin nhắn SMS/OTT theo chiến lược tối ưu
 * Tự động fallback sang provider tiếp theo nếu thất bại.
 */
export async function routeAndSendSms(options: RouteSmsOptions): Promise<InboxDeliveryResult> {
  const { smsInput, config, forceChannel } = options
  const providers = resolveProviders(config)
  const phone = normalizeToE164(smsInput.recipientPhone)
  const isVN = isVietnamesePhoneNumber(phone)

  // ── Force channel override ─────────────────────────────────────────────────
  if (forceChannel === 'ZALO' && providers.zaloOa) {
    return sendViaZalo(providers.zaloOa, { ...smsInput, recipientPhone: phone })
  }
  if (forceChannel === 'ANDROID_GW' && providers.androidGw) {
    return providers.androidGw.sendSms({ ...smsInput, recipientPhone: phone })
  }
  if (forceChannel === 'SMS_TELNYX' && providers.telnyx) {
    return providers.telnyx.sendSms({ ...smsInput, recipientPhone: phone })
  }
  if (forceChannel === 'SMS_TWILIO' && providers.twilio) {
    return providers.twilio.sendSms({ ...smsInput, recipientPhone: phone })
  }

  // ── Strategy-based routing ────────────────────────────────────────────────
  const strategy = config.routingStrategy

  if (strategy === 'TELNYX' && providers.telnyx) {
    return providers.telnyx.sendSms({ ...smsInput, recipientPhone: phone })
  }
  if (strategy === 'TWILIO' && providers.twilio) {
    return providers.twilio.sendSms({ ...smsInput, recipientPhone: phone })
  }
  if (strategy === 'ANDROID_GW' && providers.androidGw) {
    return providers.androidGw.sendSms({ ...smsInput, recipientPhone: phone })
  }

  // ── AUTO strategy — Priority Matrix ───────────────────────────────────────
  const attempts: string[] = []

  if (isVN) {
    // Ưu tiên 1: Zalo OA (0đ, tỷ lệ đọc >95%)
    if (providers.zaloOa) {
      const result = await sendViaZalo(providers.zaloOa, { ...smsInput, recipientPhone: phone })
      if (result.success) return result
      attempts.push(`zalo_oa:${result.errorCode}`)
      console.warn('[SmartRouter] Zalo OA failed, trying Android Gateway:', result.errorCode)
    }

    // Ưu tiên 2: Android Gateway (0đ, dùng SIM nội địa)
    if (providers.androidGw) {
      const result = await providers.androidGw.sendSms({ ...smsInput, recipientPhone: phone })
      if (result.success) return result
      attempts.push(`android_gw:${result.errorCode}`)
      console.warn('[SmartRouter] Android GW failed, trying Telnyx:', result.errorCode)
    }

    // Ưu tiên 3: Telnyx (~100đ, dự phòng cuối)
    if (providers.telnyx) {
      const result = await providers.telnyx.sendSms({ ...smsInput, recipientPhone: phone })
      if (result.success) return result
      attempts.push(`telnyx:${result.errorCode}`)
    }
  } else {
    // Số Quốc tế — Ưu tiên 1: Telnyx (~100đ)
    if (providers.telnyx) {
      const result = await providers.telnyx.sendSms({ ...smsInput, recipientPhone: phone })
      if (result.success) return result
      attempts.push(`telnyx:${result.errorCode}`)
      console.warn('[SmartRouter] Telnyx failed, trying Twilio:', result.errorCode)
    }

    // Ưu tiên 2: Twilio (~190đ, fallback)
    if (providers.twilio) {
      const result = await providers.twilio.sendSms({ ...smsInput, recipientPhone: phone })
      if (result.success) return result
      attempts.push(`twilio:${result.errorCode}`)
    }
  }

  // Tất cả provider đều thất bại
  console.error('[SmartRouter] All providers failed:', attempts)
  return {
    success: false,
    provider: 'smart_router',
    errorCode: `ALL_PROVIDERS_FAILED: ${attempts.join(' | ')}`,
    errorCategory: 'UNCERTAIN',
    deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
    metadata: { attempts, phone, isVN },
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function sendViaZalo(
  provider: ZaloOaProvider & { oaId: string; accessToken: string },
  input: SendSmsInput,
): Promise<InboxDeliveryResult> {
  const zaloInput: SendZaloMessageInput = {
    deliveryId: input.deliveryId,
    idempotencyKey: input.idempotencyKey,
    recipientId: input.recipientId,
    recipientPhone: input.recipientPhone,
    recipientName: input.recipientName,
    body: input.body,
    organizationId: input.organizationId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    oaId: provider.oaId,
    accessToken: provider.accessToken,
  }
  return provider.sendZaloMessage(zaloInput)
}
