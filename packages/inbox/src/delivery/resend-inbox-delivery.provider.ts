import type { InboxDeliveryPort } from './inbox-delivery.port'
import type { SendInboxMessageInput, InboxDeliveryResult } from '../types'
import type { InboxChannel } from '@stuvin/db'

export class ResendWithBrevoFallbackInboxDeliveryProvider implements InboxDeliveryPort {
  readonly providerName = 'resend_brevo'
  readonly isIdempotent = true
  readonly supportedChannels: InboxChannel[] = ['EMAIL']

  async sendEmail(input: SendInboxMessageInput): Promise<InboxDeliveryResult> {
    const resendApiKey = process.env.RESEND_API_KEY
    const fromEmail = process.env.EMAIL_FROM || 'STUVIN <noreply@stuvin.com>'
    let lastError = ''

    // 1. Primary: Resend API
    if (resendApiKey && !resendApiKey.includes('placeholder')) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': input.idempotencyKey,
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [input.recipientEmail],
            subject: input.subject,
            html: input.format === 'HTML' ? input.content : undefined,
            text: input.format === 'TEXT' ? input.content : undefined,
          }),
        })

        if (response.ok) {
          const resData = (await response.json()) as { id?: string }
          return {
            success: true,
            provider: 'resend',
            providerMessageId: resData.id,
            deliveryState: 'SENT',
            metadata: { sentAt: new Date().toISOString(), provider: 'resend' },
          }
        }

        const errText = await response.text()
        lastError = `Resend error (${response.status}): ${errText}`
        console.warn('[InboxDelivery] Resend failed, falling back to Brevo:', lastError)
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err)
        console.warn('[InboxDelivery] Resend exception, falling back to Brevo:', lastError)
      }
    }

    // 2. Fallback: Brevo REST API
    const brevoApiKey = process.env.BREVO_API_KEY
    if (brevoApiKey && !brevoApiKey.includes('placeholder')) {
      try {
        const fromBrevo = process.env.EMAIL_FROM_BREVO || process.env.EMAIL_FROM || 'STUVIN <noreply@stuvin.com>'
        const senderMatch = fromBrevo.match(/^(?:(.*)<)?([^<>]+)>?$/)
        const senderName = senderMatch?.[1]?.trim() || 'STUVIN'
        const senderEmail = senderMatch?.[2]?.trim() || 'noreply@stuvin.com'

        const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: {
            'api-key': brevoApiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [{ email: input.recipientEmail, name: input.recipientName }],
            subject: input.subject,
            htmlContent: input.format === 'HTML' ? input.content : `<p>${input.content}</p>`,
            textContent: input.format === 'TEXT' ? input.content : undefined,
          }),
        })

        if (brevoRes.ok) {
          const brevoData = (await brevoRes.json()) as { messageId?: string }
          return {
            success: true,
            provider: 'brevo_fallback',
            providerMessageId: brevoData.messageId,
            deliveryState: 'SENT',
            metadata: { sentAt: new Date().toISOString(), provider: 'brevo_fallback' },
          }
        }

        const brevoErrText = await brevoRes.text()
        lastError = `Brevo error (${brevoRes.status}): ${brevoErrText}`
        console.error('[InboxDelivery] Brevo fallback also failed:', lastError)
      } catch (brevoErr: unknown) {
        lastError = brevoErr instanceof Error ? brevoErr.message : String(brevoErr)
        console.error('[InboxDelivery] Brevo fallback exception:', lastError)
      }
    }

    // 3. Fallback: Simulated success if in dev and no keys available
    if (!resendApiKey && !brevoApiKey) {
      if (process.env.NODE_ENV === 'production') {
        return {
          success: false,
          provider: 'resend_brevo',
          errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          errorCategory: 'PERMANENT',
          deliveryState: 'FAILED',
          metadata: { reason: 'No production email provider API key configured' },
        }
      }
      return {
        success: true,
        provider: 'mock-provider',
        providerMessageId: `mock_msg_${input.deliveryId}`,
        deliveryState: 'SENT',
        metadata: { sentAt: new Date().toISOString(), mock: true },
      }
    }

    return {
      success: false,
      provider: 'inbox-provider',
      errorCode: lastError || 'ALL_PROVIDERS_FAILED',
      errorCategory: 'PERMANENT',
      deliveryState: 'FAILED',
    }
  }
}

export const defaultProductionInboxDeliveryProvider = new ResendWithBrevoFallbackInboxDeliveryProvider()
