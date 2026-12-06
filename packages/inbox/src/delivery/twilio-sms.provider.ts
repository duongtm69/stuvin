/**
 * packages/inbox/src/delivery/twilio-sms.provider.ts
 *
 * Twilio SMS Provider — Fallback cho SMS Quốc tế
 * Giá: ~$0.0079/SMS (~190đ) — chuẩn mực toàn cầu, độ phủ 180+ quốc gia
 *
 * Docs: https://www.twilio.com/docs/messaging/api
 */

import type { InboxDeliveryPort } from './inbox-delivery.port'
import type { SendSmsInput, InboxDeliveryResult } from '../types'
import type { InboxChannel } from '@stuvin/db'

// ─── Twilio REST API types ─────────────────────────────────────────────────────

interface TwilioSendResponse {
  sid?: string
  status?: string
  error_code?: number | null
  error_message?: string | null
  date_created?: string
}

// ─── Provider ────────────────────────────────────────────────────────────────

export class TwilioSmsProvider implements InboxDeliveryPort {
  readonly providerName = 'twilio'
  readonly isIdempotent = false
  readonly supportedChannels: InboxChannel[] = ['SMS']

  constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly fromPhoneNumber: string, // E.164: +12015550124
  ) {}

  async sendSms(input: SendSmsInput): Promise<InboxDeliveryResult> {
    // Twilio REST API endpoint
    const url = `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`

    // Basic Auth: accountSid:authToken
    const credentials = Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64')

    // Twilio dùng application/x-www-form-urlencoded
    const body = new URLSearchParams({
      From: this.fromPhoneNumber,
      To: input.recipientPhone,
      Body: input.body,
    })

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      })

      const responseData = (await response.json()) as TwilioSendResponse

      if (response.ok && responseData.sid && !responseData.error_code) {
        return {
          success: true,
          provider: 'twilio',
          providerMessageId: responseData.sid,
          deliveryState: 'SENT',
          metadata: {
            sentAt: new Date().toISOString(),
            provider: 'twilio',
            status: responseData.status,
          },
        }
      }

      // Twilio error codes: https://www.twilio.com/docs/api/errors
      const errorCode = String(responseData.error_code ?? `HTTP_${response.status}`)
      const errorMsg = responseData.error_message ?? `HTTP ${response.status}`

      // Permanent errors: 21211 (invalid To), 21408 (country permission), 21610 (unsubscribed)
      const permanentErrorCodes = [21211, 21408, 21610, 21614, 21612, 30003, 30006]
      const isPermanent =
        permanentErrorCodes.includes(responseData.error_code ?? 0) ||
        response.status === 400 ||
        response.status === 403

      console.error(`[TwilioSmsProvider] Send failed: ${errorCode} — ${errorMsg}`)
      return {
        success: false,
        provider: 'twilio',
        errorCode,
        errorCategory: isPermanent ? 'PERMANENT' : 'TRANSIENT',
        deliveryState: 'FAILED',
        metadata: { errorCode: responseData.error_code, errorMessage: errorMsg },
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      console.error('[TwilioSmsProvider] Network error:', errorMsg)
      return {
        success: false,
        provider: 'twilio',
        errorCode: errorMsg,
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
      }
    }
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export function createTwilioProviderFromEnv(): TwilioSmsProvider | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const phoneNumber = process.env.TWILIO_PHONE_NUMBER
  if (!accountSid || !authToken || !phoneNumber) return null
  return new TwilioSmsProvider(accountSid, authToken, phoneNumber)
}
