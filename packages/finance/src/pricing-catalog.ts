import { Money } from './money.ts'

export type CanonicalPlanTier = 'STARTER' | 'PRO' | 'SCALE' | 'PROFESSIONAL' | 'ENTERPRISE'
export type BillingInterval = 'MONTHLY' | 'YEARLY'

export interface PlatformPlanPriceDefinition {
  readonly canonicalPriceId: string
  readonly planTier: CanonicalPlanTier
  readonly billingInterval: BillingInterval
  readonly currency: string
  readonly amount: Money
  readonly active: boolean
}

export function buildCanonicalPriceId(
  tier: string,
  interval: string,
  currency: string,
): string {
  const normTier = normalizeCanonicalPlanTier(tier)
  const normInterval = normalizeBillingInterval(interval)
  const normCurrency = (currency || '').trim().toUpperCase()
  return `${normTier.toLowerCase()}_${normInterval.toLowerCase()}_${normCurrency.toLowerCase()}`
}

export class UnlistedPlanPriceError extends Error {
  constructor(tier: string, interval: string, currency: string) {
    super(
      `No explicit price configured for plan '${tier}', interval '${interval}', currency '${currency}'. Runtime FX derivation is forbidden.`,
    )
    this.name = 'UnlistedPlanPriceError'
  }
}

/**
 * Normalizes input plan tier string to CanonicalPlanTier ('PRO', 'SCALE', 'STARTER').
 */
export function normalizeCanonicalPlanTier(tier: string): CanonicalPlanTier {
  const upper = (tier || '').trim().toUpperCase()
  if (upper === 'PRO' || upper === 'PROFESSIONAL') return 'PRO'
  if (upper === 'SCALE' || upper === 'ENTERPRISE') return 'SCALE'
  if (upper === 'STARTER' || upper === 'BASIC') return 'STARTER'
  throw new Error(`Unknown plan tier: '${tier}'`)
}

/**
 * Normalizes billing interval.
 */
export function normalizeBillingInterval(interval: string): BillingInterval {
  const upper = (interval || '').trim().toUpperCase()
  if (upper === 'ANNUAL' || upper === 'YEARLY') return 'YEARLY'
  if (upper === 'MONTHLY') return 'MONTHLY'
  throw new Error(`Unsupported billing interval: '${interval}'. Supported: MONTHLY, YEARLY.`)
}

/**
 * Canonical Multi-Currency Platform Pricing Catalog (Synced 1:1 with STUVIN Open-Core + Cloud v2.0).
 * Prices are explicit per (planTier, billingInterval, currency).
 * RUNTIME FX DERIVATION IS STRICTLY PROHIBITED.
 *
 * - STARTER: 249,000đ/mo (2,388,000đ/yr) | $19/mo ($180/yr) | AUD 29/mo (AUD 276/yr)
 * - PRO:     599,000đ/mo (5,748,000đ/yr) | $49/mo ($468/yr) | AUD 69/mo (AUD 660/yr)
 * - SCALE:   1,199,000đ/mo (11,508,000đ/yr) | $99/mo ($948/yr) | AUD 149/mo (AUD 1,428/yr)
 */
