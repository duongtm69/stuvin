/**
 * packages/auth/src/platform-commercial-catalog.ts
 *
 * Single Canonical Source of Truth for STUVIN Plans, Pricing, Quotas, Entitlements & Add-ons.
 * Locked to STUVIN Open-Core + Cloud Pricing Strategy v2.0 (VN VND + International USD).
 */
import type { PlanTier } from '@stuvin/db'

export const UNLIMITED = -1

export type PlanTierKey = PlanTier // 'FREE' | 'STARTER' | 'PRO' | 'SCALE' | 'PROFESSIONAL' | 'ENTERPRISE'
export type CatalogStatus = 'DRAFT' | 'ACTIVE' | 'RETIRED'

export interface QuotaMatrix {
  active_students: number
  classes_per_month: number
  staff_accounts: number
  instructors: number
  locations: number
  membership_types: number
  automation_workflows: number
  payroll_instructors: number
  // Aliases for backward compatibility
  max_students?: number
  max_locations?: number
  max_staff?: number
  active_classes?: number
  marketing_emails?: number
  [key: string]: number | undefined
}

export interface PlanDefinition {
  tier: PlanTierKey
  displayName: string // "Free", "Starter", "Pro", "Scale"
  description: string
  descriptionEn: string
  monthlyPrice: number // in VND
  annualPrice: number // in VND (exact billed annual amount, -20%)
  monthlyPriceUSD: number // in USD (International market)
  annualPriceUSD: number // in USD (exact billed annual amount, -20%)
  catalogVersion: string
  effectiveFrom: string
  status: CatalogStatus
  brandingBehavior: {
    hasStuvinBranding: boolean
    canRemoveBranding: boolean
  }
  quotas: QuotaMatrix
  entitlements: string[]
  notes?: string
}

export interface CommercialAddonDefinition {
  addonKey: string
  name: string
  nameEn: string
  description: string
  descriptionEn: string
  resourceKey: string
  unitQuantity: number
  monthlyPrice: number // VND
  annualPrice: number // VND (-20%)
  monthlyPriceUSD: number // USD
  annualPriceUSD: number // USD (-20%)
  eligiblePlans: PlanTierKey[]
}

/**
 * Official Canonical Plan Catalog (STUVIN Open-Core + Cloud Pricing)
 * - FREE:    0đ / $0          | 1 location  | 50 active students | 30 classes/mo | 2 instructors | 2 staff | 3 membership types
 * - STARTER: 249,000đ / $19   | 1 location  | Unlimited students/classes/passes | 5 instructors | 5 staff | 3 automations
 * - PRO:     599,000đ / $49   | 3 locations | Unlimited students/classes/instructors/automations/payroll | 15 staff | White-label
 * - SCALE:   1,199,000đ / $99 | 10 locations| Unlimited everything else | Cross-location + Open API + SLA 1h
 *
 * Strict invariant: Unlimited Locations (-1) is disabled on all plans. Extra locations via Add-on (149,000đ / $10 per location/mo).
 */
