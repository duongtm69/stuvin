/**
 * apps/web/lib/workspace-utils.ts
 *
 * Role hierarchy and studio workspace grouping:
 * Ensures each studio displays a single dashboard link with the highest role:
 * 1. Admin (Admin Dashboard)
 * 2. Operator (Operator Dashboard)
 * 3. Front Desk (Front Desk Dashboard)
 * 4. Instructor (Instructor Dashboard)
 */

export type StudioDashboardTier = 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR'
export type StudioDashboardTitle = 'Admin Dashboard' | 'Operator Dashboard' | 'Front Desk Dashboard' | 'Instructor Dashboard'

export interface RoleTierInfo {
  tier: StudioDashboardTier
  rank: number
  dashboardTitle: StudioDashboardTitle
}

/**
 * Maps roles to hierarchy tiers:
 * 1. Admin (OWNER, ADMIN) -> Admin Dashboard
 * 2. Operator (OPERATOR, MANAGER) -> Operator Dashboard
 * 3. Front Desk (FRONT_DESK, STAFF, RECEPTIONIST) -> Front Desk Dashboard
 * 4. Instructor (INSTRUCTOR, TEACHER) -> Instructor Dashboard
 */
export function getRoleTier(role: string): RoleTierInfo {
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

export interface GroupedStudioWorkspace<T = any> {
  id: string
  workspaceId: string
  name: string
  slug: string
  type: 'STUDIO'
  highestRole: string
  tier: StudioDashboardTier
  dashboardTitle: StudioDashboardTitle
  destination: string
  organizationId: string | null
  organizationName?: string
  logo?: string | null
  status: string
  rawItem: T
}

/**
 * Deduplicates multiple roles within the same studio to ensure
 * each studio only displays a SINGLE dashboard link with the highest role:
 * - If user is Admin, Operator, Front Desk, Instructor -> Admin Dashboard
 * - If user is Operator, Front Desk, Instructor -> Operator Dashboard
 * - If user is Front Desk, Instructor -> Front Desk Dashboard
 * - If user is Instructor -> Instructor Dashboard
 */
export function groupStudioWorkspaces<T extends { role: string; slug: string; name: string; organizationId?: string | null; [key: string]: any }>(
  workspaces: T[]
): GroupedStudioWorkspace<T>[] {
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
    id: ws.id,
    workspaceId: ws.workspaceId || ws.id,
    name: ws.name,
    slug: ws.slug,
    type: 'STUDIO',
    highestRole: ws.role,
    tier,
    dashboardTitle,
    destination: '/dashboard',
    organizationId: ws.organizationId || null,
    organizationName: ws.organizationName || ws.name,
    logo: ws.logo || null,
    status: ws.status || 'ACTIVE',
    rawItem: ws,
  }))
}
