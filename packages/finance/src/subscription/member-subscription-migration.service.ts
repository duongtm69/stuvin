/**
 * packages/finance/src/subscription/member-subscription-migration.service.ts
 *
 * Deterministic Migration / Backfill Service from Entitlement recurring fields (R4A-29).
 * Provides dry-run, execute, and idempotent re-run capabilities with reconciliation auditing.
 */

import { prisma, type Prisma } from '@stuvin/db'
import { calculatePeriodBounds } from './billing-interval.ts'
import type { MemberSubscriptionStatus } from './member-subscription.types.ts'

export interface MigrationProvenance {
  sourceEntitlementId: string
  targetMemberSubscriptionId?: string | undefined
  migrationVersion: string
  migrationReason: string
  financialCertainty: 'CONFIRMED' | 'UNKNOWN'
  providerAuthorityCertainty: 'NONE' | 'MANUAL_OFFLINE'
  manualReviewRequired: boolean
}

export interface MigrationReport {
  mode: 'DRY_RUN' | 'EXECUTE'
  scannedCount: number
  migratedCount: number
  skippedCount: number
  errorCount: number
  historicalPaymentsFabricated: number
  providerSubscriptionsFabricated: number
  paymentMethodsFabricated: number
  details: Array<{
    entitlementId: string
    organizationId: string
    status: 'MIGRATED' | 'SKIPPED' | 'ERROR'
    memberSubscriptionId?: string | undefined
    reason?: string | undefined
    provenance?: MigrationProvenance | undefined
  }>
}

export class MemberSubscriptionMigrationService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Scans existing entitlements with recurring markers and migrates them to MemberSubscription.
   */
  async migrateRecurringEntitlements(options: {
    organizationId?: string
    dryRun?: boolean
  }): Promise<MigrationReport> {
    const isDryRun = options.dryRun ?? true

    const where: Prisma.EntitlementWhereInput = {
      deletedAt: null,
      OR: [
        { autoRenew: true },
        { renewalInterval: { not: null } },
        { nextBillingDate: { not: null } },
      ],
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    }

    const entitlements = await this.db.entitlement.findMany({
      where,
      include: {
        offering: { include: { prices: true } },
      },
    })

    const report: MigrationReport = {
      mode: isDryRun ? 'DRY_RUN' : 'EXECUTE',
      scannedCount: entitlements.length,
      migratedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      historicalPaymentsFabricated: 0,
      providerSubscriptionsFabricated: 0,
      paymentMethodsFabricated: 0,
      details: [],
    }

    for (const ent of entitlements) {
      try {
        const provenance: MigrationProvenance = {
          sourceEntitlementId: ent.id,
          targetMemberSubscriptionId: ent.memberSubscriptionId ?? undefined,
          migrationVersion: 'R4A-v1',
          migrationReason: 'LEGACY_RECURRING_ENTITLEMENT_BACKFILL',
          financialCertainty: ent.invoiceId ? 'CONFIRMED' : 'UNKNOWN',
          providerAuthorityCertainty: 'NONE',
          manualReviewRequired: !ent.invoiceId,
        }

        // Idempotency: If already linked to a MemberSubscription, skip
        if (ent.memberSubscriptionId) {
          report.skippedCount++
          report.details.push({
            entitlementId: ent.id,
            organizationId: ent.organizationId,
            status: 'SKIPPED',
            memberSubscriptionId: ent.memberSubscriptionId,
            reason: 'Already linked to MemberSubscription',
            provenance,
          })
          continue
        }

        const periodStart = ent.validFrom ?? ent.createdAt
        const periodEnd = ent.validUntil ?? ent.nextBillingDate ?? calculatePeriodBounds(periodStart, 'MONTH', 1).periodEnd

        let initialStatus: MemberSubscriptionStatus = 'ACTIVE'
        if (ent.status === 'CANCELLED') initialStatus = 'CANCELED'
        else if (ent.status === 'PAUSED') initialStatus = 'PAUSED'
        else if (ent.status === 'EXPIRED') initialStatus = 'EXPIRED'
        else if (ent.status === 'PENDING') initialStatus = 'PENDING'

        if (isDryRun) {
          report.migratedCount++
          report.details.push({
            entitlementId: ent.id,
            organizationId: ent.organizationId,
            status: 'MIGRATED',
            reason: `Would migrate to ${initialStatus} subscription with period [${periodStart.toISOString()} - ${periodEnd.toISOString()}]`,
            provenance,
          })
          continue
        }

        // Execute migration inside atomic transaction
        const result = await this.db.$transaction(async (tx) => {
          const sub = await tx.memberSubscription.create({
            data: {
              organizationId: ent.organizationId,
              customerProfileId: ent.customerId,
              offeringId: ent.offeringId,
              canonicalPriceId: ent.offering.prices[0]?.id ?? null,
              status: initialStatus,
              currentPeriodStart: periodStart,
              currentPeriodEnd: periodEnd,
              nextBillingAt: ent.nextBillingDate ?? periodEnd,
              cancelAtPeriodEnd: !ent.autoRenew,
              billingProvider: 'SEPAY',
              billingExecutionMode: 'MANUAL',
              collectionMode: 'MANUAL_INVOICE',
              commercialModel: 'DIRECT_MERCHANT',
              intervalUnit: 'MONTH',
              intervalCount: 1,
              failedPaymentCount: ent.failedPaymentCount ?? 0,
              lastFailedPaymentAt: ent.lastFailedPaymentAt ?? null,
              entitlementType: ent.initialCredits ? 'CREDIT_BASED' : 'TIME_ACCESS',
              creditsPerPeriod: ent.initialCredits,
              version: 1,
            },
          })

          // Link entitlement to subscription
          await tx.entitlement.update({
            where: { id: ent.id },
            data: { memberSubscriptionId: sub.id },
          })

          // Create historical period record
          await tx.memberSubscriptionPeriod.create({
            data: {
              organizationId: ent.organizationId,
              memberSubscriptionId: sub.id,
              periodStart,
              periodEnd,
              invoiceId: ent.invoiceId ?? null,
              status: 'COMPLETED',
            },
          })

          return sub
        })

        report.migratedCount++
        report.details.push({
          entitlementId: ent.id,
          organizationId: ent.organizationId,
          status: 'MIGRATED',
          memberSubscriptionId: result.id,
          provenance: {
            ...provenance,
            targetMemberSubscriptionId: result.id,
          },
        })
      } catch (err) {
        report.errorCount++
        report.details.push({
          entitlementId: ent.id,
          organizationId: ent.organizationId,
          status: 'ERROR',
          reason: String(err),
        })
      }
    }

    return report
  }
}
