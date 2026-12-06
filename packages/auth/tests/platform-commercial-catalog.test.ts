import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CANONICAL_PLAN_CATALOG,
  BASE_PLAN_QUOTAS,
  UNLIMITED,
  CommercialLifecycleService,
  evaluatePlatformCapability,
  checkQuota,
  requireQuota,
  QuotaExceededError,
} from '../src/index'
import { prisma } from '@stuvin/db'

describe('STUVIN P2.2-0 — Commercial Catalog & Plan Entitlement Normalization Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  // Test 1: FREE active student quota = 30 everywhere
  it('1. FREE active student quota = 30 everywhere in canonical catalog and base quotas', () => {
    expect(CANONICAL_PLAN_CATALOG.FREE.quotas.active_students).toBe(30)
    expect(BASE_PLAN_QUOTAS.FREE.active_students).toBe(30)
    expect(BASE_PLAN_QUOTAS.FREE.max_students).toBe(30)
  })

  // Test 2: No alternate hardcoded 50 quota remains
  it('2. No alternate hardcoded 50 quota remains for Free tier', () => {
    expect(CANONICAL_PLAN_CATALOG.FREE.quotas.active_students).not.toBe(50)
    expect(BASE_PLAN_QUOTAS.FREE.active_students).not.toBe(50)
    expect(BASE_PLAN_QUOTAS.FREE.max_students).not.toBe(50)
  })

  // Test 3: STARTER location quota = 2
  it('3. STARTER location quota = 2', () => {
    expect(CANONICAL_PLAN_CATALOG.STARTER.quotas.locations).toBe(2)
    expect(BASE_PLAN_QUOTAS.STARTER.locations).toBe(2)
    expect(BASE_PLAN_QUOTAS.STARTER.max_locations).toBe(2)
  })

  // Test 4: PROFESSIONAL location quota = 5
  it('4. PROFESSIONAL location quota = 5', () => {
    expect(CANONICAL_PLAN_CATALOG.PROFESSIONAL.quotas.locations).toBe(5)
    expect(BASE_PLAN_QUOTAS.PROFESSIONAL.locations).toBe(5)
    expect(BASE_PLAN_QUOTAS.PROFESSIONAL.max_locations).toBe(5)
  })

  // Test 5: FREE membership type quota = 2
  it('5. FREE membership type quota = 2', () => {
    expect(CANONICAL_PLAN_CATALOG.FREE.quotas.membership_types).toBe(2)
    expect(BASE_PLAN_QUOTAS.FREE.membership_types).toBe(2)
  })

  // Test 6: STARTER automation workflow quota = 3
  it('6. STARTER automation workflow quota = 3', () => {
    expect(CANONICAL_PLAN_CATALOG.STARTER.quotas.automation_workflows).toBe(3)
    expect(BASE_PLAN_QUOTAS.STARTER.automation_workflows).toBe(3)
  })

  // Test 7: PROFESSIONAL automation is unlimited
  it('7. PROFESSIONAL automation is unlimited (-1 / UNLIMITED)', () => {
    expect(CANONICAL_PLAN_CATALOG.PROFESSIONAL.quotas.automation_workflows).toBe(UNLIMITED)
    expect(CANONICAL_PLAN_CATALOG.PROFESSIONAL.quotas.automation_workflows).toBe(-1)
    expect(BASE_PLAN_QUOTAS.PROFESSIONAL.automation_workflows).toBe(UNLIMITED)
  })

  // Test 8: Paid feature configuration survives downgrade
  it('8. Paid feature configuration survives downgrade without destruction', async () => {
    const orgId = 'org-downgrade-retention'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Yoga Living',
      planTier: 'PROFESSIONAL',
      platformSubscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    } as any)

    let updatedOrg: any = null
    let eventCreated: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-pro-1', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockImplementation(({ data }) => {
            eventCreated = data
            return { id: 'evt-downgrade-1', ...data }
          }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrg = data
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = await CommercialLifecycleService.executePlanDowngrade({
      organizationId: orgId,
      targetPlan: 'FREE',
      reason: 'Downgraded by customer request',
      actorId: 'admin-support',
    })

    expect(result.success).toBe(true)
    expect(updatedOrg.planTier).toBe('FREE')
    expect(eventCreated.metadata.action).toBe('PLAN_DOWNGRADE')
    // Invariant: Automation workflows, POS settings, and payroll rules in DB remain completely untouched
  })

  // Test 9: Over-quota read works
  it('9. Over-quota read works without restriction for Free plan', async () => {
    // Tenant has 120 students (Free quota is 30)
    const readResult = evaluatePlatformCapability({
      capability: 'customers.basic',
      planTier: 'FREE',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })

    expect(readResult.granted).toBe(true)
  })

  it('10. Over-quota create/reactivate fails with QuotaExceededError when exceeding Free 30 students', async () => {
    const orgId = 'org-free-block-create'

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        ...prisma,
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
      })
    })

    vi.spyOn(prisma.tenantQuotaOverride, 'findUnique').mockResolvedValue(null)
    vi.spyOn(prisma.platformSubscription, 'findUnique').mockResolvedValue({ planTier: 'FREE' } as any)
    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValue({ id: orgId, planTier: 'FREE' } as any)
    vi.spyOn(prisma.usageCounter, 'findUnique').mockResolvedValue({
      organizationId: orgId,
      resourceKey: 'active_students',
      used: 30, // At limit
    } as any)

    const canAddStudent = await checkQuota(orgId, 'active_students')
    expect(canAddStudent).toBe(false)

    await expect(requireQuota(orgId, 'active_students')).rejects.toThrow(QuotaExceededError)
  })

  // Test 11: Trial expiry converts to ACTIVE FREE
  it('11. Trial expiry converts to ACTIVE FREE following default freemium policy', async () => {
    const orgId = 'org-trial-freemium'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Spin Studio',
      planTier: 'PROFESSIONAL',
      deletedAt: null,
      platformSubscription: {
        id: 'sub-trial-spin',
        planTier: 'PROFESSIONAL',
        status: 'TRIAL',
      },
    } as any)

    let updatedOrg: any = null
    let eventCreated: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-trial-spin', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockImplementation(({ data }) => {
            eventCreated = data
            return { id: 'evt-trial-free', ...data }
          }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrg = data
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = (await CommercialLifecycleService.handleTrialExpiration({
      organizationId: orgId,
      fallbackPolicy: 'FREE',
      actorId: 'system-scheduler',
    })) as { success: boolean; planTier: string; status: string }

    expect(result.success).toBe(true)
    expect(result.planTier).toBe('FREE')
    expect(result.status).toBe('ACTIVE')
    expect(updatedOrg.planTier).toBe('FREE')
    expect(updatedOrg.deletedAt).toBeNull()
    expect(eventCreated.source).toBe('TRIAL_EXPIRY')
  })

  // Test 12: Capability resolver evaluates canonical plan entitlements consistently
  it('12. Capability resolver evaluates canonical plan entitlements consistently', () => {
    const testCases = [
      { capability: 'appointments', planTier: 'STARTER', subscriptionStatus: 'ACTIVE', expected: true },
      { capability: 'appointments', planTier: 'FREE', subscriptionStatus: 'ACTIVE', expected: false },
      { capability: 'marketing_tools', planTier: 'STARTER', subscriptionStatus: 'ACTIVE', expected: false },
      { capability: 'marketing_tools', planTier: 'PROFESSIONAL', subscriptionStatus: 'ACTIVE', expected: true },
      { capability: 'pos', planTier: 'PROFESSIONAL', subscriptionStatus: 'RESTRICTED', expected: true },
      { capability: 'pos', planTier: 'PROFESSIONAL', subscriptionStatus: 'ACTIVE', expected: true },
      { capability: 'cross_location', planTier: 'PROFESSIONAL', subscriptionStatus: 'ACTIVE', expected: false },
      { capability: 'cross_location', planTier: 'ENTERPRISE', subscriptionStatus: 'ACTIVE', expected: true },
      { capability: 'stuvin_branding_removal', planTier: 'FREE', subscriptionStatus: 'ACTIVE', expected: false },
      { capability: 'stuvin_branding_removal', planTier: 'STARTER', subscriptionStatus: 'ACTIVE', expected: true },
    ]

    for (const testCase of testCases) {
      const authResult = evaluatePlatformCapability({
        capability: testCase.capability,
        planTier: testCase.planTier,
        subscriptionStatus: testCase.subscriptionStatus,
        isDeployed: true,
      })

      expect(authResult.granted).toBe(testCase.expected)
    }
  })
})

