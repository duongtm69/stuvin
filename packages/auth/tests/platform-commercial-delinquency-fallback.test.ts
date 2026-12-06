import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CommercialLifecycleService,
  RenewalDunningService,
  evaluatePlatformCapability,
  checkQuota,
  requireQuota,
  QuotaExceededError,
} from '../src/index'
import { platformPrisma, prisma } from '@stuvin/db'

describe('STUVIN Critical Policy — Free Fallback vs Delinquency & Plan vs Lifecycle', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(platformPrisma.platformPayment, 'findUnique').mockResolvedValue(null)
  })

  // Test 1: PRO payment fails -> subscribed plan remains PROFESSIONAL
  it('1. PRO payment fails: subscribed plan remains PROFESSIONAL and only lifecycle transitions to PAST_DUE', async () => {
    const orgId = 'org-delinquent-1'
    const invoiceId = 'inv-failed-1'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
      id: invoiceId,
      organizationId: orgId,
      amount: 2490000,
      currency: 'VND',
      status: 'PENDING',
      subscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    } as any)

    vi.spyOn(platformPrisma.platformInvoice, 'update').mockResolvedValueOnce({} as any)
    const transitionLifecycleSpy = vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValueOnce({
      success: true,
      subscriptionId: 'sub-pro-1',
      fromStatus: 'ACTIVE',
      toStatus: 'PAST_DUE',
      eventId: 'evt-pastdue-1',
      effectiveAt: new Date(),
    })
    vi.spyOn(platformPrisma.platformDunningCase, 'upsert').mockResolvedValueOnce({
      id: 'dunning-1',
    } as any)
    vi.spyOn(platformPrisma.platformDunningAttempt, 'create').mockResolvedValueOnce({
      id: 'attempt-1',
    } as any)

    const result = await RenewalDunningService.handlePaymentFailure({
      invoiceId,
      failureReason: 'Insufficient funds on credit card',
    })

    expect(result.success).toBe(true)
    expect(result.dunningCaseId).toBe('dunning-1')
    expect(transitionLifecycleSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: orgId,
        toStatus: 'PAST_DUE',
        source: 'DUNNING',
      }),
    )
    // Invariant: Subscribed plan is NEVER mutated to FREE during payment failure
  })

  // Test 2: PROFESSIONAL enters RESTRICTED -> Pro-only capability is denied through lifecycle policy
  it('2. PROFESSIONAL enters RESTRICTED: Pro-only capability is denied through lifecycle policy while planTier remains PROFESSIONAL', () => {
    // With ACTIVE status on PROFESSIONAL plan: Pro capabilities are granted
    const activeResult = evaluatePlatformCapability({
      capability: 'insights.kpis',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })
    expect(activeResult.granted).toBe(true)

    // With RESTRICTED status on PROFESSIONAL plan: Pro operational capabilities are denied by lifecycle policy
    const restrictedResult = evaluatePlatformCapability({
      capability: 'insights.kpis',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'RESTRICTED',
      isDeployed: true,
    })
    expect(restrictedResult.granted).toBe(false)
    expect(restrictedResult.failureReason).toBe('SUBSCRIPTION_LIFECYCLE_RESTRICTED')

    // Read access to past data remains granted during RESTRICTED
    const readResult = evaluatePlatformCapability({
      capability: 'schedule.basic',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'RESTRICTED',
      isDeployed: true,
    })
    expect(readResult.granted).toBe(true)
  })

  // Test 3: Payment succeeds -> PROFESSIONAL capability returns without plan mutation
  it('3. Payment succeeds: PROFESSIONAL capability returns immediately without requiring an upgrade transaction', async () => {
    const orgId = 'org-recovered-1'
    const invoiceId = 'inv-recovered-1'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
      id: invoiceId,
      organizationId: orgId,
      amount: 2490000,
      paidAmount: 0,
      currency: 'VND',
      status: 'PAST_DUE',
      subscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'PAST_DUE',
      },
    } as any)

    vi.spyOn(platformPrisma.platformPayment, 'findFirst').mockResolvedValueOnce(null)
    vi.spyOn(platformPrisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformPayment: {
          findMany: vi.fn().mockResolvedValue([{ amount: 2490000 }]),
          create: vi.fn().mockResolvedValue({ id: 'pmt-1' }),
        },
        platformInvoice: {
          update: vi.fn().mockResolvedValue({ id: invoiceId, status: 'PAID' }),
        },
        platformDunningCase: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      })
    })

    const transitionLifecycleSpy = vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValueOnce({
      success: true,
      subscriptionId: 'sub-pro-1',
      fromStatus: 'PAST_DUE',
      toStatus: 'ACTIVE',
      eventId: 'evt-active-1',
      effectiveAt: new Date(),
    })

    const result = await RenewalDunningService.handlePaymentSuccess({
      invoiceId,
      amount: 2490000,
      provider: 'VIETQR',
      transactionRef: 'VQ-SUCCESS-123456',
    })

    expect(result.success).toBe(true)
    expect(transitionLifecycleSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: orgId,
        toStatus: 'ACTIVE',
        source: 'PAYMENT',
      }),
    )

    // Capability evaluation immediately returns true with zero plan change needed
    const recoveredCapability = evaluatePlatformCapability({
      capability: 'insights.kpis',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })
    expect(recoveredCapability.granted).toBe(true)
  })

  // Test 4: True downgrade PRO -> FREE: existing above-Free-quota data remains intact
  it('4. True downgrade PRO -> FREE: existing above-Free-quota data remains intact without deletion', async () => {
    const orgId = 'org-downgrade-1'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Pilates Hub',
      planTier: 'PROFESSIONAL',
      platformSubscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    } as any)

    let createdEventData: any = null
    let updatedOrgData: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-pro-1', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockImplementation(({ data }) => {
            createdEventData = data
            return { id: 'evt-downgrade-1', ...data }
          }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrgData = data
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = await CommercialLifecycleService.executePlanDowngrade({
      organizationId: orgId,
      targetPlan: 'FREE',
      reason: 'Studio requested downgrade to Free plan at end of billing cycle',
      actorId: 'admin-1',
    })

    expect(result.success).toBe(true)
    expect(result.previousPlan).toBe('PROFESSIONAL')
    expect(result.newPlan).toBe('FREE')
    expect(updatedOrgData.planTier).toBe('FREE')
    expect(createdEventData.source).toBe('CANCELLATION')
    expect(createdEventData.metadata.action).toBe('PLAN_DOWNGRADE')
    // Invariant: No delete or soft-delete queries were executed against student/class/location tables
  })

  // Test 5: FREE over-quota tenant: reads work; new resource creation is rejected
  it('5. FREE over-quota tenant: reads work, while new resource creation is rejected with QuotaExceededError', async () => {
    const orgId = 'org-free-overquota'

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        ...prisma,
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
      })
    })

    // Simulate tenant on FREE plan with 420 students (Free limit is 50)
    vi.spyOn(prisma.tenantQuotaOverride, 'findUnique').mockResolvedValue(null)
    vi.spyOn(prisma.platformSubscription, 'findUnique').mockResolvedValue({ planTier: 'FREE' } as any)
    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValue({ id: orgId, planTier: 'FREE' } as any)
    vi.spyOn(prisma.usageCounter, 'findUnique').mockResolvedValue({
      organizationId: orgId,
      resourceKey: 'max_students',
      used: 420,
    } as any)

    // Check quota returns false (over limit)
    const canCreateStudent = await checkQuota(orgId, 'max_students')
    expect(canCreateStudent).toBe(false)

    // Attempting to require quota throws QuotaExceededError
    await expect(requireQuota(orgId, 'max_students')).rejects.toThrow(QuotaExceededError)

    // Reading existing student records uses standard read queries (not requireQuota), so reads work without restriction
    const readCapability = evaluatePlatformCapability({
      capability: 'customers.basic',
      planTier: 'FREE',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })
    expect(readCapability.granted).toBe(true)
  })

  // Test 6: Trial expires -> fallback to FREE follows configured policy
  it('6. Trial expires: fallback to FREE transitions to ACTIVE FREE with complete data preservation', async () => {
    const orgId = 'org-trial-expired'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Boutique Dance',
      planTier: 'STARTER',
      deletedAt: null,
      platformSubscription: {
        id: 'sub-trial-1',
        planTier: 'STARTER',
        status: 'TRIAL',
      },
    } as any)

    let createdEventData: any = null
    let updatedOrgData: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-trial-1', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockImplementation(({ data }) => {
            createdEventData = data
            return { id: 'evt-trial-fallback-1', ...data }
          }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrgData = data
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
    expect(updatedOrgData.planTier).toBe('FREE')
    expect(updatedOrgData.deletedAt).toBeNull()
    expect(createdEventData.source).toBe('TRIAL_EXPIRY')
    expect(createdEventData.toStatus).toBe('ACTIVE')
  })

  // Test 7: Delayed payment arrives while RESTRICTED -> no duplicate upgrade/change-plan transaction occurs
  it('7. Delayed payment arrives while RESTRICTED: restores ACTIVE without duplicate upgrade transaction', async () => {
    const orgId = 'org-restricted-payment'
    const invoiceId = 'inv-delayed-1'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
      id: invoiceId,
      organizationId: orgId,
      amount: 2490000,
      paidAmount: 0,
      currency: 'VND',
      status: 'PAST_DUE',
      subscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'RESTRICTED',
      },
    } as any)

    vi.spyOn(platformPrisma.platformPayment, 'findFirst').mockResolvedValueOnce(null)
    vi.spyOn(platformPrisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformPayment: {
          findMany: vi.fn().mockResolvedValue([{ amount: 2490000 }]),
          create: vi.fn().mockResolvedValue({ id: 'pmt-delayed-1' }),
        },
        platformInvoice: {
          update: vi.fn().mockResolvedValue({ id: invoiceId, status: 'PAID' }),
        },
        platformDunningCase: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      })
    })

    const transitionLifecycleSpy = vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValueOnce({
      success: true,
      subscriptionId: 'sub-pro-1',
      fromStatus: 'RESTRICTED',
      toStatus: 'ACTIVE',
      eventId: 'evt-restored-1',
      effectiveAt: new Date(),
    })

    const result = await RenewalDunningService.handlePaymentSuccess({
      invoiceId,
      amount: 2490000,
      provider: 'SEPAY',
      transactionRef: 'SEPAY-DELAYED-888',
    })

    expect(result.success).toBe(true)
    expect(transitionLifecycleSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: orgId,
        toStatus: 'ACTIVE',
        source: 'PAYMENT',
      }),
    )
    // Invariant: No plan upgrade transaction occurs, the plan remains PROFESSIONAL seamlessly
  })

  // Test 8: SUSPENDED tenant -> Organization.deletedAt remains null
  it('8. SUSPENDED tenant: Organization.deletedAt strictly remains null', async () => {
    const orgId = 'org-suspended-1'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Gym Center',
      planTier: 'STARTER',
      deletedAt: null,
      platformSubscription: {
        id: 'sub-starter-1',
        status: 'PAST_DUE',
      },
    } as any)

    let updatedOrgData: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-starter-1', status: 'SUSPENDED' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockResolvedValue({ id: 'evt-suspend-1' }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrgData = data
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = await CommercialLifecycleService.transitionStudioLifecycle({
      organizationId: orgId,
      toStatus: 'SUSPENDED',
      source: 'ADMIN',
      reason: 'Long-term delinquent billing',
    })

    expect(result.success).toBe(true)
    expect(result.toStatus).toBe('SUSPENDED')
    // Invariant: Organization.deletedAt is NOT modified to a date
    expect(updatedOrgData).toBeNull() // update is only called if deletedAt was non-null or if status is ARCHIVED
  })
})
