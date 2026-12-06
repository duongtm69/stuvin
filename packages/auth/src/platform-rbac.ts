/**
 * packages/auth/src/platform-rbac.ts
 *
 * Granular Platform Admin RBAC & Permission Verification Engine
 */
import { prisma, type Prisma } from '@stuvin/db'

export interface PlatformUserAuthContext {
  userId: string
  isSuperAdmin: boolean
  disabledAt: Date | null
  roles: string[]
  permissions: string[]
}

/**
 * Resolves all effective platform permissions for an admin user.
 */
export async function resolvePlatformPermissions(
  userId: string,
  transaction?: Prisma.TransactionClient,
): Promise<PlatformUserAuthContext | null> {
  const user = await (transaction ?? prisma).user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      isSuperAdmin: true,
      disabledAt: true,
      platformRoleAssignments: {
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      },
    },
  })

  if (!user || user.disabledAt) {
    return null
  }

  const roleNames = user.platformRoleAssignments.map((a) => a.role.name)
  const permissionSet = new Set<string>()

  if (user.isSuperAdmin || roleNames.includes('SUPER_ADMIN')) {
    permissionSet.add('*')
  }

  for (const assignment of user.platformRoleAssignments) {
    for (const rolePerm of assignment.role.permissions) {
      permissionSet.add(rolePerm.permission.key)
    }
  }

  return {
    userId: user.id,
    isSuperAdmin: user.isSuperAdmin || roleNames.includes('SUPER_ADMIN'),
    disabledAt: user.disabledAt,
    roles: roleNames,
    permissions: Array.from(permissionSet),
  }
}

/**
 * Evaluates whether an admin is authorized for a specific platform permission.
 */
export async function canPlatformAction(
  userId: string,
  requiredPermission: string,
): Promise<boolean> {
  const ctx = await resolvePlatformPermissions(userId)
  if (!ctx) return false

  if (ctx.permissions.includes('*')) {
    return true
  }

  if (ctx.permissions.includes(requiredPermission)) {
    return true
  }

  const [namespace] = requiredPermission.split('.')
  if (namespace && ctx.permissions.includes(`${namespace}.*`)) {
    return true
  }

  return false
}
