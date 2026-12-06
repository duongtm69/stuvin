import { prisma, withTenantContext, type Prisma } from '@stuvin/db'

async function getHourlyRateAt(
  tx: Prisma.TransactionClient,
  organizationId: string,
  instructorProfileId: string,
  at: Date,
) {
  return tx.payRate.findFirst({
    where: {
      organizationId,
      instructorProfileId,
      type: 'HOURLY',
      deletedAt: null,
      effectiveFrom: { lte: at },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  })
}

export class StaffHourService {
  static async logHours(
    organizationId: string,
    staffProfileId: string,
    data: { startAt: Date; endAt: Date; timezone?: string; notes?: string },
  ) {
    if (data.startAt >= data.endAt) throw new Error('startAt must be before endAt')

    return withTenantContext(
      organizationId,
      async (tx) => {
        const staff = await tx.staffProfile.findFirst({
          where: { id: staffProfileId, organizationId, deletedAt: null },
          include: { instructorProfile: true },
        })
        if (!staff) throw new Error('Staff profile not found')

        const overlap = await tx.staffHour.findFirst({
          where: {
            organizationId,
            staffProfileId,
            deletedAt: null,
            startAt: { lt: data.endAt },
            endAt: { gt: data.startAt },
          },
        })
        if (overlap) throw new Error('Time entry overlaps with an existing entry.')

        let rateAmount: number | null = null
        let rateCurrency: string | null = null
        let payRateId: string | null = null
        if (staff.instructorProfile) {
          const endOfWorkedInterval = new Date(data.endAt.getTime() - 1)
          const [startRate, endRate] = await Promise.all([
            getHourlyRateAt(tx, organizationId, staff.instructorProfile.id, data.startAt),
            getHourlyRateAt(tx, organizationId, staff.instructorProfile.id, endOfWorkedInterval),
          ])
          if (startRate?.id !== endRate?.id) {
            throw new Error(
              'Shift crosses a pay rate effective boundary. Please log separate time entries for each rate period.',
            )
          }
          if (startRate) {
            rateAmount = startRate.amount
            rateCurrency = 'VND'
            payRateId = startRate.id
          }
        }

        return tx.staffHour.create({
          data: {
            organizationId,
            staffProfileId,
            startAt: data.startAt,
            endAt: data.endAt,
            timezone: data.timezone ?? null,
            rateAmount,
            rateCurrency,
            payRateId,
            notes: data.notes ?? null,
          },
        })
      },
      prisma,
    )
  }

  static async updateHours(organizationId: string, id: string, data: { startAt?: Date; endAt?: Date; notes?: string }) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const entry = await tx.staffHour.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!entry) throw new Error('Staff hour entry not found')

        const startAt = data.startAt || entry.startAt
        const endAt = data.endAt || entry.endAt
        if (startAt >= endAt) throw new Error('startAt must be before endAt')

        const overlap = await tx.staffHour.findFirst({
          where: {
            organizationId,
            staffProfileId: entry.staffProfileId,
            id: { not: entry.id },
            deletedAt: null,
            startAt: { lt: endAt },
            endAt: { gt: startAt },
          },
        })
        if (overlap) throw new Error('Time entry overlaps with an existing entry.')

        let rateAmount = entry.rateAmount
        let rateCurrency = entry.rateCurrency
        let payRateId = entry.payRateId
        const timeChanged = startAt.getTime() !== entry.startAt.getTime() || endAt.getTime() !== entry.endAt.getTime()
        if (timeChanged) {
          const staff = await tx.staffProfile.findFirst({
            where: {
              id: entry.staffProfileId,
              organizationId,
              deletedAt: null,
            },
            include: { instructorProfile: true },
          })
          if (!staff) throw new Error('Staff profile not found')

          if (staff.instructorProfile) {
            const [startRate, endRate] = await Promise.all([
              getHourlyRateAt(tx, organizationId, staff.instructorProfile.id, startAt),
              getHourlyRateAt(tx, organizationId, staff.instructorProfile.id, new Date(endAt.getTime() - 1)),
            ])
            if (startRate?.id !== endRate?.id) {
              throw new Error(
                'Shift crosses a pay rate effective boundary. Please log separate time entries for each rate period.',
              )
            }
            rateAmount = startRate?.amount ?? null
            rateCurrency = startRate ? 'VND' : null
            payRateId = startRate?.id ?? null
          } else {
            rateAmount = null
            rateCurrency = null
            payRateId = null
          }
        }

        return tx.staffHour.update({
          where: { id: entry.id },
          data: {
            startAt,
            endAt,
            rateAmount,
            rateCurrency,
            payRateId,
            notes: data.notes !== undefined ? data.notes : entry.notes,
          },
        })
      },
      prisma,
    )
  }
}
