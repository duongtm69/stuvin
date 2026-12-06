import { Prisma, platformPrisma, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '@stuvin/finance'
import { activeMemberCustomerWhere } from './engagement-report'

export interface BranchPerformanceSummary {
  organizationId: string
  studioName: string
  slug: string
  revenue: string | null
  cashReportReviewCount: number
  excludedCurrencyPaymentCount: number
  excludedNonCashPaymentCount: number
  activeMembers: number
  totalAttendance: number
  conversionRate: number | null
  leadCount: number
  convertedLeadCount: number
  currency: string
}

export interface FranchiseRollupResult {
  ownerUserId: string
  totalBranches: number
  periodStartDate: Date
  periodEndDate: Date
  consolidatedRevenue: string | null
  consolidatedAttendance: number
  consolidatedActiveMembers: number
  averageConversionRate: number | null
  conversionBasis: 'ACQUIRED_COHORT_CURRENT_LINKED_CONVERSION'
  conversionAggregation: 'LEAD_WEIGHTED'
  conversionEvaluatedAt: Date
  activeMembersAsOf: Date
  leadCount: number
  convertedLeadCount: number
  cashReportBasis: 'RECORDED_CASH_V1'
  cashReportReviewCount: number
  branches: BranchPerformanceSummary[]
  currency: string | null
  revenueByCurrency: Array<{
    currency: string
    gross: string
    refunded: string
    returned: string
    net: string | null
    reviewCount: number
    excludedCurrencyPaymentCount: number
    excludedNonCashPaymentCount: number
  }>
}

type BranchAuthorizer = (userId: string, organizationId: string, tx: Prisma.TransactionClient) => Promise<void>
const percent = (converted: number, total: number) => total > 0 ? Math.round(converted / total * 10000) / 100 : null

/** Owner branches use recorded cash; mixed currencies never become a single money amount. */
export class FranchiseRollupService {
  constructor(private readonly authorizeBranch: BranchAuthorizer) {}

  async getFranchiseRollup(
    ownerUserId: string,
    options: { startDate?: Date; endDate?: Date } = {},
  ): Promise<FranchiseRollupResult> {
    const evaluatedAt = new Date()
    const startDate = options.startDate ?? new Date(evaluatedAt.getTime() - 30 * 86400_000)
    const endDate = options.endDate ?? evaluatedAt
    if (!ownerUserId?.trim() || !Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime())
      || startDate >= endDate || endDate.getTime() - startDate.getTime() > 365 * 86400_000) {
      throw new Error('Invalid franchise report scope')
    }
    // Account discovery follows the auth workspace resolver: server-owned actor, IDs only.
    // Business data below still requires current ownership, permission and tenant RLS.
    const memberships = await platformPrisma.membership.findMany({
      where: { userId: ownerUserId, role: 'ADMIN', deletedAt: null, organization: { deletedAt: null } },
      select: { organizationId: true }, orderBy: { organizationId: 'asc' },
    })
    const branches: BranchPerformanceSummary[] = []
    const currencies = new Map<string, {
      gross: Prisma.Decimal; refunded: Prisma.Decimal; returned: Prisma.Decimal; reviewCount: number
      excludedCurrencyPaymentCount: number; excludedNonCashPaymentCount: number
    }>()
    for (const { organizationId } of memberships) {
      const branch = await withTenantContext(organizationId, async tx => {
        // Recheck ownership and permission in the same tenant transaction as the report.
        const membership = await tx.membership.findFirst({
          where: { userId: ownerUserId, organizationId, role: 'ADMIN', deletedAt: null, organization: { deletedAt: null } },
          select: { organization: { select: { id: true, name: true, slug: true, currency: true } } },
        })
        if (!membership) return null
        await this.authorizeBranch(ownerUserId, organizationId, tx)
        const org = membership.organization
        const [cash, activeMembers, totalAttendance, cohort] = await Promise.all([
          readRecordedCashReport(tx, { organizationId, currency: org.currency, from: startDate, to: endDate, toExclusive: true }),
          tx.customerProfile.count({ where: activeMemberCustomerWhere(organizationId, evaluatedAt) }),
          tx.attendanceRecord.count({ where: { organizationId, deletedAt: null, status: { in: ['PRESENT', 'LATE'] },
            classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' }, startsAt: { gte: startDate, lt: endDate } } } }),
          tx.$queryRaw<Array<{ leadCount: bigint; convertedLeadCount: bigint }>>(Prisma.sql`
            SELECT count(*) AS "leadCount", count(*) FILTER(WHERE l."lifecycleStatus" = 'CONVERTED'
              AND EXISTS(SELECT 1 FROM customer_profiles cp WHERE cp.id = l."convertedCustomerProfileId"
                AND cp."organizationId" = ${organizationId} AND cp."deletedAt" IS NULL)) AS "convertedLeadCount"
            FROM leads l WHERE l."organizationId" = ${organizationId} AND l."deletedAt" IS NULL
              AND l."createdAt" >= ${startDate} AND l."createdAt" < ${endDate}
          `),
        ])
        if (!cohort[0]) throw new Error('Franchise conversion cohort is unavailable')
        const leadCount = Number(cohort[0].leadCount), convertedLeadCount = Number(cohort[0].convertedLeadCount)
        return { org, cash, activeMembers, totalAttendance, leadCount, convertedLeadCount }
      }, undefined, { isolationLevel: 'RepeatableRead' })
      if (!branch) continue
      const { org, cash, activeMembers, totalAttendance, leadCount, convertedLeadCount } = branch
      const bucket = currencies.get(org.currency) ?? { gross: new Prisma.Decimal(0), refunded: new Prisma.Decimal(0), returned: new Prisma.Decimal(0), reviewCount: 0,
        excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 0 }
      bucket.gross = bucket.gross.add(cash.gross); bucket.refunded = bucket.refunded.add(cash.refunded)
      bucket.returned = bucket.returned.add(cash.returned)
      bucket.reviewCount += cash.reviewCount
      bucket.excludedCurrencyPaymentCount += cash.excludedCurrencyPaymentCount
      bucket.excludedNonCashPaymentCount += cash.excludedNonCashPaymentCount
      currencies.set(org.currency, bucket)
      branches.push({ organizationId: org.id, studioName: org.name, slug: org.slug, currency: org.currency,
        revenue: cash.net === null ? null : cash.net.toString(), cashReportReviewCount: cash.reviewCount,
        excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount, excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
        activeMembers, totalAttendance, leadCount, convertedLeadCount, conversionRate: percent(convertedLeadCount, leadCount) })
    }
    const revenueByCurrency = [...currencies].sort(([a], [b]) => a.localeCompare(b)).map(([currency, cash]) => ({
      currency, gross: cash.gross.toString(), refunded: cash.refunded.toString(), returned: cash.returned.toString(),
      net: cash.reviewCount ? null : cash.gross.sub(cash.refunded).add(cash.returned).toString(), reviewCount: cash.reviewCount,
      excludedCurrencyPaymentCount: cash.excludedCurrencyPaymentCount, excludedNonCashPaymentCount: cash.excludedNonCashPaymentCount,
    }))
    const leadCount = branches.reduce((sum, branch) => sum + branch.leadCount, 0)
    const convertedLeadCount = branches.reduce((sum, branch) => sum + branch.convertedLeadCount, 0)
    const soleCurrency = revenueByCurrency.length === 1 ? revenueByCurrency[0]! : null
    return {
      ownerUserId, totalBranches: branches.length, periodStartDate: startDate, periodEndDate: endDate,
      consolidatedRevenue: soleCurrency?.net ?? null, currency: soleCurrency?.currency ?? null, revenueByCurrency,
      consolidatedAttendance: branches.reduce((sum, branch) => sum + branch.totalAttendance, 0),
      consolidatedActiveMembers: branches.reduce((sum, branch) => sum + branch.activeMembers, 0),
      averageConversionRate: percent(convertedLeadCount, leadCount), leadCount, convertedLeadCount,
      conversionBasis: 'ACQUIRED_COHORT_CURRENT_LINKED_CONVERSION', conversionAggregation: 'LEAD_WEIGHTED',
      conversionEvaluatedAt: evaluatedAt, activeMembersAsOf: evaluatedAt,
      cashReportBasis: 'RECORDED_CASH_V1', cashReportReviewCount: branches.reduce((sum, branch) => sum + branch.cashReportReviewCount, 0),
      branches,
    }
  }
}
