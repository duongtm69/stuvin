/**
 * packages/auth/tests/platform-rbac.test.ts
 *
 * P2.1 Platform RBAC Adversarial & Matrix Verification Suite
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { resolvePlatformPermissions, canPlatformAction } from '../src/platform-rbac'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    prisma: {
      ...actual.prisma,
      user: {
        findUnique: vi.fn(),
      },
    },
  }
})

describe('P2.1 Platform Admin RBAC & Security Test Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('1. SUPER_ADMIN user has wildcard (*) permission and can perform any action', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'super_admin_1',
      isSuperAdmin: true,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'SUPER_ADMIN',
            permissions: [{ permission: { key: 'organization.suspend' } }],
          },
        },
      ],
    } as any)

    const canSuspend = await canPlatformAction('super_admin_1', 'organization.suspend')
    const canManageRoles = await canPlatformAction('super_admin_1', 'security.role.manage')
    const canMarkPaid = await canPlatformAction('super_admin_1', 'billing.mark_paid')

    expect(canSuspend).toBe(true)
    expect(canManageRoles).toBe(true)
    expect(canMarkPaid).toBe(true)
  })

  it('2. READ_ONLY role cannot suspend Studio (organization.suspend)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'read_only_user_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'READ_ONLY',
            permissions: [
              { permission: { key: 'organization.read' } },
              { permission: { key: 'user.read' } },
            ],
          },
        },
      ],
    } as any)

    const canRead = await canPlatformAction('read_only_user_1', 'organization.read')
    const canSuspend = await canPlatformAction('read_only_user_1', 'organization.suspend')

    expect(canRead).toBe(true)
    expect(canSuspend).toBe(false)
  })

  it('3. SUPPORT_ADMIN cannot manually mark invoice paid (billing.mark_paid)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'support_admin_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'SUPPORT_ADMIN',
            permissions: [
              { permission: { key: 'organization.read' } },
              { permission: { key: 'impersonation.start' } },
              { permission: { key: 'user.password_reset' } },
            ],
          },
        },
      ],
    } as any)

    const canImpersonate = await canPlatformAction('support_admin_1', 'impersonation.start')
    const canMarkPaid = await canPlatformAction('support_admin_1', 'billing.mark_paid')

    expect(canImpersonate).toBe(true)
    expect(canMarkPaid).toBe(false)
  })

  it('4. BILLING_ADMIN cannot modify Platform roles (security.role.manage)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'billing_admin_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'BILLING_ADMIN',
            permissions: [
              { permission: { key: 'billing.read' } },
              { permission: { key: 'billing.mark_paid' } },
              { permission: { key: 'billing.invoice.create' } },
            ],
          },
        },
      ],
    } as any)

    const canMarkPaid = await canPlatformAction('billing_admin_1', 'billing.mark_paid')
    const canManageRoles = await canPlatformAction('billing_admin_1', 'security.role.manage')

    expect(canMarkPaid).toBe(true)
    expect(canManageRoles).toBe(false)
  })

  it('5. SECURITY_ADMIN cannot change pricing plan without plan.update permission', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'sec_admin_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'SECURITY_ADMIN',
            permissions: [
              { permission: { key: 'security.read' } },
              { permission: { key: 'security.2fa.manage' } },
              { permission: { key: 'user.disable' } },
            ],
          },
        },
      ],
    } as any)

    const canDisableUser = await canPlatformAction('sec_admin_1', 'user.disable')
    const canUpdatePlan = await canPlatformAction('sec_admin_1', 'plan.update')

    expect(canDisableUser).toBe(true)
    expect(canUpdatePlan).toBe(false)
  })

  it('6. Disabled Platform Admin account immediately loses all permissions', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'disabled_super_admin',
      isSuperAdmin: true,
      disabledAt: new Date(), // Disabled!
      platformRoleAssignments: [
        {
          role: {
            name: 'SUPER_ADMIN',
            permissions: [{ permission: { key: 'organization.suspend' } }],
          },
        },
      ],
    } as any)

    const ctx = await resolvePlatformPermissions('disabled_super_admin')
    const canSuspend = await canPlatformAction('disabled_super_admin', 'organization.suspend')

    expect(ctx).toBeNull()
    expect(canSuspend).toBe(false)
  })

  it('7. Role change reflects dynamically on next authorization check', async () => {
    // Stage 1: Customer Success role
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'dynamic_user_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'CUSTOMER_SUCCESS',
            permissions: [{ permission: { key: 'organization.read' } }],
          },
        },
      ],
    } as any)

    let canExport = await canPlatformAction('dynamic_user_1', 'organization.export')
    expect(canExport).toBe(false)

    // Stage 2: Promoted to Finance Admin
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'dynamic_user_1',
      isSuperAdmin: false,
      disabledAt: null,
      platformRoleAssignments: [
        {
          role: {
            name: 'FINANCE_ADMIN',
            permissions: [
              { permission: { key: 'organization.read' } },
              { permission: { key: 'organization.export' } },
            ],
          },
        },
      ],
    } as any)

    canExport = await canPlatformAction('dynamic_user_1', 'organization.export')
    expect(canExport).toBe(true)
  })
})
