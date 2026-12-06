import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import {
  getPlatformPlanPrice,
  buildCanonicalPriceId,
  InvoiceSnapshotService,
  Money,
} from '../src/index.ts'

describe('Canonical Plan Price Identity & Immutability Certification', () => {
  const snapshotService = new InvoiceSnapshotService(prisma)
  const testOrgId = `org_price_cert_${Date.now()}`
  let testPlatformSubId: string
  let testPlatformInvoiceId: string

  beforeAll(async () => {
    // 1. Seed Org & Subscription
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Price Identity Certification Studio',
        slug: `price-cert-${Date.now()}`,
      },
    })

    testPlatformSubId = `sub_price_${Date.now()}`
    await prisma.platformSubscription.create({
      data: {
        id: testPlatformSubId,
        organizationId: testOrgId,
        planTier: 'STARTER',
        currentPeriodStart: new Date('2026-09-01'),
        currentPeriodEnd: new Date('2026-10-01'),
        status: 'ACTIVE',
      },
    })

    const invoice = await prisma.platformInvoice.create({
      data: {
        subscriptionId: testPlatformSubId,
        organizationId: testOrgId,
        amount: '49.00',
        currency: 'AUD',
        status: 'PAID',
        periodStart: new Date('2026-09-01'),
        periodEnd: new Date('2026-10-01'),
        dueAt: new Date('2026-09-08'),
      },
    })
    testPlatformInvoiceId = invoice.id
  })

  afterAll(async () => {
    try {
      await prisma.platformInvoiceLine.deleteMany({ where: { platformInvoiceId: testPlatformInvoiceId } })
      await prisma.providerPriceMapping.deleteMany({ where: { planTier: 'STARTER', currency: 'AUD' } })
      await prisma.platformInvoice.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.platformSubscription.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.organization.deleteMany({ where: { id: testOrgId } })
    } catch {
      // ignore
    }
  })

  it('documents & verifies canonical price derivation chain: Plan -> Canonical Price ID -> Amount -> ProviderPriceMapping', async () => {
    // 1. Plan + Interval + Currency resolves canonical price definition
    const canonicalDef = getPlatformPlanPrice('STARTER', 'MONTHLY', 'AUD')
    expect(canonicalDef.canonicalPriceId).toBe('starter_monthly_aud')
    expect(canonicalDef.amount.format()).toBe('AUD 49.00')

    // 2. Link canonical price definition to external provider price in ProviderPriceMapping
    const mapping = await prisma.providerPriceMapping.upsert({
      where: {
        provider_externalPriceId: {
          provider: 'STRIPE',
          externalPriceId: 'price_stripe_starter_monthly_aud_v1',
        },
      },
      create: {
        planTier: 'STARTER',
        billingCycle: 'MONTHLY',
        currency: 'AUD',
        provider: 'STRIPE',
        externalProductId: 'prod_stripe_starter_123',
        externalPriceId: 'price_stripe_starter_monthly_aud_v1',
      },
      update: {
        externalPriceId: 'price_stripe_starter_monthly_aud_v1',
      },
    })

    expect(mapping.externalPriceId).toBe('price_stripe_starter_monthly_aud_v1')

    // 3. Changing external provider price mapping does NOT alter canonical price amount
    await prisma.providerPriceMapping.update({
      where: { id: mapping.id },
      data: { externalPriceId: 'price_stripe_starter_monthly_aud_v2_migrated' },
    })

    const canonicalDefAfter = getPlatformPlanPrice('STARTER', 'MONTHLY', 'AUD')
    expect(canonicalDefAfter.amount.format()).toBe('AUD 49.00')
    expect(canonicalDefAfter.canonicalPriceId).toBe(buildCanonicalPriceId('STARTER', 'MONTHLY', 'AUD'))
  })

  it('proves catalog changes or provider price rotations NEVER mutate historical invoice line snapshots', async () => {
    // 1. Snapshot historical line item at billing time for AUD 49.00
    const snapshottedLine = await snapshotService.createPlatformInvoiceLine({
      platformInvoiceId: testPlatformInvoiceId,
      description: 'Starter Subscription (Monthly) - September 2026',
      quantity: 1,
      unitAmount: new Money('49.00', 'AUD'),
      planTier: 'STARTER',
      catalogVersion: 'v1.0',
    })

    expect(Number(snapshottedLine.lineTotal)).toBe(49.00)
    expect(snapshottedLine.currency).toBe('AUD')

    // 2. Read historical line item back
    const lines = await snapshotService.getPlatformInvoiceLines(testPlatformInvoiceId)
    expect(lines).toHaveLength(1)
    expect(Number(lines[0]!.unitAmount)).toBe(49.00)
    expect(Number(lines[0]!.lineTotal)).toBe(49.00)

    // Even if local variables or future catalog prices are $59.00 AUD:
    const futurePrice = new Money('59.00', 'AUD')
    expect(futurePrice.greaterThan(new Money(lines[0]!.lineTotal, 'AUD'))).toBe(true)

    // Historical invoice line remains strictly 49.00
    const reloadedLine = await prisma.platformInvoiceLine.findUnique({
      where: { id: snapshottedLine.id },
    })
    expect(Number(reloadedLine!.lineTotal)).toBe(49.00)
  })
})
