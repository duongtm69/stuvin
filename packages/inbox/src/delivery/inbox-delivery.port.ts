import type { SendInboxMessageInput, InboxDeliveryResult, SendSmsInput, SendZaloMessageInput } from '../types'
import type { InboxChannel } from '@stuvin/db'

export interface InboxDeliveryPort {
  readonly providerName: string
  readonly isIdempotent: boolean
  readonly supportedChannels: InboxChannel[]

  /** Gửi email (kênh EMAIL) */
  sendEmail?(input: SendInboxMessageInput): Promise<InboxDeliveryResult>

  /** Gửi SMS qua nhà mạng (kênh SMS hoặc ANDROID_GW) */
  sendSms?(input: SendSmsInput): Promise<InboxDeliveryResult>

  /** Gửi tin nhắn Zalo OA (kênh ZALO) */
  sendZaloMessage?(input: SendZaloMessageInput): Promise<InboxDeliveryResult>
}
