import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import {
  resolveUserWorkspaces,
  getDestinationForRole,
  getRoleDisplayLabel,
  checkPermission,
  groupStudioWorkspaces,
} from '@stuvin/auth'
import { platformPrisma } from '@stuvin/db'

const suffix = randomUUID().slice(0, 12)
const organizationId = `p14_identity_${suffix}`
const multiUserId = `p14_multi_${suffix}`
const founderUserId = `p14_founder_${suffix}`
const customerUserId = `p14_customer_${suffix}`
const ownerWorkspaceId = `p14_owner_workspace_${suffix}`
const instructorWorkspaceId = `p14_instructor_workspace_${suffix}`
const customerWorkspaceId = `p14_customer_workspace_${suffix}`

describe('STUVIN P1.4 — Unified Identity & Multi-Experience Platform Acceptance Suite', () => {
  beforeAll(async () => {
    await platformPrisma.organization.create({
      data: { id: organizationId, name: 'P1.4 Identity Studio', slug: `p14-identity-${suffix}` },
    })
    await platformPrisma.user.createMany({
      data: [
        { id: multiUserId, name: 'Multi Role Member', email: `p14-multi-${suffix}@example.invalid` },
        { id: founderUserId, name: 'Studio Founder', email: `p14-founder-${suffix}@example.invalid` },
        { id: customerUserId, name: 'Customer Only', email: `p14-customer-${suffix}@example.invalid` },
      ],
    })
    await platformPrisma.workspace.createMany({
      data: [
        { id: ownerWorkspaceId, organizationId, name: 'Owner Studio', slug: `p14-owner-${suffix}`, type: 'STUDIO' },
        { id: instructorWorkspaceId, organizationId, name: 'Instructor Studio', slug: `p14-instructor-${suffix}`, type: 'STUDIO' },
        { id: customerWorkspaceId, organizationId, name: 'Customer Portal', slug: `p14-customer-${suffix}`, type: 'CUSTOMER' },
      ],
    })
    await platformPrisma.userWorkspace.createMany({
      data: [
        { userId: multiUserId, workspaceId: ownerWorkspaceId, role: 'OWNER' },
        { userId: multiUserId, workspaceId: instructorWorkspaceId, role: 'INSTRUCTOR' },
        { userId: multiUserId, workspaceId: customerWorkspaceId, role: 'CUSTOMER' },
        { userId: founderUserId, workspaceId: ownerWorkspaceId, role: 'OWNER' },
        { userId: founderUserId, workspaceId: customerWorkspaceId, role: 'CUSTOMER' },
        { userId: customerUserId, workspaceId: customerWorkspaceId, role: 'CUSTOMER' },
      ],
    })
    await platformPrisma.membership.create({
      data: { userId: founderUserId, organizationId, role: 'ADMIN' },
    })
  }, 30_000)

  afterAll(async () => {
    await platformPrisma.organization.deleteMany({ where: { id: organizationId } })
    await platformPrisma.user.deleteMany({
      where: { id: { in: [multiUserId, founderUserId, customerUserId] } },
    })
  }, 30_000)

  describe('1. Destination & Role Resolver Mapping', () => {
    it('maps all studio roles (OWNER, ADMIN, MANAGER, STAFF, INSTRUCTOR) to /dashboard', () => {
      expect(getDestinationForRole('OWNER')).toBe('/dashboard')
      expect(getDestinationForRole('ADMIN')).toBe('/dashboard')
      expect(getDestinationForRole('MANAGER')).toBe('/dashboard')
      expect(getDestinationForRole('STAFF')).toBe('/dashboard')
      expect(getDestinationForRole('INSTRUCTOR')).toBe('/dashboard')
    })

    it('maps CUSTOMER to /customer/dashboard', () => {
      expect(getDestinationForRole('CUSTOMER')).toBe('/customer/dashboard')
    })

    it('provides human-readable Vietnamese role display labels', () => {
      expect(getRoleDisplayLabel('OWNER')).toContain('Owner')
      expect(getRoleDisplayLabel('CUSTOMER')).toContain('Học viên')
      expect(getRoleDisplayLabel('INSTRUCTOR')).toContain('Huấn luyện viên')
      expect(getRoleDisplayLabel('STAFF')).toContain('Lễ tân')
    })

    it('resolves studio role tier hierarchy and single dashboard link per studio', () => {
      // 1. Admin + Operator + Front Desk + Instructor -> Admin Dashboard
      const allRoles = [
        { role: 'INSTRUCTOR', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'STAFF', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'MANAGER', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'ADMIN', slug: 'pilot-studio', name: 'Pilot Studio' },
      ]
      const [g1Item] = groupStudioWorkspaces(allRoles)
      expect(g1Item).toBeDefined()
      expect(g1Item?.tier).toBe('ADMIN')
      expect(g1Item?.dashboardTitle).toBe('Admin Dashboard')

      // 2. Operator + Front Desk + Instructor -> Operator Dashboard
      const opRoles = [
        { role: 'INSTRUCTOR', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'STAFF', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'MANAGER', slug: 'pilot-studio', name: 'Pilot Studio' },
      ]
      const [g2Item] = groupStudioWorkspaces(opRoles)
      expect(g2Item).toBeDefined()
      expect(g2Item?.tier).toBe('OPERATOR')
      expect(g2Item?.dashboardTitle).toBe('Operator Dashboard')

      // 3. Front Desk + Instructor -> Front Desk Dashboard
      const staffRoles = [
        { role: 'INSTRUCTOR', slug: 'pilot-studio', name: 'Pilot Studio' },
        { role: 'STAFF', slug: 'pilot-studio', name: 'Pilot Studio' },
      ]
      const [g3Item] = groupStudioWorkspaces(staffRoles)
      expect(g3Item).toBeDefined()
      expect(g3Item?.tier).toBe('FRONT_DESK')
      expect(g3Item?.dashboardTitle).toBe('Front Desk Dashboard')

      // 4. Instructor only -> Instructor Dashboard
      const instRoles = [
        { role: 'INSTRUCTOR', slug: 'pilot-studio', name: 'Pilot Studio' },
      ]
      const [g4Item] = groupStudioWorkspaces(instRoles)
      expect(g4Item).toBeDefined()
      expect(g4Item?.tier).toBe('INSTRUCTOR')
      expect(g4Item?.dashboardTitle).toBe('Instructor Dashboard')
    })
  })

  describe('2. Multi-Role User Workspace Resolution', () => {
    it('resolves multi-role user workspaces correctly', async () => {
      const workspaces = await resolveUserWorkspaces(multiUserId)
      expect(workspaces).toHaveLength(3)
      expect(workspaces.map((w) => w.role).sort()).toEqual(['CUSTOMER', 'INSTRUCTOR', 'OWNER'])
      expect(workspaces.map((w) => w.destination)).toContain('/dashboard')
      expect(workspaces.map((w) => w.destination)).toContain('/customer/dashboard')
    }, 15_000)

    it('resolves Founder account with both OWNER and CUSTOMER workspaces', async () => {
      const workspaces = await resolveUserWorkspaces(founderUserId)
      expect(workspaces.map((w) => w.role).sort()).toEqual(['CUSTOMER', 'OWNER'])
    }, 15_000)
  })

  describe('3. Permission Isolation Across Roles', () => {
    it('Owner has full studio permissions (*)', async () => {
      expect(await checkPermission(founderUserId, organizationId, 'finance.read')).toBe(true)
    }, 15_000)

    it('Customer role does NOT have finance/billing write access', async () => {
      expect(await checkPermission(customerUserId, organizationId, 'finance.write')).toBe(false)
    }, 15_000)
  })
})
