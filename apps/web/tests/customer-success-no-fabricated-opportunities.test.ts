import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@stuvin/db', () => ({ withTenantContext: vi.fn() }))
const cashReport = vi.hoisted(() => vi.fn())
vi.mock('@stuvin/finance', () => ({ readRecordedCashReport: cashReport }))

import { withTenantContext } from '@stuvin/db'
import { getDailyAICustomerSuccessSummary } from '../lib/ai-customer-success'

describe('Customer success presentation over declared reporting adapter fixtures', () => {
  const scores = vi.fn()
  const passes = vi.fn()
  const trials = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    cashReport.mockResolvedValue({ net: 0, basis: 'RECORDED_CASH_V1', reviewCount: 0, excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 0 })
    scores.mockResolvedValue([])
    passes.mockResolvedValue([])
    trials.mockResolvedValue([])
    const tx = {
      organization: { findUnique: vi.fn(async () => ({ name: 'STUVIN Studio', currency: 'VND' })) },
      customerProfile: { count: vi.fn(async () => 0) },
      classSession: { count: vi.fn(async () => 0) },
      customerHealthScore: { findMany: scores },
      entitlement: { findMany: passes },
      enrollment: { findMany: trials },
    }
    vi.mocked(withTenantContext).mockImplementation(async (_id, callback) => callback(tx as never))
  })

  it('returns an empty list instead of a fabricated VIP customer or offer', async () => {
    const result = await getDailyAICustomerSuccessSummary('studio_customer_success')
    expect(withTenantContext).toHaveBeenCalledWith('studio_customer_success', expect.any(Function), undefined, { isolationLevel: 'RepeatableRead' })
    expect(result.salesOpportunities).toEqual([])
    expect(result.atRiskCustomers).toEqual([])
    expect(result.dailyActionChecklist).toEqual([])
    expect(result.keyMetrics.revenueLast24Hours).toBe('0')
    expect(JSON.stringify(result)).not.toContain('cust_vip_sample')
  })

  it('derives follow-up reasons from actual credits, trial status and health score', async () => {
    scores.mockResolvedValue([{ customerId: 'customer_risk', customerProfile: { fullName: 'Khách A' }, segment: 'AT_RISK', daysSinceLastVisit: 12 }])
    passes.mockResolvedValue([{ id: 'pass_real', remainingCredits: 2, customer: { id: 'customer_pass', fullName: 'Khách B' }, offering: { name: 'Gói Yoga' } }])
    trials.mockResolvedValue([{ id: 'trial_real', customerProfile: { id: 'customer_trial', fullName: 'Khách C' } }])
    const result = await getDailyAICustomerSuccessSummary('studio_customer_success')
    expect(result.atRiskCustomers[0]).toMatchObject({ customerId: 'customer_risk', reason: '12 ngày kể từ lần đến lớp gần nhất' })
    expect(result.salesOpportunities).toMatchObject([
      { customerId: 'customer_pass', triggerReason: 'Gói Yoga còn 2 lượt' },
      { customerId: 'customer_trial', triggerReason: 'Đã tham gia buổi tập thử' },
    ])
    expect(result.salesOpportunities[0]).not.toHaveProperty('probability')
    expect(result.salesOpportunities[0]).not.toHaveProperty('potentialRevenue')
    expect(JSON.stringify(result)).not.toMatch(/giảm 10%|giảm 20%|tặng 10 buổi/)
  })
})
