import { ForbiddenError, requirePermission } from '@stuvin/auth'
import type { Prisma } from '@stuvin/db'

/** Use the transaction-aware permission path, never request-memoized authority. */
export async function requireClassCheckoutReviewAccess(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorUserId: string,
  permission: 'finance.read' | 'finance.write',
  lock = false,
) {
  if (lock) {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM users WHERE id=${actorUserId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM memberships WHERE "organizationId"=${organizationId} AND "userId"=${actorUserId} FOR SHARE`
  }
  const [organization, membership] = await Promise.all([
    tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true } }),
    tx.membership.findFirst({ where: { organizationId, userId: actorUserId, deletedAt: null, user: { disabledAt: null } }, select: { id: true } }),
  ])
  if (!organization || !membership) throw new ForbiddenError(permission)
  await requirePermission(actorUserId, organizationId, permission, tx)
}
