import { describe, it, expect } from 'vitest'
import { resolveEffectivePlanTier } from '../src/platform-plan-resolver'

describe('Canonical Platform Plan Entitlement Resolver (Gate R2)', () => {
  it('resolves FREE when target is null or undefined', () => {
    expect(resolveEffectivePlanTier(null)).toBe('FREE')
    expect(resolveEffectivePlanTier(undefined)).toBe('FREE')
    expect(resolveEffectivePlanTier({})).toBe('FREE')
  })

  it('falls back safely to FREE post-cutover when no platformSubscription exists, and allows legacy only with explicit flag', () => {
    // Default post-cutover: safe fallback to FREE
    expect(resolveEffectivePlanTier({ planTier: 'PROFESSIONAL' })).toBe('FREE')
    expect(resolveEffectivePlanTier({ planTier: 'ENTERPRISE' })).toBe('FREE')
    expect(resolveEffectivePlanTier({ planTier: 'STARTER' })).toBe('FREE')
    expect(resolveEffectivePlanTier({ planTier: null })).toBe('FREE')

    // With explicit legacy fallback compatibility flag
    process.env.ALLOW_LEGACY_BILLING_FALLBACK = 'true'
    expect(resolveEffectivePlanTier({ planTier: 'PRO' })).toBe('PRO')
    expect(resolveEffectivePlanTier({ planTier: 'SCALE' })).toBe('SCALE')
    expect(resolveEffectivePlanTier({ planTier: 'PROFESSIONAL' })).toBe('PROFESSIONAL')
    delete process.env.ALLOW_LEGACY_BILLING_FALLBACK
  })

  it('prioritizes platformSubscription over organization.planTier', () => {
    const resultPro = resolveEffectivePlanTier({
      planTier: 'FREE',
      platformSubscription: {
        planTier: 'PRO',
        status: 'ACTIVE',
      },
    })
    expect(resultPro).toBe('PRO')

    const result = resolveEffectivePlanTier({
      planTier: 'FREE',
      platformSubscription: {
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
      },
    })
    expect(result).toBe('PROFESSIONAL')
  })

  it('resolves active and trialing lifecycle statuses to the subscription tier', () => {
    for (const status of ['ACTIVE', 'TRIAL', 'TRIALING', 'GRACE_PERIOD'] as const) {
      const resultScale = resolveEffectivePlanTier({
        platformSubscription: {
          planTier: 'SCALE',
          status,
        },
      })
      expect(resultScale).toBe('SCALE')

      const result = resolveEffectivePlanTier({
        platformSubscription: {
          planTier: 'ENTERPRISE',
          status,
        },
      })
      expect(result).toBe('ENTERPRISE')
    }
  })

  it('resolves PAST_DUE within currentPeriodEnd grace window to subscription tier', () => {
    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    const result = resolveEffectivePlanTier({
      platformSubscription: {
        planTier: 'STARTER',
        status: 'PAST_DUE',
        currentPeriodEnd: futureDate,
      },
    })
    expect(result).toBe('STARTER')
  })

  it('falls back to FREE for PAST_DUE past currentPeriodEnd', () => {
    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const result = resolveEffectivePlanTier({
      platformSubscription: {
        planTier: 'PROFESSIONAL',
        status: 'PAST_DUE',
        currentPeriodEnd: pastDate,
      },
    })
    expect(result).toBe('FREE')
  })

  it('falls back to FREE for non-entitled statuses', () => {
    const nonEntitledStatuses = [
      'PENDING_ACTIVATION',
      'RESTRICTED',
      'SUSPENDED',
      'CANCELLED',
      'CANCELED',
      'TRIAL_EXPIRED',
      'ARCHIVED',
      'PAUSED',
    ] as const

    for (const status of nonEntitledStatuses) {
      const result = resolveEffectivePlanTier({
        planTier: 'ENTERPRISE', // Even if org.planTier claims ENTERPRISE
        platformSubscription: {
          planTier: 'ENTERPRISE',
          status,
        },
      })
      expect(result).toBe('FREE')
    }
  })
})
