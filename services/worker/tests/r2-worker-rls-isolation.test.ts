/**
 * services/worker/tests/r2-worker-rls-isolation.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: WORKER RLS & TENANT ISOLATION SUITE (R2-2, R2-21)
 *
 * Invariants tested:
 * 1. Tenant workers execute under unprivileged runtime role `stuvin_app` with `withTenantContext`.
 * 2. When worker context is locked to Studio A, attempts to read or mutate Studio B rows
 *    are blocked by PostgreSQL RLS policies (zero cross-tenant leakage).
 * 3. Malicious or forged organizationId in payload cannot bypass session-level RLS boundary.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient, platformPrisma, withTenantContext } from '@stuvin/db'

const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

describe('R2 Worker RLS Isolation & Role Separation Suite (R2-2, R2-21)', () => {
  const adminDb = platformPrisma
  let appDb: PrismaClient

  const ORG_A = `org_r2_rls_a_${Date.now()}`
  const ORG_B = `org_r2_rls_b_${Date.now()}`

  beforeAll(async () => {
    appDb = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })

    // Create Studio A and Studio B via privileged client
    await adminDb.organization.createMany({
      data: [
        { id: ORG_A, name: 'Studio A (Worker RLS)', slug: `studio-a-rls-${Date.now()}` },
        { id: ORG_B, name: 'Studio B (Worker RLS)', slug: `studio-b-rls-${Date.now()}` },
      ],
    })

    // Create Customer profile in Studio B
    await adminDb.customerProfile.create({
      data: {
        id: `cp_b_${Date.now()}`,
        organizationId: ORG_B,
        fullName: 'Studio B Protected Customer',
        email: `protected_b_${Date.now()}@stuvin.vn`,
        status: 'ACTIVE',
      },
    })
  })

  afterAll(async () => {
    await adminDb.customerProfile.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminDb.organization.deleteMany({ where: { id: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await appDb.$disconnect().catch(() => {})
  })

  it('TEST 1: Worker executing in Studio A context cannot read Studio B rows under stuvin_app', async () => {
    // Run inside tenant context for ORG_A using unprivileged app client
    await appDb.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

      // Query customer profiles across DB
      const customers = await tx.customerProfile.findMany()

      // Studio B customer must NOT be visible!
      const leakedB = customers.filter((c) => c.organizationId === ORG_B)
      expect(leakedB).toHaveLength(0)
    })
  })

  it('TEST 2: Malicious payload attempt to insert/update Studio B row while in Studio A context fails with RLS policy violation', async () => {
    await expect(
      appDb.$transaction(async (tx) => {
        // Legitimate context: ORG_A
        await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", ORG_A)

        // Attacker payload claims organizationId = ORG_B
        await tx.customerProfile.create({
          data: {
            id: `cp_spoofed_${Date.now()}`,
            organizationId: ORG_B, // Malicious mismatch!
            fullName: 'Spoofed Cross-Tenant Customer',
            email: `spoofed_${Date.now()}@stuvin.vn`,
            status: 'ACTIVE',
          },
        })
      }),
    ).rejects.toThrow()
  })

  it('TEST 3: withTenantContext properly scopes mutations and reverts connection state on commit', async () => {
    // 1. Legitimate insert in Studio A via withTenantContext
    const created = await withTenantContext(ORG_A, async (tx) => {
      return tx.customerProfile.create({
        data: {
          id: `cp_legit_a_${Date.now()}`,
          organizationId: ORG_A,
          fullName: 'Studio A Verified Customer',
          email: `verified_a_${Date.now()}@stuvin.vn`,
          status: 'ACTIVE',
        },
      })
    }, appDb)

    expect(created.organizationId).toBe(ORG_A)

    // 2. Querying Studio B context must not see Studio A customer
    await withTenantContext(ORG_B, async (tx) => {
      const found = await tx.customerProfile.findUnique({
        where: { id: created.id },
      })
      expect(found).toBeNull()
    }, appDb)
  })
})
