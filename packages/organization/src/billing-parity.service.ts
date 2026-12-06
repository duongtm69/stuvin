/**
 * packages/organization/src/billing-parity.service.ts
 *
 * Shadow Read & Parity Verification Service (Gate R2)
 * Audits 100% of organizations in the database to certify zero split-brain drift.
 */

import { prisma } from '@stuvin/db'
import { resolveEffectivePlanTier } from '@stuvin/auth'
import { emitBillingSignal } from './billing-observability'

export interface BillingParityResult {
  isParityClean: boolean
  totalOrgs: number
  canonicalSubsCount: number
  legacySubsCount: number
  driftedTiersCount: number
  missingPlatformSubsCount: number
  discrepancies: Array<{
    orgId: string
    issue: string
    details: Record<string, unknown>
  }>
}

export class BillingParityService {
  /**
   * Run full parity verification across all organizations.
   */
  static async verifyParity(): Promise<BillingParityResult> {
    const [orgs, legacySubs] = await Promise.all([
      prisma.organization.findMany({
        select: {
          id: true,
          name: true,
          planTier: true,
          platformSubscription: {
            select: {
              id: true,
              planTier: true,
              status: true,
              currentPeriodStart: true,
              currentPeriodEnd: true,
            },
          },
        },
      }),
      prisma.subscription.findMany({
        select: {
          id: true,
          organizationId: true,
          planId: true,
          status: true,
        },
      }),
    ])

    const discrepancies: BillingParityResult['discrepancies'] = []
    let canonicalSubsCount = 0
    let driftedTiersCount = 0
    let missingPlatformSubsCount = 0

    for (const org of orgs) {
      if (!org.platformSubscription) {
        missingPlatformSubsCount++
        discrepancies.push({
          orgId: org.id,
          issue: 'MISSING_PLATFORM_SUBSCRIPTION',
          details: {
            orgPlanTier: org.planTier,
          },
        })
        emitBillingSignal('ANOMALY_CANONICAL_SUBSCRIPTION_MISSING', {
          organizationId: org.id,
          details: { orgPlanTier: org.planTier },
        })
      } else {
        canonicalSubsCount++

        // Check if organization.planTier matches canonical subscription planTier
        if (org.planTier !== org.platformSubscription.planTier) {
          driftedTiersCount++
          discrepancies.push({
            orgId: org.id,
            issue: 'PLAN_TIER_DRIFT',
            details: {
              orgPlanTier: org.planTier,
              platformSubscriptionPlanTier: org.platformSubscription.planTier,
            },
          })
          emitBillingSignal('AUDIT_PROJECTION_DRIFT_DETECTED', {
            organizationId: org.id,
            details: {
              orgPlanTier: org.planTier,
              platformSubscriptionPlanTier: org.platformSubscription.planTier,
            },
          })
        }

        // Verify resolver output
        const resolved = resolveEffectivePlanTier(org)
        const subStatus = org.platformSubscription.status
        if (
          (subStatus === 'ACTIVE' || subStatus === 'TRIAL' || subStatus === 'TRIALING') &&
          resolved !== org.platformSubscription.planTier
        ) {
          discrepancies.push({
            orgId: org.id,
            issue: 'RESOLVER_MISMATCH',
            details: {
              resolved,
              platformSubscriptionPlanTier: org.platformSubscription.planTier,
              status: subStatus,
            },
          })
        }
      }
    }

    const legacySubMap = new Set(orgs.filter((o) => Boolean(o.platformSubscription)).map((o) => o.id))
    for (const legacy of legacySubs) {
      if (!legacySubMap.has(legacy.organizationId)) {
        discrepancies.push({
          orgId: legacy.organizationId,
          issue: 'ORPHAN_LEGACY_SUBSCRIPTION',
          details: {
            legacySubscriptionId: legacy.id,
            planId: legacy.planId,
          },
        })
      }
    }

    const isParityClean = discrepancies.length === 0
    if (!isParityClean) {
      emitBillingSignal('PARITY_MISMATCH', {
        details: {
          discrepanciesCount: discrepancies.length,
          driftedTiersCount,
          missingPlatformSubsCount,
        },
      })
    }

    return {
      isParityClean,
      totalOrgs: orgs.length,
      canonicalSubsCount,
      legacySubsCount: legacySubs.length,
      driftedTiersCount,
      missingPlatformSubsCount,
      discrepancies,
    }
  }

  /**
   * Restores organization.planTier derived projection to match authoritative PlatformSubscription.
   */
  static async repairProjection(organizationId: string) {
    const sub = await prisma.platformSubscription.findUnique({
      where: { organizationId },
      select: { planTier: true },
    })
    if (!sub) return null

    return prisma.organization.update({
      where: { id: organizationId },
      data: { planTier: sub.planTier },
    })
  }
}
