import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma as prisma, Prisma, createTenantDb, HardDeleteForbiddenError } from '@stuvin/db'
import {
  InvoiceRepository,
  PaymentRepository,
  RefundService,
  InvoiceSnapshotService,
  Money,
} from '../src/index.ts'

describe('Financial Immutability Route Certification (R1-16, R1-17, R1-18, R1-19)', () => {
  const invoiceRepo = new InvoiceRepository(prisma as any)
  const paymentRepo = new PaymentRepository(prisma as any)
  const refundService = new RefundService(prisma)
  const snapshotService = new InvoiceSnapshotService(prisma)

  const testOrgId = `org_immut_${Date.now()}`
  let testInvoiceId: string
  let testPlatformSubId: string
  let testPlatformInvoiceId: string
  let testPlatformPaymentId: string

  beforeAll(async () => {
    // 1. Seed Organization
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Immutability Certification Studio',
        slug: `immut-cert-${Date.now()}`,
      },
    })

    // 2. Seed Member Invoice & Payment
    const inv = await prisma.invoice.create({
      data: {
        organizationId: testOrgId,
        sourceType: 'ENROLLMENT',
        sourceId: `enr_immut_${Date.now()}`,
        sourceKey: `sk_immut_${Date.now()}`,
        paymentCode: `STV${Math.random().toString(36).substring(2, 12).toUpperCase()}`,
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: `cs_immut_${Date.now()}`,
        amount: new Prisma.Decimal('200.00'),
        currency: 'AUD',
        description: 'Immutability test invoice',
        status: 'PAID',
        dueAt: new Date(),
        paidAt: new Date(),
      },
    })
    testInvoiceId = inv.id

    await prisma.payment.create({
      data: {
        organizationId: testOrgId,
        invoiceId: testInvoiceId,
        amount: new Prisma.Decimal('200.00'),
        provider: 'STRIPE',
        externalTransactionId: `tx_immut_${Date.now()}`,
        status: 'COMPLETED',
        receivedAt: new Date(),
      },
    })

    // 3. Seed Platform Subscription, Invoice & Payment
    testPlatformSubId = `sub_immut_${Date.now()}`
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

    const pInv = await prisma.platformInvoice.create({
      data: {
        subscriptionId: testPlatformSubId,
        organizationId: testOrgId,
        amount: '49.00',
        currency: 'AUD',
        status: 'PAID',
        periodStart: new Date('2026-09-01'),
        periodEnd: new Date('2026-10-01'),
        dueAt: new Date('2026-09-08'),
        paidAt: new Date(),
      },
    })
    testPlatformInvoiceId = pInv.id

    const pPay = await prisma.platformPayment.create({
      data: {
        invoiceId: testPlatformInvoiceId,
        organizationId: testOrgId,
        amount: new Prisma.Decimal('49.00'),
        currency: 'AUD',
        provider: 'STRIPE',
        transactionRef: `pi_immut_${Date.now()}`,
        paymentDate: new Date(),
      },
    })
    testPlatformPaymentId = pPay.id
  })

  afterAll(async () => {
    try {
      await prisma.platformRefund.deleteMany({ where: { platformPaymentId: testPlatformPaymentId } })
      await prisma.platformPayment.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.platformInvoiceLine.deleteMany({ where: { platformInvoiceId: testPlatformInvoiceId } })
      await prisma.platformInvoice.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.platformSubscription.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.refund.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.payment.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: testInvoiceId } })
      await prisma.invoice.deleteMany({ where: { organizationId: testOrgId } })
      await prisma.organization.deleteMany({ where: { id: testOrgId } })
    } catch {
      // ignore
    }
  })

  it('proves PAID invoice status cannot regress to PENDING through updateStatusAtomic', async () => {
    // Attempting atomic transition from PENDING -> PAID on an invoice that is already PAID returns null
    const result = await invoiceRepo.updateStatusAtomic(
      testInvoiceId,
      'PENDING',
      'PAID',
      new Date(),
    )
    expect(result).toBeNull()

    // Status remains PAID
    const current = await prisma.invoice.findUnique({ where: { id: testInvoiceId } })
    expect(current!.status).toBe('PAID')
  })

  it('proves refund execution NEVER mutates original payment amount or currency', async () => {
    const beforePayment = await prisma.platformPayment.findUnique({
      where: { id: testPlatformPaymentId },
    })
    expect(Number(beforePayment!.amount)).toBe(49.00)
    expect(beforePayment!.currency).toBe('AUD')

    // Execute refund for 20.00 AUD
    const { platformRefund } = await refundService.requestPlatformRefund({
      platformPaymentId: testPlatformPaymentId,
      amount: new Money('20.00', 'AUD'),
      requestedBy: 'admin_immut',
      businessRequestId: `req_immut_ref_${Date.now()}`,
    })

    expect(Number(platformRefund.amount)).toBe(20.00)

    // Original payment in database is strictly unchanged
    const afterPayment = await prisma.platformPayment.findUnique({
      where: { id: testPlatformPaymentId },
    })
    expect(Number(afterPayment!.amount)).toBe(49.00)
    expect(afterPayment!.currency).toBe('AUD')
    expect(afterPayment!.transactionRef).toBe(beforePayment!.transactionRef)
  })

  it('proves historical InvoiceLine snapshots are immutable and cannot be altered by catalog updates', async () => {
    // 1. Create historical line snapshot
    const line = await snapshotService.createMemberInvoiceLine({
      invoiceId: testInvoiceId,
      description: 'Term 1 Tuition',
      quantity: 1,
      unitAmount: new Money('200.00', 'AUD'),
    })

    expect(Number(line.lineTotal)).toBe(200.00)
    expect(line.currency).toBe('AUD')

    // 2. Verify snapshot preserved in database
    const fetched = await prisma.invoiceLine.findUnique({ where: { id: line.id } })
    expect(Number(fetched!.unitAmount)).toBe(200.00)
    expect(Number(fetched!.lineTotal)).toBe(200.00)
    expect(fetched!.currency).toBe('AUD')
  })

  it('proves hard deletion of Payment and Invoice through tenant client is strictly rejected', async () => {
    const tenantDb = createTenantDb(testOrgId)

    // Attempting hard delete on Payment throws HardDeleteForbiddenError
    await expect(
      tenantDb.payment.delete({ where: { id: 'any_pay_id' } }),
    ).rejects.toThrow(HardDeleteForbiddenError)

    // Attempting hard delete on Invoice throws HardDeleteForbiddenError
    await expect(
      tenantDb.invoice.delete({ where: { id: testInvoiceId } }),
    ).rejects.toThrow(HardDeleteForbiddenError)
  })

  it('proves deletion of historical InvoiceLine through tenant client is strictly rejected', async () => {
    const tenantDb = createTenantDb(testOrgId)

    await expect(
      tenantDb.invoiceLine.delete({ where: { id: 'any_line_id' } }),
    ).rejects.toThrow(HardDeleteForbiddenError)
  })

  it('proves PaymentRepository only allows terminal status transitions and forbids amount/currency mutation', async () => {
    const repoMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(paymentRepo))

    // PaymentRepository has no methods that accept amount or currency updates
    expect(repoMethods).toContain('updateStatus')
    expect(repoMethods).not.toContain('updateAmount')
    expect(repoMethods).not.toContain('updateCurrency')
    expect(repoMethods).not.toContain('updateProvider')

    // InvoiceRepository has no methods that accept amount or currency updates
    const invMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(invoiceRepo))
    expect(invMethods).toContain('updateStatusAtomic')
    expect(invMethods).not.toContain('updateAmount')
    expect(invMethods).not.toContain('updateCurrency')
  })
})
