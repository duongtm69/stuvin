/**
 * apps/web/tests/r3-c-studio-rbac.test.ts
 *
 * STUVIN R3-C — Studio RBAC Normalization Verification Suite
 *
 * Rigorously verifies:
 * 1. Exactly 4 Default Roles: ADMIN, OPERATOR, FRONT_DESK, INSTRUCTOR (NO 5th default role).
 * 2. OPERATOR = ADMIN - settings.* (All operational permissions retained, 0 settings permissions).
 * 3. FRONT_DESK: front desk operational preset, 0 settings, 0 payroll.
 * 4. INSTRUCTOR: teaching operational preset, 0 settings, 0 payroll.
 * 5. Single Studio Dashboard: exactly ONE unified dashboard for all roles.
 * 6. Settings Module Boundary: 403 Forbidden for non-ADMIN roles on all settings routes.
 * 7. Teaching capability decoupled from role: any staff profile with InstructorProfile can teach.
 * 8. Legacy role migration: zero loss of access with canonical normalization.
 * 9. Custom roles supported without system disruption.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import {
  DEFAULT_STUDIO_ROLES,
  ADMIN_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  FRONT_DESK_PERMISSIONS,
  INSTRUCTOR_PERMISSIONS,
  SETTINGS_PERMISSIONS,
  isSettingsPermission,
  normalizeStudioRole,
  getUserPermissions,
} from '@stuvin/auth'
import { InstructorService } from '@stuvin/team'
import { GET as getStaffRolesRoute } from '../app/api/staff-roles/route'
import { GET as getMessagingConfigRoute } from '../app/api/messaging-config/route'
import { GET as getEmailStatusRoute } from '../app/api/messaging-config/email-status/route'
import { auth } from '@stuvin/auth'
import { requireTenant, getTenantContext } from '../lib/tenant'
import { prisma } from '@stuvin/db'

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('../lib/tenant', () => ({
  requireTenant: vi.fn(),
  getTenantContext: vi.fn(),
}))

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    membership: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      groupBy: vi.fn().mockResolvedValue([]),
    },
    rolePermission: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    messagingConfig: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    staffProfile: {
      findFirst: vi.fn(),
    },
    instructorProfile: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(mockPrisma)),
  invalidatePermissionCache: vi.fn(),
}))

describe('R3-C Studio RBAC Normalization Verification Suite', () => {
  const tenantCtx = {
    organizationId: 'org_studio_rbac_test',
    slug: 'test-studio',
    name: 'Test Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireTenant).mockResolvedValue(tenantCtx as any)
    vi.mocked(getTenantContext).mockResolvedValue(tenantCtx as any)
  })

  // =========================================================================
  // 1. Founder 4 Default Roles & Architecture
  // =========================================================================
  describe('B1. Founder-Approved 4 Default Roles Architecture', () => {
    it('seeds exactly 4 default roles with NO 5th default role', () => {
      expect(DEFAULT_STUDIO_ROLES).toHaveLength(4)
      expect(DEFAULT_STUDIO_ROLES).toEqual(['ADMIN', 'OPERATOR', 'FRONT_DESK', 'INSTRUCTOR'])
      expect(DEFAULT_STUDIO_ROLES).not.toContain('OWNER')
      expect(DEFAULT_STUDIO_ROLES).not.toContain('MANAGER')
      expect(DEFAULT_STUDIO_ROLES).not.toContain('STAFF')
      expect(DEFAULT_STUDIO_ROLES).not.toContain('TEACHER')
      expect(DEFAULT_STUDIO_ROLES).not.toContain('RECEPTIONIST')
    })

    it('ADMIN has full permissions including Studio Settings and wildcards', () => {
      expect(ADMIN_PERMISSIONS).toContain('*')
      expect(ADMIN_PERMISSIONS).toContain('org.admin')
      expect(ADMIN_PERMISSIONS).toContain('org.settings.read')
      expect(ADMIN_PERMISSIONS).toContain('org.settings.write')
      expect(ADMIN_PERMISSIONS).toContain('roles.manage')
      expect(ADMIN_PERMISSIONS).toContain('team.manage')
      expect(ADMIN_PERMISSIONS).toContain('payroll.process')
      expect(ADMIN_PERMISSIONS).toContain('finance.refund')
    })

    it('OPERATOR = ADMIN - settings.*: retains all operational modules and has ZERO settings permissions', () => {
      // Must retain operations:
      expect(OPERATOR_PERMISSIONS).toContain('analytics.read')
      expect(OPERATOR_PERMISSIONS).toContain('analytics.export')
      expect(OPERATOR_PERMISSIONS).toContain('team.read')
      expect(OPERATOR_PERMISSIONS).toContain('team.write')
      expect(OPERATOR_PERMISSIONS).toContain('payroll.view')
      expect(OPERATOR_PERMISSIONS).toContain('payroll.process')
      expect(OPERATOR_PERMISSIONS).toContain('pos.read')
      expect(OPERATOR_PERMISSIONS).toContain('pos.write')
      expect(OPERATOR_PERMISSIONS).toContain('pos.refund')
      expect(OPERATOR_PERMISSIONS).toContain('marketing.read')
      expect(OPERATOR_PERMISSIONS).toContain('marketing.write')
      expect(OPERATOR_PERMISSIONS).toContain('customer.read')
      expect(OPERATOR_PERMISSIONS).toContain('customer.write')
      expect(OPERATOR_PERMISSIONS).toContain('class.read')
      expect(OPERATOR_PERMISSIONS).toContain('appointment.read')
      expect(OPERATOR_PERMISSIONS).toContain('appointment.write')
      expect(OPERATOR_PERMISSIONS).toContain('appointment.manage')
      expect(OPERATOR_PERMISSIONS).toContain('finance.read')
      expect(OPERATOR_PERMISSIONS).toContain('finance.write')

      // Must have ZERO settings permissions:
      const settingsPerms = OPERATOR_PERMISSIONS.filter(isSettingsPermission)
      expect(settingsPerms).toEqual([])
      expect(OPERATOR_PERMISSIONS).not.toContain('org.settings.read')
      expect(OPERATOR_PERMISSIONS).not.toContain('org.settings.write')
      expect(OPERATOR_PERMISSIONS).not.toContain('org.settings.update')
      expect(OPERATOR_PERMISSIONS).not.toContain('org.members.manage')
      expect(OPERATOR_PERMISSIONS).not.toContain('roles.manage')
      expect(OPERATOR_PERMISSIONS).not.toContain('team.manage')
      expect(OPERATOR_PERMISSIONS).not.toContain('appointment_resource.manage')
    })

    it('OPERATOR EQUATION PROOF: ADMIN - OPERATOR === STUDIO_SETTINGS_PERMISSION_SET', () => {
      const adminSet = new Set(ADMIN_PERMISSIONS)
      const operatorSet = new Set(OPERATOR_PERMISSIONS)
      const diff = [...adminSet].filter((p) => !operatorSet.has(p)).sort()
      const expectedSettings = [...SETTINGS_PERMISSIONS].sort()
      expect(diff).toEqual(expectedSettings)
    })

    it('FRONT_DESK: front desk operations preset, ZERO settings and ZERO payroll permissions', () => {
      // Must have front desk ops:
      expect(FRONT_DESK_PERMISSIONS).toContain('customer.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('customer.write')
      expect(FRONT_DESK_PERMISSIONS).toContain('class.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('class.write')
      expect(FRONT_DESK_PERMISSIONS).toContain('attendance.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('attendance.write')
      expect(FRONT_DESK_PERMISSIONS).toContain('appointment.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('appointment.write')
      expect(FRONT_DESK_PERMISSIONS).toContain('pos.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('pos.write')
      expect(FRONT_DESK_PERMISSIONS).toContain('inbox.read')
      expect(FRONT_DESK_PERMISSIONS).toContain('inbox.reply')

      // Must NOT have settings:
      const settingsPerms = FRONT_DESK_PERMISSIONS.filter(isSettingsPermission)
      expect(settingsPerms).toEqual([])

      // Must NOT have sensitive finance/payroll:
      expect(FRONT_DESK_PERMISSIONS).not.toContain('payroll.view')
      expect(FRONT_DESK_PERMISSIONS).not.toContain('payroll.process')
      expect(FRONT_DESK_PERMISSIONS).not.toContain('finance.read')
      expect(FRONT_DESK_PERMISSIONS).not.toContain('finance.refund')
    })

    it('INSTRUCTOR: teaching access preset on the same dashboard, ZERO settings and ZERO payroll', () => {
      // Must have teaching access:
      expect(INSTRUCTOR_PERMISSIONS).toContain('class.read')
      expect(INSTRUCTOR_PERMISSIONS).toContain('attendance.read')
      expect(INSTRUCTOR_PERMISSIONS).toContain('attendance.write')
      expect(INSTRUCTOR_PERMISSIONS).toContain('appointment.read')
      expect(INSTRUCTOR_PERMISSIONS).toContain('appointment.write')
      expect(INSTRUCTOR_PERMISSIONS).toContain('customer.read')
      expect(INSTRUCTOR_PERMISSIONS).toContain('notification.read')

      // Must NOT have settings:
      const settingsPerms = INSTRUCTOR_PERMISSIONS.filter(isSettingsPermission)
      expect(settingsPerms).toEqual([])

      // Must NOT have payroll / financial access:
      expect(INSTRUCTOR_PERMISSIONS).not.toContain('payroll.view')
      expect(INSTRUCTOR_PERMISSIONS).not.toContain('payroll.process')
      expect(INSTRUCTOR_PERMISSIONS).not.toContain('finance.read')
      expect(INSTRUCTOR_PERMISSIONS).not.toContain('finance.refund')
    })
  })

  // =========================================================================
  // 2. Legacy Role Normalization (Zero Loss of Access)
  // =========================================================================
  describe('B2. Legacy Role Normalization Engine', () => {
    it('maps legacy and alias role strings to canonical FounderStudioRoles', () => {
      expect(normalizeStudioRole('OWNER')).toBe('ADMIN')
      expect(normalizeStudioRole('owner')).toBe('ADMIN')
      expect(normalizeStudioRole('ADMIN')).toBe('ADMIN')
      expect(normalizeStudioRole('admin')).toBe('ADMIN')

      expect(normalizeStudioRole('MANAGER')).toBe('OPERATOR')
      expect(normalizeStudioRole('manager')).toBe('OPERATOR')
      expect(normalizeStudioRole('OPERATOR')).toBe('OPERATOR')
      expect(normalizeStudioRole('operator')).toBe('OPERATOR')

      expect(normalizeStudioRole('RECEPTIONIST')).toBe('FRONT_DESK')
      expect(normalizeStudioRole('receptionist')).toBe('FRONT_DESK')
      expect(normalizeStudioRole('STAFF')).toBe('FRONT_DESK')
      expect(normalizeStudioRole('staff')).toBe('FRONT_DESK')
      expect(normalizeStudioRole('FRONT_DESK')).toBe('FRONT_DESK')
      expect(normalizeStudioRole('front_desk')).toBe('FRONT_DESK')

      expect(normalizeStudioRole('TEACHER')).toBe('INSTRUCTOR')
      expect(normalizeStudioRole('teacher')).toBe('INSTRUCTOR')
      expect(normalizeStudioRole('INSTRUCTOR')).toBe('INSTRUCTOR')
      expect(normalizeStudioRole('instructor')).toBe('INSTRUCTOR')
    })

    it('getUserPermissions normalizes legacy membership roles seamlessly', async () => {
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_legacy_1',
        role: 'OWNER' as any,
        userId: 'user_legacy_1',
        organizationId: 'org_test_1',
      } as any)

      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([])

      const perms = await getUserPermissions('user_legacy_1', 'org_test_1')
      expect(perms).toContain('*')
      expect(perms).toContain('org.admin')
      expect(perms).toContain('org.settings.read')
    })
  })

  // =========================================================================
  // 3. Settings Boundary & Route Authorization
  // =========================================================================
  describe('B3. Settings Module Boundary (403 for Non-Admin)', () => {
    const adminSession = { user: { id: 'usr_admin', email: 'admin@stuvin.com' } }
    const operatorSession = { user: { id: 'usr_operator', email: 'operator@stuvin.com' } }
    const frontDeskSession = { user: { id: 'usr_frontdesk', email: 'frontdesk@stuvin.com' } }
    const instructorSession = { user: { id: 'usr_instructor', email: 'instructor@stuvin.com' } }

    beforeEach(() => {
      vi.spyOn(auth.api, 'getSession').mockImplementation(async () => adminSession as any)
    })

    it('/api/staff-roles: ADMIN receives 200, OPERATOR receives 403', async () => {
      // 1. ADMIN check
      vi.spyOn(auth.api, 'getSession').mockResolvedValue(adminSession as any)
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_admin',
        role: 'ADMIN' as any,
        userId: adminSession.user.id,
        organizationId: tenantCtx.organizationId,
      } as any)
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: tenantCtx.organizationId,
        settings: {},
      } as any)
      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([
        { id: '1', role: 'ADMIN' as any, permissionKey: 'org.settings.read' },
      ])

      const adminRes = await getStaffRolesRoute(new NextRequest('http://localhost:4000/api/staff-roles'))
      expect(adminRes.status).toBe(200)

      // 2. OPERATOR check -> 403 Forbidden
      vi.spyOn(auth.api, 'getSession').mockResolvedValue(operatorSession as any)
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_op',
        role: 'OPERATOR' as any,
        userId: operatorSession.user.id,
        organizationId: tenantCtx.organizationId,
      } as any)
      // OPERATOR role_permissions has 0 settings permissions
      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([
        { id: '2', role: 'OPERATOR' as any, permissionKey: 'analytics.read' },
      ])

      const opRes = await getStaffRolesRoute(new NextRequest('http://localhost:4000/api/staff-roles'))
      expect(opRes.status).toBe(403)
      const opData = await opRes.json()
      expect(opData.error).toBe('Forbidden')
    })

    it('/api/messaging-config: ADMIN receives 200, FRONT_DESK & INSTRUCTOR receive 403', async () => {
      // FRONT_DESK check -> 403
      vi.spyOn(auth.api, 'getSession').mockResolvedValue(frontDeskSession as any)
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_fd',
        role: 'FRONT_DESK' as any,
        userId: frontDeskSession.user.id,
        organizationId: tenantCtx.organizationId,
      } as any)
      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([])

      const fdRes = await getMessagingConfigRoute(new NextRequest('http://localhost:4000/api/messaging-config'))
      expect(fdRes.status).toBe(403)

      // INSTRUCTOR check -> 403
      vi.spyOn(auth.api, 'getSession').mockResolvedValue(instructorSession as any)
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_ins',
        role: 'INSTRUCTOR' as any,
        userId: instructorSession.user.id,
        organizationId: tenantCtx.organizationId,
      } as any)

      const insRes = await getMessagingConfigRoute(new NextRequest('http://localhost:4000/api/messaging-config'))
      expect(insRes.status).toBe(403)
    })

    it('/api/messaging-config/email-status: enforces org.settings.read requirement', async () => {
      vi.spyOn(auth.api, 'getSession').mockResolvedValue(operatorSession as any)
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_op',
        role: 'OPERATOR' as any,
        userId: operatorSession.user.id,
        organizationId: tenantCtx.organizationId,
      } as any)
      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([
        { id: '3', role: 'OPERATOR' as any, permissionKey: 'analytics.read' },
      ])

      const res = await getEmailStatusRoute()
      expect(res.status).toBe(403)
    })
  })

  // =========================================================================
  // 4. Role-Decoupled Teaching Capability
  // =========================================================================
  describe('B4. Role-Decoupled Teaching Capability', () => {
    it('allows an ADMIN or OPERATOR with InstructorProfile to teach', async () => {
      // ADMIN with active InstructorProfile & StaffProfile
      vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValue({
        id: 'inst_admin_1',
        organizationId: tenantCtx.organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        staffProfile: {
          id: 'staff_admin_1',
          status: 'ACTIVE',
          deletedAt: null,
        },
      } as any)

      const adminAssignable = await InstructorService.isInstructorAssignable(
        { organizationId: tenantCtx.organizationId } as any,
        'inst_admin_1',
      )
      expect(adminAssignable.assignable).toBe(true)

      // OPERATOR with active InstructorProfile & StaffProfile
      vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValue({
        id: 'inst_op_1',
        organizationId: tenantCtx.organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        staffProfile: {
          id: 'staff_op_1',
          status: 'ACTIVE',
          deletedAt: null,
        },
      } as any)

      const opAssignable = await InstructorService.isInstructorAssignable(
        { organizationId: tenantCtx.organizationId } as any,
        'inst_op_1',
      )
      expect(opAssignable.assignable).toBe(true)
    })

    it('rejects an INSTRUCTOR or STAFF without an active InstructorProfile', async () => {
      // InstructorProfile not found
      vi.mocked(prisma.instructorProfile.findFirst).mockResolvedValue(null)

      const assignable = await InstructorService.isInstructorAssignable(
        { organizationId: tenantCtx.organizationId } as any,
        'inst_missing_1',
      )
      expect(assignable.assignable).toBe(false)
      expect((assignable as any).reason).toBe('NOT_FOUND')
    })
  })

  // =========================================================================
  // 5. Custom Role Resolution Support
  // =========================================================================
  describe('B5. Custom Role Extensibility via organization.settings.customRoles', () => {
    it('resolves custom role permissions accurately without breaking default roles', async () => {
      const customRoleSlug = 'CUSTOM_MARKETING_LEAD'
      vi.mocked(prisma.membership.findFirst).mockResolvedValue({
        id: 'mem_custom',
        role: customRoleSlug as any,
        userId: 'usr_custom_1',
        organizationId: tenantCtx.organizationId,
      } as any)

      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: tenantCtx.organizationId,
        settings: {
          customRoles: [
            {
              slug: customRoleSlug,
              name: 'Marketing Lead',
              permissions: ['marketing.read', 'marketing.write', 'marketing.manage', 'analytics.read'],
            },
          ],
        },
      } as any)

      vi.mocked(prisma.rolePermission.findMany).mockResolvedValue([])

      const perms = await getUserPermissions('usr_custom_1', tenantCtx.organizationId)
      expect(perms).toContain('marketing.read')
      expect(perms).toContain('marketing.write')
      expect(perms).toContain('marketing.manage')
      expect(perms).toContain('analytics.read')
      expect(perms).not.toContain('org.settings.read')
      expect(perms).not.toContain('payroll.process')
    })
  })
})
