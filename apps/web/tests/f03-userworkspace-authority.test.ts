/**
 * apps/web/tests/f03-userworkspace-authority.test.ts
 *
 * STUVIN MASTER PRODUCTION AUDIT PROGRAM — DOMAIN 01: CORE FOUNDATION
 * Mission F03: UserWorkspace Non-Authority & Canonical RBAC Superiority Proof
 */

import { describe, it, expect } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import {
  getUserPermissions,
  requirePermission,
  ForbiddenError,
  checkPermission,
} from '@stuvin/auth'

const DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

const prisma = new PrismaClient({
  datasources: { db: { url: DB_URL } },
})

describe('F03 UserWorkspace Non-Authority & Canonical RBAC Superiority Proof', () => {
  const ts = Date.now()
  const orgId = `org_uw_proof_${ts}`

  it('1. User with UserWorkspace ADMIN but NO canonical Membership is completely DENIED (USERWORKSPACE_AUTHORIZATION_AUTHORITY = false)', async () => {
    // Create Organization and Workspace
    await prisma.organization.create({
      data: { id: orgId, name: 'UW Test Studio', slug: `uw-studio-${ts}` },
    })

    const workspace = await prisma.workspace.create({
      data: {
        id: `ws_${ts}`,
        name: 'UW Workspace',
        slug: `ws-slug-${ts}`,
        organizationId: orgId,
      },
    })

    // Create user with UserWorkspace row having ADMIN role
    const userOnlyWorkspace = await prisma.user.create({
      data: { id: `usr_uw_only_${ts}`, email: `uw_only_${ts}@test.local`, name: 'UW Only User' },
    })

    await prisma.userWorkspace.create({
      data: {
        userId: userOnlyWorkspace.id,
        workspaceId: workspace.id,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    })

    // Verify user has NO Membership in this organization
    const membership = await prisma.membership.findFirst({
      where: { userId: userOnlyWorkspace.id, organizationId: orgId },
    })
    expect(membership).toBeNull()

    // Authorization checks:
    // 1. getUserPermissions returns empty array
    const permissions = await getUserPermissions(userOnlyWorkspace.id, orgId)
    expect(permissions).toEqual([])

    // 2. checkPermission returns false
    const canManageSettings = await checkPermission(userOnlyWorkspace.id, orgId, 'settings.manage')
    expect(canManageSettings).toBe(false)

    // 3. requirePermission throws ForbiddenError
    await expect(requirePermission(userOnlyWorkspace.id, orgId, 'settings.manage')).rejects.toThrow(ForbiddenError)
    await expect(requirePermission(userOnlyWorkspace.id, orgId, 'team.manage')).rejects.toThrow(ForbiddenError)
    await expect(requirePermission(userOnlyWorkspace.id, orgId, 'finance.view')).rejects.toThrow(ForbiddenError)
  })

  it('2. User with UserWorkspace ADMIN and Membership FRONT_DESK: canonical Membership strictly wins', async () => {
    const workspace = await prisma.workspace.findFirst({
      where: { organizationId: orgId },
    })
    expect(workspace).not.toBeNull()

    const frontDeskUser = await prisma.user.create({
      data: { id: `usr_fd_${ts}`, email: `frontdesk_${ts}@test.local`, name: 'Front Desk User' },
    })

    // Conflicting UserWorkspace says ADMIN
    await prisma.userWorkspace.create({
      data: {
        userId: frontDeskUser.id,
        workspaceId: workspace!.id,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    })

    // Canonical Membership says FRONT_DESK
    await prisma.membership.create({
      data: {
        userId: frontDeskUser.id,
        organizationId: orgId,
        role: 'FRONT_DESK',
      },
    })

    // 1. Allowed FRONT_DESK permissions work
    const canCheckIn = await checkPermission(frontDeskUser.id, orgId, 'attendance.write')
    expect(canCheckIn).toBe(true)

    // 2. Privileged ADMIN permissions from UserWorkspace are strictly DENIED
    const canManageOrg = await checkPermission(frontDeskUser.id, orgId, 'org.admin')
    expect(canManageOrg).toBe(false)
    const canManageSettings = await checkPermission(frontDeskUser.id, orgId, 'settings.manage')
    expect(canManageSettings).toBe(false)

    await expect(requirePermission(frontDeskUser.id, orgId, 'settings.manage')).rejects.toThrow(ForbiddenError)
    await expect(requirePermission(frontDeskUser.id, orgId, 'org.admin')).rejects.toThrow(ForbiddenError)
  })
})
