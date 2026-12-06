/**
 * packages/finance/tests/member-subscription-tenant-isolation.integration.test.ts
 *
 * Tenant Isolation & IDOR prevention tests for MemberSubscription (R4A-25).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'
import {
  SubscriptionNotFoundError,
  MemberSubscriptionDomainError,
} from '../src/subscription/member-subscription.types.ts'

describe('MemberSubscription Tenant Isolation (R4A-25)', () => {
  const service = new MemberSubscriptionService(prisma)
  const orgA = `org_mem_tenant_a_${Date.now()}`
  const orgB = `org_mem_tenant_b_${Date.now()}`

  let customerAId: string
  let offeringAId: string
  let subAId: string
  let offeringBId: string

  beforeAll(async () => {
    // Studio A
    await prisma.organization.create({
      data: { id: orgA, name: 'Studio A', slug: `studio-a-${Date.now()}` },
    })
    const custA = await prisma.customerProfile.create({
      data: { organizationId: orgA, fullName: 'Member A', email: `member_a_${Date.now()}@stuvin.local` },
    })
    customerAId = custA.id

    const offA = await prisma.offering.create({
      data: {
        organizationId: orgA,
        name: 'Plan A',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        intervalUnit: 'MONTH',
        intervalCount: 1,
        prices: {
          create: {
            organizationId: orgA,
            amount: 500000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    offeringAId = offA.id

    const subA = await service.createInitialSubscription({
      organizationId: orgA,
      customerProfileId: customerAId,
      offeringId: offeringAId,
    })
    subAId = subA.subscription.id

    // Studio B
    await prisma.organization.create({
      data: { id: orgB, name: 'Studio B', slug: `studio-b-${Date.now()}` },
    })
    const offB = await prisma.offering.create({
      data: {
        organizationId: orgB,
        name: 'Plan B',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        entitlementType: 'CREDIT_BASED',
        creditsPerPeriod: 10,
        intervalUnit: 'MONTH',
        intervalCount: 1,
        prices: {
          create: {
            organizationId: orgB,
            amount: 800000,
            currency: 'VND',
            pricingModel: 'FLAT_FEE',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
    })
    offeringBId = offB.id
  })

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: orgId } })
      await prisma.entitlement.deleteMany({ where: { organizationId: orgId } })
      await prisma.invoiceLine.deleteMany({ where: { invoice: { organizationId: orgId } } })
      await prisma.memberSubscriptionPeriod.deleteMany({ where: { organizationId: orgId } })
      await prisma.invoice.deleteMany({ where: { organizationId: orgId } })
      await prisma.memberSubscription.deleteMany({ where: { organizationId: orgId } })
      await prisma.offeringPrice.deleteMany({ where: { organizationId: orgId } })
      await prisma.offering.deleteMany({ where: { organizationId: orgId } })
      await prisma.customerProfile.deleteMany({ where: { organizationId: orgId } })
      await prisma.organization.deleteMany({ where: { id: orgId } })
    }
  })

  it('Studio B cannot create subscription referencing Studio A offering', async () => {
    await expect(
      service.createInitialSubscription({
        organizationId: orgB,
        customerProfileId: customerAId,
        offeringId: offeringAId,
      }),
    ).rejects.toThrow(MemberSubscriptionDomainError)
  })

  it('Studio B cannot settle Studio A subscription', async () => {
    await expect(
      service.settleSubscriptionPeriod({
        organizationId: orgB,
        memberSubscriptionId: subAId,
        invoiceId: 'inv_irrelevant',
        idempotencyKey: 'key_1',
      }),
    ).rejects.toThrow(SubscriptionNotFoundError)
  })

  it('Studio A cannot request plan change targeting Studio B offering', async () => {
    await expect(
      service.requestPlanChange({
        organizationId: orgA,
        memberSubscriptionId: subAId,
        targetOfferingId: offeringBId,
        expectedVersion: 1,
      }),
    ).rejects.toThrow(MemberSubscriptionDomainError)
  })

  it('Studio B cannot pause Studio A subscription', async () => {
    await expect(
      service.pauseSubscription({
        organizationId: orgB,
        memberSubscriptionId: subAId,
        expectedVersion: 1,
      }),
    ).rejects.toThrow(SubscriptionNotFoundError)
  })
})
