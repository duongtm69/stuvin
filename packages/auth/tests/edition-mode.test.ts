import { afterEach, describe, expect, it } from 'vitest'
import {
  getStuvinEdition,
  isCloudEdition,
  isCommunityEdition,
  resolveBillingVsEntitlement,
  resolveEffectivePlanTier,
} from '../src/index'

describe('STUVIN Community Edition Resolver', () => {
  const originalEdition = process.env.STUVIN_EDITION
  const originalPublicEdition = process.env.NEXT_PUBLIC_STUVIN_EDITION

  afterEach(() => {
    if (originalEdition === undefined) delete process.env.STUVIN_EDITION
    else process.env.STUVIN_EDITION = originalEdition

    if (originalPublicEdition === undefined) delete process.env.NEXT_PUBLIC_STUVIN_EDITION
    else process.env.NEXT_PUBLIC_STUVIN_EDITION = originalPublicEdition
  })

  it('locks production and development runtimes to community single-studio mode', () => {
    expect(getStuvinEdition({ NODE_ENV: 'production' })).toBe('community')
    expect(getStuvinEdition({ NODE_ENV: 'production', STUVIN_EDITION: 'cloud' })).toBe('community')
    expect(getStuvinEdition({ NODE_ENV: 'development' })).toBe('community')
    expect(isCommunityEdition({ NODE_ENV: 'production' })).toBe(true)
    expect(isCloudEdition({ NODE_ENV: 'production' })).toBe(false)
  })

  it('unlocks full SCALE studio entitlements in community mode', () => {
    process.env.STUVIN_EDITION = 'community'

    expect(resolveEffectivePlanTier({ id: 'org_1', planTier: 'FREE', platformSubscription: null })).toBe('SCALE')
    expect(resolveBillingVsEntitlement({ id: 'org_1', planTier: 'FREE', platformSubscription: null })).toEqual({
      billingPlanTier: 'SCALE',
      effectiveEntitlementTier: 'SCALE',
      adminOverrideTier: null,
    })
  })
})
