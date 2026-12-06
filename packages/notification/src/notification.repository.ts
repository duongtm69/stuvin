/**
 * notification.repository.ts — Tenant-isolated data access layer for Notification domain
 *
 * Rules:
 * Every database query MUST filter by organizationId.
 * Never use raw PrismaClient directly for tenant queries.
 */

import type { Prisma } from '@stuvin/db'
import { withUserContext } from '@stuvin/db'
import { notificationPreferenceCategory } from './notification-preference-policy.ts'
import type {
  TenantContext,
  Notification,
  NotificationDelivery,
  NotificationTemplate,
  UserNotificationPreference,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationProvider,
} from './notification.types.ts'

export class NotificationRepository {
  constructor(private readonly db: Pick<Prisma.TransactionClient,
    'notification' | 'notificationDelivery' | 'notificationTemplate' | 'userNotificationPreference'>) {}

  // ----------------------------------------------------------------
  // Notification CRUD
  // ----------------------------------------------------------------

  async findNotificationById(ctx: TenantContext, id: string): Promise<Notification | null> {
    return this.db.notification.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findUserNotifications(
    ctx: TenantContext,
    recipientUserId: string,
    options?: { unreadOnly?: boolean; limit?: number },
  ): Promise<Notification[]> {
    return this.db.notification.findMany({
      where: {
        organizationId: ctx.organizationId,
        recipientUserId,
        ...(options?.unreadOnly && { readAt: null }),
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      take: options?.limit ?? 50,
    })
  }

  async findNotificationByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<Notification | null> {
    return this.db.notification.findFirst({
      where: { organizationId, idempotencyKey },
    })
  }

  async createNotification(data: {
    organizationId: string
    recipientUserId?: string
    recipientStudentId?: string
    recipientCustomerProfileId?: string
    type: string
    title: string
    body: string
    data?: unknown
    sourceEventId?: string
    sourceEventType?: string
    idempotencyKey?: string
  }): Promise<Notification> {
    const resolvedProfileId = data.recipientCustomerProfileId ?? data.recipientStudentId ?? null

    return this.db.notification.create({
      data: {
        organizationId: data.organizationId,
        recipientUserId: data.recipientUserId ?? null,
        recipientCustomerProfileId: resolvedProfileId,
        type: data.type,
        title: data.title,
        body: data.body,
        data: data.data as never,
        sourceEventId: data.sourceEventId ?? null,
        sourceEventType: data.sourceEventType ?? null,
        idempotencyKey: data.idempotencyKey ?? null,
      },
    })
  }

  async markNotificationAsRead(ctx: TenantContext, id: string): Promise<Notification> {
    if (!ctx.userId) throw new Error('An authenticated notification recipient is required')
    const where = { id, organizationId: ctx.organizationId, recipientUserId: ctx.userId, deletedAt: null }
    await this.db.notification.updateMany({
      where: { ...where, readAt: null },
      data: { readAt: new Date() },
    })
    const notif = await this.db.notification.findFirst({
      where,
    })
    if (!notif) {
      throw new Error(`Notification not found or not owned by user (id=${id})`)
    }
    return notif
  }

  // ----------------------------------------------------------------
  // NotificationDelivery CRUD
  // ----------------------------------------------------------------

  async findDeliveryById(ctx: TenantContext, id: string): Promise<NotificationDelivery | null> {
    return this.db.notificationDelivery.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findDeliveryByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<NotificationDelivery | null> {
    return this.db.notificationDelivery.findFirst({
      where: { organizationId, idempotencyKey },
    })
  }

  async createDelivery(data: {
    organizationId: string
    notificationId: string
    channel: NotificationChannel
    destination: string
    provider?: NotificationProvider
    status?: NotificationDeliveryStatus
    idempotencyKey: string
    lastError?: string
  }): Promise<NotificationDelivery> {
    return this.db.notificationDelivery.create({
      data: {
        organizationId: data.organizationId,
        notificationId: data.notificationId,
        channel: data.channel,
        destination: data.destination,
        provider: data.provider ?? 'INTERNAL',
        status: data.status ?? 'PENDING',
        idempotencyKey: data.idempotencyKey,
        ...(data.lastError ? { lastError: data.lastError } : {}),
      },
    })
  }

  /**
   * atomicClaimDeliveryForProcessing — atomic state transition with worker lease.
   * External deliveries with expired leases require reconciliation before another send.
   * Prevents 2 concurrent workers from executing the same delivery twice.
   */
  async atomicClaimDeliveryForProcessing(
    ctx: TenantContext,
    id: string,
    workerId = `worker_${Date.now()}`,
    leaseDurationMs = 30000,
    expectedUpdatedAt?: Date,
  ): Promise<boolean> {
    const now = new Date()
    const updated = await this.db.notificationDelivery.updateMany({
      where: {
        id,
        organizationId: ctx.organizationId,
        scheduledAt: { lte: now },
        OR: [
          { status: 'PENDING', ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}) },
          { status: 'FAILED' },
          { status: 'PROCESSING', channel: 'IN_APP', leaseExpiresAt: { lt: now } },
          { status: 'PROCESSING', channel: 'IN_APP', leaseExpiresAt: null, updatedAt: { lte: new Date(now.getTime() - leaseDurationMs) } },
        ],
      },
      data: {
        status: 'PROCESSING',
        leaseExpiresAt: new Date(Date.now() + leaseDurationMs),
        leaseWorkerId: workerId,
        attemptCount: { increment: 1 },
        updatedAt: now,
      },
    })
    return updated.count > 0
  }

  async quarantineExpiredDelivery(ctx: TenantContext, id: string): Promise<boolean> {
    const now = new Date()
    const result = await this.db.notificationDelivery.updateMany({
      where: {
        id, organizationId: ctx.organizationId, status: 'PROCESSING', channel: { not: 'IN_APP' },
        OR: [
          { leaseExpiresAt: { lt: now } },
          { leaseExpiresAt: null, updatedAt: { lte: new Date(now.getTime() - 30_000) } },
        ],
      },
      data: {
        status: 'UNKNOWN_RECONCILIATION_REQUIRED', leaseWorkerId: null, leaseExpiresAt: null,
        lastError: 'WORKER_LEASE_EXPIRED: Provider acceptance must be reconciled before retry',
      },
    })
    return result.count === 1
  }

  /** A stale worker must never overwrite a newer claim or terminal result. */
  async settleDeliveryClaim(ctx: TenantContext, id: string, workerId: string, result: {
    status: 'SENT' | 'TICKET_ACCEPTED' | 'FAILED' | 'UNKNOWN_RECONCILIATION_REQUIRED' | 'SKIPPED'
    provider?: NotificationProvider
    providerMessageId?: string
    error?: string
  }): Promise<boolean> {
    const changed = await this.db.notificationDelivery.updateMany({
      where: { id, organizationId: ctx.organizationId, status: 'PROCESSING', leaseWorkerId: workerId },
      data: {
        status: result.status, leaseExpiresAt: null, leaseWorkerId: null,
        lastError: result.error?.slice(0, 2000) ?? null,
        ...(result.status === 'SENT' ? { sentAt: new Date() } : {}),
        ...(result.provider ? { provider: result.provider } : {}),
        ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}),
      },
    })
    return changed.count === 1
  }

  async updateDeliveryTicketAccepted(
    ctx: TenantContext,
    id: string,
    providerMessageId: string,
  ): Promise<NotificationDelivery> {
    return this.db.notificationDelivery.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        status: 'TICKET_ACCEPTED',
        providerMessageId,
        leaseExpiresAt: null,
        leaseWorkerId: null,
      },
    })
  }

  async updateDeliveryReceiptConfirmed(
    ctx: TenantContext,
    id: string,
  ): Promise<NotificationDelivery> {
    return this.db.notificationDelivery.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        status: 'DELIVERED',
        sentAt: new Date(),
        leaseExpiresAt: null,
        leaseWorkerId: null,
      },
    })
  }

  async updateDeliveryUncertain(
    ctx: TenantContext,
    id: string,
    errorMessage: string,
  ): Promise<NotificationDelivery> {
    const delivery = await this.findDeliveryById(ctx, id)
    const newAttemptCount = (delivery?.attemptCount ?? 0) + 1

    return this.db.notificationDelivery.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        status: 'UNKNOWN_RECONCILIATION_REQUIRED',
        attemptCount: newAttemptCount,
        lastError: errorMessage.slice(0, 2000),
        leaseExpiresAt: null,
        leaseWorkerId: null,
      },
    })
  }

  async updateDeliverySuccess(
    ctx: TenantContext,
    id: string,
    providerMessageId?: string,
  ): Promise<NotificationDelivery> {
    return this.db.notificationDelivery.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        leaseExpiresAt: null,
        leaseWorkerId: null,
        ...(providerMessageId && { providerMessageId }),
      },
    })
  }

  async updateDeliveryFailure(
    ctx: TenantContext,
    id: string,
    errorMessage: string,
  ): Promise<NotificationDelivery> {
    const delivery = await this.findDeliveryById(ctx, id)
    const newAttemptCount = (delivery?.attemptCount ?? 0) + 1

    return this.db.notificationDelivery.update({
      where: { id, organizationId: ctx.organizationId },
      data: {
        status: 'FAILED',
        attemptCount: newAttemptCount,
        lastError: errorMessage.slice(0, 2000),
        leaseExpiresAt: null,
        leaseWorkerId: null,
      },
    })
  }

  // ----------------------------------------------------------------
  // NotificationTemplate DB Overrides
  // ----------------------------------------------------------------

  async findTenantTemplate(
    organizationId: string,
    key: string,
    channel: NotificationChannel,
    locale = 'vi',
  ): Promise<NotificationTemplate | null> {
    return this.db.notificationTemplate.findFirst({
      where: { organizationId, key, channel, locale, enabled: true },
    })
  }

  async upsertTenantTemplate(
    ctx: TenantContext,
    data: {
      key: string
      channel: NotificationChannel
      locale?: string
      subject?: string
      templateBody: string
    },
  ): Promise<NotificationTemplate> {
    const locale = data.locale ?? 'vi'
    return this.db.notificationTemplate.upsert({
      where: {
        organizationId_key_channel_locale: {
          organizationId: ctx.organizationId,
          key: data.key,
          channel: data.channel,
          locale,
        },
      },
      create: {
        organizationId: ctx.organizationId,
        key: data.key,
        channel: data.channel,
        locale,
        subject: data.subject ?? null,
        templateBody: data.templateBody,
      },
      update: {
        subject: data.subject ?? null,
        templateBody: data.templateBody,
        version: { increment: 1 },
      },
    })
  }

  // ----------------------------------------------------------------
  // UserNotificationPreference
  // ----------------------------------------------------------------

  async findUserPreferences(
    organizationId: string,
    userId: string,
  ): Promise<UserNotificationPreference[]> {
    return this.db.userNotificationPreference.findMany({
      where: { organizationId, userId },
    })
  }

  async isChannelEnabledForUser(
    organizationId: string,
    userId: string,
    notificationType: string,
    channel: NotificationChannel,
  ): Promise<boolean> {
    const category = notificationPreferenceCategory(notificationType)
    const keys = [...new Set([notificationType, '*', ...(channel === 'EMAIL' ? [category] : [])])]
    const prefs = await Promise.all(keys.map(key => this.db.userNotificationPreference.findFirst({
      where: { organizationId, userId, channel, notificationType: key },
    })))
    if (prefs.some(pref => pref?.enabled === false)) return false
    if (channel === 'EMAIL' && category === 'FEED_NEW_POST') {
      return withUserContext(userId, async tx => (await tx.accountNotificationSettings.findUnique({ where: { userId } }))?.feedEmailEnabled ?? true)
    }
    return true
  }

  async setUserPreference(
    organizationId: string,
    userId: string,
    notificationType: string,
    channel: NotificationChannel,
    enabled: boolean,
  ): Promise<UserNotificationPreference> {
    return this.db.userNotificationPreference.upsert({
      where: {
        organizationId_userId_notificationType_channel: {
          organizationId,
          userId,
          notificationType,
          channel,
        },
      },
      create: {
        organizationId,
        userId,
        notificationType,
        channel,
        enabled,
      },
      update: {
        enabled,
      },
    })
  }
}
