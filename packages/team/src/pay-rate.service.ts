import { prisma, withTenantContext, PayRateType } from '@stuvin/db'

export class PayRateService {
  /**
   * Set a new effective pay rate for an instructor.
   * Terminate the previous effective rate to ensure historical immutability.
   * Uses half-open effective range semantics: [effectiveFrom, effectiveTo).
   * The rate is active exactly AT effectiveFrom, and inactive exactly AT effectiveTo.
   */
  static async setEffectiveRate(
    organizationId: string,
    instructorProfileId: string,
    data: {
      type: PayRateType
      amount: number
      effectiveFrom?: Date
      actorId?: string
    },
  ) {
    const [created] = await this.setEffectiveRates(organizationId, instructorProfileId, [data], data.actorId)
    return created!
  }

  /**
   * Atomically version one or more rate types for the same instructor.
   * This keeps the PER_CLASS + PER_HEAD settings form all-or-nothing.
   */
  static async setEffectiveRates(
    organizationId: string,
    instructorProfileId: string,
    rates: Array<{ type: PayRateType; amount: number; effectiveFrom?: Date }>,
    actorId?: string,
  ) {
    if (rates.length === 0) return []

    return withTenantContext(
      organizationId,
      async (tx) => {
        const createdRates = []

        for (const data of rates) {
          const effectiveFrom = data.effectiveFrom || new Date()
          const currentRate = await tx.payRate.findFirst({
            where: {
              organizationId,
              instructorProfileId,
              type: data.type,
              effectiveTo: null,
              deletedAt: null,
            },
          })

          if (currentRate) {
            if (effectiveFrom <= currentRate.effectiveFrom) {
              throw new Error("New effective date must be after the current rate's effective date.")
            }

            const result = await tx.payRate.updateMany({
              where: {
                id: currentRate.id,
                organizationId,
                type: data.type,
                effectiveTo: null,
              },
              data: { effectiveTo: effectiveFrom },
            })

            if (result.count === 0) {
              throw new Error('Concurrency Error: The pay rate was modified concurrently.')
            }
          }

          const created = await tx.payRate.create({
            data: {
              organizationId,
              instructorProfileId,
              type: data.type,
              amount: data.amount,
              effectiveFrom,
            },
          })

          if (actorId) {
            await tx.auditLogBusiness.create({
              data: {
                organizationId,
                entity: 'PayRate',
                entityId: created.id,
                action: 'pay_rate_effective_version_created',
                actorId,
                ...(currentRate
                  ? {
                      before: {
                        id: currentRate.id,
                        type: currentRate.type,
                        amount: currentRate.amount,
                        effectiveFrom: currentRate.effectiveFrom.toISOString(),
                        effectiveTo: effectiveFrom.toISOString(),
                      },
                    }
                  : {}),
                after: {
                  id: created.id,
                  type: created.type,
                  amount: created.amount,
                  effectiveFrom: created.effectiveFrom.toISOString(),
                },
              },
            })
          }

          createdRates.push(created)
        }

        return createdRates
      },
      prisma,
    )
  }

  /**
   * Get the effective rate for a specific date (defaults to now).
   * Used for payroll snapshotting.
   */
  static async getEffectiveRate(organizationId: string, instructorProfileId: string, date: Date = new Date()) {
    return withTenantContext(
      organizationId,
      (tx) =>
        tx.payRate.findFirst({
          where: {
            organizationId,
            instructorProfileId,
            deletedAt: null,
            effectiveFrom: { lte: date },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: date } }],
          },
          orderBy: { effectiveFrom: 'desc' },
        }),
      prisma,
    )
  }

  /** Close an active rate without mutating or deleting its historical value. */
  static async retireEffectiveRate(
    organizationId: string,
    payRateId: string,
    actorId: string,
    retiredAt: Date = new Date(),
  ) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const currentRate = await tx.payRate.findFirst({
          where: {
            id: payRateId,
            organizationId,
            effectiveTo: null,
            deletedAt: null,
          },
        })

        if (!currentRate) throw new Error('Active pay rate not found')

        const effectiveTo =
          retiredAt > currentRate.effectiveFrom ? retiredAt : new Date(currentRate.effectiveFrom.getTime() + 1)
        const result = await tx.payRate.updateMany({
          where: { id: currentRate.id, organizationId, effectiveTo: null },
          data: { effectiveTo },
        })

        if (result.count === 0) {
          throw new Error('Concurrency Error: The pay rate was modified concurrently.')
        }

        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            entity: 'PayRate',
            entityId: currentRate.id,
            action: 'pay_rate_retired',
            actorId,
            before: {
              type: currentRate.type,
              amount: currentRate.amount,
              effectiveFrom: currentRate.effectiveFrom.toISOString(),
              effectiveTo: null,
            },
            after: { effectiveTo: effectiveTo.toISOString() },
          },
        })

        return { ...currentRate, effectiveTo }
      },
      prisma,
    )
  }
}
