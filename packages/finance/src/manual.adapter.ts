/**
 * manual.adapter.ts — Manual payment confirmation adapter
 *
 * Used when admin manually confirms a bank transfer.
 * No webhook verification needed — admin action is already authenticated.
 * Implements PaymentProviderAdapter interface for consistency.
 */

import type { PaymentProviderAdapter, VerifiedPayment } from './finance.types.ts'

export class ManualAdapter implements PaymentProviderAdapter {
  readonly providerName = 'MANUAL' as const

  /**
   * verifyAndParse is not used for manual payments.
   * Manual payments are triggered via admin API, not webhooks.
   * This implementation is a no-op stub to satisfy the interface.
   */
  verifyAndParse(
    rawBody: Buffer,
    headers: Record<string, string>,
    encryptedSecret: string,
    encryptionKey: Buffer,
    accountId: string,
    organizationId: string,
  ): VerifiedPayment {
    void rawBody
    void headers
    void encryptedSecret
    void encryptionKey
    void accountId
    void organizationId
    throw new Error('ManualAdapter does not process webhooks')
  }
}
