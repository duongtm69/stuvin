import type { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './isolated-database'

/** Delete only the declared Inbox fixture graph; fail the suite if cleanup is incomplete. */
export async function cleanupInboxFixtures(db: PrismaClient, organizationIds: string[], userIds: string[]) {
  assertIsolatedDatabase()
  if (organizationIds.some(id => !id || id === 'system') || userIds.some(id => !id)) {
    throw new Error('Explicit Inbox fixture IDs are required')
  }
  await db.$transaction(async tx => {
    const [database] = await tx.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid, 'pg_database') ownership FROM pg_database WHERE datname=current_database()
    `
    if (!database?.ownership?.startsWith('STUVIN isolated ')) throw new Error('Owned test database required')
    const studios = await tx.organization.findMany({ where: { id: { in: organizationIds } }, select: { slug: true } })
    if (studios.some(studio => !/^r4c1?-studio-[ab]-/.test(studio.slug))) throw new Error('Unexpected Inbox fixture studio')
    const users = await tx.user.findMany({ where: { id: { in: userIds } }, select: { email: true } })
    if (users.some(user => !user.email.endsWith('@test.stuvin.com'))) throw new Error('Unexpected Inbox fixture user')
    const where = { organizationId: { in: organizationIds } }
    await tx.inboxDeliveryAttempt.deleteMany({ where })
    await tx.inboxMessageDelivery.deleteMany({ where })
    await tx.inboxConversationEvent.deleteMany({ where })
    await tx.inboxMessage.deleteMany({ where })
    await tx.inboxParticipant.deleteMany({ where })
    await tx.inboxConversation.deleteMany({ where })
    await tx.inboxRateLimitHit.deleteMany({ where })
    await tx.customerCommunicationPreference.deleteMany({ where })
    await tx.marketingConsentRecord.deleteMany({ where })
    await tx.notification.deleteMany({ where })
    await tx.marketingAutomationRule.deleteMany({ where })
    await tx.outboxEvent.deleteMany({ where })
    await tx.customerRetentionInsight.deleteMany({ where })
    await tx.customerHealthScore.deleteMany({ where })
    await tx.customerNote.deleteMany({ where })
    await tx.customerTagAssignment.deleteMany({ where })
    await tx.customerTagDefinition.deleteMany({ where })
    await tx.customerTimelineEvent.deleteMany({ where })
    await tx.enrollment.deleteMany({ where })
    await tx.classSession.deleteMany({ where })
    await tx.classSchedule.deleteMany({ where })
    await tx.orgMessagingConfig.deleteMany({ where })
    await tx.customerProfile.deleteMany({ where })
    await tx.membership.deleteMany({ where })
    await tx.organization.deleteMany({ where: { id: { in: organizationIds } } })
    await tx.user.deleteMany({ where: { id: { in: userIds } } })

    const tables = await tx.$queryRaw<Array<{ name: string }>>`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped
      )
    `
    for (const table of tables) {
      if (!/^[a-z0-9_]+$/.test(table.name)) throw new Error('Unexpected fixture table name')
      const [row] = await tx.$queryRawUnsafe<Array<{ count: bigint }>>(
        `SELECT count(*) AS count FROM public."${table.name}" WHERE "organizationId" = ANY($1::text[])`, organizationIds,
      )
      if (row?.count !== 0n) throw new Error(`Inbox fixture cleanup incomplete: ${table.name}`)
    }
  })
}
