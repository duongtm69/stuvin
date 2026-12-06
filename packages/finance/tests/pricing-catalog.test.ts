import { describe, it, expect } from 'vitest'
import {
  getPlatformPlanPrice,
  normalizeCanonicalPlanTier,
  normalizeBillingInterval,
  UnlistedPlanPriceError,
} from '../src/pricing-catalog.ts'

describe('Platform Pricing Catalog (R1-2 & R1-16)', () => {
  it('returns explicit prices for STUVIN Pro across AUD, USD, VND', () => {
    const au = getPlatformPlanPrice('PRO', 'MONTHLY', 'AUD')
    expect(au.amount.amount.toString()).toBe('69')
    expect(au.currency).toBe('AUD')

    const us = getPlatformPlanPrice('PROFESSIONAL', 'MONTHLY', 'USD')
    expect(us.amount.amount.toString()).toBe('49')
    expect(us.currency).toBe('USD')

    const vn = getPlatformPlanPrice('PRO', 'MONTHLY', 'VND')
    expect(vn.amount.amount.toString()).toBe('599000')
    expect(vn.currency).toBe('VND')
  })

  it('returns explicit annual prices with discounts', () => {
    const auAnnual = getPlatformPlanPrice('PRO', 'YEARLY', 'AUD')
    expect(auAnnual.amount.amount.toString()).toBe('660')

    const vnAnnual = getPlatformPlanPrice('PRO', 'YEARLY', 'VND')
    expect(vnAnnual.amount.amount.toString()).toBe('5748000')
  })

  it('normalizes plan tier aliases', () => {
    expect(normalizeCanonicalPlanTier('PRO')).toBe('PRO')
    expect(normalizeCanonicalPlanTier('pro')).toBe('PRO')
    expect(normalizeCanonicalPlanTier('PROFESSIONAL')).toBe('PRO')
    expect(normalizeCanonicalPlanTier('SCALE')).toBe('SCALE')
    expect(normalizeCanonicalPlanTier('ENTERPRISE')).toBe('SCALE')
    expect(normalizeCanonicalPlanTier('STARTER')).toBe('STARTER')
    expect(normalizeCanonicalPlanTier('BASIC')).toBe('STARTER')
  })

  it('normalizes billing interval aliases', () => {
    expect(normalizeBillingInterval('monthly')).toBe('MONTHLY')
    expect(normalizeBillingInterval('YEARLY')).toBe('YEARLY')
    expect(normalizeBillingInterval('annual')).toBe('YEARLY')
  })

  it('strictly rejects unlisted currencies (no runtime FX fallback)', () => {
    // EUR is not currently listed in platform plan prices
    expect(() => getPlatformPlanPrice('PRO', 'MONTHLY', 'EUR')).toThrow(UnlistedPlanPriceError)
    // SGD is not listed
    expect(() => getPlatformPlanPrice('PRO', 'MONTHLY', 'SGD')).toThrow(UnlistedPlanPriceError)
  })

  it('ensures Money objects returned are canonical and lossless', () => {
    const proAud = getPlatformPlanPrice('PRO', 'MONTHLY', 'AUD')
    expect(proAud.amount.toGatewayMinorUnits()).toBe(6900)

    const proVnd = getPlatformPlanPrice('PRO', 'MONTHLY', 'VND')
    expect(proVnd.amount.toGatewayMinorUnits()).toBe(599000)
  })
})
