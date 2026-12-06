/**
 * packages/auth/src/platform-plan-resolver.ts
 *
 * Canonical Platform Plan Entitlement Resolver (Gate R2)
 * Authoritative resolver determining effective platform plan tier and entitlements.
 *
 * PRECEDENCE RULES:
 * 1. PlatformSubscription (Domain B canonical truth):
 *    - ACTIVE, TRIAL, TRIALING, GRACE_PERIOD -> platformSubscription.planTier
 *    - PAST_DUE: if currentPeriodEnd > now (grace window) -> platformSubscription.planTier, else FREE
 *    - PENDING_ACTIVATION, RESTRICTED, SUSPENDED, CANCELLED, CANCELED, TRIAL_EXPIRED, ARCHIVED -> FREE
 * 2. If no PlatformSubscription exists -> fallback to organization.planTier (or FREE) during migration period.
 * 3. Legacy `Subscription` is NEVER consulted.
 */

import { prisma, type PlanTier, type PlatformSubscriptionStatus } from '@stuvin/db'
import { isCommunityEdition } from './edition'

export interface PlanResolutionTarget {
  id?: string
  organizationId?: string
  planTier?: PlanTier | null | undefined
  platformSubscription?: {
    planTier: PlanTier
    status: PlatformSubscriptionStatus
    currentPeriodEnd?: Date | string | null | undefined
  } | null | undefined
  adminOverrideTier?: PlanTier | null | undefined
}

export interface BillingVsEntitlementResult {
  billingPlanTier: PlanTier
  effectiveEntitlementTier: PlanTier
  adminOverrideTier: PlanTier | null
}

/**
 * Pure synchronous resolver determining the effective PlanTier based on canonical precedence rules.
 *
 * PRECEDENCE & CONTAINMENT RULES:
 * 1. If an active PlatformSubscription exists:
 *    - ACTIVE, TRIAL, TRIALING, GRACE_PERIOD -> sub.planTier
 *    - PAST_DUE: if currentPeriodEnd > now (grace window) -> sub.planTier, else FREE
 *    - Other non-active statuses -> FREE
 * 2. If PlatformSubscription is missing:
 *    - If explicit compatibility flag ALLOW_LEGACY_BILLING_FALLBACK === 'true':
 *      falls back to target.planTier (legacy compatibility mode).
 *    - Otherwise (default post-cutover):
 *      emits structured ANOMALY_CANONICAL_SUBSCRIPTION_MISSING signal and safely returns FREE.
 *      NEVER silently grants a paid tier from unverified legacy state.
 */
export function resolveEffectivePlanTier(target?: PlanResolutionTarget | null): PlanTier {
  if (!target) {
    return isCommunityEdition() ? 'SCALE' : 'FREE'
  }

  // Open-source self-hosted STUVIN Community unlocks 100% of Studio features for 1 Studio
  if (isCommunityEdition()) {
    return 'SCALE'
  }

  const sub = target.platformSubscription
  if (sub) {
    const status = sub.status ?? 'ACTIVE'

    if (
      status === 'ACTIVE' ||
      status === 'TRIAL' ||
      status === 'TRIALING' ||
      status === 'GRACE_PERIOD'
    ) {
      return sub.planTier
    }

    if (status === 'PAST_DUE') {
      if (sub.currentPeriodEnd) {
        const periodEnd = new Date(sub.currentPeriodEnd)
        if (periodEnd.getTime() > Date.now()) {
          return sub.planTier
        }
      }
      return 'FREE'
    }

    // PENDING_ACTIVATION, RESTRICTED, SUSPENDED, CANCELLED, CANCELED, TRIAL_EXPIRED, ARCHIVED, PAUSED
    return 'FREE'
  }

  // Explicit backward compatibility flag for rollback/migration transitions only
  if (process.env.ALLOW_LEGACY_BILLING_FALLBACK === 'true') {
    return target.planTier || 'FREE'
  }

  // Post-cutover default: canonical subscription missing is an anomaly!
  if (target.planTier && target.planTier !== 'FREE') {
    console.warn(
      `[OBSERVABILITY] ANOMALY_CANONICAL_SUBSCRIPTION_MISSING: organization ${
        target.organizationId || target.id || 'unknown'
      } has no canonical PlatformSubscription but requested planTier=${target.planTier}. Returning safe fallback FREE.`,
    )
  }

  return 'FREE'
}

/**
 * Resolves both financial billing plan and product entitlement separately.
 * INVARIANT: Admin override changes product entitlement only, NOT historical billing truth.
 * Zero invoices, payments, or provider records are fabricated.
 */
export function resolveBillingVsEntitlement(target?: PlanResolutionTarget | null): BillingVsEntitlementResult {
  if (isCommunityEdition()) {
    return {
      billingPlanTier: 'SCALE',
      effectiveEntitlementTier: 'SCALE',
      adminOverrideTier: null,
    }
  }

  if (!target) {
    return {
      billingPlanTier: 'FREE',
      effectiveEntitlementTier: 'FREE',
      adminOverrideTier: null,
    }
  }

  // 1. Billing Plan Tier: strictly authoritative canonical subscription
  const billingPlanTier = target.platformSubscription?.planTier ?? 'FREE'

  // 2. Admin Override: explicit platform admin grant
  const adminOverrideTier = target.adminOverrideTier ?? null

  // 3. Effective Entitlement: override takes precedence if present; otherwise effective subscription tier
  const effectiveEntitlementTier = adminOverrideTier ?? resolveEffectivePlanTier(target)

  return {
    billingPlanTier,
    effectiveEntitlementTier,
    adminOverrideTier,
  }
}

/**
 * Asynchronously loads organization and platform subscription from database and resolves effective PlanTier.
 */
export async function resolvePlatformPlanTier(organizationId: string): Promise<PlanTier> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      planTier: true,
      platformSubscription: {
        select: {
          planTier: true,
          status: true,
          currentPeriodEnd: true,
        },
      },
    },
  })

  if (!org) {
    return 'FREE'
  }

  return resolveEffectivePlanTier(org)
}
