import { createHash } from 'node:crypto'
import { z } from 'zod'
import { requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { NotificationAccessError } from './notification-inbox'

export const createNotificationSchema = z.object({
  organizationId: z.string().trim().min(1).max(200),
  recipientUserId: z.string().trim().min(1).max(200).optional(),
  recipientCustomerProfileId: z.string().trim().min(1).max(200).optional(),
  recipientStudentId: z.string().trim().min(1).max(200).optional(),
  type: z.string().trim().min(1).max(100).refine(value => !value.startsWith('WEBHOOK_'), 'Reserved notification type'),
  title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(2000),
}).strict().refine(value => {
  const profiles = [value.recipientCustomerProfileId, value.recipientStudentId].filter(Boolean)
  return new Set(profiles).size <= 1 && Boolean(value.recipientUserId) !== Boolean(profiles.length)
}, 'Exactly one notification recipient is required')

export async function createPersonalNotification(actorId: string, input: z.infer<typeof createNotificationSchema>, operationId: string) {
  const organizationId = input.organizationId
  await requirePermission(actorId, organizationId, 'notification.write')
  const profileId = input.recipientCustomerProfileId ?? input.recipientStudentId ?? null
  const request = { organizationId, recipientUserId: input.recipientUserId ?? null, recipientCustomerProfileId: profileId,
    type: input.type, title: input.title, body: input.body }
  const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex')
  const idempotencyKey = `manual:${createHash('sha256').update(`${organizationId}\0${actorId}\0${operationId}`).digest('hex')}`
  return withTenantContext(organizationId, async tx => {
    const membership = await tx.membership.findFirst({ where: { organizationId, userId: actorId, deletedAt: null }, select: { id: true } })
    const organization = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true } })
    if (!membership || !organization) throw new NotificationAccessError('Studio access denied', 403)
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))::text AS lock`
    const existing = await tx.notification.findFirst({ where: { organizationId, idempotencyKey } })
    if (existing) {
      const data = existing.data
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.requestHash !== requestHash) {
        throw new NotificationAccessError('Idempotency key already used for another notification', 409)
      }
      return { notification: existing, created: false }
    }
    const recipient = profileId
      ? await tx.customerProfile.findFirst({ where: { id: profileId, organizationId, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } })
      : await tx.membership.findFirst({ where: { organizationId, userId: input.recipientUserId!, deletedAt: null }, select: { id: true } })
        ?? await tx.customerProfile.findFirst({ where: { organizationId, userId: input.recipientUserId!, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } })
    if (!recipient) throw new NotificationAccessError('Notification recipient not found in this studio', 404)
    const notification = await tx.notification.create({ data: { ...request, idempotencyKey, data: { actorId, requestHash } } })
    const preferences = input.recipientUserId ? await tx.userNotificationPreference.findMany({
      where: { organizationId, userId: input.recipientUserId, channel: 'IN_APP', notificationType: { in: [input.type, '*'] } },
    }) : []
    const preference = preferences.find(pref => pref.notificationType === input.type) ?? preferences.find(pref => pref.notificationType === '*')
    await tx.notificationDelivery.create({ data: {
      organizationId, notificationId: notification.id, channel: 'IN_APP', provider: 'INTERNAL',
      destination: input.recipientUserId ?? profileId!, status: preference?.enabled === false ? 'SKIPPED' : 'PENDING',
      idempotencyKey: `${notification.id}:IN_APP`,
    } })
    await tx.auditLogBusiness.create({ data: {
      organizationId, actorId, entity: 'Notification', entityId: notification.id, action: 'NOTIFICATION_CREATED',
      metadata: { requestHash, recipientUserId: input.recipientUserId ?? null, recipientCustomerProfileId: profileId },
    } })
    return { notification, created: true }
  })
}
