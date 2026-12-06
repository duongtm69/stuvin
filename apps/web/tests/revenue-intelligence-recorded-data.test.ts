import { beforeEach, describe, expect, it, vi } from 'vitest'
const cashReport = vi.hoisted(() => vi.fn())
vi.mock('@stuvin/finance', () => ({ readRecordedCashReport: cashReport }))

vi.mock('@stuvin/db', async original => ({ Prisma: (await original<typeof import('@stuvin/db')>()).Prisma, withTenantContext: vi.fn() }))

import { Prisma, withTenantContext } from '@stuvin/db'
import { getStudioRevenueIntelligence } from '../lib/revenue-intelligence'

describe('Revenue intelligence presentation over declared reporting adapter fixtures', () => {
  const subscriptions = vi.fn()
  const prices = vi.fn()
  const profiles = vi.fn()
  const attendance = vi.fn()
  const entitlements = vi.fn()
  const customerCount = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    cashReport.mockResolvedValue({ net: new Prisma.Decimal(0), basis: 'RECORDED_CASH_V1', reviewCount: 0,
      lifetimeReviewCount: 0, excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 0, customers: [] })
    subscriptions.mockResolvedValue([])
    prices.mockResolvedValue([])
    profiles.mockResolvedValue([])
    attendance.mockResolvedValue([])
    entitlements.mockResolvedValue([])
    customerCount.mockResolvedValue(0)
    const tx = {
      organization: { findUniqueOrThrow: vi.fn(async () => ({ currency: 'VND' })) },
      memberSubscription: { findMany: subscriptions },
      offeringPrice: { findMany: prices },
      customerProfile: { count: customerCount, findMany: profiles },
      attendanceRecord: { groupBy: attendance },
      entitlement: { findMany: entitlements },
    }
    vi.mocked(withTenantContext).mockImplementation(async (_id, callback) => callback(tx as never))
  })

  it('returns zero recorded totals for an empty studio without a forecast or fake customers', async () => {
    const result = await getStudioRevenueIntelligence('studio_a')
    expect(result).toMatchObject({
      currency: 'VND', mrr: '0', arr: '0', totalRevenueLast30Days: '0',
      activeMembersCount: 0, newCustomersLast30DaysCount: 0, topCustomers: [],
    })
    expect(result).not.toHaveProperty('revenueForecastNext30Days')
    expect(result).not.toHaveProperty('churnRate')
    expect(withTenantContext).toHaveBeenCalledWith('studio_a', expect.any(Function), undefined, { isolationLevel: 'RepeatableRead' })
  })

  it('preserves a withheld net total and the explicit reconciliation counts', async () => {
    cashReport.mockResolvedValue({ net: null, basis: 'RECORDED_CASH_V1', reviewCount: 1,
      lifetimeReviewCount: 2, excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 3, customers: [] })
    const result = await getStudioRevenueIntelligence('studio_a')
    expect(result).toMatchObject({ totalRevenueLast30Days: null, cashReportReviewCount: 1, lifetimeCashReviewCount: 2,
      excludedNonCashPaymentsLast30DaysCount: 3, topCustomers: [] })
  })

  it('withholds MRR when an active contract has no canonical price', async () => {
    subscriptions.mockResolvedValue([{ canonicalPriceId: null, intervalUnit: 'MONTH', intervalCount: 1 }])
    const result = await getStudioRevenueIntelligence('studio_a')
    expect(result.mrr).toBeNull()
    expect(result.arr).toBeNull()
    expect(result.unpricedSubscriptionCount).toBe(1)
    expect(prices).not.toHaveBeenCalled()
  })

  it('normalizes real contract prices and exposes only recorded customer facts', async () => {
    cashReport.mockResolvedValue({ net: new Prisma.Decimal(250000), basis: 'RECORDED_CASH_V1', reviewCount: 0,
      lifetimeReviewCount: 0, excludedCurrencyPaymentCount: 1, excludedNonCashPaymentCount: 0,
      customers: [{ customerId: 'customer_a', net: new Prisma.Decimal(500000) }] })
    subscriptions.mockResolvedValue([{ canonicalPriceId: 'price_a', offeringId: 'offering_a', intervalUnit: 'YEAR', intervalCount: 1 }])
    prices.mockResolvedValue([{ id: 'price_a', offeringId: 'offering_a', amount: new Prisma.Decimal(1200000), currency: 'VND' }])
    customerCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1)
    profiles.mockResolvedValue([{ id: 'customer_a', fullName: 'Khách A', healthScore: null }])
    attendance.mockResolvedValue([{ customerProfileId: 'customer_a', _count: { _all: 2 } }])
    const result = await getStudioRevenueIntelligence('studio_a')
    expect(result).toMatchObject({
      mrr: '100000', arr: '1200000', totalRevenueLast30Days: '250000',
      excludedPaymentsLast30DaysCount: 1, activeMembersCount: 1,
      newCustomersLast30DaysCount: 1,
      topCustomers: [{
        customerId: 'customer_a', totalSpent: '500000', attendanceCount: 2,
        healthScore: null, segment: null, activePlan: null,
      }],
    })
    expect(cashReport).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ organizationId: 'studio_a', currency: 'VND' }))
  })
})
