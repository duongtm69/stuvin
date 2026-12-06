import { platformPrisma, withTenantContext, withUserContext, type Prisma } from '@stuvin/db'
import { NotificationAccessError } from './notification-inbox'

export async function findAccountStudioIds(userId: string): Promise<string[]> {
  const [profiles, memberships] = await Promise.all([
    platformPrisma.customerProfile.findMany({ where: { userId, deletedAt: null, status: { not: 'ARCHIVED' }, organization: { deletedAt: null } }, select: { organizationId: true } }),
    platformPrisma.membership.findMany({ where: { userId, deletedAt: null, organization: { deletedAt: null } }, select: { organizationId: true } }),
  ])
  return [...new Set([...profiles, ...memberships].map(row => row.organizationId))].sort()
}

export async function requireAccountStudio(tx: Prisma.TransactionClient, userId: string, organizationId: string) {
  const [profile, membership, organization] = await Promise.all([
    tx.customerProfile.findFirst({ where: { organizationId, userId, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } }),
    tx.membership.findFirst({ where: { organizationId, userId, deletedAt: null }, select: { id: true } }),
    tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true } }),
  ])
  if (!organization || (!profile && !membership)) throw new NotificationAccessError('Studio access denied', 403)
}

export async function getAccountFeedEmailEnabled(userId: string): Promise<boolean> {
  return withUserContext(userId, async tx => (await tx.accountNotificationSettings.findUnique({ where: { userId } }))?.feedEmailEnabled ?? true)
}

export async function setAccountFeedEmailEnabled(userId: string, enabled: boolean): Promise<void> {
  await withUserContext(userId, tx => tx.accountNotificationSettings.upsert({
    where: { userId }, update: { feedEmailEnabled: enabled }, create: { userId, feedEmailEnabled: enabled },
  }))
}

export async function setHostEmailPreference(userId: string, organizationId: string, notificationType: 'MARKETING' | 'TRANSACTIONAL' | 'FEED_NEW_POST', enabled: boolean) {
  await withTenantContext(organizationId, async tx => {
    await requireAccountStudio(tx, userId, organizationId)
    await tx.userNotificationPreference.upsert({
      where: { organizationId_userId_notificationType_channel: { organizationId, userId, notificationType, channel: 'EMAIL' } },
      update: { enabled }, create: { organizationId, userId, notificationType, channel: 'EMAIL', enabled },
    })
  })
}
