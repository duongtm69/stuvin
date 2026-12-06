/** Cross-studio discovery returns tenant boundaries only; notification content uses app-role RLS. */
import type { NextRequest } from 'next/server'
import { platformPrisma, withTenantContext, type Prisma } from '@stuvin/db'

export class NotificationAccessError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export interface NotificationScope {
  userId: string
  organizationIds: string[]
  customerOnly: boolean
}

export function requestedNotificationOrganization(req: NextRequest): string | undefined {
  const ids = [req.headers.get('x-tenant-id'), req.headers.get('x-org-id'), req.nextUrl.searchParams.get('organizationId')]
    .filter((id): id is string => Boolean(id))
  if (new Set(ids).size > 1) throw new NotificationAccessError('Conflicting studio selection', 400)
  return ids[0]
}

export async function discoverNotificationScope(userId: string, req: NextRequest, customerOnly = false): Promise<NotificationScope> {
  const requested = requestedNotificationOrganization(req)
  const [profiles, memberships] = await Promise.all([
    platformPrisma.customerProfile.findMany({
      where: { userId, deletedAt: null, status: { not: 'ARCHIVED' }, organization: { deletedAt: null } },
      select: { organizationId: true },
    }),
    customerOnly ? Promise.resolve([]) : platformPrisma.membership.findMany({
      where: { userId, deletedAt: null, organization: { deletedAt: null } }, select: { organizationId: true },
    }),
  ])
  const organizationIds = [...new Set([...profiles, ...memberships].map(row => row.organizationId))].sort()
  if (requested && !organizationIds.includes(requested)) throw new NotificationAccessError('Studio access denied', 403)
  return { userId, customerOnly, organizationIds: requested ? [requested] : organizationIds }
}

/** Revalidate associations inside the same tenant transaction as each content query/mutation. */
async function recipientWhere(tx: Prisma.TransactionClient, scope: NotificationScope, organizationId: string): Promise<Prisma.NotificationWhereInput | null> {
  const [profiles, membership, organization] = await Promise.all([
    tx.customerProfile.findMany({ where: { organizationId, userId: scope.userId, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } }),
    scope.customerOnly ? Promise.resolve(null) : tx.membership.findFirst({ where: { organizationId, userId: scope.userId, deletedAt: null }, select: { id: true } }),
    tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true } }),
  ])
  if (!organization || (!membership && !profiles.length)) return null
  const profileIds = profiles.map(row => row.id)
  return {
    organizationId, deletedAt: null,
    AND: [
      { OR: [{ recipientUserId: scope.userId }, { recipientCustomerProfileId: { in: profileIds } }] },
      { OR: [{ recipientUserId: null }, { recipientUserId: scope.userId }] },
      { OR: [{ recipientCustomerProfileId: null }, { recipientCustomerProfileId: { in: profileIds } }] },
    ],
  }
}

export async function listPersonalNotifications(scope: NotificationScope, limit: number) {
  const results = await Promise.all(scope.organizationIds.map(organizationId => withTenantContext(organizationId, async tx => {
    const where = await recipientWhere(tx, scope, organizationId)
    if (!where) return { rows: [], unread: 0 }
    const [rows, unread] = await Promise.all([
      tx.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit,
        select: { id: true, type: true, title: true, body: true, createdAt: true, readAt: true } }),
      tx.notification.count({ where: { ...where, readAt: null } }),
    ])
    return { rows, unread }
  })))
  const rows = results.flatMap(result => result.rows)
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
  return { notifications: rows.slice(0, limit), unreadCount: results.reduce((sum, result) => sum + result.unread, 0) }
}

export async function markPersonalNotificationsRead(scope: NotificationScope, notificationId?: string) {
  const results = await Promise.all(scope.organizationIds.map(organizationId => withTenantContext(organizationId, async tx => {
    const recipient = await recipientWhere(tx, scope, organizationId)
    if (!recipient) return { updated: 0, found: false }
    const where = { ...recipient, ...(notificationId ? { id: notificationId } : {}) }
    const result = await tx.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } })
    const found = result.count > 0 || Boolean(notificationId && await tx.notification.findFirst({ where, select: { id: true } }))
    return { updated: result.count, found }
  })))
  if (notificationId && !results.some(result => result.found)) throw new NotificationAccessError('Notification not found', 404)
  return results.reduce((sum, result) => sum + result.updated, 0)
}

export function notificationApiError(error: unknown): Response {
  if (error instanceof NotificationAccessError) return Response.json({ error: error.message }, { status: error.status })
  console.error('[Notification API] Operation failed', error)
  return Response.json({ error: 'Internal server error' }, { status: 500 })
}
