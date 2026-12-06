import type { ChannelAdapter, SendPayload, SendResult } from '../notification.types.ts'
import { ProductionProviderError, NotificationSendRejectedError } from '../notification.types.ts'
import { assertNoProhibitedKeysOrValues } from '../push-firewall.ts'

export interface PushTokenDeactivator {
  deactivatePushToken(organizationId: string, providerToken: string): Promise<void>
  deactivateDeviceToken?(providerToken: string): Promise<void>
}

export function assertSafePushPayload(payload: SendPayload): void {
  assertNoProhibitedKeysOrValues({
    subject: payload.subject,
    body: payload.body,
    data: payload.data,
  })
}

export interface ExpoTicketResult {
  id?: string
  status: 'ok' | 'error'
  message?: string
  details?: { error?: string }
}

export interface ExpoReceiptResult {
  status: 'ok' | 'error'
  message?: string
  details?: { error?: string }
}

export class FakeMobilePushProviderAdapter implements ChannelAdapter {
  readonly channel = 'PUSH' as const
  readonly providerName = 'FAKE_PUSH' as const
  public sentPushes: SendPayload[] = []

  constructor(isProduction = process.env.NODE_ENV === 'production') {
    if (isProduction) {
      throw new ProductionProviderError(
        'FakeMobilePushProviderAdapter is strictly prohibited in production environment',
      )
    }
  }

  async send(payload: SendPayload): Promise<SendResult> {
    assertSafePushPayload(payload)
    this.sentPushes.push(payload)
    const providerMessageId = `fake_push_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    return { providerMessageId }
  }

  clear(): void {
    this.sentPushes = []
  }
}

export class UncertainDeliveryError extends Error {
  readonly uncertain = true
  constructor(message: string) {
    super(message)
    this.name = 'UncertainDeliveryError'
  }
}

export class ExpoPushProviderAdapter implements ChannelAdapter {
  readonly channel = 'PUSH' as const
  readonly providerName = 'EXPO_PUSH' as const
  private readonly deactivator?: PushTokenDeactivator | undefined
  private readonly accessToken?: string | undefined
  private readonly timeoutMs: number

  constructor(
    deactivator?: PushTokenDeactivator,
    accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN,
    timeoutMs = 10000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.deactivator = deactivator
    this.accessToken = accessToken
    this.timeoutMs = timeoutMs
  }

  async send(payload: SendPayload): Promise<SendResult> {
    const destination = payload.destination
    if (!destination) {
      throw new Error('Push destination is required')
    }

    assertSafePushPayload(payload)

    const pushMessage: Record<string, unknown> = {
      to: destination,
      title: payload.subject,
      body: payload.body,
      data: payload.data,
      sound: 'default',
    }

    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    }

    if (this.accessToken) {
      headers['Authorization'] = `Bearer ${this.accessToken}`
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs)

    let res: Response
    try {
      res = await this.fetchImpl('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(pushMessage),
        signal: controller.signal,
      })
    } catch (err: unknown) {
      const isTimeout = (err as Error)?.name === 'AbortError'
      const msg = isTimeout
        ? 'Expo Push Request Timed Out (Uncertain Delivery Outcome)'
        : `Expo Push Network Error: ${(err as Error)?.message}`
      throw new UncertainDeliveryError(msg)
    } finally {
      clearTimeout(timeoutId)
    }

    if (!res.ok) {
      const errorText = await res.text()
      const msg = `Expo Push HTTP Error (${res.status}): ${errorText}`
      if (res.status >= 500) {
        throw new UncertainDeliveryError(msg)
      }
      throw new NotificationSendRejectedError(msg)
    }

    const json = (await res.json()) as {
      data?: ExpoTicketResult
    }

    const ticket = json.data
    if (ticket?.status === 'error') {
      const errorCode = ticket.details?.error ?? ticket.message ?? 'UnknownError'

      if (errorCode === 'DeviceNotRegistered') {
        if (this.deactivator?.deactivateDeviceToken) {
          await this.deactivator.deactivateDeviceToken(destination)
        } else {
          const organizationId = (payload.data as { organizationId?: string })?.organizationId
          if (organizationId && this.deactivator) {
            await this.deactivator.deactivatePushToken(organizationId, destination)
          }
        }
      } else if (errorCode === 'InvalidCredentials') {
        const organizationId = (payload.data as { organizationId?: string })?.organizationId
        if (organizationId && this.deactivator) {
          await this.deactivator.deactivatePushToken(organizationId, destination)
        }
      }

      throw new NotificationSendRejectedError(`Expo Push Delivery Error: ${errorCode}`)
    }

    if (ticket?.status !== 'ok' || typeof ticket.id !== 'string' || !ticket.id.trim()) {
      throw new UncertainDeliveryError('Expo acceptance response is missing a successful ticket ID')
    }
    return { providerMessageId: ticket.id }
  }

  async getReceipts(ticketIds: string[]): Promise<Record<string, ExpoReceiptResult>> {
    if (ticketIds.length === 0) return {}

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }

    if (this.accessToken) {
      headers['Authorization'] = `Bearer ${this.accessToken}`
    }

    const res = await this.fetchImpl('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: ticketIds }),
    })

    if (!res.ok) {
      throw new Error(`Expo Push Receipts HTTP Error (${res.status}): ${await res.text()}`)
    }

    const json = (await res.json()) as { data?: Record<string, ExpoReceiptResult> }
    return json.data ?? {}
  }
}

export function createPushAdapter(
  envProvider = process.env.PUSH_PROVIDER ?? (process.env.NODE_ENV === 'production' ? 'expo' : 'fake'),
  deactivator?: PushTokenDeactivator,
  accessToken = process.env.EXPO_PUSH_ACCESS_TOKEN,
  isProduction = process.env.NODE_ENV === 'production',
): ChannelAdapter {
  const provider = envProvider.toLowerCase()

  if (isProduction && provider === 'fake') {
    throw new ProductionProviderError('PUSH_PROVIDER=fake is not allowed in production')
  }

  if (provider === 'expo' || provider === 'expo_push') {
    return new ExpoPushProviderAdapter(deactivator, accessToken)
  }

  return new FakeMobilePushProviderAdapter(isProduction)
}

