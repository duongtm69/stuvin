import { describe, it, expect } from 'vitest'
import { resolveBillingVsEntitlement } from '../src/platform-plan-resolver'

describe('Admin Override Semantics & Financial History Separation (Gate R2 Closing)', () => {
  it('overrides product entitlement to ENTERPRISE while billingPlanTier strictly remains STARTER', () => {
    const org = {
      id: 'org_admin_override_1',
      planTier: 'STARTER' as const,
      platformSubscription: {
        id: 'psub_starter_real',
        planTier: 'STARTER' as const,
        status: 'ACTIVE' as const,
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
      // Admin grants ENTERPRISE capabilities
      adminOverrideTier: 'ENTERPRISE' as const,
    }

    const result = resolveBillingVsEntitlement(org)

    // 1. Effective entitlement reflects admin override
    expect(result.effectiveEntitlementTier).toBe('ENTERPRISE')
    expect(result.adminOverrideTier).toBe('ENTERPRISE')

    // 2. Billing plan remains STARTER
    expect(result.billingPlanTier).toBe('STARTER')

    // 3. Proves no financial mutation: subscription model is untouched
    expect(org.platformSubscription.planTier).toBe('STARTER')
  })

  it('evaluates entitlement equal to billing plan when no admin override exists', () => {
    const org = {
      id: 'org_no_override',
      planTier: 'PROFESSIONAL' as const,
      platformSubscription: {
        id: 'psub_pro',
        planTier: 'PROFESSIONAL' as const,
        status: 'ACTIVE' as const,
      },
      adminOverrideTier: null,
    }

    const result = resolveBillingVsEntitlement(org)

    expect(result.effectiveEntitlementTier).toBe('PROFESSIONAL')
    expect(result.billingPlanTier).toBe('PROFESSIONAL')
    expect(result.adminOverrideTier).toBeNull()
  })
})
