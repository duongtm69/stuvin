import { describe, expect } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { isolatedFinanceFixture } from './helpers/isolated-finance-fixture.ts'
import { Prisma } from '@stuvin/db'
import { PaymentPlanService } from '../src/payment-plan.service.ts'
import type { TenantContext } from '../src/finance.types.ts'

const fixture = isolatedFinanceFixture('plan')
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

describe('PaymentPlanService', () => {
  const service = new PaymentPlanService(db)



  async function createTestInvoice(amount: number = 3000000) {
    return prisma.invoice.create({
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
        paymentCode: `STV${Date.now().toString().slice(-8)}XY`,
      },
    })
  }

  it('creates a payment plan in DRAFT status with calculated installments', async () => {
    const invoice = await createTestInvoice(6000000)

    const plan = await service.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 3,
      frequency: 'MONTHLY',
      depositAmount: 1000000,
    })

    expect(plan.id).toBeDefined()
    expect(plan.status).toBe('DRAFT')
    expect(Number(plan.totalAmount)).toBe(6000000)
    expect(Number(plan.depositAmount)).toBe(1000000)
    expect(plan.installments).toHaveLength(3)

    // Net financed: 6,000,000 - 1,000,000 = 5,000,000 -> 1,666,666 / 1,666,666 / 1,666,668
    const instSum = plan.installments.reduce((acc, i) => acc + Number(i.amount), 0)
    expect(instSum).toBe(5000000)

    const event = await prisma.outboxEvent.findFirst({
      where: { organizationId: FIXTURE_ORG_ID, eventType: 'billing.payment_plan_created' },
    })
    expect(event).toBeDefined()
  })

  it('activates a payment plan and sets first installment to UPCOMING or DUE', async () => {
    const invoice = await createTestInvoice(3000000)
    const futureDueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days in the future
    const plan = await service.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 2,
      firstDueDate: futureDueDate,
    })

    const activated = await service.activatePaymentPlan(ctx, plan.id, plan.version)
    expect(activated.status).toBe('ACTIVE')

    const firstInst = await prisma.paymentPlanInstallment.findFirst({
      where: { planId: plan.id, installmentNumber: 1 },
    })
    expect(firstInst?.status).toBe('UPCOMING')
  })

  it('enforces OCC version check when activating a plan', async () => {
    const invoice = await createTestInvoice(3000000)
    const plan = await service.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 2,
    })

    await expect(service.activatePaymentPlan(ctx, plan.id, 999)).rejects.toThrow('CONCURRENCY_CONFLICT')
  })

  it('cancels a payment plan and marks unpaid installments as CANCELLED', async () => {
    const invoice = await createTestInvoice(3000000)
    const plan = await service.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 2,
    })

    await service.activatePaymentPlan(ctx, plan.id)
    const cancelledPlan = await service.cancelPaymentPlan(ctx, plan.id, 'Student withdrawn')

    expect(cancelledPlan.status).toBe('CANCELLED')

    const installments = await prisma.paymentPlanInstallment.findMany({
      where: { planId: plan.id },
    })
    expect(installments.every((i) => i.status === 'CANCELLED')).toBe(true)
  })
  it('preserves invoice cents and exact large Decimal values in the persisted schedule', async () => {
    for (const amount of ['100.02','900719925474099.91']) {
      const invoice = await createTestInvoice()
      await prisma.invoice.update({ where: { id: invoice.id },data: { amount, currency: 'USD' } })
      const plan = await service.createPaymentPlan(ctx, { invoiceId: invoice.id,numberOfInstallments: 3 })
      expect(plan.totalAmount.toString()).toBe(amount)
      expect(plan.installments.reduce((sum,row) => sum.add(row.amount),new Prisma.Decimal(0)).toString()).toBe(amount)
      expect(plan.installments.every(row => row.amount.decimalPlaces() <= 2)).toBe(true)
    }
  })
  it('does not shift a monthly installment from the last day of January into March', async () => {
    const invoice = await createTestInvoice()
    const plan = await service.createPaymentPlan(ctx, { invoiceId: invoice.id,numberOfInstallments: 3,firstDueDate: '2026-01-31T10:12:13Z' })
    expect(plan.installments.map(row => row.dueAt.toISOString())).toEqual(['2026-01-31T10:12:13.000Z','2026-02-28T10:12:13.000Z','2026-03-31T10:12:13.000Z'])
  })

  it('serializes 24 creation requests into one plan and one creation event', async () => {
    const invoice = await createTestInvoice()
    const results = await Promise.allSettled(Array.from({ length: 24 },() => service.createPaymentPlan(ctx,{ invoiceId: invoice.id,numberOfInstallments: 3 })))
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.paymentPlan.count({ where: { invoiceId: invoice.id } })).toBe(1)
    expect(await prisma.outboxEvent.count({ where: { organizationId: FIXTURE_ORG_ID,eventType: 'billing.payment_plan_created' } })).toBe(1)
  })
  it('serializes activation and refuses a stale mutation after another command cancelled the plan', async () => {
    const invoice = await createTestInvoice(), plan = await service.createPaymentPlan(ctx,{ invoiceId: invoice.id,numberOfInstallments: 2 })
    const results = await Promise.allSettled(Array.from({ length: 24 },() => service.activatePaymentPlan(ctx,plan.id,plan.version)))
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    const active = await prisma.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })
    await service.cancelPaymentPlan(ctx,plan.id,undefined,active.version)
    await expect(service.activatePaymentPlan(ctx,plan.id,plan.version)).rejects.toThrow('INVALID_STATUS')
    expect((await prisma.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('CANCELLED')
  })
  it('does not subtract the invoice discount twice when financing its already-discounted face value', async () => {
    const invoice = await createTestInvoice(100)
    await prisma.invoice.update({ where: { id: invoice.id },data: { discountAmount: '10' } })
    const plan = await service.createPaymentPlan(ctx,{ invoiceId: invoice.id,numberOfInstallments: 2 })
    expect(plan.discountAmount.isZero()).toBe(true)
    expect(plan.installments.reduce((sum,row) => sum.add(row.amount),new Prisma.Decimal(0)).toString()).toBe('100')
  })

})
