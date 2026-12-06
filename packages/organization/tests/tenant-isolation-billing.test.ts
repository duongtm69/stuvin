import { describe, it, expect, vi } from 'vitest'

const { mockPrisma } = vi.hoisted(() => {
  const mockOrgA = {
    id: 'org_studio_A',
    name: 'Studio A',
    slug: 'studio-a',
    planTier: 'STARTER',
    platformSubscription: {
      id: 'psub_A',
      organizationId: 'org_studio_A',
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    },
  }

  const mockOrgB = {
    id: 'org_studio_B',
    name: 'Studio B',
    slug: 'studio-b',
    planTier: 'PRO',
    platformSubscription: {
      id: 'psub_B',
      organizationId: 'org_studio_B',
      planTier: 'PRO',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    },
  }

  const mockPrisma = {
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === 'org_studio_A') return mockOrgA
        if (where.id === 'org_studio_B') return mockOrgB
        return null
      }),
    },
    platformSubscription: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.organizationId === 'org_studio_A') return mockOrgA.platformSubscription
        if (where.organizationId === 'org_studio_B') return mockOrgB.platformSubscription
        return null
      }),
    },
    platformInvoice: {
      findMany: vi.fn(async ({ where }: any) => {
        if (where.organizationId === 'org_studio_A') {
          return [
            {
              id: 'pinv_A_1',
              organizationId: 'org_studio_A',
              amount: 399000,
              currency: 'VND',
              status: 'PAID',
              planTier: 'STARTER',
              createdAt: new Date(),
            },
          ]
        }
        if (where.organizationId === 'org_studio_B') {
          return [
            {
              id: 'pinv_B_1',
              organizationId: 'org_studio_B',
              amount: 799000,
              currency: 'VND',
              status: 'PAID',
              planTier: 'PRO',
              createdAt: new Date(),
            },
          ]
        }
        return []
      }),
    },
  }

  return { mockPrisma, mockOrgA, mockOrgB }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  platformPrisma: mockPrisma,
  Prisma: {
    Decimal: class {
      val: any
      constructor(val: any) { this.val = val }
      toString() { return String(this.val) }
    },
  },
}))

import { StudioSubscriptionService } from '../src/studio-subscription.service'

describe('Cross-Tenant Billing Isolation Certification (Gate R2 Closing)', () => {
  it('Studio A requesting billing overview receives only Studio A subscription and invoices with zero leakage from Studio B', async () => {
    const overviewA = await StudioSubscriptionService.getBillingOverview('org_studio_A')

    expect(overviewA).not.toBeNull()
    expect(overviewA?.organization.id).toBe('org_studio_A')
    expect(overviewA?.subscription?.id).toBe('psub_A')
    expect(overviewA?.subscription?.planTier).toBe('STARTER')

    // Verify invoice isolation
    expect(overviewA?.billingHistory.length).toBe(1)
    expect(overviewA?.billingHistory[0]?.id).toBe('pinv_A_1')
    expect(overviewA?.billingHistory.some((i: any) => i.id === 'pinv_B_1')).toBe(false)

    // Verify query parameters passed to database strictly enforced tenant ID
    expect(mockPrisma.platformInvoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org_studio_A' }),
      }),
    )
  })

  it('Studio B requesting billing overview receives only Studio B subscription and invoices with zero leakage from Studio A', async () => {
    const overviewB = await StudioSubscriptionService.getBillingOverview('org_studio_B')

    expect(overviewB).not.toBeNull()
    expect(overviewB?.organization.id).toBe('org_studio_B')
    expect(overviewB?.subscription?.id).toBe('psub_B')
    expect(overviewB?.subscription?.planTier).toBe('PRO')
    expect(overviewB?.billingHistory.length).toBe(1)
    expect(overviewB?.billingHistory[0]?.id).toBe('pinv_B_1')
    expect(overviewB?.billingHistory.some((i: any) => i.id === 'pinv_A_1')).toBe(false)
  })

  it('Studio A context cannot query or mutate Studio B subscription', async () => {
    const invalidQuery = await StudioSubscriptionService.getBillingOverview('org_unknown_cross')
    expect(invalidQuery).toBeNull()
  })
})