export const CANONICAL_PLAN_CATALOG_V1: Record<PlanTierKey, PlanDefinition> = {
  FREE: {
    tier: 'FREE',
    displayName: 'Free',
    description: 'Dành cho HLV cá nhân, CLB nhỏ và dùng thử trên STUVIN Cloud',
    descriptionEn: 'For solo instructors, small clubs, and testing on STUVIN Cloud',
    monthlyPrice: 0,
    annualPrice: 0,
    monthlyPriceUSD: 0,
    annualPriceUSD: 0,
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: true,
      canRemoveBranding: false,
    },
    quotas: {
      active_students: 50,
      classes_per_month: 30,
      staff_accounts: 2,
      instructors: 2,
      locations: 1,
      membership_types: 3,
      automation_workflows: 0,
      payroll_instructors: 0,
      // Backward compatibility aliases
      max_students: 50,
      max_locations: 1,
      max_staff: 2,
      active_classes: 30,
      marketing_emails: 100,
    },
    entitlements: [
      'customers.basic',
      'schedule.basic',
      'pos.basic',
      'attendance.qr',
      'finance.manual_recording',
      'portal.customer_app',
    ],
  },
  STARTER: {
    tier: 'STARTER',
    displayName: 'Starter',
    description: 'Dành cho studio 1 cơ sở vận hành chuyên nghiệp, tự động hóa đặt lịch & thanh toán',
    descriptionEn: 'For single-location boutique studios ready to automate bookings & payments',
    monthlyPrice: 249000,
    annualPrice: 2388000, // 199,000đ/tháng (-20%)
    monthlyPriceUSD: 19,
    annualPriceUSD: 180, // $15/mo (-20%)
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: true,
      canRemoveBranding: false,
    },
    quotas: {
      active_students: UNLIMITED,
      classes_per_month: UNLIMITED,
      staff_accounts: 5,
      instructors: 5,
      locations: 1,
      membership_types: UNLIMITED,
      automation_workflows: 3,
      payroll_instructors: 0,
      // Backward compatibility aliases
      max_students: UNLIMITED,
      max_locations: 1,
      max_staff: 5,
      active_classes: UNLIMITED,
      marketing_emails: 1000,
    },
    entitlements: [
      'customers.basic',
      'customers.create',
      'customers.tags',
      'customers.notes',
      'schedule.basic',
      'schedule.create',
      'schedule.classes',
      'schedule.waitlist',
      'appointments',
      'automatic_waitlist',
      'custom_domain',
      'zalo_zns',
      'pos.basic',
      'pos.products',
      'memberships.freeze',
      'finance.invoices',
      'reports.basic',
      'community.feed',
    ],
    notes: 'Starter includes 1 location. Add extra locations (149,000đ / $10/mo) or White-label Add-on (99,000đ / $9/mo).',
  },
  PRO: {
    tier: 'PRO',
    displayName: 'Pro',
    description: 'Dành cho studio tăng trưởng (≤ 3 cơ sở) cần POS, Marketing, Lương HLV & White-label',
    descriptionEn: 'For growing studios (≤ 3 locations) needing POS, Marketing, Payroll & White-label',
    monthlyPrice: 599000,
    annualPrice: 5748000, // 479,000đ/tháng (-20%)
    monthlyPriceUSD: 49,
    annualPriceUSD: 468, // $39/mo (-20%)
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: false,
      canRemoveBranding: true,
    },
    quotas: {
      active_students: UNLIMITED,
      classes_per_month: UNLIMITED,
      staff_accounts: 15,
      instructors: UNLIMITED,
      locations: 3,
      membership_types: UNLIMITED,
      automation_workflows: UNLIMITED,
      payroll_instructors: UNLIMITED,
      // Backward compatibility aliases
      max_students: UNLIMITED,
      max_locations: 3,
      max_staff: 15,
      active_classes: UNLIMITED,
      marketing_emails: 10000,
    },
    entitlements: [
      'customers.basic',
      'customers.create',
      'customers.tags',
      'customers.notes',
      'schedule.basic',
      'schedule.create',
      'schedule.classes',
      'schedule.waitlist',
      'appointments',
      'automatic_waitlist',
      'custom_domain',
      'zalo_zns',
      'stuvin_branding_removal',
      'pos.basic',
      'pos.products',
      'pos.discounts',
      'pos',
      'memberships.freeze',
      'payroll.basic',
      'payroll',
      'marketing.leads',
      'marketing.automation',
      'marketing.campaign_send',
      'marketing_tools',
      'inbox_messaging',
      'community.feed',
      'finance.invoices',
      'finance.dunning',
      'insights.kpis',
      'advanced_analytics',
      'loyalty',
      'reports.streaming_csv',
    ],
    notes: 'Pro includes 3 locations & White-label. Extra locations available via Add-on at 149,000đ / $10/mo.',
  },
  SCALE: {
    tier: 'SCALE',
    displayName: 'Scale',
    description: 'Dành cho chuỗi studio & franchise (≤ 10 cơ sở) cần thẻ liên chi nhánh, Open API & SLA 1h',
    descriptionEn: 'For multi-location chains & franchises (≤ 10 locations) with All-Access passes, Open API & 1h SLA',
    monthlyPrice: 1199000,
    annualPrice: 11508000, // 959,000đ/tháng (-20%)
    monthlyPriceUSD: 99,
    annualPriceUSD: 948, // $79/mo (-20%)
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: false,
      canRemoveBranding: true,
    },
    quotas: {
      active_students: UNLIMITED,
      classes_per_month: UNLIMITED,
      staff_accounts: UNLIMITED,
      instructors: UNLIMITED,
      locations: 10, // 10 included locations; Extra location via Add-on (149k / $10/mo)
      membership_types: UNLIMITED,
      automation_workflows: UNLIMITED,
      payroll_instructors: UNLIMITED,
      // Backward compatibility aliases
      max_students: UNLIMITED,
      max_locations: 10,
      max_staff: UNLIMITED,
      active_classes: UNLIMITED,
      marketing_emails: 1000000,
    },
    entitlements: [
      '*', // Grants all capabilities
      'cross_location',
      'api_access',
      'enterprise_support',
    ],
    notes: 'Scale includes 10 locations. Extra locations available via Add-on at 149,000đ / $10/mo each.',
  },
  // Legacy aliases
  PROFESSIONAL: {
    tier: 'PRO',
    displayName: 'Pro',
    description: 'Dành cho studio tăng trưởng (≤ 3 cơ sở) cần POS, Marketing, Lương HLV & White-label',
    descriptionEn: 'For growing studios (≤ 3 locations) needing POS, Marketing, Payroll & White-label',
    monthlyPrice: 599000,
    annualPrice: 5748000,
    monthlyPriceUSD: 49,
    annualPriceUSD: 468,
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: false,
      canRemoveBranding: true,
    },
    quotas: {
      active_students: UNLIMITED,
      classes_per_month: UNLIMITED,
      staff_accounts: 15,
      instructors: UNLIMITED,
      locations: 3,
      membership_types: UNLIMITED,
      automation_workflows: UNLIMITED,
      payroll_instructors: UNLIMITED,
      max_students: UNLIMITED,
      max_locations: 3,
      max_staff: 15,
      active_classes: UNLIMITED,
      marketing_emails: 10000,
    },
    entitlements: [
      'customers.basic',
      'customers.create',
      'customers.tags',
      'customers.notes',
      'schedule.basic',
      'schedule.create',
      'schedule.classes',
      'schedule.waitlist',
      'appointments',
      'automatic_waitlist',
      'custom_domain',
      'zalo_zns',
      'stuvin_branding_removal',
      'pos.basic',
      'pos.products',
      'pos.discounts',
      'pos',
      'memberships.freeze',
      'payroll.basic',
      'payroll',
      'marketing.leads',
      'marketing.automation',
      'marketing.campaign_send',
      'marketing_tools',
      'inbox_messaging',
      'community.feed',
      'finance.invoices',
      'finance.dunning',
      'insights.kpis',
      'advanced_analytics',
      'loyalty',
      'reports.streaming_csv',
    ],
  },
  ENTERPRISE: {
    tier: 'SCALE',
    displayName: 'Scale',
    description: 'Dành cho chuỗi studio & franchise (≤ 10 cơ sở) cần thẻ liên chi nhánh, Open API & SLA 1h',
    descriptionEn: 'For multi-location chains & franchises (≤ 10 locations) with All-Access passes, Open API & 1h SLA',
    monthlyPrice: 1199000,
    annualPrice: 11508000,
    monthlyPriceUSD: 99,
    annualPriceUSD: 948,
    catalogVersion: 'v2.0',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    status: 'ACTIVE',
    brandingBehavior: {
      hasStuvinBranding: false,
      canRemoveBranding: true,
    },
    quotas: {
      active_students: UNLIMITED,
      classes_per_month: UNLIMITED,
      staff_accounts: UNLIMITED,
      instructors: UNLIMITED,
      locations: 10,
      membership_types: UNLIMITED,
      automation_workflows: UNLIMITED,
      payroll_instructors: UNLIMITED,
      max_students: UNLIMITED,
      max_locations: 10,
      max_staff: UNLIMITED,
      active_classes: UNLIMITED,
      marketing_emails: 1000000,
    },
    entitlements: [
      '*',
      'cross_location',
      'api_access',
      'enterprise_support',
    ],
    notes: 'Scale includes 10 locations. Extra locations available via Add-on at 149,000đ / $10/mo each.',
  },
}

