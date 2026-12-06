/** Revenue metrics from recorded payments and current member contracts. */
import { Prisma, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from '@stuvin/analytics'

// Local arithmetic precision must not change the shared Prisma Decimal constructor.
const RevenueDecimal = Prisma.Decimal.clone({ precision: 60 })

export interface RevenueIntelligenceResult {
  currency: string
  mrr: string | null
  arr: string | null
  activeSubscriptionCount: number
  unpricedSubscriptionCount: number
  totalRevenueLast30Days: string | null
  cashReportBasis: 'RECORDED_CASH_V1'
  cashReportReviewCount: number
  lifetimeCashReviewCount: number
  excludedNonCashPaymentsLast30DaysCount: number
  excludedPaymentsLast30DaysCount: number
  activeMembersCount: number
  newCustomersLast30DaysCount: number
  topCustomers: Array<{
    customerId: string
    name: string
    totalSpent: string
    attendanceCount: number
    healthScore: number | null
    segment: string | null
    activePlan: string | null
  }>
}

function monthlyAmount(amount: Prisma.Decimal, unit: string, count: number): Prisma.Decimal | null {
  const value = new RevenueDecimal(amount.toString())
  if (!value.isFinite() || value.isNegative() || !Number.isSafeInteger(count) || count <= 0) return null
  switch (unit) {
    case 'MONTH': return value.div(count)
    case 'YEAR': return value.div(count).div(12)
    case 'WEEK': return value.mul(52).div(count).div(12)
    case 'DAY': return value.mul(365).div(count).div(12)
    default: return null
  }
}

export async function getStudioRevenueIntelligence(organizationId: string): Promise<RevenueIntelligenceResult> {
  return withTenantContext(organizationId, async (tx) => {
    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    const { currency } = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { currency: true },
    })

    const cash = await readRecordedCashReport(tx, { organizationId, currency, from: thirtyDaysAgo, to: now })

    const subscriptions = await tx.memberSubscription.findMany({
      where: {
        organizationId,
        status: { in: ['ACTIVE', 'CANCELING'] },
        currentPeriodStart: { lte: now },
        currentPeriodEnd: { gt: now },
      },
      select: { canonicalPriceId: true, offeringId: true, intervalUnit: true, intervalCount: true },
    })
    const priceIds = [...new Set(subscriptions.map((s) => s.canonicalPriceId).filter((id): id is string => !!id))]
    const prices = priceIds.length > 0
      ? await tx.offeringPrice.findMany({
          where: { organizationId, id: { in: priceIds }, deletedAt: null },
          select: { id: true, offeringId: true, amount: true, currency: true },
        })
      : []
    const priceById = new Map(prices.map((price) => [price.id, price]))
    let monthlyTotal = new RevenueDecimal(0)
    let unpricedSubscriptionCount = 0
    for (const subscription of subscriptions) {
      const price = subscription.canonicalPriceId ? priceById.get(subscription.canonicalPriceId) : undefined
      const value = price?.currency === currency && price.offeringId === subscription.offeringId
        ? monthlyAmount(price.amount, subscription.intervalUnit, subscription.intervalCount)
        : null
      if (value === null) unpricedSubscriptionCount++
      else monthlyTotal = monthlyTotal.add(value)
    }
    // A partial sum would look authoritative; withhold MRR until every contract has a valid price.
    const minorUnits = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    const mrr = unpricedSubscriptionCount === 0 ? monthlyTotal.toDecimalPlaces(minorUnits).toFixed() : null
    const arr = unpricedSubscriptionCount === 0 ? monthlyTotal.mul(12).toDecimalPlaces(minorUnits).toFixed() : null

    const activeEntitlement = {
      organizationId, status: 'ACTIVE' as const, deletedAt: null,
      OR: [{ validFrom: null }, { validFrom: { lte: now } }],
      AND: [
        { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
        { OR: [{ remainingCredits: null }, { remainingCredits: { gt: 0 } }] },
      ],
    }
    const [activeMembersCount, newCustomersLast30DaysCount] = await Promise.all([
      tx.customerProfile.count({
        where: activeMemberCustomerWhere(organizationId, now),
      }),
      tx.customerProfile.count({
        where: { organizationId, deletedAt: null, createdAt: { gte: thirtyDaysAgo, lte: now } },
      }),
    ])

    const rankedCustomers = cash.customers.map(row => ({ customerId: row.customerId, totalSpent: row.net }))
    const customerIds = rankedCustomers.map((row) => row.customerId)
    const [profiles, attendance, entitlements] = customerIds.length > 0
      ? await Promise.all([
          tx.customerProfile.findMany({
            where: { organizationId, id: { in: customerIds }, deletedAt: null },
            select: { id: true, fullName: true, healthScore: { select: { score: true, segment: true } } },
          }),
          tx.attendanceRecord.groupBy({
            by: ['customerProfileId'],
            where: { organizationId, customerProfileId: { in: customerIds }, deletedAt: null, status: { in: ['PRESENT', 'LATE'] },
              classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { lte: now } },
            },
            _count: { _all: true },
          }),
          tx.entitlement.findMany({
            where: { ...activeEntitlement, customerId: { in: customerIds } },
            select: { customerId: true, offering: { select: { name: true } } },
            orderBy: { createdAt: 'desc' },
          }),
        ])
      : [[], [], []]
    const profileById = new Map(profiles.map((profile) => [profile.id, profile]))
    const attendanceById = new Map(attendance.map((item) => [item.customerProfileId, item._count._all]))
    const planById = new Map<string, string>()
    for (const entitlement of entitlements) {
      if (!planById.has(entitlement.customerId)) planById.set(entitlement.customerId, entitlement.offering.name)
    }

    return {
      currency,
      mrr,
      arr,
      activeSubscriptionCount: subscriptions.length,
      unpricedSubscriptionCount,
      totalRevenueLast30Days: cash.net === null ? null : cash.net.toFixed(),
      cashReportBasis: cash.basis,
      cashReportReviewCount: cash.reviewCount,
      lifetimeCashReviewCount: cash.lifetimeReviewCount,
      excludedNonCashPaymentsLast30DaysCount: cash.excludedNonCashPaymentCount,
      excludedPaymentsLast30DaysCount: cash.excludedCurrencyPaymentCount,
      activeMembersCount,
      newCustomersLast30DaysCount,
      topCustomers: rankedCustomers.flatMap((row) => {
        const profile = profileById.get(row.customerId)
        if (!profile) return []
        return [{
          customerId: row.customerId,
          name: profile.fullName,
          totalSpent: row.totalSpent.toFixed(),
          attendanceCount: attendanceById.get(row.customerId) ?? 0,
          healthScore: profile.healthScore?.score ?? null,
          segment: profile.healthScore?.segment ?? null,
          activePlan: planById.get(row.customerId) ?? null,
        }]
      }),
    }
  }, undefined, { isolationLevel: 'RepeatableRead' })
}
