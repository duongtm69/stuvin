/**
 * apps/web/tests/r1-1-rls-privilege-bypass.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R1.1
 * Adversarial RLS Privilege Bypass, Role Separation & Authorization Chain Proofs
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, withPlatformAdminContext, TenantIsolationError } from '@stuvin/db'

const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

const PLATFORM_DB_URL =
  process.env.PLATFORM_DATABASE_URL ||
  'postgresql://stuvin_platform_admin:stuvin_platform_admin_local_pwd@127.0.0.1:5434/stuvin_dev'

describe('R1.1 Adversarial RLS Privilege Bypass & Role Separation Suite', () => {
  let appClient: PrismaClient
  let adminClient: PrismaClient
  let platformClient: PrismaClient

  const ORG_A = `org_r1_1_a_${Date.now()}`
  const ORG_B = `org_r1_1_b_${Date.now()}`
  const CUST_B_ID = `cp_r1_1_b_${Date.now()}`

  beforeAll(async () => {
    appClient = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })
    platformClient = new PrismaClient({
      datasources: { db: { url: PLATFORM_DB_URL } },
    })

    // Setup Studio A and Studio B via migration owner
    await adminClient.organization.createMany({
      data: [
        { id: ORG_A, name: 'Studio A (R1.1 Proof)', slug: `studio-a-r11-${Date.now()}` },
        { id: ORG_B, name: 'Studio B (R1.1 Proof)', slug: `studio-b-r11-${Date.now()}` },
      ],
    })

    // Create a target row in Studio B
    await adminClient.customerProfile.create({
      data: {
        id: CUST_B_ID,
        organizationId: ORG_B,
        fullName: 'Studio B Target Customer',
        email: `target_b_${Date.now()}@test.com`,
        status: 'ACTIVE',
      },
    })
  })

  afterAll(async () => {
    await adminClient.customerProfile.deleteMany({
      where: { organizationId: { in: [ORG_A, ORG_B] } },
    })
    await adminClient.organization.deleteMany({
      where: { id: { in: [ORG_A, ORG_B] } },
    })
    await appClient.$disconnect()
    await adminClient.$disconnect()
    await platformClient.$disconnect()
  })

  it('1. Database ownership & role properties verify stuvin_app is NOSUPERUSER and NOBYPASSRLS', async () => {
    const roles: any[] = await adminClient.$queryRawUnsafe(`
      SELECT rolname, rolsuper, rolbypassrls, rolcanlogin 
      FROM pg_roles 
      WHERE rolname IN ('stuvin', 'stuvin_app', 'stuvin_platform_admin')
      ORDER BY rolname;
    `)

    const stuvinRole = roles.find((r) => r.rolname === 'stuvin')
    const appRole = roles.find((r) => r.rolname === 'stuvin_app')
    const platformRole = roles.find((r) => r.rolname === 'stuvin_platform_admin')

    expect(stuvinRole).toBeDefined()
    expect(stuvinRole.rolsuper).toBe(true)

    expect(appRole).toBeDefined()
    expect(appRole.rolsuper).toBe(false)
    expect(appRole.rolbypassrls).toBe(false)
    expect(appRole.rolcanlogin).toBe(true)

    expect(platformRole).toBeDefined()
    expect(platformRole.rolsuper).toBe(false)
    expect(platformRole.rolbypassrls).toBe(true)
    expect(platformRole.rolcanlogin).toBe(true)
  })

  it('2. stuvin_app cannot switch role to stuvin or stuvin_platform_admin (SET ROLE blocked)', async () => {
    await expect(
      appClient.$executeRawUnsafe('SET ROLE stuvin;'),
    ).rejects.toThrow(/permission denied to set role/i)

    await expect(
      appClient.$executeRawUnsafe('SET ROLE stuvin_platform_admin;'),
    ).rejects.toThrow(/permission denied to set role/i)
  })

  it('3. stuvin_app GUC elevation attack: setting app.is_platform_admin fails to expose cross-tenant rows', async () => {
    const result = await appClient.$transaction(async (tx) => {
      // Attacker attempts self-elevation via GUC
      await tx.$executeRawUnsafe("SELECT set_config('app.is_platform_admin', 'true', true)")

      // Unprivileged / no tenant context -> 0 rows
      const unprivilegedCount: any[] = await tx.$queryRawUnsafe(
        'SELECT count(*)::int as cnt FROM customer_profiles WHERE id = $1',
        CUST_B_ID,
      )

      // Studio A tenant context -> 0 rows for Studio B
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)
      const studioACount: any[] = await tx.$queryRawUnsafe(
        'SELECT count(*)::int as cnt FROM customer_profiles WHERE id = $1',
        CUST_B_ID,
      )

      return {
        unprivileged: Number(unprivilegedCount[0]?.cnt || 0),
        studioA: Number(studioACount[0]?.cnt || 0),
      }
    })

    expect(result.unprivileged).toBe(0)
    expect(result.studioA).toBe(0)
  })

  it('4. stuvin_app GUC elevation attack: cross-tenant INSERT into Studio B is strictly rejected by RLS', async () => {
    await expect(
      appClient.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SELECT set_config('app.is_platform_admin', 'true', true)")
        await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

        // Attempt to insert customer into Studio B
        await tx.$executeRawUnsafe(
          `INSERT INTO customer_profiles (id, "organizationId", "fullName", email, phone, status, "updatedAt")
           VALUES ($1, $2, 'Hacked Customer', 'hacked@stuvin.local', '0900000000', 'ACTIVE', now())`,
          `cust_hack_${Date.now()}`,
          ORG_B,
        )
      }),
    ).rejects.toThrow(/violates row-level security policy/i)
  })

  it('5. stuvin_app GUC elevation attack: cross-tenant UPDATE and DELETE on Studio B affect 0 rows', async () => {
    const res = await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.is_platform_admin', 'true', true)")
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      const updateCount = await tx.$executeRawUnsafe(
        `UPDATE customer_profiles SET "fullName" = 'Tampered' WHERE id = $1`,
        CUST_B_ID,
      )

      const deleteCount = await tx.$executeRawUnsafe(
        `DELETE FROM customer_profiles WHERE id = $1`,
        CUST_B_ID,
      )

      return { updateCount, deleteCount }
    })

    expect(res.updateCount).toBe(0)
    expect(res.deleteCount).toBe(0)

    // Verify Studio B row remains completely untouched
    const freshRow = await adminClient.customerProfile.findUnique({
      where: { id: CUST_B_ID },
    })
    expect(freshRow?.fullName).toBe('Studio B Target Customer')
  })

  it('6. Organization root policy: uses "id" predicate; prevents cross-tenant UPDATE and DELETE', async () => {
    const res = await appClient.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      // Attempt to modify Studio B organization record
      const updateResult = await tx.$executeRawUnsafe(
        `UPDATE organizations SET name = 'Renamed Studio B' WHERE id = $1`,
        ORG_B,
      )

      // Attempt to delete Studio B organization record
      const deleteResult = await tx.$executeRawUnsafe(
        `DELETE FROM organizations WHERE id = $1`,
        ORG_B,
      )

      return { updateResult, deleteResult }
    })

    expect(res.updateResult).toBe(0)
    expect(res.deleteResult).toBe(0)

    const orgB = await adminClient.organization.findUnique({ where: { id: ORG_B } })
    expect(orgB?.name).toBe('Studio B (R1.1 Proof)')
  })

  it('7. Legitimate Platform Admin operation: withPlatformAdminContext executes with audit log', async () => {
    const actor = {
      actorId: 'usr_platform_operator_01',
      action: 'SUSPEND_STUDIO_TEST',
      targetOrganizationId: ORG_B,
      reason: 'Automated compliance check',
      isPlatformAdmin: true,
    }

    const fetchedCustomer = await withPlatformAdminContext(actor, async (tx) => {
      return await tx.customerProfile.findUnique({
        where: { id: CUST_B_ID },
      })
    })

    expect(fetchedCustomer).toBeDefined()
    expect(fetchedCustomer?.id).toBe(CUST_B_ID)

    // Verify audit log was recorded in audit_logs_business
    const auditEntry = await adminClient.auditLogBusiness.findFirst({
      where: {
        actorId: actor.actorId,
        action: actor.action,
        organizationId: ORG_B,
      },
    })

    expect(auditEntry).toBeDefined()
    expect(auditEntry?.actorId).toBe('usr_platform_operator_01')
  })

  it('8. Unauthorized caller attempting withPlatformAdminContext throws TenantIsolationError', async () => {
    const unauthorizedActor = {
      actorId: 'usr_normal_teacher',
      action: 'CROSS_TENANT_INSPECT',
      targetOrganizationId: ORG_B,
      isPlatformAdmin: false, // NOT platform admin
    }

    await expect(
      withPlatformAdminContext(unauthorizedActor, async (tx) => {
        return await tx.customerProfile.findMany({ where: { organizationId: ORG_B } })
      }),
    ).rejects.toThrow(TenantIsolationError)
  })
})
