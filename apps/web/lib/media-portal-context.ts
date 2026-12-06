import { headers } from 'next/headers'
import { auth, getUserPermissions, matchesScopedPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import type { TenantContext } from '@stuvin/media'

/** Resolve media viewers from current tenant grants on every request. */
export async function buildMediaPortalContext(
  organizationId: string,
  options: { allowStaff?: boolean } = {},
): Promise<TenantContext> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const userId = session.user.id

  if (options.allowStaff) {
    const permissions = await getUserPermissions(userId, organizationId)
    if (permissions.some((permission) => matchesScopedPermission(permission, 'media.read'))) {
      return { organizationId, userId, staffProfileId: userId, isStaff: true }
    }
  }

  const accesses = await withTenantContext(organizationId, (tx) => tx.customerPortalAccess.findMany({
    where: {
      organizationId, userId, status: 'ACTIVE', deletedAt: null,
      customerProfile: { organizationId, status: 'ACTIVE', deletedAt: null },
    },
    select: { customerProfileId: true, accessRole: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  }))
  const primaryAccess = accesses.find((access) => access.accessRole === 'SELF') ?? accesses[0]
  if (!primaryAccess) {
    throw Object.assign(new Error('Customer portal access is not active'), {
      name: 'PortalAccessDeniedError', statusCode: 403, code: 'PORTAL_ACCESS_INACTIVE',
    })
  }
  return { organizationId, userId, customerProfileId: primaryAccess.customerProfileId, isStaff: false }
}
