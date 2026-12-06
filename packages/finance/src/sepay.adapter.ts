/**
 * sepay.adapter.ts — Sepay webhook verification and parsing
 *
 * Security:
 * 1. Timestamp replay protection: reject if |now - timestamp| > 300s
 * 2. HMAC-SHA256 signature verification using constant-time comparison
 * 3. Secret decrypted from PaymentProviderAccount.encryptedSecret (AES-256-GCM)
 * 4. Never logs plaintext secret or key material
 */

import { decrypt, verifySepayWebhookSignature } from '@stuvin/crypto'
import type { PaymentProviderAdapter, VerifiedPayment } from './finance.types.ts'
import { WebhookSecurityError } from './finance.types.ts'
import { SepayWebhookPayloadSchema } from './finance.validator.ts'

const PAYMENT_CODE_PREFIX = 'STV'
const PAYMENT_CODE_TOTAL_LENGTH = 13 // 'STV' + 10 chars

/**
 * extractPaymentCode — find 'STV...' code in transfer content.
 * Content may contain other text (spaces, bank descriptions).
 */
export function extractPaymentCode(content: string): string | null {
  const tokens = content.toUpperCase().split(/\s+/)
  for (const token of tokens) {
    if (
      token.startsWith(PAYMENT_CODE_PREFIX) &&
      token.length === PAYMENT_CODE_TOTAL_LENGTH &&
      /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/.test(token.slice(3))
    ) {
      return token
    }
  }
  return null
}

export class SepayAdapter implements PaymentProviderAdapter {
  readonly providerName = 'SEPAY' as const

  verifyAndParse(
    rawBody: Buffer,
    headers: Record<string, string>,
    encryptedSecret: string,
    encryptionKey: Buffer,
    accountId: string,
    organizationId: string,
  ): VerifiedPayment {
    const secret = decrypt(encryptedSecret, encryptionKey, {
      organizationId,
      providerAccountId: accountId,
      provider: 'SEPAY',
    })
    const verified = verifySepayWebhookSignature({
      rawBody,
      timestamp: headers['x-sepay-timestamp'] ?? headers['X-Sepay-Timestamp'],
      signature: headers['x-sepay-signature'] ?? headers['X-Sepay-Signature'],
      secret,
    })
    if (!verified.ok) {
      throw new WebhookSecurityError('SePay webhook authentication failed',
        verified.reason === 'MISSING_SECRET' ? 'INVALID_SIGNATURE' : verified.reason)
    }

    // 4. Parse payload
    const body: unknown = JSON.parse(rawBody.toString('utf8'))
    const payload = SepayWebhookPayloadSchema.parse(body)

    const paymentCode = extractPaymentCode(payload.content)

    return {
      externalTransactionId: String(payload.id),
      amount: payload.transferAmount,
      direction: payload.transferType,
      currency: 'VND',
      paymentCode,
      providerReferenceCode: payload.content,
      receivedAt: payload.transactionDate ? new Date(payload.transactionDate) : new Date(),
      rawPayload: payload,
    }
  }
}
