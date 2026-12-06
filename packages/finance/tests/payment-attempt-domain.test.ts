import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma, Prisma } from '@stuvin/db'
import { isolatedMemberDatabase } from './helpers/isolated-member-db.ts'
import {
  PaymentAttemptService,
  Money,
  CrossDomainReferenceError,
  CrossDomainSettlementError,
} from '../src/index.ts'

describe('PaymentAttempt Domain Ownership & Cross-Domain Isolation Certification', () => {
  const service = new PaymentAttemptService(prisma)
  const testOrgId = `org_attempt_dom_${Date.now()}`
  let testMemberInvoiceId: string
  let testPlatformSubId: string
  let testPlatformInvoiceId: string

  beforeAll(async () => {
    if (!isolatedMemberDatabase) throw new Error('Payment-attempt fixtures require an isolated local clone and all three roles')
    // 1. Seed Organization
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Domain Ownership Test Studio',
        slug: `domain-owner-${Date.now()}`,
      },
    })

    // 2. Seed Member Invoice (Domain A)
    const memberInvoice = await prisma.invoice.create({
      data: {
        organizationId: testOrgId,
        sourceType: 'ENROLLMENT',
        sourceId: `enr_dom_${Date.now()}`,
        sourceKey: `source_key_${Date.now()}`,
        paymentCode: `STV${Math.random().toString(36).substring(2, 12).toUpperCase()}`,
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: `cs_dom_${Date.now()}`,
        amount: new Prisma.Decimal('150.00'),
        currency: 'AUD',
        description: 'Class enrollment tuition',
        status: 'PENDING',
        dueAt: new Date(),
      },
    })
    testMemberInvoiceId = memberInvoice.id

    // 3. Seed Platform Subscription & Platform Invoice (Domain B)
    testPlatformSubId = `sub_dom_${Date.now()}`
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

    const platformInvoice = await prisma.platformInvoice.create({
      data: {
        subscriptionId: testPlatformSubId,
        organizationId: testOrgId,
        amount: '49.00',
        currency: 'AUD',
        status: 'PENDING',
        periodStart: new Date('2026-09-01'),
        periodEnd: new Date('2026-10-01'),
        dueAt: new Date('2026-09-08'),
      },
    })
    testPlatformInvoiceId = platformInvoice.id
  })

  afterAll(async () => {
    if (!isolatedMemberDatabase) throw new Error('Refusing fixture cleanup outside the isolated clone')
    try {
      await prisma.$transaction([
        prisma.paymentAttempt.deleteMany({ where: { OR: [{ organizationId: testOrgId }, { platformInvoice: { organizationId: testOrgId } }] } }),
        prisma.memberSubscriptionPeriod.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.invoice.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.memberSubscription.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.offeringPrice.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.offering.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.customerProfile.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.platformInvoice.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.platformSubscription.deleteMany({ where: { organizationId: testOrgId } }),
        prisma.organization.deleteMany({ where: { id: testOrgId } }),
      ])
    } finally { await prisma.$disconnect() }
  })

  it('proves Member Commerce attempt cannot reference Platform Invoice (rejects cross-domain ID)', async () => {
    await expect(
      service.createAttempt({
        domain: 'MEMBER_COMMERCE',
        platformInvoiceId: testPlatformInvoiceId,
        provider: 'STRIPE_CONNECT',
        amount: new Money('100.00', 'AUD'),
        attemptNumber: 1,
      }),
    ).rejects.toThrow(CrossDomainReferenceError)
  })

  it('proves Platform Billing attempt cannot reference Member Invoice (rejects cross-domain ID)', async () => {
    await expect(
      service.createAttempt({
        domain: 'PLATFORM_BILLING',
        invoiceId: testMemberInvoiceId,
        provider: 'STRIPE',
        amount: new Money('49.00', 'AUD'),
        attemptNumber: 1,
      }),
    ).rejects.toThrow(CrossDomainReferenceError)
  })

  it('proves payment attempt cannot simultaneously reference both Member and Platform invoices', async () => {
    await expect(
      service.createAttempt({
        invoiceId: testMemberInvoiceId,
        platformInvoiceId: testPlatformInvoiceId,
        provider: 'STRIPE',
        amount: new Money('50.00', 'AUD'),
        attemptNumber: 1,
      }),
    ).rejects.toThrow(CrossDomainReferenceError)
  })

  it('proves Member Commerce attempt cannot settle a Platform Invoice', async () => {
    const { attempt } = await service.createMemberAttempt({
      organizationId: testOrgId,
      invoiceId: testMemberInvoiceId,
      provider: 'STRIPE_CONNECT',
      amount: new Money('150.00', 'AUD'),
      attemptNumber: 1,
    })

    await expect(
      service.assertCanSettlePlatformInvoice(attempt.id, testPlatformInvoiceId),
    ).rejects.toThrow(CrossDomainSettlementError)
  })

  it('proves Platform Billing attempt cannot settle a Member Invoice', async () => {
    const { attempt } = await service.createPlatformAttempt({
      platformInvoiceId: testPlatformInvoiceId,
      provider: 'STRIPE',
      amount: new Money('49.00', 'AUD'),
      attemptNumber: 1,
    })

    await expect(
      service.assertCanSettleInvoice(attempt.id, testMemberInvoiceId),
    ).rejects.toThrow(CrossDomainSettlementError)
  })

  it('proves Studio A attempt cannot reference Studio B invoice (cross-studio isolation)', async () => {
    const orgB = await prisma.organization.create({
      data: {
        id: `org_att_b_${Date.now()}`,
        name: 'Studio B Att',
        slug: `studio-b-att-${Date.now()}`,
      },
    })
    const invoiceB = await prisma.invoice.create({
      data: {
        organizationId: orgB.id,
        amount: 200000,
        currency: 'VND',
        description: 'Studio B Invoice',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: 'ps_b',
        status: 'PENDING',
        paymentCode: `STVB${Date.now().toString(36).toUpperCase()}`,
        sourceType: 'PACKAGE',
        sourceId: 'src_b',
        sourceKey: `inv_b_${Date.now()}`,
      },
    })

    try {
      await expect(
        service.createAttempt({
          domain: 'MEMBER_COMMERCE',
          organizationId: testOrgId, // Studio A attempting to bind Studio B's invoice
          invoiceId: invoiceB.id,
          provider: 'SEPAY',
          amount: new Money('200000', 'VND'),
          attemptNumber: 1,
        }),
      ).rejects.toThrow(CrossDomainReferenceError)
    } finally {
      await prisma.invoice.deleteMany({ where: { organizationId: orgB.id } })
      await prisma.organization.deleteMany({ where: { id: orgB.id } })
    }
  })

  it('proves FAILED attempt cannot settle invoice', async () => {
    const { attempt } = await service.createMemberAttempt({
      organizationId: testOrgId,
      invoiceId: testMemberInvoiceId,
      provider: 'SEPAY',
      amount: new Money('150.00', 'AUD'),
      attemptNumber: 10,
    })

    await service.transitionStatus({
      attemptId: attempt.id,
      status: 'FAILED',
      errorMessage: 'Card expired',
    })

    await expect(
      service.assertCanSettleInvoice(attempt.id, testMemberInvoiceId),
    ).rejects.toThrow('FAILED payment attempt cannot settle')
  })

  it('proves UNKNOWN gateway timeout remains UNKNOWN and cannot settle until reconciled', async () => {
    const { attempt } = await service.createMemberAttempt({
      organizationId: testOrgId,
      invoiceId: testMemberInvoiceId,
      provider: 'STRIPE_CONNECT',
      amount: new Money('150.00', 'AUD'),
      attemptNumber: 11,
    })

    const execResult = await service.executeWithAttempt(attempt.id, async () => {
      throw new Error('ETIMEDOUT: Connection to payment gateway timed out after 30000ms')
    })

    expect(execResult.status).toBe('UNKNOWN')

    const persisted = await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } })
    expect(persisted?.status).toBe('UNKNOWN')

    await expect(
      service.assertCanSettleInvoice(attempt.id, testMemberInvoiceId),
    ).rejects.toThrow('UNKNOWN payment attempt cannot settle')
  })

  it('proves Attempt for Subscription A cannot settle Subscription B and Period A cannot settle Period B', async () => {
    // Setup real Customer & Offering for testOrgId
    const customer = await prisma.customerProfile.create({
      data: {
        organizationId: testOrgId,
        fullName: 'Att Member',
        email: `att_mem_${Date.now()}@stuvin.local`,
      },
    })
    const offering = await prisma.offering.create({
      data: {
        organizationId: testOrgId,
        name: 'Att Offering',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
      },
    })

    // Setup two member subscriptions with periods and invoices
    const subA = await prisma.memberSubscription.create({
      data: {
        organizationId: testOrgId,
        customerProfileId: customer.id,
        offeringId: offering.id,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        status: 'ACTIVE',
      },
    })
    const periodA = await prisma.memberSubscriptionPeriod.create({
      data: {
        organizationId: testOrgId,
        memberSubscriptionId: subA.id,
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400000),
        status: 'ACTIVE',
      },
    })
    const invA = await prisma.invoice.create({
      data: {
        organizationId: testOrgId,
        amount: 500000,
        currency: 'VND',
        description: 'Period A Invoice',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: 'ps_a',
        status: 'PENDING',
        paymentCode: `STVA${Date.now().toString(36).toUpperCase()}`,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: subA.id,
        sourceKey: `inv_sub_a_${Date.now()}`,
      },
    })
    await prisma.memberSubscriptionPeriod.update({
      where: { id: periodA.id },
      data: { invoiceId: invA.id },
    })

    const subB = await prisma.memberSubscription.create({
      data: {
        organizationId: testOrgId,
        customerProfileId: customer.id,
        offeringId: offering.id,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        status: 'ACTIVE',
      },
    })
    const periodB = await prisma.memberSubscriptionPeriod.create({
      data: {
        organizationId: testOrgId,
        memberSubscriptionId: subB.id,
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400000),
        status: 'ACTIVE',
      },
    })

    const { attempt } = await service.createMemberAttempt({
      organizationId: testOrgId,
      invoiceId: invA.id,
      provider: 'SEPAY',
      amount: new Money('500000', 'VND'),
      attemptNumber: 1,
    })

    // Mark attempt SUCCEEDED
    await service.transitionStatus({ attemptId: attempt.id, status: 'SUCCEEDED' })

    // Attempt for Sub A CANNOT settle Sub B
    await expect(
      service.assertCanSettleSubscription(attempt.id, subB.id),
    ).rejects.toThrow('Subscription mismatch')

    // Attempt for Period A CANNOT settle Period B
    await expect(
      service.assertCanSettlePeriod(attempt.id, periodB.id),
    ).rejects.toThrow('Period mismatch')

    // Attempt for Sub A CAN settle Sub A
    const subSettled = await service.assertCanSettleSubscription(attempt.id, subA.id)
    expect(subSettled).toBe(true)

    // Attempt for Period A CAN settle Period A
    const periodSettled = await service.assertCanSettlePeriod(attempt.id, periodA.id)
    expect(periodSettled).toBe(true)
  })

  it('proves database check constraint enforces domain isolation against illegal raw writes', async () => {
    // Attempt raw DB insert violating domain constraint (domain MEMBER_COMMERCE with platformInvoiceId)
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "payment_attempts" ("id", "domain", "platformInvoiceId", "provider", "amount", "currency", "status", "idempotencyKey", "createdAt", "updatedAt")
         VALUES ($1, 'MEMBER_COMMERCE'::"PaymentDomain", $2, $3, $4, $5, 'PENDING'::"PaymentAttemptStatus", $6, NOW(), NOW())`,
        `att_viol_${Date.now()}`,
        testPlatformInvoiceId,
        'STRIPE',
        100.0,
        'AUD',
        `key_viol_${Date.now()}`,
      ),
    ).rejects.toThrow()
  })
})
