/**
 * apps/web/app/api/staff-accounts/route.ts
 *
 * Staff Accounts API — list and create studio staff members.
 * STUVIN exact specification with real database persistence.
 *
 * GET  /api/staff-accounts  → list all staff (ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR)
 * POST /api/staff-accounts  → create/invite new staff member
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import {
  auth,
  requirePermission,
} from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import { getRoleDisplay } from '@/lib/config/roles'
import { z } from 'zod'
import { createStaffAccount, StaffAccountCreateError } from '@/lib/staff-account-create'

const STAFF_ROLES = ['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'] as const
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

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  void _req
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

    // Require team management permission
    await requirePermission(session.user.id, organizationId, 'team.read')

    // Load organization settings for custom role resolution and staff settings
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    })
    const settings = asRecord(org?.settings)
    const customRolesList = getCustomRoles(settings)
    const customRoleMap = new Map<string, StaffCustomRole>()
    for (const cr of customRolesList) {
      if (cr.id) customRoleMap.set(cr.id, cr)
      if (cr.key) customRoleMap.set(cr.key, cr)
    }

    const staffSettings = asRecord(settings.staffSettings)

    // Load all active staff memberships
    const { memberships, pendingInvitations } = await withTenantContext(organizationId, async (tx) => {
      const [tenantMemberships, tenantInvitations] = await Promise.all([
        tx.membership.findMany({
          where: {
            organizationId,
            deletedAt: null,
            role: {
              in: [...STAFF_ROLES],
            },
          },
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
                  select: { createdAt: true, updatedAt: true },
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
          orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.invitation.findMany({
          where: {
            organizationId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: {
            id: true,
            email: true,
            role: true,
            createdAt: true,
            expiresAt: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
      ])
      return { memberships: tenantMemberships, pendingInvitations: tenantInvitations }
    })

    const staff = memberships.map((m) => {
      const cr = m.customRoleId ? customRoleMap.get(m.customRoleId) : null
      const sMeta = asRecord(staffSettings[m.id])

      // Resolve hourly rate from PayRate table or staffSettings
      const dbHourlyRate = m.user.staffProfiles[0]?.instructorProfile?.payRates[0]?.amount
      const hourlyRate = sMeta.hourlyRate ?? dbHourlyRate ?? null

      // Resolve prefiltered locations
      const prefilteredLocations = sMeta.prefilteredLocations ?? null

      const assignedRoles = [m.customRoleId
        ? cr?.label ?? 'Custom role unavailable'
        : getRoleDisplay(m.role).label]

      // Resolve last login from actual session record
      const lastSession = m.user.sessions[0]
      const lastLoginDate = lastSession?.createdAt ?? m.user.updatedAt

      return {
        id: m.id,
        userId: m.user.id,
        name: m.user.name || m.user.email || 'Unknown',
        email: m.user.email || '',
        avatarUrl: m.user.image ?? null,
        role: m.role,
        roles: assignedRoles,
        customRoleId: m.customRoleId,
        customRoleName: cr?.label ?? null,
        roleDisplay: assignedRoles.join(', '),
        hourlyRate,
        prefilteredLocations,
        lastLogin: lastLoginDate ? new Date(lastLoginDate).toISOString() : null,
        joinedAt: m.createdAt,
        twoFactorEnabled: m.user.twoFactorEnabled,
      }
    })

    const invitations = pendingInvitations.map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      roleDisplay: getRoleDisplay(inv.role).label,
      invitedAt: inv.createdAt,
      expiresAt: inv.expiresAt,
      status: 'PENDING' as const,
    }))

    return Response.json({
      success: true,
      staff,
      invitations,
      totalStaff: staff.length,
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('Permission denied')) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    console.error('[API /api/staff-accounts GET] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

const CreateStaffSchema = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  name: z.string().optional(),
  email: z.string().email(),
  role: z.string().optional().default('FRONT_DESK'),
  roles: z.never().optional(),
  hourlyRate: z.coerce.number().optional().nullable(),
  prefilteredLocations: z.array(z.string()).optional().nullable(),
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user || !session.session?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const organizationId = tenant.organizationId
    await requirePermission(session.user.id, organizationId, 'org.members.manage')

    const body = await req.json().catch(() => ({}))
    const parsed = CreateStaffSchema.safeParse(body)
    if (!parsed.success) {
      return Response.json({ error: 'Validation error', issues: parsed.error.issues }, { status: 400 })
    }

    const {
      firstName = '',
      lastName = '',
      name,
      email,
      role = 'FRONT_DESK',
      hourlyRate,
      prefilteredLocations,
    } = parsed.data

    const emailClean = email.trim().toLowerCase()
    const fullName = (name || `${firstName.trim()} ${lastName.trim()}`).trim() || emailClean.split('@')[0]!

    const createdStaff = await createStaffAccount({ organizationId, userId: session.user.id, sessionId: session.session.id }, {
      email: emailClean, fullName, role, hourlyRate, prefilteredLocations,
    })

    return Response.json({
      success: true,
      staff: createdStaff,
    })
  } catch (err) {
    if (err instanceof StaffAccountCreateError) return Response.json({ error: err.message, code: err.code }, { status: err.status })
    if (err instanceof Error && err.name === 'ForbiddenError') return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    console.error('[API /api/staff-accounts POST] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
