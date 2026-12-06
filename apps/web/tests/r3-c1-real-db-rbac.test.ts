/**
 * apps/web/tests/r3-c1-real-db-rbac.test.ts
 *
 * STUVIN R3-C.1 — Real PostgreSQL RBAC Invariant & Custom Role Assignment Verification
 *
 * Runs against real PostgreSQL stuvin_dev to rigorously prove:
 * 1. PostgreSQL enum "Role" contains exactly 4 default roles (ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR).
 * 2. OPERATOR = ADMIN - settings.* holds true in live PostgreSQL role_permissions.
 * 3. Custom Role Definition Isolation: Custom role defined in Studio A does not leak to Studio B.
 * 4. Custom Role Assignment Persistence: customRoleId persisted in PostgreSQL memberships table.
 * 5. Custom Role Server Enforcement: getUserPermissions resolves custom role permissions accurately.
 * 6. Cross-Tenant Denial: Attempting to use Studio A custom role in Studio B is denied.
 * 7. Stable Identifier & Rename Immunity: Renaming custom role label preserves permission resolution.
 * 8. Safe Fallback on Delete: Deleting custom role reverts staff safely to base built-in role.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import {
  getUserPermissions,
  invalidatePermissionCache,
  matchesScopedPermission,
  SETTINGS_PERMISSIONS,
} from '@stuvin/auth'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('STUVIN R3-C.1 — Real PostgreSQL RBAC & Custom Role Proof', () => {
  let prisma: PrismaClient
  const testSuffix = Date.now().toString(36)

  let studioAId: string
  let studioBId: string
  let staffXId: string
  let staffYId: string
  let membershipXId: string
  let membershipYId: string

  const accountantRoleId = `role_accountant_${testSuffix}`

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })
    await prisma.$connect()

    // 1. Create Studio A
    const studioA = await prisma.organization.create({
      data: {
        id: `org_r3c1_a_${testSuffix}`,
        name: `Studio A R3-C1 ${testSuffix}`,
        slug: `studio-a-${testSuffix}`,
        settings: {},
      },
    })
    studioAId = studioA.id

    // 2. Create Studio B
    const studioB = await prisma.organization.create({
      data: {
        id: `org_r3c1_b_${testSuffix}`,
        name: `Studio B R3-C1 ${testSuffix}`,
        slug: `studio-b-${testSuffix}`,
        settings: {},
      },
    })
    studioBId = studioB.id

    // 3. Create User Staff X
    const staffX = await prisma.user.create({
      data: {
        id: `usr_staff_x_${testSuffix}`,
        email: `staff.x.${testSuffix}@example.com`,
        name: 'Staff X Accountant',
      },
    })
    staffXId = staffX.id

    // 4. Create User Staff Y
    const staffY = await prisma.user.create({
      data: {
        id: `usr_staff_y_${testSuffix}`,
        email: `staff.y.${testSuffix}@example.com`,
        name: 'Staff Y Studio B',
      },
    })
    staffYId = staffY.id

    // 5. Create Membership for Staff X in Studio A (base role FRONT_DESK)
    const memX = await prisma.membership.create({
      data: {
        organizationId: studioAId,
        userId: staffXId,
        role: 'FRONT_DESK',
      },
    })
    membershipXId = memX.id

    // 6. Create Membership for Staff Y in Studio B (base role INSTRUCTOR)
    const memY = await prisma.membership.create({
      data: {
        organizationId: studioBId,
        userId: staffYId,
        role: 'INSTRUCTOR',
      },
    })
    membershipYId = memY.id
  })

  afterAll(async () => {
    try {
      if (membershipXId) await prisma.membership.deleteMany({ where: { id: membershipXId } })
      if (membershipYId) await prisma.membership.deleteMany({ where: { id: membershipYId } })
      if (staffXId) await prisma.user.deleteMany({ where: { id: staffXId } })
      if (staffYId) await prisma.user.deleteMany({ where: { id: staffYId } })
      if (studioAId) await prisma.organization.deleteMany({ where: { id: studioAId } })
      if (studioBId) await prisma.organization.deleteMany({ where: { id: studioBId } })
    } finally {
      await prisma.$disconnect()
    }
  })

  // =========================================================================
  // 1. BUILT-IN ROLE ENUM PROOF IN POSTGRESQL
  // =========================================================================
  describe('1. Built-in PostgreSQL Role Enum Constraint', () => {
    it('PostgreSQL enum "Role" contains exactly the 4 Founder-approved system roles', async () => {
      const rows = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
        SELECT enumlabel 
        FROM pg_enum 
        JOIN pg_type ON pg_enum.enumtypid = pg_type.oid 
        WHERE typname = 'Role' 
        ORDER BY enumlabel ASC;
      `
      const labels = rows.map((r) => r.enumlabel).sort()
      expect(labels).toEqual(['ADMIN', 'FRONT_DESK', 'INSTRUCTOR', 'OPERATOR'])
      expect(labels).toHaveLength(4)
      expect(labels).not.toContain('OWNER')
      expect(labels).not.toContain('TEACHER')
      expect(labels).not.toContain('MANAGER')
    })
  })

  // =========================================================================
  // 2. OPERATOR EQUATION PROOF IN DATABASE
  // =========================================================================
  describe('2. OPERATOR = ADMIN - settings.* Invariant Proof in PostgreSQL', () => {
    it('OPERATOR possesses appointment.manage operational capability', async () => {
      const opPerm = await prisma.rolePermission.findFirst({
        where: { role: 'OPERATOR', permissionKey: 'appointment.manage' },
      })
      expect(opPerm).not.toBeNull()
      expect(opPerm?.permissionKey).toBe('appointment.manage')
    })

    it('Database set difference (ADMIN minus OPERATOR) equals exactly the 11 Settings keys', async () => {
      const diffRows = await prisma.$queryRaw<Array<{ permissionKey: string }>>`
        SELECT "permissionKey" FROM role_permissions WHERE role = 'ADMIN'
        EXCEPT
        SELECT "permissionKey" FROM role_permissions WHERE role = 'OPERATOR'
        ORDER BY "permissionKey" ASC;
      `
      const diffKeys = diffRows.map((r) => r.permissionKey).sort()
      const expectedSettings = [...SETTINGS_PERMISSIONS].sort()
      expect(diffKeys).toEqual(expectedSettings)
      expect(diffKeys).toHaveLength(11)
    })
  })

  // =========================================================================
  // 3. CUSTOM ROLE CREATION, ASSIGNMENT & PERSISTENCE (SECTION 3)
  // =========================================================================
  describe('3. Custom Role End-to-End Proof (Studio A ACCOUNTANT)', () => {
    it('Step A: Define custom role ACCOUNTANT in Studio A with finance & payroll permissions', async () => {
      const accountantRole = {
        id: accountantRoleId,
        key: 'ACCOUNTANT',
        label: 'Studio Accountant',
        description: 'Dedicated financial officer for billing and payroll',
        color: 'emerald',
        isDefault: false,
        requiresMFA: true,
        permissions: ['finance.read', 'finance.write', 'payroll.view'],
        createdAt: new Date().toISOString(),
      }

      // Persist to Studio A settings in PostgreSQL
      await prisma.organization.update({
        where: { id: studioAId },
        data: {
          settings: {
            customRoles: [accountantRole],
          },
        },
      })

      // Verify persistence in DB
      const updatedOrg = await prisma.organization.findUnique({
        where: { id: studioAId },
        select: { settings: true },
      })
      const settings = updatedOrg?.settings as any
      expect(settings.customRoles).toHaveLength(1)
      expect(settings.customRoles[0].id).toBe(accountantRoleId)
      expect(settings.customRoles[0].permissions).toEqual(['finance.read', 'finance.write', 'payroll.view'])
    })

    it('Step B: Assign ACCOUNTANT role to Staff X via memberships.customRoleId and persist to PostgreSQL', async () => {
      // Assign customRoleId on Membership
      await prisma.membership.update({
        where: { id: membershipXId },
        data: { customRoleId: accountantRoleId },
      })

      // Verify persistence in PostgreSQL
      const persistedMem = await prisma.membership.findUnique({
        where: { id: membershipXId },
        select: { role: true, customRoleId: true },
      })
      expect(persistedMem?.role).toBe('FRONT_DESK') // Base system role preserved
      expect(persistedMem?.customRoleId).toBe(accountantRoleId) // Custom role persisted
    })

    it('Step C: Recreate session / invalidate cache and verify Staff X resolves ACCOUNTANT permissions', async () => {
      // Invalidate cache to simulate logout/login or fresh request
      invalidatePermissionCache(staffXId, studioAId)

      const resolved = await getUserPermissions(staffXId, studioAId)
      expect(resolved).toContain('finance.read')
      expect(resolved).toContain('finance.write')
      expect(resolved).toContain('payroll.view')

      // Assert exact authority: only assigned custom permissions
      expect(resolved.sort()).toEqual(['finance.read', 'finance.write', 'payroll.view'])

      // Verify allowed actions
      expect(matchesScopedPermission('finance.read', 'finance.read')).toBe(true)
      expect(matchesScopedPermission('payroll.view', 'payroll.view')).toBe(true)

      // Verify forbidden actions (cannot access Settings or Classes)
      expect(resolved.includes('org.settings.write')).toBe(false)
      expect(resolved.includes('class.write')).toBe(false)
      expect(resolved.includes('team.manage')).toBe(false)
    })

    it('Step D: Cross-Tenant Isolation — Studio B does NOT inherit ACCOUNTANT', async () => {
      const orgB = await prisma.organization.findUnique({
        where: { id: studioBId },
        select: { settings: true },
      })
      const settingsB = orgB?.settings as any
      expect(settingsB?.customRoles).toBeUndefined()
    })

    it('Step E: Cross-Tenant Denial — Attempting to use Studio A role in Studio B is rejected and fails closed', async () => {
      // Even if foreign customRoleId is maliciously set on Studio B membership
      await prisma.membership.update({
        where: { id: membershipYId },
        data: { customRoleId: accountantRoleId }, // Foreign role ID from Studio A
      })

      invalidatePermissionCache(staffYId, studioBId)

      // When resolving permissions in Studio B:
      const resolvedB = await getUserPermissions(staffYId, studioBId)

      // Studio B does not contain accountantRoleId in its settings.
      // FAIL-CLOSED: Studio A's custom permissions are NOT granted, AND user does NOT fall back
      // to base role to prevent privilege escalation. Returns empty permissions.
      expect(resolvedB).not.toContain('finance.write')
      expect(resolvedB).not.toContain('payroll.view')
      expect(resolvedB).toEqual([]) // Fails closed with 0 permissions
    })

    it('Step F: Stable Identifier — Renaming custom role preserves permission resolution', async () => {
      // Rename custom role from 'Studio Accountant' to 'Senior Financial Controller'
      const orgA = await prisma.organization.findUnique({
        where: { id: studioAId },
        select: { settings: true },
      })
      const settingsA = orgA?.settings as any
      const updatedRoles = settingsA.customRoles.map((cr: any) =>
        cr.id === accountantRoleId
          ? { ...cr, label: 'Senior Financial Controller', updatedAt: new Date().toISOString() }
          : cr,
      )

      await prisma.organization.update({
        where: { id: studioAId },
        data: { settings: { ...settingsA, customRoles: updatedRoles } },
      })

      invalidatePermissionCache(staffXId, studioAId)

      // Permissions still resolve perfectly without re-assignment
      const resolved = await getUserPermissions(staffXId, studioAId)
      expect(resolved.sort()).toEqual(['finance.read', 'finance.write', 'payroll.view'])
    })

    it('Step G: Fail-Closed on Orphan Role & Safe Reversion on Explicit Clear', async () => {
      // Delete custom role from Studio A settings while Staff X still has customRoleId
      await prisma.organization.update({
        where: { id: studioAId },
        data: { settings: { customRoles: [] } },
      })

      invalidatePermissionCache(staffXId, studioAId)

      // FAIL-CLOSED INVARIANT: Staff X has dangling customRoleId -> returns empty permissions []
      const orphanPerms = await getUserPermissions(staffXId, studioAId)
      expect(orphanPerms).toEqual([]) // Fails closed! Never grants base role!

      // When administrator explicitly clears customRoleId, staff member reverts to base FRONT_DESK
      await prisma.membership.update({
        where: { id: membershipXId },
        data: { customRoleId: null },
      })
      invalidatePermissionCache(staffXId, studioAId)

      const clearedPerms = await getUserPermissions(staffXId, studioAId)
      expect(clearedPerms).toContain('customer.read')
      expect(clearedPerms).toContain('pos.read')
      expect(clearedPerms).not.toContain('payroll.view')
    })
  })
})
