import type { TenantPrismaClient, InstallmentStatus } from '@stuvin/db'
import type { TenantContext } from './finance.types.ts'
import type { DunningScanResult } from './payment-plan.types.ts'

export class DunningService {
  constructor(private readonly db: TenantPrismaClient) {}

  async scanAndProcessDunning(ctx: TenantContext, asOfDate: Date = new Date()): Promise<DunningScanResult> {
    const activePlans = await this.db.paymentPlan.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: 'ACTIVE',
      },
      include: {
        installments: {
          where: {
            status: { in: ['PENDING', 'UPCOMING', 'DUE', 'PARTIALLY_PAID'] },
          },
        },
      },
    })

    let upcomingCount = 0
    let dueCount = 0
    let overdueCount = 0
    let eventsEmitted = 0

    const dateKey = asOfDate.toISOString().slice(0, 10)

    for (const plan of activePlans) {
      for (const inst of plan.installments) {
        const dueTime = inst.dueAt.getTime()
        const graceMs = inst.gracePeriodDays * 24 * 60 * 60 * 1000
        const overdueThreshold = dueTime + graceMs
        const upcomingThreshold = dueTime - 3 * 24 * 60 * 60 * 1000
        const nowTime = asOfDate.getTime()

        let targetStatus: InstallmentStatus | null = null
        let eventType: string | null = null

        if (nowTime >= overdueThreshold && inst.status !== 'OVERDUE') {
          targetStatus = 'OVERDUE'
          eventType = 'billing.installment_overdue'
          overdueCount++
        } else if (nowTime >= dueTime && nowTime < overdueThreshold && (inst.status === 'PENDING' || inst.status === 'UPCOMING')) {
          targetStatus = 'DUE'
          eventType = 'billing.installment_due'
          dueCount++
        } else if (nowTime >= upcomingThreshold && nowTime < dueTime && inst.status === 'PENDING') {
          targetStatus = 'UPCOMING'
          eventType = 'billing.installment_upcoming'
          upcomingCount++
        }

        if (targetStatus && targetStatus !== inst.status) {
          await this.db.$transaction(async (tx) => {
            await tx.paymentPlanInstallment.update({
              where: { id: inst.id },
              data: {
                status: targetStatus!,
                version: { increment: 1 },
              },
            })

            if (eventType) {
              const idempotencyKey = `dunning:${inst.id}:${targetStatus}:${dateKey}`
              const existingEvent = await tx.outboxEvent.findUnique({
                where: { idempotencyKey },
              })

              if (!existingEvent) {
                await tx.outboxEvent.create({
                  data: {
                    organizationId: ctx.organizationId,
                    eventType,
                    idempotencyKey,
                    payload: {
                      installmentId: inst.id,
                      planId: plan.id,
                      installmentNumber: inst.installmentNumber,
                      amount: Number(inst.amount),
                      remainingAmount: Number(inst.remainingAmount),
                      dueAt: inst.dueAt.toISOString(),
                      status: targetStatus,
                    },
                  },
                })
                eventsEmitted++
              }
            }
          })
        }
      }
    }

    return {
      upcomingCount,
      dueCount,
      overdueCount,
      eventsEmitted,
    }
  }
}