export const CANONICAL_PLAN_CATALOG_LEGACY: Record<PlanTierKey, PlanDefinition> = {
  ...CANONICAL_PLAN_CATALOG_V1,
  PRO: {
    ...CANONICAL_PLAN_CATALOG_V1.PRO,
    catalogVersion: '2026.01.v1',
    monthlyPrice: 799000,
    annualPrice: 7668000,
  },
  PROFESSIONAL: {
    ...CANONICAL_PLAN_CATALOG_V1.PROFESSIONAL,
    catalogVersion: '2026.01.v1',
    monthlyPrice: 799000,
    annualPrice: 7668000,
  },
}

/**
 * Active Canonical Plan Catalog pointer.
 */
export const CANONICAL_PLAN_CATALOG = CANONICAL_PLAN_CATALOG_V1

/**
 * Catalog Version Registry
 */
export const PLAN_CATALOG_VERSIONS: Record<string, Record<PlanTierKey, PlanDefinition>> = {
  'v2.0': CANONICAL_PLAN_CATALOG_V1,
  'v1.0': CANONICAL_PLAN_CATALOG_V1,
  '2026.01.v1': CANONICAL_PLAN_CATALOG_LEGACY,
}

/**
 * Normalizes user-friendly aliases ('PROFESSIONAL' -> 'PRO', 'ENTERPRISE' -> 'SCALE') to canonical PlanTierKey.
 */
