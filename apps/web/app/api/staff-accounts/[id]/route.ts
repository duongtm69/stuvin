/**
 * apps/web/app/api/staff-accounts/[id]/route.ts
 *
 * Staff Account detail management — STUVIN parity.
 *
 * GET    /api/staff-accounts/[id]  → get member details + effective permissions tree
 * PATCH  /api/staff-accounts/[id]  → update role, email, hourly rate, prefiltered locations
 * POST   /api/staff-accounts/[id]  → handle actions (e.g. request password reset)
 * DELETE /api/staff-accounts/[id]  → revoke membership
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import {
  auth,
  requirePermission,
  invalidatePermissionCache,
  getUserPermissions,
  ALL_STUDIO_PERMISSIONS,
} from '@stuvin/auth'
import { Prisma, prisma, withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import { getRoleDisplay, PERMISSION_GROUPS } from '@/lib/config/roles'
import { z } from 'zod'

import { createPasswordResetIssuer } from '@/lib/password-reset-issuer'
import { assertPasswordResetOrigin, canonicalPasswordResetOrigin, passwordResetRequestSource, readPasswordResetRequest, resetRequestFailure, resetRequestJson } from '@/lib/password-reset-request'

export const dynamic = 'force-dynamic'

const ALLOWED_ROLES = ['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'] as const
type StaffCustomRole = { id: string; key?: string; label?: string }

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function getCustomRoles(settings: Record<string, unknown>): StaffCustomRole[] {
  if (!Array.isArray(settings.customRoles)) return []
  return settings.customRoles.filter((role: unknown): role is StaffCustomRole => {
    const record = asRecord(role)
    return typeof record.id === 'string'
      && (record.key === undefined || typeof record.key === 'string')
      && (record.label === undefined || typeof record.label === 'string')
  })
}

// ── GET: Single Staff Detail + Permissions ─────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: membershipId } = await params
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
    await requirePermission(session.user.id, organizationId, 'team.read')

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })
    const settings = asRecord(org?.settings)
    const customRolesList = getCustomRoles(settings)
    const staffSettings = asRecord(settings.staffSettings)

    const membership = await withTenantContext(organizationId, async (tx) => {
      return tx.membership.findFirst({
        where: { id: membershipId, organizationId, deletedAt: null },
        select: {
          id: true,
          role: true,
          customRoleId: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              image: true,
              twoFactorEnabled: true,
              updatedAt: true,
              sessions: {
                select: { createdAt: true },
                orderBy: { createdAt: 'desc' },
                take: 1,
              },
              staffProfiles: {
                where: { organizationId, deletedAt: null },
                select: {
                  id: true,
                  fullName: true,
                  instructorProfile: {
                    select: {
                      id: true,
                      payRates: {
                        where: { organizationId, deletedAt: null, type: 'HOURLY' },
                        orderBy: { effectiveFrom: 'desc' },
                        take: 1,
                        select: { amount: true },
                      },
                    },
                  },
                },
                take: 1,
              },
            },
          },
        },
      })
    })

    if (!membership) {
      return Response.json({ error: 'Staff member not found' }, { status: 404 })
    }

    const cr = membership.customRoleId
      ? customRolesList.find((r) => r.id === membership.customRoleId || r.key === membership.customRoleId)
      : null
    const sMeta = asRecord(staffSettings[membership.id])

    // Resolve hourly rate & locations
    const dbHourlyRate = membership.user.staffProfiles[0]?.instructorProfile?.payRates[0]?.amount
    const hourlyRate = typeof sMeta.hourlyRate === 'number' ? sMeta.hourlyRate : dbHourlyRate ?? null
    const prefilteredLocations = Array.isArray(sMeta.prefilteredLocations)
      && sMeta.prefilteredLocations.every((location): location is string => typeof location === 'string')
      ? sMeta.prefilteredLocations
      : null

    const assignedRoles = [membership.customRoleId
      ? cr?.label ?? 'Custom role unavailable'
      : getRoleDisplay(membership.role).label]

    // Use the same effective permission set and catalog as authorization checks.
    // Custom roles and role overrides must never be displayed as their base role.
    const effectivePermissions = new Set(await getUserPermissions(membership.user.id, organizationId))
    const grantsAll = effectivePermissions.has('*') || effectivePermissions.has('org.admin')
    const categories = new Map<string, {
      key: string
      label: string
      requiresMFA: boolean
      permissions: { key: string; label: string; granted: boolean }[]
    }>()

    for (const permissionKey of ALL_STUDIO_PERMISSIONS) {
      const parts = permissionKey.split('.')
      const groupKey = permissionKey.startsWith('org.') ? parts.slice(0, 2).join('.') : parts[0]!
      const configuredGroup = PERMISSION_GROUPS.find((group) => group.key === groupKey)
      let category = categories.get(groupKey)
      if (!category) {
        category = {
          key: groupKey,
          label: configuredGroup?.label ?? groupKey.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
          requiresMFA: configuredGroup?.requiresMFA ?? false,
          permissions: [],
        }
        categories.set(groupKey, category)
      }
      category.permissions.push({
        key: permissionKey,
        label: permissionKey.replace(/[_.]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
        granted: grantsAll || effectivePermissions.has(permissionKey),
      })
    }

    const permissionsBreakdown = [...categories.values()].map((category) => ({
      ...category,
      totalCount: category.permissions.length,
      grantedCount: category.permissions.filter((permission) => permission.granted).length,
    }))

    const lastSession = membership.user.sessions[0]
    const lastLoginDate = lastSession?.createdAt ?? membership.user.updatedAt

    return Response.json({
      success: true,
      staff: {
        id: membership.id,
        userId: membership.user.id,
        name: membership.user.name || membership.user.email || 'Unknown',
        email: membership.user.email || '',
        avatarUrl: membership.user.image ?? null,
        role: membership.role,
        roles: assignedRoles,
        customRoleId: membership.customRoleId,
        customRoleName: cr?.label ?? null,
        roleDisplay: assignedRoles.join(', '),
        hourlyRate,
        prefilteredLocations,
        lastLogin: lastLoginDate ? new Date(lastLoginDate).toISOString() : null,
        joinedAt: membership.createdAt,
        twoFactorEnabled: membership.user.twoFactorEnabled,
        permissionCategories: permissionsBreakdown,
      },
    })
  } catch (err) {
    console.error('[API /api/staff-accounts/[id] GET] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// ── PATCH: Update Staff Member ─────────────────────────────────────────────

const UpdateStaffSchema = z.object({
  role: z.string().optional(),
  roles: z.never().optional(),
  name: z.string().optional(),
  email: z.string().email().optional(),
  hourlyRate: z.coerce.number().nullable().optional(),
  prefilteredLocations: z.array(z.string()).nullable().optional(),
  customRoleId: z.string().nullable().optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: membershipId } = await params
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
    await requirePermission(session.user.id, organizationId, 'org.members.manage')

    const body = await req.json()
    const parsed = UpdateStaffSchema.safeParse(body)
    if (!parsed.success) {
      return Response.json(
        { error: 'Validation error', issues: parsed.error.issues },
        { status: 400 },
      )
    }

    const { role, name, email, hourlyRate, prefilteredLocations, customRoleId } = parsed.data

    const membership = await withTenantContext(organizationId, async (tx) => {
      return tx.membership.findFirst({
        where: { id: membershipId, organizationId, deletedAt: null },
        select: { id: true, userId: true, role: true, customRoleId: true },
      })
    })

    if (!membership) {
      return Response.json({ error: 'Staff member not found' }, { status: 404 })
    }

    const result = await withTenantContext(organizationId, async (tx) => {
      await tx.$executeRawUnsafe('SELECT id FROM "organizations" WHERE id = $1 FOR UPDATE', organizationId)

      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { settings: true },
      })
      if (!org) return { error: 'Organization not found', status: 404 }

      const settings = asRecord(org.settings)
      const customRolesList = getCustomRoles(settings)

      let targetBuiltInRole: 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR' | undefined
      let targetCustomRoleId: string | null | undefined

      if (customRoleId !== undefined) {
        if (customRoleId === null) {
          targetCustomRoleId = null
        } else {
          const found = customRolesList.find((cr) => cr.id === customRoleId || cr.key === customRoleId)
          if (!found) return { error: 'Custom role not found in this organization', status: 400 }
          targetCustomRoleId = found.id
        }
      }

      if (role !== undefined) {
        if (ALLOWED_ROLES.includes(role as (typeof ALLOWED_ROLES)[number])) {
          targetBuiltInRole = role as (typeof ALLOWED_ROLES)[number]
          if (customRoleId === undefined) targetCustomRoleId = null
        } else {
          const found = customRolesList.find((cr) => cr.id === role || cr.key === role)
          if (!found) return { error: 'Custom role not found in this organization', status: 400 }
          targetCustomRoleId = found.id
        }
      }

      const current = await tx.membership.findFirst({
        where: { id: membershipId, organizationId, deletedAt: null },
        select: { id: true, userId: true, role: true, customRoleId: true },
      })

      if (!current) return { error: 'Staff member not found', status: 404 }

      // Prevent admin demoting themselves
      if (
        current.userId === session.user.id &&
        current.role === 'ADMIN' &&
        targetBuiltInRole !== undefined &&
        targetBuiltInRole !== 'ADMIN'
      ) {
        return { error: 'Cannot change your own admin role', status: 400 }
      }

      // Prevent demoting the only admin
      if (
        current.role === 'ADMIN' &&
        targetBuiltInRole !== undefined &&
        targetBuiltInRole !== 'ADMIN'
      ) {
        const effectiveAdminsCount = await tx.membership.count({
          where: {
            organizationId,
            role: 'ADMIN',
            deletedAt: null,
            user: { disabledAt: null },
          },
        })

        if (effectiveAdminsCount <= 1) {
          return {
            error: 'CANNOT_DEMOTE_SOLE_ADMIN',
            message: 'Không thể hạ cấp Quản trị viên (ADMIN) duy nhất của Studio.',
            status: 400,
          }
        }
      }

      const updateData: { role?: (typeof ALLOWED_ROLES)[number]; customRoleId?: string | null } = {}
      if (targetBuiltInRole !== undefined) updateData.role = targetBuiltInRole
      if (targetCustomRoleId !== undefined) updateData.customRoleId = targetCustomRoleId

      let updated = current
      if (Object.keys(updateData).length > 0) {
        updated = await tx.membership.update({
          where: { id: membershipId },
          data: updateData,
          select: { id: true, role: true, customRoleId: true, userId: true },
        })
      }

      // Update user name or email if provided
      if (name || email) {
        const userUpdate: { name?: string; email?: string } = {}
        if (name) userUpdate.name = name.trim()
        if (email) userUpdate.email = email.trim().toLowerCase()

        await tx.user.update({
          where: { id: current.userId },
          data: userUpdate,
        })
      }

      // Update staffSettings in org.settings
      const currentStaffSettings: Record<string, unknown> = { ...asRecord(settings.staffSettings) }

      const existingMeta = asRecord(currentStaffSettings[membershipId])
      currentStaffSettings[membershipId] = {
        ...existingMeta,
        ...(hourlyRate !== undefined ? { hourlyRate } : {}),
        ...(prefilteredLocations !== undefined ? { prefilteredLocations } : {}),
      }

      await tx.organization.update({
        where: { id: organizationId },
        data: {
          settings: {
            ...settings,
            staffSettings: currentStaffSettings,
          } as Prisma.InputJsonValue,
        },
      })

      return { status: 200, membership: updated }
    })

    if (result.status !== 200) {
      return Response.json(
        { error: result.error, message: 'message' in result ? result.message : undefined },
        { status: result.status },
      )
    }

    invalidatePermissionCache(membership.userId, organizationId)

    return Response.json({
      success: true,
      membership: result.membership,
    })
  } catch (err) {
    console.error('[API /api/staff-accounts/[id] PATCH] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// ── POST: Actions (e.g. Password Reset) ─────────────────────────────────────

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: membershipId } = await params
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return resetRequestJson({ error: 'Unauthorized' }, 401)
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return resetRequestJson({ error: 'Tenant not found' }, 404)
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.members.manage')

    assertPasswordResetOrigin(req)
    await readPasswordResetRequest(req, z.object({ action: z.literal('reset-password') }).strict())
    const issuer = createPasswordResetIssuer(canonicalPasswordResetOrigin())
    const result = await issuer.request({ kind: 'STAFF', actorId: session.user.id, organizationId, membershipId }, passwordResetRequestSource(req))
    if (result.outcome === 'NOT_FOUND') return resetRequestJson({ error: 'Staff member email not found' }, 404)
    return resetRequestJson({ success: true, message: 'Password reset instructions requested.' })
  } catch (err) {
    return resetRequestFailure(err)
  }
}

// ── DELETE: Revoke Membership ──────────────────────────────────────────────

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: membershipId } = await params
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
    await requirePermission(session.user.id, organizationId, 'org.members.manage')

    const deleteResult = await withTenantContext(organizationId, async (tx) => {
      await tx.$executeRawUnsafe('SELECT id FROM "organizations" WHERE id = $1 FOR UPDATE', organizationId)

      const target = await tx.membership.findFirst({
        where: { id: membershipId, organizationId, deletedAt: null },
        select: { id: true, userId: true, role: true },
      })

      if (!target) return { error: 'Staff member not found', status: 404 }

      if (target.userId === session.user.id) {
        return { error: 'Cannot remove yourself', status: 400 }
      }

      if (target.role === 'ADMIN') {
        const effectiveAdminsCount = await tx.membership.count({
          where: {
            organizationId,
            role: 'ADMIN',
            deletedAt: null,
            user: { disabledAt: null },
          },
        })

        if (effectiveAdminsCount <= 1) {
          return {
            error: 'CANNOT_REMOVE_SOLE_ADMIN',
            message: 'Không thể xóa Quản trị viên (ADMIN) duy nhất của Studio.',
            status: 400,
          }
        }
      }

      await tx.membership.update({
        where: { id: membershipId },
        data: { deletedAt: new Date(), deletedBy: session.user.id },
      })

      await tx.staffProfile.updateMany({
        where: { organizationId, userId: target.userId },
        data: { deletedAt: new Date(), deletedBy: session.user.id },
      })

      // Deleting a login membership does not delete its InstructorProfile.
      // Sync actual rows instead of blindly decrementing either resource.
      const [staffCount, instructorCount] = await Promise.all([
        tx.staffProfile.count({ where: { organizationId, deletedAt: null } }),
        tx.instructorProfile.count({ where: { organizationId, deletedAt: null } }),
      ])
      for (const [resourceKey, used] of [['instructors', instructorCount], ['staff_accounts', staffCount]] as const) {
        await tx.usageCounter.upsert({
          where: { organizationId_resourceKey: { organizationId, resourceKey } },
          create: { organizationId, resourceKey, used }, update: { used },
        })
      }

      return { status: 200, success: true, targetUserId: target.userId }
    })

    if (deleteResult.status !== 200) {
      return Response.json(
        { error: deleteResult.error, message: 'message' in deleteResult ? deleteResult.message : undefined },
        { status: deleteResult.status },
      )
    }

    invalidatePermissionCache(deleteResult.targetUserId, organizationId)

    return Response.json({ success: true })
  } catch (err) {
    console.error('[API /api/staff-accounts/[id] DELETE] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
