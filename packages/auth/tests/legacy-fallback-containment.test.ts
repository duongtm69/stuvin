import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { resolveEffectivePlanTier } from '../src/platform-plan-resolver'

describe('Legacy Fallback Containment & Post-Cutover Safety (Gate R2 Closing)', () => {
  const originalEnv = process.env.ALLOW_LEGACY_BILLING_FALLBACK

  beforeEach(() => {
    delete process.env.ALLOW_LEGACY_BILLING_FALLBACK
  })

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.ALLOW_LEGACY_BILLING_FALLBACK = originalEnv
    } else {
      delete process.env.ALLOW_LEGACY_BILLING_FALLBACK
    }
  })

  it('uses canonical PlatformSubscription when present', () => {
    const org = {
      id: 'org_canonical_present',
      planTier: 'FREE' as const,
      platformSubscription: {
        planTier: 'PROFESSIONAL' as const,
        status: 'ACTIVE' as const,
      },
    }

    const effectiveTier = resolveEffectivePlanTier(org)
    expect(effectiveTier).toBe('PROFESSIONAL')
  })

  it('proves post-cutover mode rejects legacy PRO and returns FREE when canonical subscription is missing', () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // Legacy org with legacy PRO tier projection, but missing canonical PlatformSubscription
    const orgWithMissingCanonical = {
      id: 'org_legacy_anomaly',
      planTier: 'PROFESSIONAL' as const,
      platformSubscription: null,
    }

    // Default post-cutover: must NOT silently grant PRO
    const effectiveTier = resolveEffectivePlanTier(orgWithMissingCanonical)

    expect(effectiveTier).toBe('FREE')
    expect(effectiveTier).not.toBe('PROFESSIONAL')

    // Proves structured observability signal was emitted
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[OBSERVABILITY] ANOMALY_CANONICAL_SUBSCRIPTION_MISSING'),
    )

    consoleWarnSpy.mockRestore()
  })

  it('allows legacy fallback only when explicit compatibility flag ALLOW_LEGACY_BILLING_FALLBACK=true is set', () => {
    process.env.ALLOW_LEGACY_BILLING_FALLBACK = 'true'

    const orgWithMissingCanonical = {
      id: 'org_legacy_compat',
      planTier: 'PROFESSIONAL' as const,
      platformSubscription: null,
    }

    const effectiveTier = resolveEffectivePlanTier(orgWithMissingCanonical)
    expect(effectiveTier).toBe('PROFESSIONAL')
  })
})