export function normalizePlanTier(tier: string): PlanTierKey {
  const upper = (tier || '').toUpperCase()
  if (upper === 'PRO' || upper === 'PROFESSIONAL') return 'PRO'
  if (upper === 'SCALE' || upper === 'ENTERPRISE') return 'SCALE'
  if (upper === 'STARTER') return 'STARTER'
  return 'FREE'
}

/**
 * Retrieves the commercial terms for a specific plan and catalog version.
 */
export function getPlanDefinition(planTier: PlanTierKey | string, version = 'v2.0'): PlanDefinition {
  const normalizedTier = normalizePlanTier(planTier)
  const catalog = (version ? PLAN_CATALOG_VERSIONS[version] : undefined) ?? CANONICAL_PLAN_CATALOG
  return catalog[normalizedTier] ?? catalog.FREE
}

/**
 * Approved Commercial Add-on Catalog (VN VND + International USD)
 */
export const CANONICAL_ADDON_CATALOG: Record<string, CommercialAddonDefinition> = {
  addon_extra_location: {
    addonKey: 'addon_extra_location',
    name: '+1 Cơ sở bổ sung',
    nameEn: '+1 Extra Location',
    description: 'Mở rộng thêm 01 chi nhánh / địa điểm hoạt động cho gói Starter, Pro hoặc Scale',
    descriptionEn: 'Add 1 additional studio location to Starter, Pro, or Scale plans',
    resourceKey: 'locations',
    unitQuantity: 1,
    monthlyPrice: 149000,
    annualPrice: 1428000, // 119,000đ/tháng (-20%)
    monthlyPriceUSD: 10,
    annualPriceUSD: 96, // $8/mo (-20%)
    eligiblePlans: ['STARTER', 'PRO', 'SCALE', 'PROFESSIONAL', 'ENTERPRISE'],
  },
  addon_ai_assistant: {
    addonKey: 'addon_ai_assistant',
    name: 'Trợ lý AI & Chatbot Studio',
    nameEn: 'AI Studio Assistant & Chatbot',
    description: 'Trợ lý AI tư vấn 24/7 trên khung chat website, Zalo OA (VN) hoặc WhatsApp (Quốc tế) và tự động đặt lịch học thử',
    descriptionEn: '24/7 AI assistant for website chat, Zalo OA, or WhatsApp with automated trial booking',
    resourceKey: 'ai_assistant',
    unitQuantity: 1,
    monthlyPrice: 149000,
    annualPrice: 1428000, // 119,000đ/tháng (-20%)
    monthlyPriceUSD: 12,
    annualPriceUSD: 120, // $10/mo (-17%)
    eligiblePlans: ['STARTER', 'PRO', 'SCALE', 'PROFESSIONAL', 'ENTERPRISE'],
  },
  addon_white_label: {
    addonKey: 'addon_white_label',
    name: 'Gỡ thương hiệu STUVIN (White-label)',
    nameEn: 'Remove STUVIN Branding (White-label)',
    description: 'Ẩn hoàn toàn nhãn thương hiệu STUVIN trên trang đặt lịch và email gửi học viên cho gói Starter (đã miễn phí từ Pro)',
    descriptionEn: 'Remove STUVIN branding from booking pages and emails on Starter (included free in Pro & Scale)',
    resourceKey: 'white_label',
    unitQuantity: 1,
    monthlyPrice: 99000,
    annualPrice: 948000, // 79,000đ/tháng (-20%)
    monthlyPriceUSD: 9,
    annualPriceUSD: 84, // $7/mo (-22%)
    eligiblePlans: ['STARTER'],
  },
}

/**
 * Normalized Plan Tier Entitlements map derived directly from CANONICAL_PLAN_CATALOG.
 */
export const PLAN_TIER_ENTITLEMENTS: Record<PlanTierKey, string[]> = {
  FREE: CANONICAL_PLAN_CATALOG.FREE.entitlements,
  STARTER: CANONICAL_PLAN_CATALOG.STARTER.entitlements,
  PRO: CANONICAL_PLAN_CATALOG.PRO.entitlements,
  SCALE: CANONICAL_PLAN_CATALOG.SCALE.entitlements,
  PROFESSIONAL: CANONICAL_PLAN_CATALOG.PRO.entitlements,
  ENTERPRISE: CANONICAL_PLAN_CATALOG.SCALE.entitlements,
}

