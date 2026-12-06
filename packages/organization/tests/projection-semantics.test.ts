import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockState, mockPrisma } = vi.hoisted(() => {
  const mockState = {
    mockOrg: null as any,
    mockSubscription: null as any,
  }

  const mockPrisma = {
    organization: {
      findUnique: vi.fn(async () => mockState.mockOrg),
      update: vi.fn(async ({ where: _where, data }: any) => {
        mockState.mockOrg = { ...mockState.mockOrg, ...data }
        return mockState.mockOrg
      }),
    },
    platformSubscription: {
      findUnique: vi.fn(async () => mockState.mockSubscription),
      update: vi.fn(async ({ data }: any) => {
        mockState.mockSubscription = { ...mockState.mockSubscription, ...data }
        return mockState.mockSubscription
      }),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  }

  return { mockState, mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
}))

import { resolveEffectivePlanTier } from '@stuvin/auth'
import { BillingParityService } from '../src/billing-parity.service'

describe('Plan Projection Semantics & Drift Self-Healing (Gate R2 Closing)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockState.mockSubscription = {
      id: 'psub_corrupt_test',
      organizationId: 'org_corrupt_1',
      planTier: 'PROFESSIONAL',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    // Intentional corruption: organization.planTier manually altered to ENTERPRISE
    mockState.mockOrg = {
      id: 'org_corrupt_1',
      name: 'Corrupted Projection Studio',
      planTier: 'ENTERPRISE', // CORRUPTED
      platformSubscription: mockState.mockSubscription,
    }
  })

  it('proves resolver rejects corrupted organization.planTier and returns canonical subscription tier', () => {
    // Resolver evaluates true canonical entitlement
    const effectiveTier = resolveEffectivePlanTier(mockState.mockOrg)
    expect(effectiveTier).toBe('PROFESSIONAL')
    expect(effectiveTier).not.toBe('ENTERPRISE')
  })

  it('proves parity reconciliation detects projection drift and restores projection to match authoritative subscription', async () => {
    // 1. Before reconciliation: projection is drifted
    expect(mockState.mockOrg.planTier).toBe('ENTERPRISE')

    // 2. Run reconciliation/repair on the organization
    const repaired = await BillingParityService.repairProjection(mockState.mockOrg.id)

    expect(repaired).not.toBeNull()
    expect(mockState.mockOrg.planTier).toBe('PROFESSIONAL')

    // 3. Resolver now aligns on both projection and canonical subscription
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('PROFESSIONAL')
  })
})
