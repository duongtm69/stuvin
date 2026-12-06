/**
 * packages/finance/tests/provider-capabilities.test.ts
 *
 * Unit tests for Provider Capabilities and Domain A Merchant Separation (R4A-11, R4A-12, R4A-13, R4A-24).
 */

import { describe, it, expect } from 'vitest'
import {
  validateProviderCapability,
  assertDomainAMerchantBoundary,
  PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID,
} from '../src/subscription/provider-capabilities.ts'
import {
  InvalidProviderCapabilityError,
  MerchantBoundaryViolationError,
} from '../src/subscription/member-subscription.types.ts'

describe('Provider Capabilities & Merchant Boundary Guard (R4A-13, R4A-24)', () => {
  describe('Provider Capability Validation', () => {
    it('allows valid pairing: SEPAY with MANUAL_INVOICE and MANUAL execution', () => {
      expect(() =>
        validateProviderCapability('SEPAY', 'MANUAL', 'MANUAL_INVOICE'),
      ).not.toThrow()
    })

    it('allows valid pairing: SEPAY with BANK_TRANSFER and MANUAL execution', () => {
      expect(() =>
        validateProviderCapability('SEPAY', 'MANUAL', 'BANK_TRANSFER'),
      ).not.toThrow()
    })

    it('rejects illegal pairing: SEPAY with AUTO_CHARGE (fails closed)', () => {
      expect(() =>
        validateProviderCapability('SEPAY', 'STUVIN_MANAGED', 'AUTO_CHARGE'),
      ).toThrow(InvalidProviderCapabilityError)
    })

    it('rejects illegal pairing: VIETQR with PROVIDER_MANAGED (fails closed)', () => {
      expect(() =>
        validateProviderCapability('VIETQR', 'PROVIDER_MANAGED', 'PROVIDER_SUBSCRIPTION'),
      ).toThrow(InvalidProviderCapabilityError)
    })

    it('rejects illegal pairing: BANK_TRANSFER with STUVIN_MANAGED (fails closed)', () => {
      expect(() =>
        validateProviderCapability('SEPAY', 'STUVIN_MANAGED', 'BANK_TRANSFER'),
      ).toThrow(InvalidProviderCapabilityError)
    })

    it('allows valid pairing: STRIPE with AUTO_CHARGE and STUVIN_MANAGED', () => {
      expect(() =>
        validateProviderCapability('STRIPE', 'STUVIN_MANAGED', 'AUTO_CHARGE'),
      ).not.toThrow()
    })

    it('allows valid pairing: STRIPE with PROVIDER_SUBSCRIPTION and PROVIDER_MANAGED', () => {
      expect(() =>
        validateProviderCapability('STRIPE', 'PROVIDER_MANAGED', 'PROVIDER_SUBSCRIPTION'),
      ).not.toThrow()
    })
  })

  describe('Absolute Merchant Boundary Guard (R4A-24)', () => {
    it('throws MerchantBoundaryViolationError if Domain A attempts to use STUVIN platform Stripe account', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          stripeAccountId: PLATFORM_DOMAIN_B_STRIPE_ACCOUNT_ID,
        }),
      ).toThrow(MerchantBoundaryViolationError)
    })

    it('allows legitimate Studio-owned connected account', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          stripeAccountId: 'acct_studio_connected_123456789',
        }),
      ).not.toThrow()
    })

    it('allows non-Stripe providers without account ID', () => {
      expect(() =>
        assertDomainAMerchantBoundary({}),
      ).not.toThrow()
    })

    it('generically rejects platform-owned credentials even if Stripe account ID is changed', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          isPlatformOwned: true,
          stripeAccountId: 'acct_future_dynamic_platform_id_999',
        }),
      ).toThrow(MerchantBoundaryViolationError)
    })

    it('generically rejects PLATFORM_BILLING merchant domain', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          merchantDomain: 'PLATFORM_BILLING',
        }),
      ).toThrow(MerchantBoundaryViolationError)
    })

    it('rejects cross-organization credential access (Studio A using Studio B credentials)', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          organizationId: 'org_studio_A',
          credentialOrganizationId: 'org_studio_B',
        }),
      ).toThrow(MerchantBoundaryViolationError)
    })

    it('allows valid Studio A credentials bound to Studio A', () => {
      expect(() =>
        assertDomainAMerchantBoundary({
          organizationId: 'org_studio_A',
          credentialOrganizationId: 'org_studio_A',
          merchantDomain: 'MEMBER_COMMERCE',
        }),
      ).not.toThrow()
    })
  })

  describe('Provider Execution Conflict Guards (R4A-13, R4A-26, R4A-27)', () => {
    it('rejects PROVIDER_MANAGED paired with AUTO_CHARGE (conflict: exactly one execution authority)', () => {
      expect(() =>
        validateProviderCapability('STRIPE', 'PROVIDER_MANAGED', 'AUTO_CHARGE'),
      ).toThrow(InvalidProviderCapabilityError)
    })

    it('rejects MANUAL paired with AUTO_CHARGE', () => {
      expect(() =>
        validateProviderCapability('SEPAY', 'MANUAL', 'AUTO_CHARGE'),
      ).toThrow(InvalidProviderCapabilityError)
    })
  })
})