export const BASE_PLAN_QUOTAS: Record<PlanTierKey, QuotaMatrix> = {
  FREE: CANONICAL_PLAN_CATALOG.FREE.quotas,
  STARTER: CANONICAL_PLAN_CATALOG.STARTER.quotas,
  PRO: CANONICAL_PLAN_CATALOG.PRO.quotas,
  SCALE: CANONICAL_PLAN_CATALOG.SCALE.quotas,
  PROFESSIONAL: CANONICAL_PLAN_CATALOG.PRO.quotas,
  ENTERPRISE: CANONICAL_PLAN_CATALOG.SCALE.quotas,
}

export const PLAN_PRICING: Record<PlanTierKey, { monthly: number; annual: number; monthlyUSD: number; annualUSD: number }> = {
  FREE: {
    monthly: CANONICAL_PLAN_CATALOG.FREE.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.FREE.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.FREE.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.FREE.annualPriceUSD,
  },
  STARTER: {
    monthly: CANONICAL_PLAN_CATALOG.STARTER.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.STARTER.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.STARTER.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.STARTER.annualPriceUSD,
  },
  PRO: {
    monthly: CANONICAL_PLAN_CATALOG.PRO.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.PRO.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.PRO.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.PRO.annualPriceUSD,
  },
  SCALE: {
    monthly: CANONICAL_PLAN_CATALOG.SCALE.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.SCALE.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.SCALE.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.SCALE.annualPriceUSD,
  },
  PROFESSIONAL: {
    monthly: CANONICAL_PLAN_CATALOG.PRO.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.PRO.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.PRO.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.PRO.annualPriceUSD,
  },
  ENTERPRISE: {
    monthly: CANONICAL_PLAN_CATALOG.SCALE.monthlyPrice,
    annual: CANONICAL_PLAN_CATALOG.SCALE.annualPrice,
    monthlyUSD: CANONICAL_PLAN_CATALOG.SCALE.monthlyPriceUSD,
    annualUSD: CANONICAL_PLAN_CATALOG.SCALE.annualPriceUSD,
  },
}

export interface SubscriptionCommercialTerms {
  planTier: PlanTierKey | string
  planCatalogVersion?: string | null | undefined
  billingCycle?: 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ANNUAL' | string | null | undefined
  contractedMonthlyPrice?: number | null | undefined
  contractedDiscount?: number | null | undefined
  purchasedAddons?: Array<{
    addonKey?: string
    quantity?: number
    unitPrice: number | { toString: () => string }
    billingCycle?: string | null | undefined
    status?: string | null | undefined
  }> | null | undefined
}

/**
 * Computes canonical MRR for a subscription from its authoritative commercial terms.
 */
export function calculateSubscriptionCanonicalMrr(terms: SubscriptionCommercialTerms): number {
  const normalizedTier = normalizePlanTier(terms.planTier)
  if (normalizedTier === 'FREE' && !terms.contractedMonthlyPrice) {
    return 0
  }

  let baseMonthlyPrice = 0

  if (terms.contractedMonthlyPrice !== undefined && terms.contractedMonthlyPrice !== null) {
    baseMonthlyPrice = Number(terms.contractedMonthlyPrice)
  } else {
    const catalogVersion = terms.planCatalogVersion || 'v2.0'
    const planDef = getPlanDefinition(normalizedTier, catalogVersion)

    if (terms.billingCycle === 'YEARLY' || terms.billingCycle === 'ANNUAL') {
      baseMonthlyPrice = Math.round(planDef.annualPrice / 12)
    } else {
      baseMonthlyPrice = planDef.monthlyPrice
    }
  }

  let addonMonthlyTotal = 0
  if (terms.purchasedAddons && terms.purchasedAddons.length > 0) {
    for (const addon of terms.purchasedAddons) {
      if (addon.status && addon.status.toUpperCase() !== 'ACTIVE') {
        continue
      }
      const qty = addon.quantity ?? 1
      const price = typeof addon.unitPrice === 'number' ? addon.unitPrice : Number(addon.unitPrice.toString())
      if (addon.billingCycle === 'YEARLY' || addon.billingCycle === 'ANNUAL') {
        addonMonthlyTotal += Math.round((price * qty * 10) / 12)
      } else {
        addonMonthlyTotal += price * qty
      }
    }
  }

  const discount = terms.contractedDiscount ? Number(terms.contractedDiscount) : 0
  return Math.max(0, Math.round(baseMonthlyPrice + addonMonthlyTotal - discount))
}

/**
 * Computes canonical ARR from normalized MRR.
 * ARR = MRR * 12
 */
export function calculateSubscriptionCanonicalArr(terms: SubscriptionCommercialTerms): number {
  return calculateSubscriptionCanonicalMrr(terms) * 12
}
