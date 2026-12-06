import { withTenantContext, type CommunicationChannel, type PreferenceState } from '@stuvin/db'

export interface SetPreferenceInput {
  organizationId: string
  customerId: string
  channel: CommunicationChannel
  consentState: PreferenceState
  source: string
  actorUserId?: string
}

export class CustomerPreferenceService {
  /**
   * Set or update communication preference consent for a customer channel,
   * transactionally synchronizing marketing opt-outs to the marketing consent ledger.
   */
  static async setPreference(input: SetPreferenceInput) {
    const { organizationId, customerId, channel, consentState, source, actorUserId } = input

    return withTenantContext(organizationId, async (tx) => {
      // Verify tenant ownership of customer
      const customer = await tx.customerProfile.findFirst({
        where: { id: customerId, organizationId, deletedAt: null },
      })

      if (!customer) {
        throw new Error('CustomerProfile not found or access denied')
      }

      const isWithdrawn = consentState === 'REVOKED'
      const pref = await tx.customerCommunicationPreference.upsert({
        where: {
          organizationId_customerId_channel: {
            organizationId,
            customerId,
            channel,
          },
        },
        create: {
          organizationId,
          customerId,
          channel,
          consentState,
          source,
          capturedAt: new Date(),
          withdrawnAt: isWithdrawn ? new Date() : null,
          actorUserId: actorUserId || null,
        },
        update: {
          consentState,
          source,
          capturedAt: new Date(),
          withdrawnAt: isWithdrawn ? new Date() : null,
          actorUserId: actorUserId || null,
        },
      })

      // Synchronize to MarketingConsentRecord if channel is a marketing channel
      const validMarketingChannels: Record<string, 'EMAIL' | 'SMS' | 'PHONE' | 'ZALO'> = {
        EMAIL: 'EMAIL',
        SMS: 'SMS',
        PHONE: 'PHONE',
        ZALO: 'ZALO',
      }
      const marketingChannel = validMarketingChannels[channel]

      if (marketingChannel) {
        const marketingStatus =
          consentState === 'REVOKED'
            ? 'WITHDRAWN'
            : consentState === 'GRANTED'
            ? 'GRANTED'
            : null

        if (marketingStatus) {
          await tx.marketingConsentRecord.create({
            data: {
              organizationId,
              subjectType: 'CUSTOMER',
              subjectId: customerId,
              channel: marketingChannel,
              status: marketingStatus,
              source: `preference_sync:${source}`,
              policyVersion: '1.0',
              evidence: {
                syncedFrom: 'CustomerCommunicationPreference',
                consentState,
                actorUserId: actorUserId || null,
              },
            },
          })
        }
      }

      return pref
    })
  }

  /**
   * Get communication preferences for a customer.
   */
  static async getPreferences(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.customerCommunicationPreference.findMany({
        where: {
          organizationId,
          customerId,
        },
      })
    })
  }
}
