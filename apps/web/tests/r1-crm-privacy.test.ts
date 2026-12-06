/**
 * apps/web/tests/r1-crm-privacy.test.ts
 *
 * CRM Cross-Tenant Privacy & Retention Isolation Test Suite
 *
 * Requirements (GAP-011 / R1-14 to R1-15):
 * 1. Dual-studio customer scenario: A single global User belongs to Studio A and Studio B.
 * 2. Studio A attendances, invoices, and entitlements NEVER leak into Studio B health scores.
 * 3. Health calculation for Customer A using Studio B orgId fails with strict tenant not-found error.
 * 4. Database-level RLS verifies stuvin_app in Studio B context cannot query Studio A health scores.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { calculateAndPersistHealthScore } from '@/lib/health-score'

const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('R1-14 & R1-15 CRM Cross-Tenant Privacy Suite (GAP-011)', () => {
  let appClient: PrismaClient
  let adminClient: PrismaClient

  const studioAId = `org_crm_a_${Date.now()}`
  const studioBId = `org_crm_b_${Date.now()}`
  const globalUserId = `usr_crm_global_${Date.now()}`

  let customerAId: string
  let customerBId: string

  beforeAll(async () => {
    appClient = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    // 1. Create Studio A and Studio B
    await adminClient.organization.createMany({
      data: [
        { id: studioAId, name: 'Active Studio A', slug: `studio-a-crm-${Date.now()}` },
        { id: studioBId, name: 'Dormant Studio B', slug: `studio-b-crm-${Date.now()}` },
      ],
    })

    // 2. Create Global User
    await adminClient.user.create({
      data: {
        id: globalUserId,
        email: `global_${Date.now()}@example.com`,
        name: 'Global Yoga Enthusiast',
      },
    })

    // 3. Create Studio A Customer Profile
    const cpA = await adminClient.customerProfile.create({
      data: {
        organizationId: studioAId,
        userId: globalUserId,
        fullName: 'Global User (Studio A)',
        email: `global_${Date.now()}@example.com`,
        status: 'ACTIVE',
      },
    })
    customerAId = cpA.id

    // 4. Create Studio B Customer Profile
    const cpB = await adminClient.customerProfile.create({
      data: {
        organizationId: studioBId,
        userId: globalUserId,
        fullName: 'Global User (Studio B)',
        email: `global_${Date.now()}@example.com`,
        status: 'ACTIVE',
      },
    })
    customerBId = cpB.id

    // 5. Seed Studio A Activity (Highly Active: 8 attendances, paid invoice, active entitlement)
    const staffA = await adminClient.staffProfile.create({
      data: {
        organizationId: studioAId,
        fullName: 'Studio A Guru',
      },
    })
    const instructorA = await adminClient.instructorProfile.create({
      data: {
        organizationId: studioAId,
        staffProfileId: staffA.id,
        fullName: 'Studio A Guru',
        status: 'ACTIVE',
      },
    })

    const offeringA = await adminClient.offering.create({
      data: {
        organizationId: studioAId,
        name: 'Studio A Daily Flow',
        type: 'CLASS',
      },
    })

    // Entitlement in Studio A
    await adminClient.entitlement.create({
      data: {
        organizationId: studioAId,
        customerId: customerAId,
        offeringId: offeringA.id,
        status: 'ACTIVE',
        initialCredits: 20,
        remainingCredits: 12,
        validFrom: new Date(Date.now() - 86400000 * 30),
        validUntil: new Date(Date.now() + 86400000 * 60),
      },
    })

    // Invoices in Studio A
    await adminClient.invoice.create({
      data: {
        organizationId: studioAId,
        customerProfileId: customerAId,
        sourceType: 'POS_CHECKOUT',
        sourceId: `src_${Date.now()}`,
        sourceKey: `key_${Date.now()}`,
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: `ps_${Date.now()}`,
        description: 'Monthly Pass Studio A',
        amount: 1500000,
        currency: 'VND',
        paymentCode: `STV${Date.now()}`,
        status: 'PAID',
      },
    })

    // 8 attendances in Studio A over the past 20 days
    for (let i = 1; i <= 8; i++) {
      const sched = await adminClient.classSchedule.create({
        data: {
          organizationId: studioAId,
          offeringId: offeringA.id,
          instructorProfileId: instructorA.id,
          name: `Studio A Session ${i}`,
          startAt: new Date(Date.now() - 86400000 * (25 - i * 2)),
          endAt: new Date(Date.now() - 86400000 * (25 - i * 2) + 3600000),
          status: 'COMPLETED',
        },
      })

      await adminClient.enrollment.create({
        data: {
          organizationId: studioAId,
          customerProfileId: customerAId,
          classScheduleId: sched.id,
          status: 'ATTENDED',
          enrolledAt: new Date(Date.now() - 86400000 * (25 - i * 2)),
        },
      })
    }

    // Studio B has ZERO attendances and ZERO invoices (completely dormant)
  })

  afterAll(async () => {
    // Cleanup Studio A & B records
    await adminClient.customerHealthScore.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.enrollment.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.classSchedule.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.invoice.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.entitlement.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.offering.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.instructorProfile.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.staffProfile.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.customerProfile.deleteMany({
      where: { organizationId: { in: [studioAId, studioBId] } },
    }).catch(() => {})
    await adminClient.user.deleteMany({
      where: { id: globalUserId },
    }).catch(() => {})
    await adminClient.organization.deleteMany({
      where: { id: { in: [studioAId, studioBId] } },
    }).catch(() => {})

    await appClient.$disconnect()
    await adminClient.$disconnect()
  })

  it('1. Studio A health calculation: Accurately reflects high engagement & attendances', async () => {
    const healthA = await calculateAndPersistHealthScore(customerAId, studioAId)

    // Should have high attendance frequency and healthy/champion segment
    expect(healthA.attendanceFrequency).toBeGreaterThan(1)
    expect(healthA.paymentHealthRatio).toBe(1)
    expect(['CHAMPION', 'HEALTHY']).toContain(healthA.segment)
    expect(healthA.score).toBeGreaterThan(50)

    // Verify DB record strictly belongs to Studio A
    const savedRecordA = await adminClient.customerHealthScore.findUnique({
      where: {
        organizationId_customerId: {
          organizationId: studioAId,
          customerId: customerAId,
        },
      },
    })
    expect(savedRecordA).not.toBeNull()
    expect(savedRecordA?.organizationId).toBe(studioAId)
    expect(savedRecordA?.score).toBe(healthA.score)
  })

  it('2. Studio B health calculation: Zero data leaks from Studio A, resulting in CHURN_RISK', async () => {
    const healthB = await calculateAndPersistHealthScore(customerBId, studioBId)

    // Studio B must NOT see any of Studio A attendances or visits
    expect(customerBId).toBeDefined()
    expect(healthB.attendanceFrequency).toBe(0)
    expect(healthB.daysSinceLastVisit).toBe(30) // 0 visits in Studio B (defaults to 30 days)
    expect(healthB.segment).toBe('CHURN_RISK')
    expect(healthB.score).toBeLessThanOrEqual(30)

    // Verify DB record strictly belongs to Studio B
    const savedRecordB = await adminClient.customerHealthScore.findUnique({
      where: {
        organizationId_customerId: {
          organizationId: studioBId,
          customerId: customerBId,
        },
      },
    })
    expect(savedRecordB).not.toBeNull()
    expect(savedRecordB?.organizationId).toBe(studioBId)
    expect(savedRecordB?.score).toBe(healthB.score)
  })

  it('3. Cross-Tenant Isolation: Attempting to calculate Studio A customer under Studio B context is rejected', async () => {
    await expect(
      calculateAndPersistHealthScore(customerAId, studioBId),
    ).rejects.toThrow(/CustomerProfile not found in organization/)
  })

  it('4. PostgreSQL RLS verification: stuvin_app role under Studio B context CANNOT read Studio A health scores', async () => {
    await appClient.$transaction(async (tx) => {
      // Set tenant context to Studio B
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", studioBId)

      // Query health scores
      const records = await tx.customerHealthScore.findMany()

      // Must only find Studio B records, NEVER Studio A records
      const leakA = records.some((r) => r.organizationId === studioAId || r.customerId === customerAId)
      expect(leakA).toBe(false)

      const bRecords = records.filter((r) => r.organizationId === studioBId)
      expect(bRecords.length).toBeGreaterThanOrEqual(1)
    })
  })
})
