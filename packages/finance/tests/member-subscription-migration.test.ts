/**
 * packages/finance/tests/member-subscription-migration.test.ts
 *
 * Unit and integration tests for MemberSubscription migration & backfill service (R4A-29).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import { MemberSubscriptionMigrationService } from '../src/subscription/member-subscription-migration.service.ts'

describe('MemberSubscription Migration & Backfill Service (R4A-29)', () => {
  const service = new MemberSubscriptionMigrationService(prisma)
  const orgId = `org_mem_migr_${Date.now()}`
  let customerId: string
  let offeringId: string
  let entitlementId: string

  beforeAll(async () => {
    await prisma.organization.create({
      data: { id: orgId, name: 'Migration Studio', slug: `migration-studio-${Date.now()}` },
    })

    const customer = await prisma.customerProfile.create({
      data: { organizationId: orgId, fullName: 'Legacy Member', email: `legacy_${Date.now()}@stuvin.local` },
    })
    customerId = customer.id

    const offering = await prisma.offering.create({
      data: {
        organizationId: orgId,
        name: 'Legacy Monthly Pass',
        status: 'ACTIVE',
        prices: {
          create: {
            organizationId: orgId,
            amount: 1200000,
            currency: 'VND',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    offeringId = offering.id

    // Create legacy entitlement with recurring markers
    const ent = await prisma.entitlement.create({
      data: {
        organizationId: orgId,
        customerId,
        offeringId,
        status: 'ACTIVE',
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 30 * 86400000),
        initialCredits: 10,
        remainingCredits: 10,
        autoRenew: true,
        renewalInterval: 'MONTHLY',
        nextBillingDate: new Date(Date.now() + 30 * 86400000),
      },
    })
    entitlementId = ent.id
  })

  afterAll(async () => {
    await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: orgId } })
    await prisma.entitlement.deleteMany({ where: { organizationId: orgId } })
    await prisma.memberSubscriptionPeriod.deleteMany({ where: { organizationId: orgId } })
    await prisma.memberSubscription.deleteMany({ where: { organizationId: orgId } })
    await prisma.offeringPrice.deleteMany({ where: { organizationId: orgId } })
    await prisma.offering.deleteMany({ where: { organizationId: orgId } })
    await prisma.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await prisma.organization.deleteMany({ where: { id: orgId } })
  })

  it('performs dry-run without mutating database', async () => {
    const report = await service.migrateRecurringEntitlements({
      organizationId: orgId,
      dryRun: true,
    })

    expect(report.mode).toBe('DRY_RUN')
    expect(report.scannedCount).toBe(1)
    expect(report.migratedCount).toBe(1)
    expect(report.errorCount).toBe(0)

    // Verify DB was NOT mutated
    const ent = await prisma.entitlement.findUnique({ where: { id: entitlementId } })
    expect(ent?.memberSubscriptionId).toBeNull()

    const subCount = await prisma.memberSubscription.count({ where: { organizationId: orgId } })
    expect(subCount).toBe(0)
  })

  it('executes migration and establishes canonical MemberSubscription', async () => {
    const report = await service.migrateRecurringEntitlements({
      organizationId: orgId,
      dryRun: false,
    })

    expect(report.mode).toBe('EXECUTE')
    expect(report.scannedCount).toBe(1)
    expect(report.migratedCount).toBe(1)
    expect(report.historicalPaymentsFabricated).toBe(0)
    expect(report.providerSubscriptionsFabricated).toBe(0)
    expect(report.paymentMethodsFabricated).toBe(0)

    // Verify DB was mutated and linked
    const ent = await prisma.entitlement.findUnique({ where: { id: entitlementId } })
    expect(ent?.memberSubscriptionId).toBeDefined()
    expect(ent?.memberSubscriptionId).not.toBeNull()

    const sub = await prisma.memberSubscription.findUnique({
      where: { id: ent!.memberSubscriptionId! },
    })
    expect(sub).toBeDefined()
    expect(sub?.status).toBe('ACTIVE')
    expect(sub?.customerProfileId).toBe(customerId)
    expect(sub?.offeringId).toBe(offeringId)
    // Prove safe default mode: MANUAL, NO payment method invented
    expect(sub?.billingExecutionMode).toBe('MANUAL')
    expect(sub?.collectionMode).toBe('MANUAL_INVOICE')
    expect(sub?.commercialModel).toBe('DIRECT_MERCHANT')
    expect(sub?.paymentMethodRef).toBeNull()

    // Verify provenance is recorded
    expect(report.details[0]?.provenance).toEqual({
      sourceEntitlementId: entitlementId,
      targetMemberSubscriptionId: sub?.id,
      migrationVersion: 'R4A-v1',
      migrationReason: 'LEGACY_RECURRING_ENTITLEMENT_BACKFILL',
      financialCertainty: 'UNKNOWN',
      providerAuthorityCertainty: 'NONE',
      manualReviewRequired: true,
    })
  })

  it('rerun is completely idempotent and skips already-migrated entitlements', async () => {
    const report = await service.migrateRecurringEntitlements({
      organizationId: orgId,
      dryRun: false,
    })

    expect(report.scannedCount).toBe(1)
    expect(report.skippedCount).toBe(1)
    expect(report.migratedCount).toBe(0)
    expect(report.historicalPaymentsFabricated).toBe(0)

    const subCount = await prisma.memberSubscription.count({ where: { organizationId: orgId } })
    expect(subCount).toBe(1)
  })
})
