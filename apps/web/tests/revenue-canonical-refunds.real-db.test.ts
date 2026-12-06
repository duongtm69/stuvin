import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { PrismaClient, Prisma, withTenantContext, type RefundStatus } from '@stuvin/db'
import { AnalyticsService, FranchiseRollupService } from '@stuvin/analytics'
import { requirePermission } from '@stuvin/auth'
import { getStudioRevenueIntelligence } from '../lib/revenue-intelligence'
import { getDailyAICustomerSuccessSummary } from '../lib/ai-customer-success'
import { readBusinessCashReport } from '../lib/business-cash-report'
import { getReportInsightMetrics } from '../lib/report-insight-metrics'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

/** Persisted ledger fixtures exercise the tenant reader, not provider settlement or API authentication. */
describe('Revenue intelligence reconciles canonical refunds and legacy corrections (real PostgreSQL)', () => {
  const { it, track, drain } = drainedTest()
  const prefix = `revenue_refund_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = []
  const users: string[] = []
  let db: PrismaClient, owner: PrismaClient

  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [database] = await db.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid, 'pg_database') ownership
      FROM pg_database WHERE datname = current_database()
    `
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
  })()))

  afterAll(async () => {
    await drain()
    if (!db) return
    try {
      if (owner && organizations.length) await owner.$transaction(async tx => {
        await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
        for (const org of organizations) {
          await tx.$executeRaw`DELETE FROM public.tuition_refund_return_compensations WHERE "organizationId" = ${org}`
          await tx.$executeRaw`DELETE FROM public.tuition_refund_return_resolutions WHERE "organizationId" = ${org}`
          await tx.$executeRaw`DELETE FROM public.refund_returns WHERE "organizationId" = ${org}`
        }
      })
      await db.$transaction(async tx => {
        const where = { organizationId: { in: organizations } }
        await tx.dailyMetricSnapshot.deleteMany({ where })
        await tx.refund.deleteMany({ where })
        await tx.payment.deleteMany({ where })
        await tx.invoice.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where })
        await tx.membership.deleteMany({ where })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } })
        await tx.user.deleteMany({ where: { id: { in: users } } })
      })
      expect(await db.organization.count({ where: { id: { in: organizations } } })).toBe(0)
    } finally { await Promise.all([db.$disconnect(), owner?.$disconnect()]) }
  })

  async function fixture(suffix: string, refundAmounts: readonly string[], legacyCorrection = false, statuses?: readonly RefundStatus[]) {
    const id = `${prefix}_${suffix}`, customer = `${id}_customer`, payment = `${id}_capture`
    const receivedAt = new Date(Date.now() - 60_000), account = `acct_${randomUUID().replaceAll('-', '')}`, intent = `pi_${id}`
    organizations.push(id)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id, slug: id, name: 'STUVIN canonical revenue fixture', currency: 'USD' } })
      await tx.customerProfile.create({ data: { id: customer, organizationId: id, fullName: 'STUVIN revenue fixture customer' } })
      await invoice(tx, { id: `${id}_invoice`, organizationId: id, customerProfileId: customer, currency: 'USD', amount: '100' })
      await tx.payment.create({ data: {
        id: payment, organizationId: id, invoiceId: `${id}_invoice`, amount: '100', provider: 'STRIPE',
        externalTransactionId: `${account}:${intent}`, receivedAt, metadata: { stripeAccountId: account, providerPaymentIntentId: intent },
      } })
      for (const [index, amount] of refundAmounts.entries()) {
        const refundId = `${id}_refund_${index}`, providerRefundId = `${id}_provider_refund_${index}`
        await tx.refund.create({ data: {
          id: refundId, organizationId: id, paymentId: payment, amount, currency: 'USD', provider: 'STRIPE',
          status: statuses?.[index] ?? 'SUCCEEDED', providerRefundId, idempotencyKey: `${id}_refund_key_${index}`,
          createdAt: receivedAt, metadata: { stripeAccountId: account },
        } })
        if (legacyCorrection) await tx.payment.create({ data: {
          organizationId: id, invoiceId: `${id}_invoice`, amount: `-${amount}`, provider: 'STRIPE',
          externalTransactionId: `${account}:refund:${providerRefundId}`, receivedAt,
          metadata: { refundId, originalPaymentId: payment, stripeAccountId: account, currency: 'USD' },
        } })
      }
    })
    return { id, customer }
  }

  async function invoice(tx: Prisma.TransactionClient, input: { id: string; organizationId: string; customerProfileId: string; currency: string; amount: string }) {
    return tx.invoice.create({ data: {
      ...input, sourceType: 'MANUAL', sourceId: input.id, sourceKey: `${input.id}_source`,
      pricingSourceType: 'MANUAL', pricingSourceId: input.id, description: 'STUVIN recorded revenue fixture',
      status: 'PAID', paymentCode: `RR${randomUUID().replaceAll('-', '').toUpperCase()}`,
    } })
  }

  for (const scenario of [
    { name: 'canonical_partial', refunds: ['40'], legacy: false, net: 60 },
    { name: 'canonical_full', refunds: ['100'], legacy: false, net: 0 },
    { name: 'canonical_multiple', refunds: ['10', '30'], legacy: false, net: 60 },
    { name: 'paired_legacy_partial', refunds: ['40'], legacy: true, net: 60 },
    { name: 'paired_legacy_full', refunds: ['100'], legacy: true, net: 0 },
  ]) {
    it(`counts ${scenario.name} once in period totals and lifetime customer spending`, async () => {
      const f = await fixture(scenario.name, scenario.refunds, scenario.legacy)
      const result = await getStudioRevenueIntelligence(f.id)
      expect(result.currency).toBe('USD')
      expect(result.totalRevenueLast30Days).toBe(String(scenario.net))
      expect(result.topCustomers.find(customer => customer.customerId === f.customer)?.totalSpent).toBe(String(scenario.net))
      expect(result.excludedPaymentsLast30DaysCount).toBe(0)
    })
  }

  it('does not reduce recorded net receipts for requested, processing or failed refunds', async () => {
    const f = await fixture('unsettled', ['10', '20', '30'], false, ['REQUESTED', 'PROCESSING', 'FAILED'])
    const result = await getStudioRevenueIntelligence(f.id)
    expect(result.totalRevenueLast30Days).toBe('100')
    expect(result.topCustomers.find(customer => customer.customerId === f.customer)?.totalSpent).toBe('100')
  })

  it('keeps foreign-currency payments and another studio out of the net refund total', async () => {
    const f = await fixture('currency', ['40'])
    const other = await fixture('other_studio', [])
    await db.$transaction(async tx => {
      const id = `${f.id}_vnd_invoice`
      await invoice(tx, { id, organizationId: f.id, customerProfileId: f.customer, currency: 'VND', amount: '900000' })
      await tx.payment.create({ data: {
        organizationId: f.id, invoiceId: id, amount: '900000', provider: 'CASH',
        externalTransactionId: `${f.id}_vnd_capture`, receivedAt: new Date(Date.now() - 60_000),
      } })
    })
    const result = await getStudioRevenueIntelligence(f.id)
    expect(result.totalRevenueLast30Days).toBe('60')
    expect(result.excludedPaymentsLast30DaysCount).toBe(1)
    expect(result.topCustomers.map(customer => customer.customerId)).not.toContain(other.customer)
    expect(result.topCustomers.find(customer => customer.customerId === f.customer)?.totalSpent).toBe('60')
  })

  it('uses canonical refunds for the customer-success 24-hour briefing', async () => {
    const f = await fixture('ai_canonical', ['40'])
    const result = await getDailyAICustomerSuccessSummary(f.id)
    expect(result.keyMetrics.revenueLast24Hours).toBe('60')
    expect(result.keyMetrics).toMatchObject({ currency: 'USD', cashReportReviewCount: 0 })
    expect(result.executiveHeadline).toContain('60,00')
  })

  it('keeps foreign currency and gift-card spending out of the AI cash figure', async () => {
    const f = await fixture('ai_tenders', ['40'])
    await db.$transaction(async tx => {
      await invoice(tx, { id: `${f.id}_vnd`, organizationId: f.id, customerProfileId: f.customer, currency: 'VND', amount: '900000' })
      await tx.payment.createMany({ data: [
        { organizationId: f.id, invoiceId: `${f.id}_vnd`, amount: '900000', provider: 'CASH', externalTransactionId: `${f.id}_vnd`, receivedAt: new Date() },
        { organizationId: f.id, invoiceId: `${f.id}_invoice`, amount: '100', provider: 'GIFT_CARD', externalTransactionId: `${f.id}_gift`, receivedAt: new Date() },
      ] })
    })
    const result = await getDailyAICustomerSuccessSummary(f.id)
    expect(result.keyMetrics.revenueLast24Hours).toBe('60')
    expect(result.keyMetrics).toMatchObject({ excludedCurrencyPaymentCount: 1, excludedNonCashPaymentCount: 1 })
  })

  it('withholds the AI money headline when an opaque negative payment needs reconciliation', async () => {
    const f = await fixture('ai_review', [])
    await db.payment.create({ data: { organizationId: f.id, invoiceId: `${f.id}_invoice`, amount: '-10', provider: 'CASH', externalTransactionId: `${f.id}_opaque`, receivedAt: new Date() } })
    const result = await getDailyAICustomerSuccessSummary(f.id)
    expect(result.keyMetrics.revenueLast24Hours).toBeNull()
    expect(result.keyMetrics).toMatchObject({ cashReportReviewCount: 1 })
    expect(result.executiveHeadline).toContain('cần đối soát')
    expect(result.executiveHeadline).not.toContain('90 USD')
  })


  it('uses canonical refunds in business report category totals with the same net receipts', async () => {
    const f = await fixture('business_canonical', ['40'])
    const cash = await withTenantContext(f.id, tx => readBusinessCashReport(tx, { organizationId: f.id, currency: 'USD', from: new Date(Date.now() - 30 * 86400_000), to: new Date() }))
    expect(cash.totalRevenue).toBe('60')
    expect(cash.cashReportReviewCount).toBe(0)
    expect(cash.revenueBreakdown).toEqual([{ category: 'Hóa đơn thủ công', categoryEn: 'Manual invoices', amount: '60', grossAmount: '100', refundedAmount: '40', returnedAmount: '0', percentage: 100, txCount: 2 }])
  })
  it('does not present a partial business cash total as final when the journal is ambiguous', async () => {
    const f = await fixture('business_review', [])
    await db.payment.create({ data: { organizationId: f.id, invoiceId: `${f.id}_invoice`, amount: '-10', provider: 'CASH', externalTransactionId: `${f.id}_opaque`, receivedAt: new Date() } })
    const cash = await withTenantContext(f.id, tx => readBusinessCashReport(tx, { organizationId: f.id, currency: 'USD', from: new Date(Date.now() - 30 * 86400_000), to: new Date() }))
    expect(cash.totalRevenue).toBeNull()
    expect(cash.cashReportReviewCount).toBe(1)
    expect(cash.revenueBreakdown[0]?.amount).toBeNull()
    expect(cash.revenueBreakdown[0]?.percentage).toBeNull()
  })


  it('builds AI prompt metrics from current net cash and the independent previous period', async () => {
    const f = await fixture('ai_prompt', ['40'])
    await db.payment.create({ data: { organizationId: f.id, invoiceId: `${f.id}_invoice`, amount: '50', provider: 'CASH', externalTransactionId: `${f.id}_previous`, receivedAt: new Date(Date.now() - 10 * 86400_000) } })
    const result = await getReportInsightMetrics(f.id, 7)
    expect(result.metrics).toMatchObject({ currency: 'USD', totalRevenue: '60', revenueGrowthPct: 20 })
    expect(result.currentReviewCount).toBe(0)
    expect(result.previousReviewCount).toBe(0)
  })
  it('withholds AI prompt metrics while cash evidence is unresolved', async () => {
    const f = await fixture('ai_prompt_review', [])
    await db.payment.create({ data: { organizationId: f.id, invoiceId: `${f.id}_invoice`, amount: '-10', provider: 'CASH', externalTransactionId: `${f.id}_opaque`, receivedAt: new Date() } })
    const result = await getReportInsightMetrics(f.id, 7)
    expect(result.metrics).toBeNull()
    expect(result.currentReviewCount).toBe(1)
    expect(result.previousReviewCount).toBe(0)
  })

  /** Declared stored return evidence tests downstream consumers; provider verification is covered in Finance's worker suite. */
  async function returnedFixture(suffix: string) {
    const f = await fixture(suffix, ['40']), refund = await db.refund.findUniqueOrThrow({ where: { id: `${f.id}_refund_0` } })
    const payment = await db.payment.findUniqueOrThrow({ where: { id: `${f.id}_capture` } })
    const metadata = payment.metadata as Prisma.JsonObject, account = String(metadata.stripeAccountId)
    await db.refundReturn.create({ data: { organizationId: f.id, refundId: refund.id, amount: '40', currency: 'USD', provider: 'STRIPE',
      providerAccountId: account, livemode: false, providerRefundId: refund.providerRefundId!, providerEventId: `evt_${f.id}`,
      providerOriginalBalanceTransactionId: `txn_debit_${f.id}`, providerBalanceTransactionId: `txn_return_${f.id}`,
      balanceAmount: '40', balanceCurrency: 'USD', providerCreatedAt: new Date(), proofHash: 'a'.repeat(64), evidence: {
        kind: 'STRIPE_REFUND_RETURN_V1', paymentIntentId: String(metadata.providerPaymentIntentId), refundStatus: 'failed',
        originalBalanceTransactionId: `txn_debit_${f.id}`, returnBalanceTransactionId: `txn_return_${f.id}`,
      } } })
    return f
  }
  it('propagates stored returned funds to AI, revenue intelligence and business report breakdowns', async () => {
    const f = await returnedFixture('consumer_return')
    expect((await getStudioRevenueIntelligence(f.id)).totalRevenueLast30Days).toBe('100')
    expect((await getDailyAICustomerSuccessSummary(f.id)).keyMetrics.revenueLast24Hours).toBe('100')
    expect((await getReportInsightMetrics(f.id, 7)).metrics?.totalRevenue).toBe('100')
    const report = await withTenantContext(f.id, tx => readBusinessCashReport(tx, { organizationId: f.id, currency: 'USD', from: new Date(Date.now() - 30 * 86400_000), to: new Date() }))
    expect(report.totalRevenue).toBe('100')
    expect(report.revenueBreakdown[0]).toMatchObject({ amount: '100', grossAmount: '100', refundedAmount: '40', returnedAmount: '40', txCount: 3 })
  })
  it('propagates returned funds into dashboard, trends and verified daily snapshots', async () => {
    const f = await returnedFixture('analytics_return'), service = new AnalyticsService()
    const report = await service.getDashboardMetrics(f.id, { from: new Date(Date.now() - 86400_000), to: new Date() })
    expect(report.summary.totalRevenue).toBe('100')
    expect(report.trends.reduce((sum, day) => sum.add(day.returned), new Prisma.Decimal(0)).toFixed()).toBe('40')
    const dashboard = await service.getDashboardKpis(f.id)
    expect(dashboard.kpis.todayRevenue).toBe('100')
    const snapshot = await service.computeDailySnapshot(f.id)
    expect(snapshot.totalRevenue).toBe('100')
    expect(snapshot.extraMetrics).toMatchObject({ cashReport: { gross: '100', refunded: '40', returned: '40', net: '100' } })
  })
  it('consolidates franchise net using returned funds without adding them to new sales', async () => {
    const f = await returnedFixture('franchise_return'), user = `${f.id}_owner`
    users.push(user)
    await db.user.create({ data: { id: user, email: `${user}@example.invalid`, name: 'STUVIN return owner fixture' } })
    await db.membership.create({ data: { organizationId: f.id, userId: user, role: 'ADMIN' } })
    const service = new FranchiseRollupService((actor, org, tx) => requirePermission(actor, org, 'analytics.read', tx))
    const report = await service.getFranchiseRollup(user)
    expect(report.consolidatedRevenue).toBe('100')
    expect(report.revenueByCurrency).toMatchObject([{ currency: 'USD', gross: '100', refunded: '40', returned: '40', net: '100' }])
  })

})
