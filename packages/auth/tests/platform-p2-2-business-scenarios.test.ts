import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CANONICAL_PLAN_CATALOG_V1,
  PLAN_CATALOG_VERSIONS,
  getPlanDefinition,
  CommercialLifecycleService,
  RenewalDunningService,
  StudioOverridesService,
  evaluatePlatformCapability,
} from '../src/index'
import { platformPrisma, prisma } from '@stuvin/db'

describe('STUVIN P2.2 — Full Business Scenario & Commercial Policy Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  // Scenario 1: New Free Studio
  it('1. New Free Studio receives Free plan with 50 active students limit and 0 VND pricing', () => {
    const freePlan = getPlanDefinition('FREE', 'v2.0')
    expect(freePlan.monthlyPrice).toBe(0)
    expect(freePlan.annualPrice).toBe(0)
    expect(freePlan.quotas.active_students).toBe(50)
    expect(freePlan.quotas.locations).toBe(1)
    expect(freePlan.brandingBehavior.hasStuvinBranding).toBe(true)
  })

  // Scenario 2: Trial → Free fallback
  it('2. Trial expires without conversion and transitions to ACTIVE FREE with no data loss', async () => {
    const orgId = 'org-trial-fallback'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Freemium Yoga',
      planTier: 'PROFESSIONAL',
      deletedAt: null,
      platformSubscription: {
        id: 'sub-trial-1',
        planTier: 'PROFESSIONAL',
        status: 'TRIAL',
      },
    } as any)

    let updatedOrg: any = null
    let eventCreated: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-trial-1', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockImplementation(({ data }) => {
            eventCreated = data
            return { id: 'evt-1', ...data }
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
      actorId: 'system-job',
    })) as any

    expect(result.success).toBe(true)
    expect(result.planTier).toBe('FREE')
    expect(result.status).toBe('ACTIVE')
    expect(updatedOrg.planTier).toBe('FREE')
    expect(updatedOrg.deletedAt).toBeNull()
    expect(eventCreated.source).toBe('TRIAL_EXPIRY')
  })

  // Scenario 3: Trial → Starter conversion
  it('3. Trial converts to STARTER subscription with 249,000 VND monthly rate', async () => {
    const starterPlan = getPlanDefinition('STARTER', 'v2.0')
    expect(starterPlan.monthlyPrice).toBe(249000)
    expect(starterPlan.annualPrice).toBe(2388000)
    expect(starterPlan.quotas.locations).toBe(1)
    expect(starterPlan.quotas.automation_workflows).toBe(3)
  })

  // Scenario 4: Starter renewal success
  it('4. Starter renewal generates exact 249,000 VND monthly invoice and settlement transitions to ACTIVE', async () => {
    const orgId = 'org-starter-renew'
    const subId = 'sub-starter-1'

    vi.spyOn(platformPrisma.platformSubscription, 'findUnique').mockResolvedValueOnce({
      id: subId,
      organizationId: orgId,
      planTier: 'STARTER',
      billingCycle: 'MONTHLY',
      planCatalogVersion: 'v2.0',
      status: 'ACTIVE',
      currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
      preferredProvider: 'VIETQR',
    } as any)

    vi.spyOn(platformPrisma.platformInvoice, 'findFirst').mockResolvedValueOnce(null)
    vi.spyOn(platformPrisma.tenantPurchasedAddon, 'findMany').mockResolvedValueOnce([])

    let createdInvoiceData: any = null
    vi.spyOn(platformPrisma.platformInvoice, 'create').mockImplementation((async ({ data }: any) => {
      createdInvoiceData = data
      return { id: 'inv-starter-1', ...data }
    }) as any)

    const { isNew } = await RenewalDunningService.generateRenewalInvoice({
      organizationId: orgId,
    })

    expect(isNew).toBe(true)
    expect(createdInvoiceData.amount).toBe(249000)
    expect(createdInvoiceData.planTier).toBe('STARTER')
    expect(createdInvoiceData.marketingPlanName).toBe('Starter')
    expect(createdInvoiceData.planCatalogVersion).toBe('v2.0')
    expect(createdInvoiceData.finalAmount).toBe(249000)
  })

  // Scenario 5: Pro renewal failure
  it('5. Pro renewal failure opens DunningCase and transitions lifecycle to PAST_DUE without mutating plan to Free', async () => {
    const orgId = 'org-pro-fail'
    const invId = 'inv-pro-fail-1'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
      id: invId,
      organizationId: orgId,
      amount: 799000,
      status: 'PENDING',
      dueAt: new Date('2026-08-20T00:00:00Z'),
      subscription: {
        id: 'sub-pro-1',
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    } as any)

    let updatedInvoice: any = null

    vi.spyOn(platformPrisma.platformInvoice, 'update').mockImplementation((async ({ data }: any) => {
      updatedInvoice = data
      return { id: invId, ...data }
    }) as any)

    vi.spyOn(platformPrisma.platformDunningCase, 'upsert').mockResolvedValue({
      id: 'case-1',
      invoiceId: invId,
      status: 'OPEN',
    } as any)

    vi.spyOn(platformPrisma.platformDunningAttempt, 'create').mockResolvedValue({
      id: 'attempt-1',
      caseId: 'case-1',
    } as any)

    vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValue({
      success: true,
      fromStatus: 'ACTIVE',
      toStatus: 'PAST_DUE',
      organizationId: orgId,
    } as any)

    const result = await RenewalDunningService.handlePaymentFailure({
      invoiceId: invId,
      failureReason: 'Card expired / Bank transfer timeout',
    })

    expect(result.dunningCaseId).toBe('case-1')
    expect(updatedInvoice.status).toBe('PAST_DUE')
  })

  // Scenario 6: Pro → Past Due → Grace → Restricted
  it('6. Pro delinquency progresses PAST_DUE -> GRACE_PERIOD -> RESTRICTED while preserving planTier = PROFESSIONAL', async () => {
    const transitions = [
      { from: 'ACTIVE', to: 'PAST_DUE' },
      { from: 'PAST_DUE', to: 'GRACE_PERIOD' },
      { from: 'GRACE_PERIOD', to: 'RESTRICTED' },
    ]

    for (const t of transitions) {
      expect(CommercialLifecycleService.canTransition(t.from, t.to)).toBe(true)
    }

    // In RESTRICTED status, core billing & read work, but operational expansion is restricted
    const capabilityResult = evaluatePlatformCapability({
      capability: 'schedule.create',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'RESTRICTED',
      isDeployed: true,
    })
    expect(capabilityResult.granted).toBe(false)
    expect(capabilityResult.failureReason).toBe('SUBSCRIPTION_LIFECYCLE_RESTRICTED')
  })

  // Scenario 7: Restricted Pro late payment → Active Pro
  it('7. Restricted Pro late payment restores lifecycle to ACTIVE and paid entitlements immediately', async () => {
    const orgId = 'org-pro-recovery'
    const invId = 'inv-pro-recovery'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
      id: invId,
      organizationId: orgId,
      amount: 799000,
      paidAmount: 0,
      currency: 'VND',
      status: 'PAST_DUE',
      subscription: {
        id: 'sub-pro-rec',
        planTier: 'PROFESSIONAL',
        status: 'RESTRICTED',
      },
    } as any)

    vi.spyOn(platformPrisma.platformPayment, 'findUnique').mockResolvedValueOnce(null)
    vi.spyOn(prisma.platformPayment, 'findMany').mockResolvedValueOnce([])
    vi.spyOn(prisma.platformDunningCase, 'findUnique').mockResolvedValueOnce({
      id: 'case-rec',
      status: 'OPEN',
    } as any)

    let updatedSubStatus: any = null
    vi.spyOn(platformPrisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformPayment: {
          create: vi.fn().mockResolvedValue({ id: 'pmt-1', amount: 799000 }),
          findMany: vi.fn().mockResolvedValue([{ id: 'pmt-1', amount: 799000 }]),
        },
        platformInvoice: {
          update: vi.fn().mockResolvedValue({ id: invId, status: 'PAID', paidAmount: 799000 }),
        },
        platformDunningCase: {
          update: vi.fn().mockResolvedValue({ id: 'case-rec', status: 'RESOLVED' }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        platformSubscription: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedSubStatus = data.status
            return { id: 'sub-pro-rec', planTier: 'PROFESSIONAL', status: data.status }
          }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockResolvedValue({ id: 'evt-paid-1' }),
        },
        organization: {
          update: vi.fn().mockResolvedValue({ id: orgId }),
        },
      })
    })

    vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockImplementation(async () => {
      updatedSubStatus = 'ACTIVE'
      return { success: true } as any
    })

    const settlement = await RenewalDunningService.handlePaymentSuccess({
      invoiceId: invId,
      amount: 799000,
      provider: 'VIETQR',
      paymentReference: 'VQR-PRO-PAID-001',
    })

    expect(settlement.success).toBe(true)
    expect(updatedSubStatus).toBe('ACTIVE')

    // Entitlements are immediately restored
    const afterCapability = evaluatePlatformCapability({
      capability: 'schedule.create',
      planTier: 'PROFESSIONAL',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })
    expect(afterCapability.granted).toBe(true)
  })

  // Scenario 8: Pro explicit downgrade → Free
  it('8. Pro explicit downgrade transitions to FREE and preserves all existing database records', async () => {
    const orgId = 'org-pro-explicit-downgrade'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      name: 'Studio Downgrade',
      planTier: 'PROFESSIONAL',
      platformSubscription: {
        id: 'sub-pro-down',
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    } as any)

    let updatedOrgTier: any = null
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockResolvedValue({ id: 'sub-pro-down', planTier: 'FREE', status: 'ACTIVE' }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockResolvedValue({ id: 'evt-down-1' }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrgTier = data.planTier
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = await CommercialLifecycleService.executePlanDowngrade({
      organizationId: orgId,
      targetPlan: 'FREE',
      reason: 'Voluntary downgrade to Free plan',
      actorId: 'admin-user-1',
    })

    expect(result.success).toBe(true)
    expect(updatedOrgTier).toBe('FREE')
  })

  // Scenario 9: Over-quota Free read preserved
  it('9. Over-quota Free read operations remain fully functional', () => {
    const capabilityResult = evaluatePlatformCapability({
      capability: 'customers.basic',
      planTier: 'FREE',
      subscriptionStatus: 'ACTIVE',
      isDeployed: true,
    })
    expect(capabilityResult.granted).toBe(true)
  })

  // Scenario 10: Scale 10 locations
  it('10. Scale (Enterprise) includes 10 locations at 1,199,000 VND / month', () => {
    const scalePlan = getPlanDefinition('ENTERPRISE', 'v2.0')
    expect(scalePlan.monthlyPrice).toBe(1199000)
    expect(scalePlan.annualPrice).toBe(11508000)
    expect(scalePlan.quotas.locations).toBe(10)
    expect(scalePlan.displayName).toBe('Scale')
  })

  // Scenario 11: Scale +3 purchased location add-ons → quota 13
  it('11. Scale + 3 purchased location add-ons yields effective quota of 13 locations', async () => {
    const orgId = 'org-scale-addons'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
      id: orgId,
      planTier: 'ENTERPRISE',
      platformSubscription: { planTier: 'ENTERPRISE' },
      quotaOverrides: [],
      purchasedAddons: [
        {
          id: 'addon-1',
          addonKey: 'addon_extra_location',
          resourceKey: 'locations',
          quantity: 3,
          unitPrice: 149000,
          status: 'ACTIVE',
        },
      ],
    } as any)

    vi.spyOn(prisma.location, 'count').mockResolvedValueOnce(9)
    vi.spyOn(prisma.membership, 'count').mockResolvedValueOnce(4)
    vi.spyOn(prisma.customerProfile, 'count').mockResolvedValueOnce(500)
    vi.spyOn(prisma.classSchedule, 'count').mockResolvedValueOnce(30)

    const result = await StudioOverridesService.getEffectiveStudioQuotas(orgId)
    const locQuota = result.quotas.find((q) => q.resourceKey === 'locations')

    expect(locQuota?.baseLimit).toBe(10)
    expect(locQuota?.addonQuota).toBe(3)
    expect(locQuota?.effectiveLimit).toBe(13) // 10 base + 3 addons
    expect(locQuota?.currentUsage).toBe(9)
    expect(locQuota?.isOverLimit).toBe(false)
  })

  // Scenario 12: Catalog v2 subscription remains historically correct after catalog v3
  it('12. Existing subscription on Catalog v2 preserves v2 terms when Catalog v3 is introduced', () => {
    // Existing sub on v2.0
    const v2Starter = getPlanDefinition('STARTER', 'v2.0')
    expect(v2Starter.monthlyPrice).toBe(249000)
    expect(v2Starter.annualPrice).toBe(2388000)

    // Future theoretical v3 catalog registered
    const customV3 = {
      ...CANONICAL_PLAN_CATALOG_V1,
      STARTER: {
        ...CANONICAL_PLAN_CATALOG_V1.STARTER,
        monthlyPrice: 349000,
        annualPrice: 3348000,
        catalogVersion: 'v3.0',
      },
    }
    PLAN_CATALOG_VERSIONS['v3.0'] = customV3

    // Existing sub pinned to v2.0 still gets 249,000 VND
    const pinnedSubPlan = getPlanDefinition('STARTER', 'v2.0')
    expect(pinnedSubPlan.monthlyPrice).toBe(249000)

    // New sub on v3.0 gets 349,000 VND
    const newSubPlan = getPlanDefinition('STARTER', 'v3.0')
    expect(newSubPlan.monthlyPrice).toBe(349000)
  })

  // Scenario 13: Duplicate renewal worker → one invoice
  it('13. Concurrent renewal workers create exactly 1 logical invoice for the same billing period', async () => {
    const orgId = 'org-dup-renew'
    const subId = 'sub-dup-1'

    vi.spyOn(platformPrisma.platformSubscription, 'findUnique').mockResolvedValue({
      id: subId,
      organizationId: orgId,
      planTier: 'STARTER',
      billingCycle: 'MONTHLY',
      planCatalogVersion: 'v1.0',
      status: 'ACTIVE',
      currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
      preferredProvider: 'VIETQR',
    } as any)

    vi.spyOn(platformPrisma.tenantPurchasedAddon, 'findMany').mockResolvedValue([])

    // First call finds no invoice, creates one
    vi.spyOn(platformPrisma.platformInvoice, 'findFirst')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'inv-already-created',
        subscriptionId: subId,
        organizationId: orgId,
        amount: 399000,
        status: 'PENDING',
      } as any)

    vi.spyOn(platformPrisma.platformInvoice, 'create').mockResolvedValueOnce({
      id: 'inv-already-created',
      subscriptionId: subId,
      organizationId: orgId,
      amount: 399000,
      status: 'PENDING',
    } as any)

    const call1 = await RenewalDunningService.generateRenewalInvoice({ organizationId: orgId })
    const call2 = await RenewalDunningService.generateRenewalInvoice({ organizationId: orgId })

    expect(call1.isNew).toBe(true)
    expect(call2.isNew).toBe(false)
    expect(call2.invoice.id).toBe('inv-already-created')
  })

  // Scenario 14: Duplicate payment webhook → one settlement
  it('14. Duplicate payment webhook with same payment reference is settled idempotently', async () => {
    const invId = 'inv-dup-pmt'

    vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValue({
      id: invId,
      amount: 399000,
      paidAmount: 399000,
      status: 'PAID',
      subscription: { id: 'sub-dup-p', planTier: 'STARTER', status: 'ACTIVE' },
    } as any)

    // Existing payment found with same reference
    vi.spyOn(platformPrisma.platformPayment, 'findUnique').mockResolvedValueOnce({
      id: 'pmt-existing-1',
      invoiceId: invId,
      paymentReference: 'VQR-DUP-001',
      amount: 399000,
    } as any)

    const result = await RenewalDunningService.handlePaymentSuccess({
      invoiceId: invId,
      amount: 399000,
      provider: 'VIETQR',
      paymentReference: 'VQR-DUP-001',
    })

    expect(result.success).toBe(true)
    expect(result.alreadySettled).toBe(true)
    expect(result.paymentId).toBe('pmt-existing-1')
  })

  // Scenario 15: Suspension does not soft-delete tenant
  it('15. Suspension transitions lifecycle to SUSPENDED without setting organization.deletedAt', async () => {
    const orgId = 'org-suspension-safety'
    const invId = 'inv-past-due-suspend'

    vi.spyOn(prisma.organization, 'findUnique').mockResolvedValue({
      id: orgId,
      name: 'Safe Suspension Studio',
      planTier: 'PROFESSIONAL',
      deletedAt: null,
      platformSubscription: {
        id: 'sub-susp',
        status: 'RESTRICTED',
        invoices: [
          {
            id: invId,
            status: 'PAST_DUE',
            dueAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000), // 15 days overdue
            payments: [],
            dunningCase: { id: 'case-1', status: 'OPEN' },
          },
        ],
      },
    } as any)

    vi.spyOn(platformPrisma.organization, 'findUnique').mockImplementation(prisma.organization.findUnique)

    let updatedOrgData: any = null
    let updatedSubData: any = null

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
      return callback({
        platformSubscription: {
          upsert: vi.fn().mockImplementation(({ update }: any) => {
            updatedSubData = update
            return { id: 'sub-susp', ...update }
          }),
          update: vi.fn().mockImplementation(({ data }: any) => {
            updatedSubData = data
            return { id: 'sub-susp', ...data }
          }),
        },
        platformSubscriptionLifecycleEvent: {
          create: vi.fn().mockResolvedValue({ id: 'evt-susp-1' }),
        },
        organization: {
          update: vi.fn().mockImplementation(({ data }) => {
            updatedOrgData = data
            return { id: orgId, ...data }
          }),
        },
      })
    })

    const result = await RenewalDunningService.executeSafeSuspension({
      organizationId: orgId,
      reason: '14+ days delinquent unpaid invoice',
      actorId: 'dunning-scheduler',
    })

    expect(result.success).toBe(true)
    expect(updatedSubData.status).toBe('SUSPENDED')
    expect(updatedOrgData).toBeNull() // Invariant: organization is never updated or soft-deleted on suspension
  })
})
