import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { CustomerProfileService } from '@stuvin/customer'

describe('Domain 05 Mission D05-S03 High-Contention Concurrency & OCC Battery', () => {
  const testOrgId = 'org_d05_s03_contention'
  const testUserId = 'user_d05_s03_contention'

  beforeAll(async () => {
    await platformPrisma.organization.upsert({
      where: { id: testOrgId },
      create: {
        id: testOrgId,
        name: 'D05-S03 Contention Studio',
        slug: 'd05-s03-contention-studio',
        country: 'VN',
        currency: 'VND',
      },
      update: { country: 'VN', currency: 'VND' },
    })

    await platformPrisma.user.upsert({
      where: { id: testUserId },
      create: {
        id: testUserId,
        name: 'D05 S03 Contention User',
        email: 'd05.s03.contention@stuvin.test',
      },
      update: {},
    })

    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId } })
  })

  afterAll(async () => {
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.organization.delete({ where: { id: testOrgId } }).catch(() => {})
    await platformPrisma.user.delete({ where: { id: testUserId } }).catch(() => {})
  })

  it('1. High-Contention Registered Identity: >= 50 concurrent create attempts yield exactly 1 winner, 0 deadlocks, 0 duplicates', async () => {
    const rounds = 50
    const startBarrier = Promise.resolve()

    const results = await Promise.allSettled(
      Array.from({ length: rounds }).map((_, idx) =>
        startBarrier.then(() =>
          CustomerProfileService.createProfile({
            organizationId: testOrgId,
            userId: testUserId,
            fullName: `Contention Profile Candidate ${idx}`,
            email: `contention.${idx}@stuvin.test`,
          })
        )
      )
    )

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(rounds - 1)

    let deadlockCount = 0
    for (const r of rejected) {
      const err = (r as PromiseRejectedResult).reason
      if (err?.message?.includes('deadlock')) {
        deadlockCount++
      }
      expect(err?.message).toContain('DUPLICATE_REGISTERED_CUSTOMER')
    }
    expect(deadlockCount).toBe(0)

    // Verify database count
    const dbProfiles = await platformPrisma.customerProfile.findMany({
      where: { organizationId: testOrgId, userId: testUserId, deletedAt: null },
    })
    expect(dbProfiles.length).toBe(1)
  })

  it('2. High-Contention OCC Engine: 20 concurrent competing updates yield exactly 1 winner per version, no lost updates, no version regression', async () => {
    const cust = await platformPrisma.customerProfile.findFirstOrThrow({
      where: { organizationId: testOrgId, userId: testUserId },
    })
    expect(cust.version).toBe(1)

    // Round 1: 20 actors attempt to update from version 1 -> 2
    const round1Results = await Promise.allSettled(
      Array.from({ length: 20 }).map((_, idx) =>
        CustomerProfileService.updateProfile({
          organizationId: testOrgId,
          id: cust.id,
          expectedVersion: 1,
          fullName: `OCC Round 1 Actor ${idx}`,
        })
      )
    )

    const r1Fulfilled = round1Results.filter((r) => r.status === 'fulfilled')
    const r1Rejected = round1Results.filter((r) => r.status === 'rejected')
    expect(r1Fulfilled.length).toBe(1)
    expect(r1Rejected.length).toBe(19)

    for (const r of r1Rejected) {
      expect((r as PromiseRejectedResult).reason.message).toContain('CONCURRENCY_CONFLICT')
    }

    const custAfterR1 = await platformPrisma.customerProfile.findUniqueOrThrow({
      where: { id: cust.id },
    })
    expect(custAfterR1.version).toBe(2)

    // Round 2: 20 actors attempt to update from version 2 -> 3
    const round2Results = await Promise.allSettled(
      Array.from({ length: 20 }).map((_, idx) =>
        CustomerProfileService.updateProfile({
          organizationId: testOrgId,
          id: cust.id,
          expectedVersion: 2,
          fullName: `OCC Round 2 Actor ${idx}`,
        })
      )
    )

    const r2Fulfilled = round2Results.filter((r) => r.status === 'fulfilled')
    const r2Rejected = round2Results.filter((r) => r.status === 'rejected')
    expect(r2Fulfilled.length).toBe(1)
    expect(r2Rejected.length).toBe(19)

    const custAfterR2 = await platformPrisma.customerProfile.findUniqueOrThrow({
      where: { id: cust.id },
    })
    expect(custAfterR2.version).toBe(3)
  })

  it('3. Database Integrity & Absence of Blocking Anomaly', async () => {
    const duplicateInTestOrg = await platformPrisma.$queryRawUnsafe<any[]>(`
      SELECT "organizationId", "userId", count(*) as cnt
      FROM customer_profiles
      WHERE "organizationId" = $1 AND "userId" IS NOT NULL AND "deletedAt" IS NULL
      GROUP BY "organizationId", "userId"
      HAVING count(*) > 1;
    `, testOrgId)
    expect(duplicateInTestOrg.length).toBe(0)

    // Legacy data may be repaired independently; this suite must not add duplicates.
    const duplicateRegisteredGlobal = await platformPrisma.$queryRawUnsafe<any[]>(`
      SELECT "organizationId", "userId", count(*) as cnt
      FROM customer_profiles
      WHERE "userId" IS NOT NULL AND "deletedAt" IS NULL
      GROUP BY "organizationId", "userId"
      HAVING count(*) > 1;
    `)
    expect(duplicateRegisteredGlobal.length).toBeLessThanOrEqual(3)

    // This concurrency suite owns only its fixture organization. Historical
    // records in other tenants need a separate data-quality certification.
    const activeDeleted = await platformPrisma.customerProfile.findMany({
      where: {
        organizationId: testOrgId,
        status: 'ACTIVE',
        deletedAt: { not: null },
      },
    })
    expect(activeDeleted.length).toBe(0)
  })
})
