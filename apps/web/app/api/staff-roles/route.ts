/**
 * apps/web/app/api/staff-roles/route.ts
 *
 * Staff Roles API — STUVIN parity
 * Studio staff roles only: Admin/Owner, Operator, Instructor, Front Desk, and custom roles.
 *
 * GET    /api/staff-roles         → list studio roles with permission summary and member counts
 * POST   /api/staff-roles         → create new custom role
 * PATCH  /api/staff-roles         → update role permissions (default roles or custom roles)
 * DELETE /api/staff-roles?roleKey → delete custom role
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import {
  auth,
  requirePermission,
  invalidatePermissionCache,
  ALL_STUDIO_PERMISSIONS,
  SETTINGS_PERMISSIONS,
} from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import {
  ROLE_DISPLAY,
  DEFAULT_STAFF_ROLES,
  PERMISSION_GROUPS,
  getRoleSlug,
  resolveRoleKey,
  type StaffRoleKey,
} from '@/lib/config/roles'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.settings.read')

    // Only Studio staff roles (no customer role)
    const staffRoleValues = [...DEFAULT_STAFF_ROLES] as string[]

    // Load permissions for each default role from RolePermission table
    const rolePermissions = await prisma.rolePermission.findMany({
      where: {
        role: { in: staffRoleValues as ('ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR')[] },
      },
      select: { role: true, permissionKey: true },
    })

    // Group by role
    const permsByRole = new Map<string, string[]>()
    for (const rp of rolePermissions) {
      const existing = permsByRole.get(rp.role) ?? []
      existing.push(rp.permissionKey)
      permsByRole.set(rp.role, existing)
    }

    // Count members per role
    const memberCounts = await prisma.membership.groupBy({
      by: ['role'],
      where: {
        organizationId,
        deletedAt: null,
        role: { in: staffRoleValues as ('ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR')[] },
      },
      _count: { id: true },
    })

    const countMap = new Map<string, number>()
    for (const row of memberCounts) {
      countMap.set(row.role, row._count.id)
    }

    // Load organization settings for roleOverrides and customRoles
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })

    const settings = (org?.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>
    const roleOverrides: Record<string, string[]> =
      settings.roleOverrides && typeof settings.roleOverrides === 'object' ? settings.roleOverrides : {}
    const customRolesList: any[] = Array.isArray(settings.customRoles) ? settings.customRoles : []

    // Build response: one entry per default studio staff role
    const roles = DEFAULT_STAFF_ROLES.map((roleKey: StaffRoleKey) => {
      const display = ROLE_DISPLAY[roleKey]
      const dbPerms = roleKey === 'ADMIN' ? ['*'] : permsByRole.get(roleKey) ?? []

      // Check if this role has overridden permission groups
      const overriddenGroups: string[] | undefined = roleOverrides[roleKey]

      // Build permission group summary
      const permGroupSummary = PERMISSION_GROUPS.map((group) => {
        let isGranted = false
        let permCount = 0

        if (roleKey === 'ADMIN') {
          isGranted = true
          permCount = 999
        } else if (Array.isArray(overriddenGroups)) {
          isGranted = overriddenGroups.includes(group.key)
          permCount = isGranted ? 1 : 0
        } else {
          const matching = dbPerms.filter(
            (p) => p === '*' || p.startsWith(group.key + '.') || p.startsWith(group.key),
          )
          isGranted = matching.length > 0
          permCount = matching.length
        }

        return {
          key: group.key,
          label: group.label,
          requiresMFA: group.requiresMFA,
          granted: isGranted,
          permissionCount: permCount,
        }
      })

      const totalActivePermissions = permGroupSummary.filter((g) => g.granted).length

      return {
        key: roleKey,
        slug: getRoleSlug(roleKey),
        label: display.label,
        description: display.description,
        color: display.color,
        isDefault: display.isDefault,
        requiresMFA: display.requiresMFA,
        dashboardPath: display.dashboardPath,
        dashboardType: display.dashboardType,
        staffCount: countMap.get(roleKey) ?? 0,
        totalPermissions: totalActivePermissions,
        permissionGroups: permGroupSummary,
        isCustom: false,
      }
    })

    // Custom roles
    const customRoles = customRolesList.map((cr) => {
      const granted = new Set(Array.isArray(cr.grantedGroups) ? cr.grantedGroups : [])
      const permGroupSummary = PERMISSION_GROUPS.map((group) => ({
        key: group.key,
        label: group.label,
        requiresMFA: group.requiresMFA,
        granted: granted.has(group.key),
        permissionCount: granted.has(group.key) ? 1 : 0,
      }))

      return {
        key: cr.key,
        slug: cr.key.toLowerCase(),
        label: cr.label,
        description: cr.description || 'Custom studio staff role',
        color: cr.color || 'blue',
        isDefault: false,
        requiresMFA: Boolean(cr.requiresMFA),
        dashboardPath: '/dashboard',
        dashboardType: 'studio' as const,
        staffCount: 0,
        totalPermissions: granted.size,
        permissionGroups: permGroupSummary,
        isCustom: true,
      }
    })

    return Response.json({ success: true, roles: [...roles, ...customRoles] })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Permission denied')) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    console.error('[API /api/staff-roles GET] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.settings.write')

    const body = await req.json()
    const { name, starterRole, grantedGroups = [], description, color = 'purple', id: requestedId, permissions } = body

    if (!name || typeof name !== 'string' || !name.trim()) {
      return Response.json({ error: 'Role name is required' }, { status: 400 })
    }

    const cleanName = name.trim()
    const roleKey =
      requestedId && typeof requestedId === 'string' && requestedId.trim()
        ? requestedId.trim()
        : `CUSTOM_${cleanName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${Date.now().toString(36)}`

    // Built-in role name collision check
    if (['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'].includes(roleKey.toUpperCase())) {
      return Response.json(
        { error: 'Custom role ID cannot match built-in system role name', code: 'RESERVED_ROLE_ID' },
        { status: 400 },
      )
    }

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })

    const settings = (org?.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>
    const existingCustomRoles: any[] = Array.isArray(settings.customRoles) ? settings.customRoles : []

    // Custom role ID uniqueness check (Requirement 4)
    const idConflict = existingCustomRoles.some(
      (r: any) =>
        (r.id && r.id.toLowerCase() === roleKey.toLowerCase()) ||
        (r.key && r.key.toLowerCase() === roleKey.toLowerCase()),
    )
    if (idConflict) {
      return Response.json(
        { error: `Custom role ID '${roleKey}' already exists in this studio`, code: 'DUPLICATE_ROLE_ID' },
        { status: 409 },
      )
    }

    // Permission catalog validation (Requirement 5)
    let rolePermissions: string[] = []
    if (permissions !== undefined) {
      if (!Array.isArray(permissions)) {
        return Response.json({ error: 'permissions must be an array of strings', code: 'INVALID_PERMISSIONS' }, { status: 400 })
      }
      const validCatalog = new Set([...ALL_STUDIO_PERMISSIONS, ...SETTINGS_PERMISSIONS, '*'])
      for (const p of permissions) {
        if (typeof p !== 'string' || !validCatalog.has(p)) {
          return Response.json(
            {
              error: `Unknown permission ID: "${p}". All permissions must belong to the canonical permission catalog.`,
              code: 'INVALID_PERMISSION_ID',
              invalidPermission: p,
            },
            { status: 400 },
          )
        }
      }
      rolePermissions = permissions
    }

    const newRole = {
      id: roleKey,
      key: roleKey,
      label: cleanName,
      name: cleanName,
      description: description?.trim() || `Custom role based on ${starterRole || 'scratch'}`,
      color,
      isDefault: false,
      requiresMFA: false,
      starterRole: starterRole || null,
      permissions: rolePermissions,
      grantedGroups: Array.isArray(grantedGroups) ? grantedGroups : Array.from(grantedGroups),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          settings: {
            ...settings,
            customRoles: [...existingCustomRoles, newRole],
          },
        },
      })
    })

    invalidatePermissionCache(session.user.id, organizationId)
    return Response.json({ success: true, role: newRole }, { status: 201 })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Permission denied')) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    console.error('[API /api/staff-roles POST] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.settings.write')

    const body = await req.json()
    const { roleKey, grantedGroups, name, description, color, requiresMFA, permissions } = body

    if (!roleKey || typeof roleKey !== 'string') {
      return Response.json({ error: 'roleKey is required' }, { status: 400 })
    }

    const upperKey = (resolveRoleKey(roleKey) as string).toUpperCase()

    if (upperKey === 'ADMIN') {
      return Response.json(
        { error: 'The Admin role retains full access and cannot be modified.' },
        { status: 400 },
      )
    }

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })

    const settings = (org?.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>

    // Check if it's one of the default staff roles (ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR)
    if (DEFAULT_STAFF_ROLES.includes(upperKey as StaffRoleKey)) {
      const roleOverrides = (settings.roleOverrides && typeof settings.roleOverrides === 'object'
        ? { ...settings.roleOverrides }
        : {}) as Record<string, string[]>

      if (grantedGroups !== undefined) {
        roleOverrides[upperKey] = Array.isArray(grantedGroups) ? grantedGroups : []
      }

      await withTenantContext(organizationId, async (tx) => {
        await tx.organization.update({
          where: { id: organizationId },
          data: {
            settings: {
              ...settings,
              roleOverrides,
            },
          },
        })
      })

      invalidatePermissionCache(session.user.id, organizationId)
      return Response.json({
        success: true,
        message: `Role permissions updated successfully`,
      })
    }

    // Otherwise, check customRoles
    const customRoles: any[] = Array.isArray(settings.customRoles) ? [...settings.customRoles] : []
    const roleIndex = customRoles.findIndex(
      (r) =>
        r.key?.toUpperCase() === upperKey ||
        r.id?.toUpperCase() === upperKey ||
        r.id === roleKey ||
        r.key === roleKey ||
        (r.slug && r.slug === roleKey),
    )

    if (roleIndex === -1) {
      return Response.json({ error: `Role '${roleKey}' not found` }, { status: 404 })
    }

    // Permission catalog validation (Requirement 5)
    let rolePermissions: string[] | undefined = undefined
    if (permissions !== undefined) {
      if (!Array.isArray(permissions)) {
        return Response.json({ error: 'permissions must be an array of strings', code: 'INVALID_PERMISSIONS' }, { status: 400 })
      }
      const validCatalog = new Set([...ALL_STUDIO_PERMISSIONS, ...SETTINGS_PERMISSIONS, '*'])
      for (const p of permissions) {
        if (typeof p !== 'string' || !validCatalog.has(p)) {
          return Response.json(
            {
              error: `Unknown permission ID: "${p}". All permissions must belong to the canonical permission catalog.`,
              code: 'INVALID_PERMISSION_ID',
              invalidPermission: p,
            },
            { status: 400 },
          )
        }
      }
      rolePermissions = permissions
    }

    const existing = customRoles[roleIndex]
    // Rename preserves immutable ID (Requirement 4)
    customRoles[roleIndex] = {
      ...existing,
      id: existing.id,     // IMMUTABLE ID PRESERVED
      key: existing.key,   // IMMUTABLE KEY PRESERVED
      label: name?.trim() || existing.label,
      name: name?.trim() || existing.name || existing.label,
      description: description !== undefined ? description.trim() : existing.description,
      color: color || existing.color,
      requiresMFA: requiresMFA !== undefined ? Boolean(requiresMFA) : existing.requiresMFA,
      permissions: rolePermissions !== undefined ? rolePermissions : existing.permissions,
      grantedGroups: grantedGroups !== undefined ? (Array.isArray(grantedGroups) ? grantedGroups : []) : existing.grantedGroups,
      updatedAt: new Date().toISOString(),
    }

    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          settings: {
            ...settings,
            customRoles,
          },
        },
      })
    })

    invalidatePermissionCache(session.user.id, organizationId)
    return Response.json({
      success: true,
      message: 'Custom role updated successfully',
      role: customRoles[roleIndex],
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Permission denied')) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    console.error('[API /api/staff-roles PATCH] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.settings.write')

    const url = new URL(req.url)
    let roleKey = url.searchParams.get('roleKey')

    if (!roleKey) {
      try {
        const body = await req.json()
        roleKey = body.roleKey
      } catch {
        // query param was empty and body wasn't JSON
      }
    }

    if (!roleKey) {
      return Response.json({ error: 'roleKey is required' }, { status: 400 })
    }

    const upperKey = (resolveRoleKey(roleKey) as string).toUpperCase()

    if (DEFAULT_STAFF_ROLES.includes(upperKey as StaffRoleKey) || upperKey === 'ADMIN') {
      return Response.json(
        { error: 'Default studio roles cannot be deleted.' },
        { status: 400 },
      )
    }

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })

    const settings = (org?.settings && typeof org.settings === 'object' ? org.settings : {}) as Record<string, any>
    const customRoles: any[] = Array.isArray(settings.customRoles) ? settings.customRoles : []
    const targetRole = customRoles.find(
      (r: any) =>
        r.key?.toUpperCase() === upperKey ||
        r.id?.toUpperCase() === upperKey ||
        r.id === roleKey ||
        r.key === roleKey ||
        (r.slug && r.slug === roleKey),
    )

    if (!targetRole) {
      return Response.json({ error: `Custom role '${roleKey}' not found`, code: 'NOT_FOUND' }, { status: 404 })
    }

    // CUSTOM ROLE DELETION SAFETY (Requirement 2):
    // Check if any active membership in this studio is currently assigned this custom role
    const assignedMembersCount = await withTenantContext(organizationId, async (tx) => {
      return tx.membership.count({
        where: {
          organizationId,
          deletedAt: null,
          OR: [
            { customRoleId: targetRole.id },
            { customRoleId: targetRole.key },
            ...(targetRole.slug ? [{ customRoleId: targetRole.slug }] : []),
          ],
        },
      })
    })

    if (assignedMembersCount > 0) {
      return Response.json(
        {
          error: `Cannot delete custom role '${targetRole.label || targetRole.name || targetRole.key}' because it is currently assigned to ${assignedMembersCount} staff member(s). Reassign all staff before deleting.`,
          code: 'CUSTOM_ROLE_IN_USE',
          assignedCount: assignedMembersCount,
        },
        { status: 409 },
      )
    }

    const updatedRoles = customRoles.filter(
      (r: any) => r.id !== targetRole.id && r.key !== targetRole.key,
    )

    await withTenantContext(organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          settings: {
            ...settings,
            customRoles: updatedRoles,
          },
        },
      })
    })

    invalidatePermissionCache(session.user.id, organizationId)
    return Response.json({
      success: true,
      message: 'Role deleted successfully',
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Permission denied')) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    console.error('[API /api/staff-roles DELETE] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
