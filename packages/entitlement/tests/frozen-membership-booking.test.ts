import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { PrismaClient, createTenantDb } from '@stuvin/db'
import { EntitlementService } from '../src/service'

const isolated = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()
const prisma = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL ?? process.env.DATABASE_URL ?? '' })

const suffix = randomUUID().replaceAll('-', '')
const MOCK_ORG_ID = `frozen_lifecycle_org_${suffix}`
const MOCK_CUSTOMER_ID = `frozen_lifecycle_customer_${suffix}`
const db = createTenantDb(MOCK_ORG_ID)

describe.skipIf(!isolated)('P1.2-B Task B5 — Frozen Membership Booking & Lifecycle through actual tenant PostgreSQL', () => {
  const service = new EntitlementService(db)

  async function cleanup() {
    await prisma.membershipFreeze.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.entitlement.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.offering.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
  }
  beforeAll(async () => {
    await prisma.organization.create({ data: { id: MOCK_ORG_ID, slug: MOCK_ORG_ID, name: 'STUVIN Membership Verification' } })
    await prisma.customerProfile.create({ data: { id: MOCK_CUSTOMER_ID, organizationId: MOCK_ORG_ID, fullName: 'STUVIN Membership Customer' } })
  })
  beforeEach(cleanup)
  afterAll(async () => {
    await cleanup()
    await prisma.customerProfile.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.organization.deleteMany({ where: { id: MOCK_ORG_ID } })
    await prisma.$disconnect()
  })

  async function createMembershipOffering() {
    return prisma.offering.create({
      data: {
        organizationId: MOCK_ORG_ID,
        name: 'Gói Unlimited 1 Tháng',
        status: 'ACTIVE',
        type: 'MEMBERSHIP',
      },
    })
  }

  it('1. Freezing active membership sets status to PAUSED/FROZEN and records freeze dates', async () => {
    const offering = await createMembershipOffering()
    const resultProv = await service.provisionEntitlement({
      organizationId: MOCK_ORG_ID,
      customerId: MOCK_CUSTOMER_ID,
      offeringId: offering.id,
      sourceId: 'src_1',
      idempotencyKey: 'idemp_frz_1',
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    })

    const entitlement = resultProv.entitlement!
    const startDate = new Date()
    const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)

    const result = await service.freezeMembership(MOCK_ORG_ID, entitlement.id, {
      startDate,
      endDate,
      reason: 'Đi công tác nước ngoài',
      freezeFee: 100000,
    })

    expect(result.freeze.status).toBe('ACTIVE')
    expect(result.freeze.reason).toBe('Đi công tác nước ngoài')
    expect(result.entitlement.status).toBe('PAUSED')
  })

  it('2. Unfreezing membership restores entitlement to ACTIVE and extends expiration date', async () => {
    const offering = await createMembershipOffering()
    const resultProv = await service.provisionEntitlement({
      organizationId: MOCK_ORG_ID,
      customerId: MOCK_CUSTOMER_ID,
      offeringId: offering.id,
      sourceId: 'src_2',
      idempotencyKey: 'idemp_frz_2',
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    })

    const entitlement = resultProv.entitlement!
    const freezeResult = await service.freezeMembership(MOCK_ORG_ID, entitlement.id, {
      startDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000), // 5 days ago
      reason: 'Nghỉ dưỡng',
    })

    const unfreezeResult = await service.unfreezeMembership(MOCK_ORG_ID, freezeResult.freeze.id)

    expect(unfreezeResult.freeze.status).toBe('COMPLETED')
    expect(unfreezeResult.entitlement.status).toBe('ACTIVE')
    expect(unfreezeResult.daysExtended).toBeGreaterThanOrEqual(5)
  })

  it('3. Cannot freeze an already frozen membership', async () => {
    const offering = await createMembershipOffering()
    const resultProv = await service.provisionEntitlement({
      organizationId: MOCK_ORG_ID,
      customerId: MOCK_CUSTOMER_ID,
      offeringId: offering.id,
      sourceId: 'src_3',
      idempotencyKey: 'idemp_frz_3',
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    })

    const entitlement = resultProv.entitlement!
    await service.freezeMembership(MOCK_ORG_ID, entitlement.id, {
      reason: 'Lần 1',
    })

    await expect(
      service.freezeMembership(MOCK_ORG_ID, entitlement.id, {
        reason: 'Lần 2 trùng',
      })
    ).rejects.toThrow(/Cannot freeze membership in 'PAUSED' status/)
  })
})
