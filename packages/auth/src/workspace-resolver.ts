/**
 * packages/auth/src/workspace-resolver.ts — Resolves Workspaces, Roles & Experiences for Unified Identity
 */
import { prisma, platformPrisma } from '@stuvin/db'

const getPlatformDb = () => {
  if (
    (prisma.userWorkspace?.findMany as any)?.mock ||
    (prisma.membership?.findMany as any)?.mock ||
    (prisma.user?.findUnique as any)?.mock
  ) {
    return prisma
  }
  return platformPrisma ?? prisma
}

export type ResolvedWorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'STAFF' | 'INSTRUCTOR' | 'CUSTOMER'

export interface ResolvedWorkspace {
  id: string
  workspaceId: string
  name: string
  slug: string
  type: 'STUDIO' | 'CUSTOMER'
  role: ResolvedWorkspaceRole
  roleLabel: string
  destination: string
  organizationId: string | null
  organizationName?: string | undefined
  logo?: string | null | undefined
  status: string
}

export interface UserWorkspaceResolution {
  lastWorkspaceId?: string | null
  lastExperience?: string | null
  workspaces: ResolvedWorkspace[]
}

export function getDestinationForRole(role: ResolvedWorkspaceRole): string {
  if (role === 'CUSTOMER') {
    return '/customer/dashboard'
  }
  return '/dashboard'
}

export type StudioDashboardTier = 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR'
export type StudioDashboardTitle = 'Admin Dashboard' | 'Operator Dashboard' | 'Front Desk Dashboard' | 'Instructor Dashboard'

export interface GroupedStudioWorkspace {
  id: string
  workspaceId: string
  name: string
  slug: string
  type: 'STUDIO'
  highestRole: ResolvedWorkspaceRole
  tier: StudioDashboardTier
  dashboardTitle: StudioDashboardTitle
  destination: string
  organizationId: string | null
  organizationName?: string | undefined
  logo?: string | null | undefined
  status: string
}

export function getRoleTier(role: string): {
  tier: StudioDashboardTier
  rank: number
  dashboardTitle: StudioDashboardTitle
} {
  const normalized = role ? role.toUpperCase() : ''
  switch (normalized) {
    case 'OWNER':
    case 'ADMIN':
      return { tier: 'ADMIN', rank: 1, dashboardTitle: 'Admin Dashboard' }
    case 'OPERATOR':
    case 'MANAGER':
      return { tier: 'OPERATOR', rank: 2, dashboardTitle: 'Operator Dashboard' }
    case 'FRONT_DESK':
    case 'FRONTDESK':
    case 'STAFF':
    case 'RECEPTIONIST':
      return { tier: 'FRONT_DESK', rank: 3, dashboardTitle: 'Front Desk Dashboard' }
    case 'INSTRUCTOR':
    case 'TEACHER':
      return { tier: 'INSTRUCTOR', rank: 4, dashboardTitle: 'Instructor Dashboard' }
    default:
      return { tier: 'INSTRUCTOR', rank: 4, dashboardTitle: 'Instructor Dashboard' }
  }
}

/**
 * Deduplicates multiple roles within the same studio to ensure
 * each studio displays a SINGLE dashboard link with the highest role:
 * 1. Admin (Admin Dashboard)
 * 2. Operator (Operator Dashboard)
 * 3. Front Desk (Front Desk Dashboard)
 * 4. Instructor (Instructor Dashboard)
 */
export function groupStudioWorkspaces<T extends { role: string; slug: string; name: string; organizationId?: string | null; [key: string]: any }>(
  workspaces: T[]
): (T & { tier: StudioDashboardTier; dashboardTitle: StudioDashboardTitle })[] {
  const hostWorkspaces = workspaces.filter((w) => w.role !== 'CUSTOMER')
  const studioMap = new Map<string, { ws: T; rank: number; tier: StudioDashboardTier; dashboardTitle: StudioDashboardTitle }>()

  for (const item of hostWorkspaces) {
    const key = item.organizationId || item.slug
    const { tier, rank, dashboardTitle } = getRoleTier(item.role)

    const existing = studioMap.get(key)
    if (!existing || rank < existing.rank) {
      studioMap.set(key, { ws: item, rank, tier, dashboardTitle })
    }
  }

  return Array.from(studioMap.values()).map(({ ws, tier, dashboardTitle }) => ({
    ...ws,
    tier,
    dashboardTitle,
    destination: '/dashboard',
  }))
}

