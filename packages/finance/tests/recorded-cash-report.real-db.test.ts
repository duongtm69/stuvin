/** Declared journal fixtures, including explicit forensic history dates; not provider settlement certification. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { Prisma, type PrismaClient, withTenantContext } from '@stuvin/db'
import { readRecordedCashReport } from '../src/recorded-cash-report.ts'
import { isolatedMemberDatabase, memberTestClients, memberTestSchemaClient } from './helpers/isolated-member-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Recorded cash reporting over actual tenant PostgreSQL', () => {
  const { it, drain, track } = drainedTest(), { admin, app } = memberTestClients()
  const prefix = `cash_report_${randomUUID().replaceAll('-', '')}`, orgs: string[] = []
  const now = new Date(), from = new Date(now.getTime() - 30 * 86400_000)
  const recent = new Date(now.getTime() - 60_000), old = new Date(now.getTime() - 40 * 86400_000)
  const future = new Date(now.getTime() + 86400_000)
  let owner: PrismaClient, sequence = 0
  beforeAll(() => track((async () => {
    expect(isolatedMemberDatabase).toBe(true); owner = memberTestSchemaClient()
    const [database] = await owner.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()
    `
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
  })()))
  afterAll(async () => {
    await drain()
    try {
      await admin.$transaction([
        admin.refund.deleteMany({ where: { organizationId: { in: orgs } } }),
        admin.payment.deleteMany({ where: { organizationId: { in: orgs } } }),
        admin.invoice.deleteMany({ where: { organizationId: { in: orgs } } }),
        admin.offering.deleteMany({ where: { organizationId: { in: orgs } } }),
        admin.customerProfile.deleteMany({ where: { organizationId: { in: orgs } } }),
        admin.organization.deleteMany({ where: { id: { in: orgs } } }),
      ])
      expect(await admin.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await Promise.all([owner?.$disconnect(), admin.$disconnect(), app.$disconnect()]) }
  })
  async function graph(options: { currency?: string; amount?: string; receivedAt?: Date; provider?: 'STRIPE' | 'CASH' | 'GIFT_CARD' } = {}) {
    if (!isolatedMemberDatabase) throw new Error('Owned clone required')
    const org = `${prefix}_${sequence++}`, currency = options.currency ?? 'USD', payment = `${org}_capture`
    orgs.push(org)
    await admin.$transaction([
      admin.organization.create({ data: { id: org, slug: org, name: 'STUVIN cash report fixture', currency } }),
      admin.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN recorded customer' } }),
      admin.invoice.create({ data: { id: org, organizationId: org, customerProfileId: org, sourceType: 'MANUAL', sourceId: org,
        sourceKey: org, pricingSourceType: 'MANUAL', pricingSourceId: org, paymentCode: org,
        description: 'STUVIN cash report invoice', amount: options.amount ?? '100', currency, status: 'PAID' } }),
      admin.payment.create({ data: { id: payment, organizationId: org, invoiceId: org, amount: options.amount ?? '100',
        provider: options.provider ?? 'STRIPE', externalTransactionId: payment, receivedAt: options.receivedAt ?? recent,
        metadata: { stripeAccountId: org } } }),
    ])
    return { org, currency, payment }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  async function refund(g: Graph, options: { amount?: string; at?: Date | null; status?: 'REQUESTED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED'; legacy?: boolean; duplicate?: boolean; currency?: string; providerRefundId?: string } = {}) {
    const id = `${g.org}_refund_${randomUUID()}`, amount = options.amount ?? '40', status = options.status ?? 'SUCCEEDED'
    const providerRefundId = options.providerRefundId ?? id, at = options.at === undefined ? recent : options.at
    // Only the schema-owner test connection injects historical dates. Runtime writes cannot choose them.
    await owner.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      await tx.refund.create({ data: { id, organizationId: g.org, paymentId: g.payment, amount, currency: options.currency ?? g.currency,
        provider: 'STRIPE', status, providerRefundId, idempotencyKey: id, createdAt: old,
        recognizedAt: status === 'SUCCEEDED' ? at : null,
        recognitionSource: status === 'SUCCEEDED' && at ? 'VERIFIED_LEGACY_AUDIT' : null,
        metadata: { stripeAccountId: g.org } } })
    })
    if (options.legacy) {
      await admin.payment.create({ data: { organizationId: g.org, invoiceId: g.org, amount: new Prisma.Decimal(amount).neg(),
        provider: 'STRIPE', externalTransactionId: `${g.org}:refund:${providerRefundId}`, receivedAt: old,
        metadata: { refundId: id, originalPaymentId: g.payment, stripeAccountId: g.org, currency: g.currency } } })
      if (options.duplicate) await admin.payment.create({ data: { organizationId: g.org, invoiceId: g.org, amount: new Prisma.Decimal(amount).neg(),
        provider: 'STRIPE', externalTransactionId: `${g.org}:refund:duplicate_${providerRefundId}`, receivedAt: recent,
        metadata: { refundId: id, originalPaymentId: g.payment, stripeAccountId: g.org, currency: g.currency } } })
    }
    return id
  }
  const read = (g: Graph) => withTenantContext(g.org, tx => readRecordedCashReport(tx, { organizationId: g.org, currency: g.currency, from, to: now }), app)
  const daily = (g: Graph, start: string, end: string, timeZone: string) => withTenantContext(g.org,
    tx => readRecordedCashReport(tx, { organizationId: g.org, currency: g.currency, from: new Date(start), to: new Date(end), toExclusive: true, dailyTimeZone: timeZone }), app)

  it('buckets capture and refund on independent local days across a 23-hour DST day', async () => {
    const g = await graph({ receivedAt: new Date('2026-03-08T07:30:00Z') })
    await refund(g, { at: new Date('2026-03-08T10:30:00Z') })
    const r = await daily(g, '2026-03-07T08:00:00Z', '2026-03-09T07:00:00Z', 'America/Los_Angeles')
    expect(r.net?.toString()).toBe('60')
    expect(r.daily.map(row => ({ date: row.date, gross: row.gross.toString(), refunded: row.refunded.toString(), net: row.net?.toString() }))).toEqual([
      { date: '2026-03-07', gross: '100', refunded: '0', net: '100' },
      { date: '2026-03-08', gross: '0', refunded: '40', net: '-40' },
    ])
  })
  it('uses studio midnight rather than UTC midnight for daily refund charts', async () => {
    const g = await graph({ receivedAt: new Date('2026-01-01T16:30:00Z') })
    await refund(g, { at: new Date('2026-01-01T17:30:00Z') })
    const r = await daily(g, '2026-01-01T17:00:00Z', '2026-01-02T17:00:00Z', 'Asia/Ho_Chi_Minh')
    expect(r.daily.map(row => [row.date, row.gross.toString(), row.refunded.toString(), row.net?.toString()])).toEqual([['2026-01-02', '0', '40', '-40']])
  })
  it('marks the affected daily total unknown without turning other recorded days into guesses', async () => {
    const g = await graph({ receivedAt: new Date('2026-01-01T12:00:00Z') })
    await admin.payment.create({ data: { organizationId: g.org, invoiceId: g.org, amount: '-10', provider: 'CASH', externalTransactionId: `${g.org}_daily_opaque`, receivedAt: new Date('2026-01-02T12:00:00Z') } })
    const r = await daily(g, '2026-01-01T00:00:00Z', '2026-01-04T00:00:00Z', 'UTC')
    expect(r.net).toBeNull()
    expect(r.daily.map(row => [row.date, row.net?.toString() ?? null, row.reviewCount])).toEqual([
      ['2026-01-01', '100', 0], ['2026-01-02', null, 1], ['2026-01-03', '0', 0],
    ])
  })
  it('does not invent the daily allocation of a successful refund without a recognition date', async () => {
    const g = await graph({ receivedAt: new Date('2026-01-01T12:00:00Z') }); await refund(g, { at: null })
    const r = await daily(g, '2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z', 'UTC')
    expect(r.daily).toHaveLength(2)
    expect(r.daily.every(row => row.net === null && row.reviewCount === 1)).toBe(true)
  })
  it('keeps another tenant journal out of daily buckets even with a forged reader organization', async () => {
    const target = await graph({ receivedAt: new Date('2026-01-01T12:00:00Z') }), caller = await graph()
    const r = await withTenantContext(caller.org, tx => readRecordedCashReport(tx, { organizationId: target.org, currency: 'USD',
      from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-01-03T00:00:00Z'), toExclusive: true, dailyTimeZone: 'UTC' }), app)
    expect(r.daily).toHaveLength(2); expect(r.daily.every(row => row.net?.eq(0))).toBe(true)
  })
  it('does not generate daily series for an invalid timezone or an unbounded interval', async () => {
    const g = await graph()
    await expect(daily(g, '2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z', 'Invalid/Time_Zone')).rejects.toThrow()
    await expect(daily(g, '2020-01-01T00:00:00Z', '2026-01-03T00:00:00Z', 'UTC')).rejects.toThrow('Invalid daily cash report scope')
    const regular = await read(g); expect(regular.daily).toEqual([]); expect(regular.dailyTimeZone).toBeNull()
  })

  it('puts a current refund of an older capture in the refund period, with lifetime spending retained', async () => {
    const g = await graph({ receivedAt: old }); await refund(g)
    const r = await read(g)
    expect([r.gross.toString(), r.refunded.toString(), r.net?.toString()]).toEqual(['0', '40', '-40'])
    expect(r.customers).toEqual([{ customerId: g.org, net: new Prisma.Decimal(60) }])
    expect(r.reviewCount).toBe(0)
    expect(r.categories).toEqual([{ key: 'MANUAL', gross: new Prisma.Decimal(0), refunded: new Prisma.Decimal(40), returned: new Prisma.Decimal(0), net: new Prisma.Decimal(-40), transactionCount: 1 }])
  })
  it('does not use the request or legacy correction date as the date of successful recognition', async () => {
    const g = await graph(); await refund(g, { legacy: true })
    const r = await read(g)
    expect(r.net?.toString()).toBe('60'); expect(r.customers[0]?.net.toString()).toBe('60')
  })
  it('excludes a refund not yet recognized at the report as-of time from period and lifetime', async () => {
    const g = await graph(); await refund(g, { at: future })
    const r = await read(g)
    expect(r.net?.toString()).toBe('100'); expect(r.customers[0]?.net.toString()).toBe('100')
  })
  it('does not reduce this period when a refund and its capture were recorded in an older period', async () => {
    const g = await graph({ receivedAt: old }); await refund(g, { at: old, legacy: true })
    const r = await read(g)
    expect(r.net?.toString()).toBe('0'); expect(r.customers[0]?.net.toString()).toBe('60')
  })
  it('withholds totals and rankings for an undated historical successful refund', async () => {
    const g = await graph(); await refund(g, { at: null })
    const r = await read(g)
    expect(r.net).toBeNull(); expect(r.reviewCount).toBe(1); expect(r.lifetimeReviewCount).toBe(1); expect(r.customers).toEqual([])
  })
  it('withholds totals for a refund dated before its capture', async () => {
    const g = await graph(); await refund(g, { at: old })
    const r = await read(g)
    expect(r.net).toBeNull(); expect(r.lifetimeReviewCount).toBe(1)
  })
  it('does not count unknown negative payments as a verified refund', async () => {
    const g = await graph()
    await admin.payment.create({ data: { organizationId: g.org, invoiceId: g.org, amount: '-40', provider: 'CASH',
      externalTransactionId: `${g.org}_opaque`, receivedAt: recent } })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.customers).toEqual([]); expect(r.reviewCount).toBe(1)
  })
  it('does not accept a duplicate or altered legacy correction envelope', async () => {
    const g = await graph(); await refund(g, { legacy: true, duplicate: true })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.lifetimeReviewCount).toBeGreaterThan(0)
  })
  it('rejects duplicate provider refund identities rather than silently double subtracting', async () => {
    const g = await graph(); await refund(g, { providerRefundId: g.org }); await refund(g, { providerRefundId: g.org })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.reviewCount).toBe(2)
  })
  it('rejects refunds above the captured amount', async () => {
    const g = await graph(); await refund(g, { amount: '60' }); await refund(g, { amount: '60' })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.reviewCount).toBe(2)
  })
  it('does not mix a refund in another currency with a USD receipt', async () => {
    const g = await graph(); await refund(g, { currency: 'EUR' })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.reviewCount).toBe(1)
  })
  it('keeps requested, processing and failed refund requests out of recorded cash', async () => {
    const g = await graph()
    for (const status of ['REQUESTED', 'PROCESSING', 'FAILED'] as const) await refund(g, { status })
    const r = await read(g); expect(r.net?.toString()).toBe('100'); expect(r.reviewCount).toBe(0)
  })
  for (const sample of [{ currency: 'USD', amount: '100.15', returned: '40.05', expected: '60.1' },
    { currency: 'JPY', amount: '100', returned: '40', expected: '60' },
    { currency: 'KWD', amount: '100.123', returned: '40.012', expected: '60.111' }]) {
    it(`preserves Decimal precision for ${sample.currency}`, async () => {
      const g = await graph(sample); await refund(g, { amount: sample.returned })
      const r = await read(g); expect(r.net?.toString()).toBe(sample.expected)
    })
  }
  it('withholds invalid fractional JPY facts', async () => {
    const g = await graph({ currency: 'JPY', amount: '100.5' })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.reviewCount).toBe(1)
  })
  it('excludes gift card redemption from new cash while retaining real cash receipts', async () => {
    const g = await graph({ provider: 'GIFT_CARD' })
    await admin.payment.create({ data: { organizationId: g.org, invoiceId: g.org, amount: '20', provider: 'CASH',
      externalTransactionId: `${g.org}_cash`, receivedAt: recent } })
    const r = await read(g); expect(r.net?.toString()).toBe('20'); expect(r.excludedNonCashPaymentCount).toBe(1)
  })
  it('requires a linked document currency rather than guessing the studio currency', async () => {
    const g = await graph()
    await admin.payment.update({ where: { id: g.payment }, data: { invoiceId: null } })
    const r = await read(g); expect(r.net).toBeNull(); expect(r.excludedCurrencyPaymentCount).toBe(1)
  })
  it('cannot read a foreign studio even when the report caller supplies its ID inside another tenant transaction', async () => {
    const g = await graph(), other = await graph({ amount: '999' })
    const r = await withTenantContext(g.org, tx => readRecordedCashReport(tx, { organizationId: other.org, currency: 'USD', from, to: now }), app)
    expect(r.net?.toString()).toBe('0'); expect(r.customers).toEqual([])
  })
  it('classifies package receipts from the same-studio offering, including canonical refunds', async () => {
    const g = await graph()
    await admin.offering.create({ data: { id: g.org, organizationId: g.org, name: 'STUVIN cash category fixture', type: 'CREDIT_PACK' } })
    await admin.invoice.update({ where: { id: g.org }, data: { sourceType: 'PACKAGE', sourceId: g.org, pricingSourceId: g.org } })
    await refund(g)
    const r = await read(g)
    expect(r.categories).toEqual([{ key: 'CREDIT_PACK', gross: new Prisma.Decimal(100), refunded: new Prisma.Decimal(40), returned: new Prisma.Decimal(0), net: new Prisma.Decimal(60), transactionCount: 2 }])
  })
  it('does not classify a package using an offering from another studio', async () => {
    const g = await graph(), other = await graph()
    await admin.offering.create({ data: { id: other.org, organizationId: other.org, name: 'STUVIN foreign category fixture', type: 'MEMBERSHIP' } })
    await admin.invoice.update({ where: { id: g.org }, data: { sourceType: 'PACKAGE', sourceId: other.org, pricingSourceId: other.org } })
    const r = await read(g)
    expect(r.categories[0]?.key).toBe('OTHER')
    expect(r.net?.toString()).toBe('100')
  })

  it('supports an exclusive period boundary so adjacent reports do not count the same receipt twice', async () => {
    const g = await graph()
    const exclusive = await withTenantContext(g.org, tx => readRecordedCashReport(tx, { organizationId: g.org, currency: g.currency, from: old, to: recent, toExclusive: true }), app)
    expect(exclusive.net?.toString()).toBe('0')
    expect(exclusive.categories).toEqual([])
    const inclusive = await withTenantContext(g.org, tx => readRecordedCashReport(tx, { organizationId: g.org, currency: g.currency, from: old, to: recent }), app)
    expect(inclusive.net?.toString()).toBe('100')
  })

})
