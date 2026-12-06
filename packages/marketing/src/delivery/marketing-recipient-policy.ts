import { createHash } from 'node:crypto'
import type { Prisma } from '@stuvin/db'

export async function marketingRecipientBlocked(tx: Prisma.TransactionClient, organizationId: string, subjectType: string, subjectId: string, destination: string): Promise<string | null> {
  const consent = await tx.marketingConsentRecord.findFirst({
    where: { organizationId, subjectType: subjectType as 'CUSTOMER' | 'LEAD', subjectId, channel: 'EMAIL' },
    orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  })
  if (consent?.status !== 'GRANTED') return 'CONSENT_NOT_GRANTED'
  if (subjectType === 'CUSTOMER') {
    const customer = await tx.customerProfile.findFirst({ where: { id: subjectId, organizationId, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { userId: true } })
    if (!customer) return 'RECIPIENT_UNAVAILABLE'
    if (customer.userId && await tx.userNotificationPreference.findFirst({ where: { organizationId, userId: customer.userId, channel: 'EMAIL', notificationType: { in: ['MARKETING', '*'] }, enabled: false } })) return 'RECIPIENT_PREFERENCE_DISABLED'
  } else if (subjectType === 'LEAD') {
    if (!await tx.lead.findFirst({ where: { id: subjectId, organizationId, deletedAt: null }, select: { id: true } })) return 'RECIPIENT_UNAVAILABLE'
  } else return 'INVALID_RECIPIENT_TYPE'
  const normalizedDestinationHash = createHash('sha256').update(destination.trim().toLowerCase()).digest('hex')
  if (await tx.marketingSuppression.findUnique({ where: { organizationId_channel_normalizedDestinationHash: { organizationId, channel: 'EMAIL', normalizedDestinationHash } } })) return 'DESTINATION_SUPPRESSED'
  return null
}
