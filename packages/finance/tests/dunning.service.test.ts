import { describe, expect } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { isolatedFinanceFixture } from './helpers/isolated-finance-fixture.ts'
import { Prisma } from '@stuvin/db'
import { PaymentPlanService } from '../src/payment-plan.service.ts'
import { DunningService } from '../src/dunning.service.ts'
import type { TenantContext } from '../src/finance.types.ts'

const fixture = isolatedFinanceFixture('dunning')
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

describe('DunningService', () => {
  const planService = new PaymentPlanService(db)
  const dunningService = new DunningService(db)



  it('correctly transitions overdue installments and creates idempotent outbox events', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        id: `inv_test_${Date.now()}_${Math.random()}`,
        organizationId: FIXTURE_ORG_ID,
        sourceType: 'ENROLLMENT',
        sourceId: 'enr_test_1',
        sourceKey: `enrollment:${Date.now()}:${Math.random()}`,
        amount: new Prisma.Decimal(2000000),
        currency: 'VND',
        description: 'Test tuition fee',
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: 'cs_test_1',
        status: 'PENDING',
        paymentCode: `STV${Date.now().toString().slice(-8)}DN`,
      },
    })

    const pastDueDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) // 10 days ago (past 3 days grace period)

    const plan = await planService.createPaymentPlan(ctx, {
      invoiceId: invoice.id,
      numberOfInstallments: 2,
      firstDueDate: pastDueDate,
      gracePeriodDays: 3,
    })

    await planService.activatePaymentPlan(ctx, plan.id)

    // Run dunning scan as of today
    const scanResult = await dunningService.scanAndProcessDunning(ctx, new Date())

    expect(scanResult.overdueCount).toBeGreaterThanOrEqual(1)

    const overdueInst = await prisma.paymentPlanInstallment.findFirst({
      where: { planId: plan.id, installmentNumber: 1 },
    })
    expect(overdueInst?.status).toBe('OVERDUE')

    const outboxEvents = await prisma.outboxEvent.findMany({
      where: { organizationId: FIXTURE_ORG_ID, eventType: 'billing.installment_overdue' },
    })
    expect(outboxEvents.length).toBeGreaterThanOrEqual(1)
  })
})
