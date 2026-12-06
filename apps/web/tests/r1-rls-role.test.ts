/**
 * apps/web/tests/r1-rls-role.test.ts
 *
 * PostgreSQL Row Level Security (RLS) Adversarial & Connection Pool Isolation Suite
 *
 * Requirements (GAP-002 / R1-1, R1-2, R1-3, R1-4, R1-6, R1-7):
 * 1. stuvin_app is verified as NOSUPERUSER and NOBYPASSRLS.
 * 2. Studio A context cannot read Studio B rows (0 rows returned).
 * 3. Studio A context cannot insert into Studio B (DENIED by WITH CHECK).
 * 4. Studio A context cannot transfer rows to Studio B (DENIED by WITH CHECK).
 * 5. Studio A context cannot update Studio B rows (0 rows updated).
 * 6. Studio A context cannot delete Studio B rows (0 rows deleted).
 * 7. Transaction-local context guarantees zero connection pool leakage post-commit and post-rollback.
 * 8. Platform Admin boundary allows authorized cross-tenant read under audited flag.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, withPlatformAdminContext } from '@stuvin/db'

const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('R1-1 & R1-2 PostgreSQL RLS Adversarial Suite', () => {
  let appClient: PrismaClient
  let adminClient: PrismaClient

  const ORG_A = `org_rls_a_${Date.now()}`
  const ORG_B = `org_rls_b_${Date.now()}`

  beforeAll(async () => {
    appClient = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    // Setup Studio A and Studio B
    await adminClient.organization.createMany({
      data: [
        { id: ORG_A, name: 'Studio A (RLS Test)', slug: `studio-a-rls-${Date.now()}` },
        { id: ORG_B, name: 'Studio B (RLS Test)', slug: `studio-b-rls-${Date.now()}` },
      ],
    })

    // Create a row for Studio B
    await adminClient.customerProfile.create({
      data: {
        id: `cp_b_${Date.now()}`,
        organizationId: ORG_B,
        fullName: 'Studio B Secret Customer',
        email: `secret_b_${Date.now()}@test.com`,
        status: 'ACTIVE',
      },
    })
  })

  afterAll(async () => {
    // Cleanup
    await adminClient.customerProfile.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    }).catch(() => {})
    await adminClient.organization.deleteMany({
      where: { id: { in: [ORG_A, ORG_B] } },
    }).catch(() => {})

    await appClient.$disconnect()
    await adminClient.$disconnect()
  })

  it('1. Verifies stuvin_app role: NOSUPERUSER and NOBYPASSRLS', async () => {
    const roles: Array<{
      rolname: string
      rolsuper: boolean
      rolbypassrls: boolean
    }> = await adminClient.$queryRaw`
      SELECT rolname, rolsuper, rolbypassrls 
      FROM pg_roles 
      WHERE rolname = 'stuvin_app'
    `

    expect(roles).toHaveLength(1)
    expect(roles[0]!.rolsuper).toBe(false)
    expect(roles[0]!.rolbypassrls).toBe(false)
  })

  it('2. Default-Deny: Unset context returns 0 rows on tenant tables', async () => {
    const count = await appClient.customerProfile.count({
      where: { organizationId: ORG_B },
    })
    expect(count).toBe(0) // Default deny blocks read
  })

  it('3. SELECT Attack: Studio A context cannot view Studio B records', async () => {
    await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      const rows = await tx.customerProfile.findMany({
        where: { organizationId: ORG_B },
      })
      expect(rows).toHaveLength(0) // 0 rows leaked
    })
  })

  it('4. INSERT Attack: Studio A context cannot insert a row for Studio B', async () => {
    await expect(
      appClient.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

        await tx.customerProfile.create({
          data: {
            id: `cp_attack_${Date.now()}`,
            organizationId: ORG_B, // Malicious cross-tenant write
            fullName: 'Malicious Insert',
            email: 'malicious@test.com',
            status: 'ACTIVE',
          },
        })
      }),
    ).rejects.toThrow(/violates row-level security policy/)
  })

  it('5. UPDATE Attack: Studio A context cannot change its own row to Studio B', async () => {
    // First create a legitimate Studio A row
    const rowId = `cp_legit_a_${Date.now()}`
    await adminClient.customerProfile.create({
      data: {
        id: rowId,
        organizationId: ORG_A,
        fullName: 'Legit A Customer',
        email: `legit_${Date.now()}@test.com`,
        status: 'ACTIVE',
      },
    })

    // Now try to reassign it to Studio B while under Studio A context
    await expect(
      appClient.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

        await tx.customerProfile.update({
          where: { id: rowId },
          data: { organizationId: ORG_B },
        })
      }),
    ).rejects.toThrow(/violates row-level security policy/)
  })

  it('6. UPDATE Attack: Studio A context cannot modify Studio B existing row', async () => {
    await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      const res = await tx.customerProfile.updateMany({
        where: { organizationId: ORG_B },
        data: { fullName: 'Hacked Name' },
      })
      expect(res.count).toBe(0) // 0 rows modified
    })
  })

  it('7. DELETE Attack: Studio A context cannot delete Studio B row', async () => {
    await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      const res = await tx.customerProfile.deleteMany({
        where: { organizationId: ORG_B },
      })
      expect(res.count).toBe(0) // 0 rows deleted
    })
  })

  it('8. Connection Pool Isolation: Stale tenant context never leaks across transactions', async () => {
    // Transaction 1: sets Studio A, reads Studio A
    await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)
      await tx.customerProfile.findMany()
    })

    // Next query on the connection without context MUST return 0
    const outsideCount = await appClient.customerProfile.count({
      where: { organizationId: ORG_A },
    })
    expect(outsideCount).toBe(0)

    // Transaction 2 (after error rollback)
    try {
      await appClient.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)
        throw new Error('Simulated abort')
      })
    } catch {
      // expected
    }

    // Post-abort query MUST also be clean
    const postAbortCount = await appClient.customerProfile.count({
      where: { organizationId: ORG_A },
    })
    expect(postAbortCount).toBe(0)
  })

  it('9. Platform Admin Boundary: GUC elevation is blocked on stuvin_app; dedicated platform path succeeds', async () => {
    // 1. stuvin_app attempting GUC elevation returns 0 rows (GUC bypass impossible)
    await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.is_platform_admin', 'true', true)")

      const rows = await tx.customerProfile.findMany({
        where: { organizationId: ORG_B },
      })
      expect(rows.length).toBe(0)
    })

    // 2. Legitimate platform administration path succeeds via withPlatformAdminContext
    const platformRows = await withPlatformAdminContext(
      {
        actorId: 'usr_admin_test_01',
        action: 'AUDIT_INSPECTION',
        targetOrganizationId: ORG_B,
        isPlatformAdmin: true,
      },
      async (tx) => {
        return await tx.customerProfile.findMany({
          where: { organizationId: ORG_B },
        })
      },
    )
    expect(platformRows.length).toBeGreaterThan(0)
  })
})
