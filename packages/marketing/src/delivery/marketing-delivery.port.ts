import type { SendMarketingEmailInput, DeliveryResult } from '../types.ts'

export interface MarketingDeliveryProviderPort {
  readonly providerName: string
  assertConfigured?(): void
  sendEmail(input: SendMarketingEmailInput): Promise<DeliveryResult>
  verifyWebhookSignature(payload: string, signature: string, timestamp: string, eventId?: string): boolean
}
