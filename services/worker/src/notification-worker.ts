/** Notification delivery with tenant RLS, leased claims and provider uncertainty handling. */
import { randomUUID, createHash } from 'node:crypto'
import { Worker, type Job, type ConnectionOptions } from 'bullmq'
import { withTenantContext } from '@stuvin/db'
import {
  NotificationRepository, NotificationSendRejectedError,
  createEmailAdapter, InAppAdapter, ZaloAdapter, ExpoPushProviderAdapter,
} from '@stuvin/notification'
import type { ChannelAdapter, TenantContext } from '@stuvin/notification'
import { QUEUE_NAMES, QUEUE_SPECIFICATIONS } from './queue-registry'

export const NOTIFICATION_DELIVERY_QUEUE_NAME = QUEUE_NAMES.NOTIFICATION_DELIVERY
export interface NotificationDeliveryJobPayload {
  organizationId: string
  deliveryId: string
  expectedUpdatedAt?: string
}
export type NotificationDeliveryOutcome = {
  outcome: 'sent' | 'accepted' | 'already_processed' | 'skipped' | 'uncertain' | 'deferred'
}

export async function processNotificationDeliveryJob(
  job: Job<NotificationDeliveryJobPayload>,
  customAdapters?: Record<string, ChannelAdapter>,
  customRepo?: NotificationRepository,
): Promise<NotificationDeliveryOutcome> {
  const { organizationId, deliveryId, expectedUpdatedAt } = job.data
  if (!organizationId?.trim() || !deliveryId?.trim()) throw new Error('Notification job requires organizationId and deliveryId')
  const expectedDate = expectedUpdatedAt ? new Date(expectedUpdatedAt) : undefined
  if (expectedDate && !Number.isFinite(expectedDate.getTime())) throw new Error('Invalid notification dispatch version')
  const useRepo = <T>(fn: (repo: NotificationRepository) => Promise<T>): Promise<T> => customRepo
    ? fn(customRepo)
    : withTenantContext(organizationId, tx => fn(new NotificationRepository(tx)))
  const ctx: TenantContext = { organizationId, userId: 'system_worker', role: 'SYSTEM', permissions: [] }
  const delivery = await useRepo(repo => repo.findDeliveryById(ctx, deliveryId))
  if (!delivery) throw new Error('NotificationDelivery not found in the requested tenant')
  if (delivery.status === 'UNKNOWN_RECONCILIATION_REQUIRED') return { outcome: 'uncertain' }
  if (delivery.status === 'SKIPPED') return { outcome: 'skipped' }
  if (['SENT', 'DELIVERED', 'RECEIPT_CONFIRMED'].includes(delivery.status)) return { outcome: 'already_processed' }
  if (delivery.status === 'TICKET_ACCEPTED') return { outcome: 'accepted' }
  if (await useRepo(repo => repo.quarantineExpiredDelivery(ctx, deliveryId))) return { outcome: 'uncertain' }
  if (delivery.scheduledAt.getTime() > Date.now()) return { outcome: 'deferred' }
  const workerId = randomUUID()
  const claimed = await useRepo(repo => repo.atomicClaimDeliveryForProcessing(ctx, deliveryId, workerId, 30_000, expectedDate))
  if (!claimed) return { outcome: 'already_processed' }

  const settle = async (result: Parameters<NotificationRepository['settleDeliveryClaim']>[3]) => {
    const saved = await useRepo(repo => repo.settleDeliveryClaim(ctx, deliveryId, workerId, result))
    if (!saved) throw new Error('Notification lease ownership changed before recording the delivery result')
  }
  let adapter: ChannelAdapter
  let notification: Awaited<ReturnType<NotificationRepository['findNotificationById']>>
  try {
    notification = await useRepo(repo => repo.findNotificationById(ctx, delivery.notificationId))
    if (!notification || notification.deletedAt) throw new Error('Parent Notification is missing or deleted')
    const recipientUserId = notification.recipientUserId ?? (notification.recipientCustomerProfileId ? await withTenantContext(organizationId, async tx => {
      return (await tx.customerProfile.findFirst({
        where: { id: notification!.recipientCustomerProfileId!, organizationId, deletedAt: null }, select: { userId: true },
      }))?.userId ?? null
    }) : null)
    if (recipientUserId && !await useRepo(repo => repo.isChannelEnabledForUser(organizationId, recipientUserId, notification!.type, delivery.channel))) {
      await settle({ status: 'SKIPPED', error: 'RECIPIENT_PREFERENCE_DISABLED' })
      return { outcome: 'skipped' }
    }
    if (notification.type.startsWith('WEBHOOK_') || delivery.channel === 'WEBHOOK') {
      throw new Error('Developer webhooks require the dedicated webhook dispatcher')
    }
    const supplied = customAdapters?.[delivery.channel]
    if (supplied) adapter = supplied
    else if (delivery.channel === 'IN_APP') adapter = new InAppAdapter()
    else if (delivery.channel === 'EMAIL') adapter = createEmailAdapter()
    else if (delivery.channel === 'ZALO') adapter = new ZaloAdapter()
    else if (delivery.channel === 'PUSH') adapter = new ExpoPushProviderAdapter()
    else throw new Error(`Unsupported notification channel: ${delivery.channel}`)
    if (adapter.channel !== delivery.channel || ['CONSOLE', 'FAKE_PUSH'].includes(adapter.providerName)) {
      throw new Error('Notification Worker requires a real provider for the requested channel')
    }
  } catch (error) {
    await settle({ status: 'FAILED', error: error instanceof Error ? error.message : 'Notification configuration error' })
    throw error
  }

  // This key remains stable across operator retries and contains no destination or secret.
  const idempotencyKey = createHash('sha256').update(`${organizationId}\0${deliveryId}\0${delivery.idempotencyKey}`).digest('hex')
  let providerMessageId: string | undefined
  try {
    const result = await adapter.send({
      destination: delivery.destination, subject: notification.title, body: notification.body,
      data: notification.data, idempotencyKey,
    })
    providerMessageId = result.providerMessageId
    if (delivery.channel !== 'IN_APP' && !providerMessageId) throw new Error('Provider acceptance is missing a message ID')
  } catch (error) {
    const rejected = error instanceof NotificationSendRejectedError
    await settle({
      status: rejected ? 'FAILED' : 'UNKNOWN_RECONCILIATION_REQUIRED', provider: adapter.providerName,
      error: rejected ? error.message : 'PROVIDER_RESULT_UNCERTAIN: Reconcile provider acceptance before retry',
    })
    if (rejected) throw error
    return { outcome: 'uncertain' }
  }

  // Persist separately: a DB failure after provider acceptance must never be recorded as a rejected send.
  await settle({
    status: delivery.channel === 'PUSH' ? 'TICKET_ACCEPTED' : 'SENT', provider: adapter.providerName,
    ...(providerMessageId ? { providerMessageId } : {}),
  })
  return { outcome: delivery.channel === 'PUSH' ? 'accepted' : 'sent' }
}

export function createNotificationDeliveryWorker(
  connection: ConnectionOptions,
  options: { prefix?: string; adapters?: Record<string, ChannelAdapter> } = {},
) {
  const spec = QUEUE_SPECIFICATIONS[NOTIFICATION_DELIVERY_QUEUE_NAME]
  return new Worker<NotificationDeliveryJobPayload, NotificationDeliveryOutcome>(
    NOTIFICATION_DELIVERY_QUEUE_NAME,
    job => processNotificationDeliveryJob(job, options.adapters),
    { connection, concurrency: spec.concurrency, lockDuration: spec.lockDurationMs, ...(options.prefix ? { prefix: options.prefix } : {}) },
  )
}
