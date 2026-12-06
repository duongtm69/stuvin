/**
 * in-app.adapter.ts — Internal In-App Channel Adapter
 */

import type { ChannelAdapter, SendPayload, SendResult } from '../notification.types.ts'

export class InAppAdapter implements ChannelAdapter {
  readonly channel = 'IN_APP' as const
  readonly providerName = 'INTERNAL' as const

  async send(payload: SendPayload): Promise<SendResult> {
    // In-App notification delivery is completed when stored in the notifications DB table.
    return { providerMessageId: `in_app_${payload.destination}_${Date.now()}` }
  }
}
