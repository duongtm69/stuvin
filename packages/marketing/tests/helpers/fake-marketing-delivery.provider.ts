import type { MarketingDeliveryProviderPort } from '../../src/delivery/marketing-delivery.port.ts'
import { type SendMarketingEmailInput, type DeliveryResult, ProductionProviderError } from '../../src/types.ts'

export class FakeMarketingDeliveryProvider implements MarketingDeliveryProviderPort {
  readonly providerName = 'fake'
  public isIdempotent: boolean = true
  public simulateUncertainOutcome: boolean = false

  constructor(isProduction = process.env.NODE_ENV === 'production') {
    if (isProduction || process.env.NODE_ENV !== 'test') {
      throw new ProductionProviderError(
        'FakeMarketingDeliveryProvider is strictly prohibited in production environment',
      )
    }
  }

  // In-memory inspection for unit / E2E assertions
  public sentMessages: Array<SendMarketingEmailInput & { providerMessageId: string; sentAt: Date }> = []
  public seenDeliveryKeys: Map<string, { providerMessageId: string; sentAt: Date }> = new Map()
  public shouldFailNext: boolean = false
  public failureReason: string = 'Provider simulated error'


  async sendEmail(input: SendMarketingEmailInput): Promise<DeliveryResult> {
    if (this.simulateUncertainOutcome) {
      this.simulateUncertainOutcome = false
      return {
        success: false,
        provider: this.providerName,
        errorCode: 'PROVIDER_UNCERTAIN_OUTCOME',
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
        metadata: { uncertain: true, reason: 'Network disconnected after provider accepted request' },
      }
    }

    if (this.shouldFailNext) {
      this.shouldFailNext = false
      return {
        success: false,
        provider: this.providerName,
        errorCode: 'SIMULATED_PROVIDER_FAILURE',
        errorCategory: 'TRANSIENT',
        metadata: { reason: this.failureReason },
      }
    }

    const stableKey = input.deliveryId ?? input.idempotencyKey

    if (this.isIdempotent && stableKey && this.seenDeliveryKeys.has(stableKey)) {
      const existing = this.seenDeliveryKeys.get(stableKey)!
      return {
        success: true,
        provider: this.providerName,
        providerMessageId: existing.providerMessageId,
        deliveryState: 'SENT',
        metadata: { deduplicated: true, timestamp: existing.sentAt.toISOString() },
      }
    }

    const providerMessageId = `fake_msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
    const sentRecord = {
      ...input,
      providerMessageId,
      sentAt: new Date(),
    }
    this.sentMessages.push(sentRecord)
    if (stableKey) {
      this.seenDeliveryKeys.set(stableKey, { providerMessageId, sentAt: sentRecord.sentAt })
    }

    return {
      success: true,
      provider: this.providerName,
      providerMessageId,
      deliveryState: 'SENT',
      metadata: { timestamp: new Date().toISOString() },
    }
  }

  verifyWebhookSignature(_payload: string, signature: string, timestamp: string): boolean {
    if (!signature || signature === 'invalid_signature') return false
    // Reject timestamps older than 5 minutes
    const reqTime = parseInt(timestamp, 10)
    if (isNaN(reqTime)) return false
    const now = Date.now()
    if (Math.abs(now - reqTime) > 5 * 60 * 1000) {
      return false
    }
    return signature.startsWith('sig_fake_') || signature.length > 5
  }

  reset(): void {
    this.sentMessages = []
    this.seenDeliveryKeys.clear()
    this.shouldFailNext = false
    this.simulateUncertainOutcome = false
    this.isIdempotent = true
  }
}
