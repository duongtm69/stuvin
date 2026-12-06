import type { TenantPrismaClient } from '@stuvin/db'
import { Prisma } from '@stuvin/db'
import type { TenantContext } from './finance.types.ts'
import type { CreatePaymentPlanInput } from './payment-plan.types.ts'
import { PaymentPlanCalculator } from './payment-plan.calculator.ts'
import { lockInvoiceInstallmentPlan } from './invoice-installment-allocation.ts'

const PAYMENT_PLAN_STATUSES = ['DRAFT', 'ACTIVE', 'COMPLETED', 'DEFAULTED', 'CANCELLED'] as const

export class PaymentPlanService {
  constructor(private readonly db: TenantPrismaClient | Prisma.TransactionClient) {}

  private get client(): Prisma.TransactionClient { return this.db as unknown as Prisma.TransactionClient }
  private transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return '$transaction' in this.db ? this.db.$transaction(tx => run(tx as unknown as Prisma.TransactionClient)) : run(this.db)
  }

  async createPaymentPlan(ctx: TenantContext, input: CreatePaymentPlanInput) {
    return this.transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ctx.organizationId}, true)`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${input.invoiceId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
      const invoice = await tx.invoice.findFirst({
        where: {
          id: input.invoiceId,
          organizationId: ctx.organizationId,
        },
        include: {
          paymentPlan: true,
        },
      })

      if (!invoice) {
        throw new Error('INVOICE_NOT_FOUND: Invoice does not exist in this organization')
      }

      if (invoice.status === 'PAID') {
        throw new Error('INVOICE_ALREADY_PAID: Cannot create payment plan for already paid invoice')
      }

      if (invoice.status !== 'PENDING') {
        throw new Error('INVOICE_CANCELLED: Cannot create payment plan for cancelled invoice')
      }

      if (invoice.paymentPlan) {
        throw new Error('PAYMENT_PLAN_ALREADY_EXISTS: Active or pending payment plan already exists for this invoice')
      }

      if (await tx.payment.findFirst({ where: { organizationId: ctx.organizationId,invoiceId: invoice.id },select: { id: true } })) throw new Error('PAYMENT_PLAN_REQUIRES_RECONCILIATION: Existing receipts require an obligation amendment')
      const schedule = PaymentPlanCalculator.calculateScheduleExact({
        totalAmount: invoice.amount,
        currency: invoice.currency,
        numberOfInstallments: input.numberOfInstallments,
        frequency: input.frequency,
        depositAmount: input.depositAmount ?? 0,
        planFeeAmount: input.planFeeAmount ?? 0,
        discountAmount: input.discountAmount ?? 0,
        gracePeriodDays: input.gracePeriodDays ?? 3,
        firstDueDate: input.firstDueDate,
        customPercentages: input.customPercentages,
        titlePrefix: input.titlePrefix,
      })

      // Create payment plan
      const plan = await tx.paymentPlan.create({
        data: {
          organizationId: ctx.organizationId,
          invoiceId: invoice.id,
          customerProfileId: invoice.customerProfileId,
          status: 'DRAFT',
          frequency: schedule.frequency,
          totalAmount: new Prisma.Decimal(schedule.totalAmount),
          depositAmount: new Prisma.Decimal(schedule.depositAmount),
          planFeeAmount: new Prisma.Decimal(schedule.planFeeAmount),
          discountAmount: new Prisma.Decimal(schedule.discountAmount),
          gracePeriodDays: schedule.gracePeriodDays,
          version: 1,
          scheduleSnapshot: schedule as unknown as Prisma.InputJsonValue,
          installments: {
            create: schedule.installments.map((inst) => ({
              organizationId: ctx.organizationId,
              installmentNumber: inst.installmentNumber,
              title: inst.title,
              amount: new Prisma.Decimal(inst.amount),
              remainingAmount: new Prisma.Decimal(inst.remainingAmount),
              lateFee: new Prisma.Decimal(0),
              dueAt: inst.dueAt,
              gracePeriodDays: inst.gracePeriodDays,
              status: new Prisma.Decimal(inst.amount).isZero() ? 'PAID' : 'PENDING',
              version: 1,
            })),
          },
        },
        include: {
          installments: {
            orderBy: { installmentNumber: 'asc' },
          },
        },
      })

      // Emit Outbox Event
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: 'billing.payment_plan_created',
          idempotencyKey: `evt_pp_created_${plan.id}`,
          payload: {
            planId: plan.id,
            invoiceId: invoice.id,
            totalAmount: schedule.totalAmount,
            installmentsCount: schedule.installments.length,
          },
        },
      })

      return plan
    })
  }

  private async lockPlan(tx: Prisma.TransactionClient, ctx: TenantContext, planId: string) {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ctx.organizationId}, true)`
    const pointer = await tx.paymentPlan.findFirst({ where: { id: planId,organizationId: ctx.organizationId },select: { invoiceId: true } })
    if (!pointer) throw new Error('PAYMENT_PLAN_NOT_FOUND: Payment plan does not exist in this organization')
    await tx.$queryRaw`SELECT id FROM invoices WHERE id=${pointer.invoiceId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
    const invoice = await tx.invoice.findFirst({ where: { id: pointer.invoiceId,organizationId: ctx.organizationId } })
    const plan = await lockInvoiceInstallmentPlan(tx,ctx.organizationId,pointer.invoiceId)
    if (!invoice || !plan || plan.id !== planId || plan.deletedAt) throw new Error('PAYMENT_PLAN_NOT_FOUND: Payment plan does not exist in this organization')
    if (invoice.status !== 'PENDING') throw new Error('INVOICE_NOT_PAYABLE: Invoice no longer supports payment plan changes')
    return plan
  }

  async activatePaymentPlan(ctx: TenantContext, planId: string, expectedVersion?: number) {
    return this.transaction(async tx => {
      const plan = await this.lockPlan(tx as unknown as Prisma.TransactionClient,ctx,planId)
      if (plan.status !== 'DRAFT') throw new Error(`INVALID_STATUS: Cannot activate plan in ${plan.status} status`)
      if (expectedVersion !== undefined && plan.version !== expectedVersion) throw new Error('CONCURRENCY_CONFLICT: Version mismatch on payment plan activation')
      const updatedPlan = await tx.paymentPlan.update({ where: { id: plan.id },data: { status: 'ACTIVE',version: { increment: 1 } } })
      const first = plan.installments.find(row => row.remainingAmount.gt(0))
      if (first) await tx.paymentPlanInstallment.update({ where: { id: first.id },data: {
        status: first.dueAt <= new Date() ? 'DUE' : 'UPCOMING',version: { increment: 1 },
      } })
      await tx.outboxEvent.create({ data: { organizationId: ctx.organizationId,eventType: 'billing.payment_plan_activated',
        idempotencyKey: `evt_pp_activated_${plan.id}`,payload: { planId: plan.id,invoiceId: plan.invoiceId } } })
      return updatedPlan
    })
  }

  async getPaymentPlan(ctx: TenantContext, planId: string) {
    const plan = await this.client.paymentPlan.findFirst({
      where: {
        id: planId,
        organizationId: ctx.organizationId,
      },
      include: {
        invoice: {
          select: {
            id: true,
            amount: true,
            status: true,
            paymentCode: true,
            customerProfileId: true,
          },
        },
        installments: {
          orderBy: { installmentNumber: 'asc' },
          include: {
            allocations: true,
          },
        },
      },
    })

    if (!plan) {
      throw new Error('PAYMENT_PLAN_NOT_FOUND: Payment plan does not exist in this organization')
    }

    return plan
  }

  async cancelPaymentPlan(ctx: TenantContext, planId: string, reason?: string, expectedVersion?: number) {
    return this.transaction(async tx => {
      const plan = await this.lockPlan(tx as unknown as Prisma.TransactionClient,ctx,planId)
      if (plan.status === 'COMPLETED' || plan.status === 'CANCELLED') throw new Error(`INVALID_STATUS: Cannot cancel plan in ${plan.status} status`)
      if (expectedVersion !== undefined && plan.version !== expectedVersion) throw new Error('CONCURRENCY_CONFLICT: Version mismatch on payment plan cancellation')
      const updatedPlan = await tx.paymentPlan.update({ where: { id: plan.id },data: { status: 'CANCELLED',version: { increment: 1 } } })
      await tx.paymentPlanInstallment.updateMany({ where: { organizationId: ctx.organizationId,planId: plan.id,
        status: { in: ['PENDING','UPCOMING','DUE','OVERDUE','PARTIALLY_PAID'] } },data: { status: 'CANCELLED',version: { increment: 1 } } })
      await tx.outboxEvent.create({ data: { organizationId: ctx.organizationId,eventType: 'billing.payment_plan_cancelled',
        idempotencyKey: `evt_pp_cancelled_${plan.id}`,payload: { planId: plan.id,reason: reason ?? 'User requested cancellation' } } })
      return updatedPlan
    })
  }

  async listPaymentPlans(
    ctx: TenantContext,
    options?: { status?: string; search?: string; page?: number; limit?: number }
  ) {
    const page = options?.page ?? 1
    const limit = options?.limit ?? 50
    const requestedStatus = options?.status
    const selectedStatus = requestedStatus && requestedStatus !== 'ALL'
      ? PAYMENT_PLAN_STATUSES.find((status) => status === requestedStatus)
      : undefined
    if (requestedStatus && requestedStatus !== 'ALL' && !selectedStatus) {
      throw new Error('INVALID_PAYMENT_PLAN_STATUS')
    }
    const where: Prisma.PaymentPlanWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(selectedStatus ? { status: selectedStatus } : {}),
    }

    const [plans, total] = await Promise.all([
      this.client.paymentPlan.findMany({
        where,
        include: {
          invoice: {
            select: {
              id: true,
              amount: true,
              status: true,
              customerProfileId: true,
            },
          },
          installments: {
            orderBy: { installmentNumber: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: (page - 1) * limit,
      }),
      this.client.paymentPlan.count({ where }),
    ])

    const customerProfileIds = Array.from(
      new Set(
        plans
          .map((p) => p.customerProfileId || p.customerId || p.invoice?.customerProfileId)
          .filter((id): id is string => Boolean(id))
      )
    )

    const profiles = customerProfileIds.length > 0
      ? await this.client.customerProfile.findMany({
          where: { organizationId: ctx.organizationId, id: { in: customerProfileIds } },
          select: { id: true, fullName: true, phone: true, email: true },
        })
      : []

    const profileMap = new Map<string, { id: string; fullName: string; phone: string | null; email: string | null }>()
    for (const p of profiles) profileMap.set(p.id, p)

    const enrichedPlans = plans.map((p) => {
      const sId = p.customerProfileId || p.customerId || p.invoice?.customerProfileId
      const studentInfo = sId ? profileMap.get(sId) || null : null
      return {
        ...p,
        student: studentInfo,
        customerProfile: studentInfo,
      }
    })

    return { plans: enrichedPlans, total, page, limit }
  }
}

