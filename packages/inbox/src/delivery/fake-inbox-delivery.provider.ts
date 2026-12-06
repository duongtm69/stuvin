import type { InboxDeliveryPort } from './inbox-delivery.port'
import { type SendInboxMessageInput, type SendSmsInput, type InboxDeliveryResult, ProductionProviderError } from '../types'
import type { InboxChannel } from '@stuvin/db'

export class FakeInboxDeliveryProvider implements InboxDeliveryPort {
  public deliveries: SendInboxMessageInput[] = []
  public smsDeliveries: SendSmsInput[] = []
  public seenDeliveryKeys = new Set<string>()
  public readonly providerName = 'fake-inbox-provider'
  public isIdempotent = true
  public readonly supportedChannels: InboxChannel[] = ['IN_APP', 'EMAIL', 'SMS', 'ZALO', 'ANDROID_GW']
  public simulateFailure = false
  public simulateUncertainOutcome = false

  constructor(isProduction = process.env.NODE_ENV === 'production') {
    if (isProduction) {
      throw new ProductionProviderError('FakeInboxDeliveryProvider is strictly prohibited in production environment')
    }
  }

  async sendEmail(input: SendInboxMessageInput): Promise<InboxDeliveryResult> {
    const dedupeKey = `${input.organizationId}:${input.deliveryId}`

    if (this.simulateFailure) {
      return {
        success: false,
        provider: 'fake-inbox-provider',
        errorCode: 'SIMULATED_PROVIDER_ERROR',
        errorCategory: 'PERMANENT',
        deliveryState: 'FAILED',
      }
    }

    if (this.simulateUncertainOutcome) {
      return {
        success: false,
        provider: 'fake-inbox-provider',
        errorCode: 'SIMULATED_UNCERTAIN_NETWORK_TIMEOUT',
        errorCategory: 'UNCERTAIN',
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED',
      }
    }

    // Deduplication check
    if (this.seenDeliveryKeys.has(dedupeKey)) {
      return {
        success: true,
        provider: 'fake-inbox-provider',
        providerMessageId: `fake_msg_${input.deliveryId}`,
        deliveryState: 'SENT',
        metadata: { deduplicated: true },
      }
    }

    this.seenDeliveryKeys.add(dedupeKey)
    this.deliveries.push(input)

    return {
      success: true,
      provider: 'fake-inbox-provider',
      providerMessageId: `fake_msg_${input.deliveryId}`,
      deliveryState: 'SENT',
      metadata: { sentAt: new Date().toISOString() },
    }
  }

  async sendSms(input: SendSmsInput): Promise<InboxDeliveryResult> {
    if (this.simulateFailure) {
      return {
        success: false,
        provider: 'fake-inbox-provider',
        errorCode: 'SIMULATED_SMS_ERROR',
        errorCategory: 'PERMANENT',
        deliveryState: 'FAILED',
      }
    }
    this.smsDeliveries.push(input)
    return {
      success: true,
      provider: 'fake-inbox-provider',
      providerMessageId: `fake_sms_${input.deliveryId}`,
      deliveryState: 'SENT',
      metadata: { sentAt: new Date().toISOString(), phone: input.recipientPhone },
    }
  }

  clear(): void {
    this.deliveries = []
    this.smsDeliveries = []
    this.seenDeliveryKeys.clear()
    this.simulateFailure = false
    this.simulateUncertainOutcome = false
  }
}

export const defaultFakeInboxDeliveryProvider: InboxDeliveryPort =
  process.env.NODE_ENV === 'production'
    ? (new Proxy({} as InboxDeliveryPort, {
        get(_target, _prop) {
          throw new ProductionProviderError(
            'FakeInboxDeliveryProvider is strictly prohibited in production environment',
          )
        },
      }))
    : new FakeInboxDeliveryProvider(false)
