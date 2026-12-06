import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BillingParityService } from '../src/billing-parity.service'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    organization: {
      findMany: vi.fn(),
    },
    subscription: {
      findMany: vi.fn(),
    },
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
}))

describe('BillingParityService Parity Verification Tests (Gate R2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPrisma.subscription.findMany.mockResolvedValue([])
  })

  it('detects missing PlatformSubscription and reports discrepancy', async () => {
    mockPrisma.organization.findMany.mockResolvedValue([
      {
        id: 'org_missing_psub',
        name: 'Studio 1',
        planTier: 'FREE',
        platformSubscription: null,
      },
    ])

    const res = await BillingParityService.verifyParity()
    expect(res.isParityClean).toBe(false)
    expect(res.missingPlatformSubsCount).toBe(1)
    expect(res.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          orgId: 'org_missing_psub',
          issue: 'MISSING_PLATFORM_SUBSCRIPTION',
        }),
      ]),
    )
  })

  it('detects plan tier drift between Organization and PlatformSubscription', async () => {
    mockPrisma.organization.findMany.mockResolvedValue([
      {
        id: 'org_drifted',
        name: 'Studio 2',
        planTier: 'FREE',
        platformSubscription: {
          id: 'psub_2',
          planTier: 'PROFESSIONAL',
          status: 'ACTIVE',
        },
      },
    ])

    const res = await BillingParityService.verifyParity()
    expect(res.isParityClean).toBe(false)
    expect(res.driftedTiersCount).toBe(1)
    expect(res.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          orgId: 'org_drifted',
          issue: 'PLAN_TIER_DRIFT',
        }),
      ]),
    )
  })

  it('detects orphan legacy subscriptions without canonical counterpart', async () => {
    mockPrisma.organization.findMany.mockResolvedValue([
      {
        id: 'org_1',
        name: 'Studio 1',
        planTier: 'FREE',
        platformSubscription: {
          id: 'psub_1',
          planTier: 'FREE',
          status: 'ACTIVE',
        },
      },
    ])

    mockPrisma.subscription.findMany.mockResolvedValue([
      {
        id: 'sub_orphan',
        organizationId: 'org_unmigrated',
        planId: 'business',
        status: 'ACTIVE',
      },
    ])

    const res = await BillingParityService.verifyParity()
    expect(res.isParityClean).toBe(false)
    expect(res.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          orgId: 'org_unmigrated',
          issue: 'ORPHAN_LEGACY_SUBSCRIPTION',
        }),
      ]),
    )
  })

  it('reports 100% clean parity when all organizations have matching canonical subscriptions', async () => {
    mockPrisma.organization.findMany.mockResolvedValue([
      {
        id: 'org_1',
        name: 'Studio 1',
        planTier: 'FREE',
        platformSubscription: {
          id: 'psub_1',
          planTier: 'FREE',
          status: 'ACTIVE',
        },
      },
      {
        id: 'org_2',
        name: 'Studio 2',
        planTier: 'PROFESSIONAL',
        platformSubscription: {
          id: 'psub_2',
          planTier: 'PROFESSIONAL',
          status: 'ACTIVE',
        },
      },
    ])

    const res = await BillingParityService.verifyParity()
    expect(res.isParityClean).toBe(true)
    expect(res.totalOrgs).toBe(2)
    expect(res.canonicalSubsCount).toBe(2)
    expect(res.missingPlatformSubsCount).toBe(0)
    expect(res.driftedTiersCount).toBe(0)
    expect(res.discrepancies.length).toBe(0)
  })
})
