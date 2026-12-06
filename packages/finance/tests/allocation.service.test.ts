import { describe, expect } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { isolatedFinanceFixture } from './helpers/isolated-finance-fixture.ts'
import { Prisma } from '@stuvin/db'
import { PaymentPlanService } from '../src/payment-plan.service.ts'
import { AllocationService } from '../src/allocation.service.ts'
import type { TenantContext } from '../src/finance.types.ts'

const fixture = isolatedFinanceFixture('allocation')
const prisma = fixture.db
const { it } = fixture
const db = prisma as unknown as TenantPrismaClient

const FIXTURE_ORG_ID = fixture.organizationId
const ctx: TenantContext = {
  organizationId: FIXTURE_ORG_ID,
  userId: 'usr_test_admin',
  role: 'OWNER',
  permissions: ['finance.read', 'finance.write', 'finance.admin'],
}

describe('AllocationService', () => {
  const planService = new PaymentPlanService(db)
  const allocService = new AllocationService(db)



  async function setupActivePlan(amount: number = 3000000) {
    const invoice = await prisma.invoice.create({
      data: {
        id: `inv_test_${Date.now()}_${Math.random()}`,
        organizationId: FIXTURE_ORG_ID,
        sourceType: 'ENROLLMENT',
        sourceId: 'enr_test_1',
        sourceKey: `enrollment:${Date.now()}:${Math.random()}`,
        amount: new Prisma.Decimal(amount),
        currency: 'VND',
        description: 'Test tuition fee',
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: 'cs_test_1',
        status: 'PENDING',
        paymentCode: `STV${Date.now().toString().slice(-8)}AL`,
      },
    })

    const plan = await planService.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 3, // 1,000,000 each
      frequency: 'MONTHLY',
    })

    await planService.activatePaymentPlan(ctx, plan.id)

    return { invoice, plan }
  }

  async function createPayment(invoiceId: string, amount: number) {
    return prisma.payment.create({
      data: {
        id: `pay_test_${Date.now()}_${Math.random()}`,
        organizationId: FIXTURE_ORG_ID,
        invoiceId,
        amount: new Prisma.Decimal(amount),
        provider: 'MANUAL',
        externalTransactionId: `tx_test_${Date.now()}_${Math.random()}`,
        status: 'COMPLETED',
        receivedAt: new Date(),
      },
    })
  }

  it('allocates partial payment to the first installment', async () => {
    const { invoice } = await setupActivePlan(3000000)
    const payment = await createPayment(invoice.id, 400000)

    const result = await allocService.allocatePayment(ctx, {
      paymentId: payment.id,
      amount: 400000,
    })

    expect(result.success).toBe(true)
    expect(result.totalAllocated).toBe(400000)
    expect(result.unallocatedAmount).toBe(0)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]!.allocatedAmount).toBe(400000)
    expect(result.items[0]!.remainingAmount).toBe(600000)
    expect(result.items[0]!.status).toBe('PARTIALLY_PAID')

    const ledgerEntries = await prisma.tuitionLedgerEntry.findMany({
      where: { organizationId: FIXTURE_ORG_ID, paymentId: payment.id },
    })
    expect(ledgerEntries).toHaveLength(1)
    expect(ledgerEntries[0]!.type).toBe('CREDIT_PAYMENT')
  })

  it('waterfalls payment across multiple installments and marks plan COMPLETED when all paid', async () => {
    const { invoice } = await setupActivePlan(3000000)
    const payment = await createPayment(invoice.id, 3000000)

    const result = await allocService.allocatePayment(ctx, {
      paymentId: payment.id,
      amount: 3000000,
    })

    expect(result.success).toBe(true)
    expect(result.totalAllocated).toBe(3000000)
    expect(result.unallocatedAmount).toBe(0)
    expect(result.items).toHaveLength(3)
    expect(result.items.every((i) => i.status === 'PAID')).toBe(true)
    expect(result.planStatus).toBe('COMPLETED')
    expect(result.invoiceStatus).toBe('PAID')

    const updatedInvoice = await prisma.invoice.findUnique({
      where: { id: invoice.id },
    })
    expect(updatedInvoice?.status).toBe('PAID')
    expect(updatedInvoice?.paidAt).toBeDefined()
  })

  for (const [paymentAmount, refundAmount] of [[2000000, 1500000], [3000000, 3000000]])
  it(`rejects legacy refund ${refundAmount} without changing capture, allocations or tuition obligations`, async () => {
    const { invoice, plan } = await setupActivePlan(3000000)
    const payment = await createPayment(invoice.id, paymentAmount!)

    await allocService.allocatePayment(ctx, {
      paymentId: payment.id,
      amount: paymentAmount!,
    })

    const snapshot = () => Promise.all([
      prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } }),
      prisma.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } }),
      prisma.paymentPlanInstallment.findMany({ where: { planId: plan.id }, orderBy: { id: 'asc' } }),
      prisma.paymentAllocation.findMany({ where: { paymentId: payment.id }, orderBy: { id: 'asc' } }),
      prisma.tuitionLedgerEntry.findMany({ where: { paymentId: payment.id }, orderBy: { id: 'asc' } }),
      prisma.refund.findMany({ where: { paymentId: payment.id }, orderBy: { id: 'asc' } }),
      prisma.outboxEvent.findMany({ where: { organizationId: FIXTURE_ORG_ID }, orderBy: { id: 'asc' } }),
    ])
    const before = await snapshot()
    const command = {
      paymentId: payment.id,
      refundAmount: refundAmount!,
      idempotencyKey: `idem_ref_${Date.now()}`,
    }
    await expect(allocService.processPaymentRefund(ctx, command)).rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED', status: 409 })
    await expect(allocService.processPaymentRefund(ctx, command)).rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED' })
    expect(await snapshot()).toEqual(before)
    expect(before[0].status).toBe('COMPLETED')
    expect(before[0].amount.toString()).toBe(String(paymentAmount))
    expect(before[6]).toEqual([])
    expect(before[5].every(entry => entry.type === 'CREDIT_PAYMENT')).toBe(true)
  })
})