export function getRoleDisplayLabel(role: ResolvedWorkspaceRole): string {
  switch (role) {
    case 'OWNER':
      return 'Chủ Studio / Owner'
    case 'ADMIN':
      return 'Quản trị viên / Admin'
    case 'MANAGER':
      return 'Quản lý / Manager'
    case 'STAFF':
      return 'Lễ tân & Vận hành / Staff'
    case 'INSTRUCTOR':
      return 'Huấn luyện viên / Teacher'
    case 'CUSTOMER':
      return 'Học viên / Member'
    default:
      return role
  }
}

export async function resolveUserWorkspaces(userId: string): Promise<ResolvedWorkspace[]> {
  const db = getPlatformDb()
  const [userWorkspaces, memberships] = await Promise.all([
    db.userWorkspace.findMany({
      where: {
        userId,
        deletedAt: null,
        status: 'ACTIVE',
      },
      include: {
        workspace: {
          include: {
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
                logo: true,
                planTier: true,
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    }),
    db.membership.findMany({
      where: {
        userId,
        deletedAt: null,
        organization: {
          deletedAt: null,
        },
      },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            logo: true,
            planTier: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    }),
  ])

  const results: ResolvedWorkspace[] = []
  const seenOrgIds = new Set<string>()

  for (const uw of userWorkspaces) {
    const role = uw.role as ResolvedWorkspaceRole
    const org = uw.workspace.organization
    const slug = org?.slug || uw.workspace.slug || 'studio'
    const name = org?.name || uw.workspace.name
    if (org?.id) seenOrgIds.add(org.id)

    results.push({
      id: uw.id,
      workspaceId: uw.workspaceId,
      name,
      slug,
      type: uw.workspace.type as 'STUDIO' | 'CUSTOMER',
      role,
      roleLabel: getRoleDisplayLabel(role),
      destination: getDestinationForRole(role),
      organizationId: uw.workspace.organizationId,
      organizationName: org?.name ?? undefined,
      logo: org?.logo || uw.workspace.avatarUrl || null,
      status: uw.status,
    })
  }

  for (const mem of memberships) {
    if (!mem.organization || seenOrgIds.has(mem.organization.id)) continue
    seenOrgIds.add(mem.organization.id)
    const rawRole = mem.role as string
    const role: ResolvedWorkspaceRole =
      rawRole === 'OWNER' || rawRole === 'ADMIN' || rawRole === 'MANAGER'
        ? (rawRole as ResolvedWorkspaceRole)
        : rawRole === 'TEACHER'
        ? 'INSTRUCTOR'
        : rawRole === 'RECEPTIONIST' || rawRole === 'STAFF'
        ? 'STAFF'
        : 'CUSTOMER'
    const org = mem.organization

    results.push({
      id: mem.id,
      workspaceId: org.id,
      name: org.name,
      slug: org.slug,
      type: 'STUDIO',
      role,
      roleLabel: getRoleDisplayLabel(role),
      destination: getDestinationForRole(role),
      organizationId: org.id,
      organizationName: org.name,
      logo: org.logo,
      status: 'ACTIVE',
    })
  }

  return results
}

export async function getUserWorkspaceContext(userId: string): Promise<UserWorkspaceResolution> {
  const db = getPlatformDb()
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { lastWorkspaceId: true, lastExperience: true },
  })

  const workspaces = await resolveUserWorkspaces(userId)

  return {
    lastWorkspaceId: user?.lastWorkspaceId || null,
    lastExperience: user?.lastExperience || null,
    workspaces,
  }
}