const RAW_PLATFORM_PRICING: Omit<PlatformPlanPriceDefinition, 'canonicalPriceId'>[] = [
  // --- STARTER ---
  {
    planTier: 'STARTER',
    billingInterval: 'MONTHLY',
    currency: 'AUD',
    amount: new Money('29.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'STARTER',
    billingInterval: 'MONTHLY',
    currency: 'USD',
    amount: new Money('19.00', 'USD'),
    active: true,
  },
  {
    planTier: 'STARTER',
    billingInterval: 'MONTHLY',
    currency: 'VND',
    amount: new Money(249000, 'VND'),
    active: true,
  },
  {
    planTier: 'STARTER',
    billingInterval: 'YEARLY',
    currency: 'AUD',
    amount: new Money('276.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'STARTER',
    billingInterval: 'YEARLY',
    currency: 'USD',
    amount: new Money('180.00', 'USD'),
    active: true,
  },
  {
    planTier: 'STARTER',
    billingInterval: 'YEARLY',
    currency: 'VND',
    amount: new Money(2388000, 'VND'),
    active: true,
  },

  // --- PRO (Canonical) ---
  {
    planTier: 'PRO',
    billingInterval: 'MONTHLY',
    currency: 'AUD',
    amount: new Money('69.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'PRO',
    billingInterval: 'MONTHLY',
    currency: 'USD',
    amount: new Money('49.00', 'USD'),
    active: true,
  },
  {
    planTier: 'PRO',
    billingInterval: 'MONTHLY',
    currency: 'VND',
    amount: new Money(599000, 'VND'),
    active: true,
  },
  {
    planTier: 'PRO',
    billingInterval: 'YEARLY',
    currency: 'AUD',
    amount: new Money('660.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'PRO',
    billingInterval: 'YEARLY',
    currency: 'USD',
    amount: new Money('468.00', 'USD'),
    active: true,
  },
  {
    planTier: 'PRO',
    billingInterval: 'YEARLY',
    currency: 'VND',
    amount: new Money(5748000, 'VND'),
    active: true,
  },

  // --- SCALE (Canonical) ---
  {
    planTier: 'SCALE',
    billingInterval: 'MONTHLY',
    currency: 'AUD',
    amount: new Money('149.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'SCALE',
    billingInterval: 'MONTHLY',
    currency: 'USD',
    amount: new Money('99.00', 'USD'),
    active: true,
  },
  {
    planTier: 'SCALE',
    billingInterval: 'MONTHLY',
    currency: 'VND',
    amount: new Money(1199000, 'VND'),
    active: true,
  },
  {
    planTier: 'SCALE',
    billingInterval: 'YEARLY',
    currency: 'AUD',
    amount: new Money('1428.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'SCALE',
    billingInterval: 'YEARLY',
    currency: 'USD',
    amount: new Money('948.00', 'USD'),
    active: true,
  },
  {
    planTier: 'SCALE',
    billingInterval: 'YEARLY',
    currency: 'VND',
    amount: new Money(11508000, 'VND'),
    active: true,
  },

  // --- PROFESSIONAL (Legacy Alias for PRO) ---
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'MONTHLY',
    currency: 'AUD',
    amount: new Money('69.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'MONTHLY',
    currency: 'USD',
    amount: new Money('49.00', 'USD'),
    active: true,
  },
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'MONTHLY',
    currency: 'VND',
    amount: new Money(599000, 'VND'),
    active: true,
  },
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'YEARLY',
    currency: 'AUD',
    amount: new Money('660.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'YEARLY',
    currency: 'USD',
    amount: new Money('468.00', 'USD'),
    active: true,
  },
  {
    planTier: 'PROFESSIONAL',
    billingInterval: 'YEARLY',
    currency: 'VND',
    amount: new Money(5748000, 'VND'),
    active: true,
  },

  // --- ENTERPRISE (Legacy Alias for SCALE) ---
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'MONTHLY',
    currency: 'AUD',
    amount: new Money('149.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'MONTHLY',
    currency: 'USD',
    amount: new Money('99.00', 'USD'),
    active: true,
  },
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'MONTHLY',
    currency: 'VND',
    amount: new Money(1199000, 'VND'),
    active: true,
  },
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'YEARLY',
    currency: 'AUD',
    amount: new Money('1428.00', 'AUD'),
    active: true,
  },
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'YEARLY',
    currency: 'USD',
    amount: new Money('948.00', 'USD'),
    active: true,
  },
  {
    planTier: 'ENTERPRISE',
    billingInterval: 'YEARLY',
    currency: 'VND',
    amount: new Money(11508000, 'VND'),
    active: true,
  },
]

export const CANONICAL_PLATFORM_PRICING: PlatformPlanPriceDefinition[] = RAW_PLATFORM_PRICING.map(
  (item) => ({
    ...item,
    canonicalPriceId: buildCanonicalPriceId(item.planTier, item.billingInterval, item.currency),
  }),
)

/**
 * Retrieves explicit platform plan price for a given tier, interval, and currency.
 * Throws UnlistedPlanPriceError if no explicit price exists.
 */
export function getPlatformPlanPrice(
  tier: string,
  interval: string,
  currency: string,
): PlatformPlanPriceDefinition {
  const normTier = normalizeCanonicalPlanTier(tier)
  const normInterval = normalizeBillingInterval(interval)
  const normCurrency = (currency || '').trim().toUpperCase()

  const match = CANONICAL_PLATFORM_PRICING.find(
    (p) =>
      p.planTier === normTier &&
      p.billingInterval === normInterval &&
      p.currency === normCurrency &&
      p.active,
  )

  if (!match) {
    throw new UnlistedPlanPriceError(normTier, normInterval, normCurrency)
  }

  return match
}
