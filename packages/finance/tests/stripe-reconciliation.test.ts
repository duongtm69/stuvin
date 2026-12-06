import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StripeReconciliationService } from '../src/stripe/stripe-reconciliation.service.ts'

const mockSubRetrieve = vi.fn()
const mockInvRetrieve = vi.fn()

vi.mock('../src/stripe/stripe-client.ts', () => ({
  getStripeClient: () => ({
    subscriptions: {
      retrieve: mockSubRetrieve,
    },
    invoices: {
      retrieve: mockInvRetrieve,
    },
  }),
  validateStripeSecretKey: vi.fn().mockReturnValue({ secretKey: 'sk_test_mock', isLiveMode: false }),
}))

describe('Gate R3: Stripe Reconciliation & Drift Repair', () => {
  let inMemorySubs: Map<string, any>
  let inMemoryInvoices: Map<string, any>
  let inMemoryPayments: Map<string, any>
  let dbMock: any

  beforeEach(() => {
    vi.clearAllMocks()
    inMemorySubs = new Map()
    inMemoryInvoices = new Map()
    inMemoryPayments = new Map()

    dbMock = {
      platformSubscription: {
        findUnique: vi.fn(async ({ where }: any) => {
          const sub = inMemorySubs.get(where.id)
          if (!sub) return null
          const invoices = [...inMemoryInvoices.values()].filter((i) => i.subscriptionId === sub.id)
          return {
            ...sub,
            invoices,
            providerMappings: [{ provider: 'STRIPE', externalSubscriptionId: sub.stripeSubscriptionId, isAuthoritative: true }],
          }
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const sub = inMemorySubs.get(where.id)
          const updated = { ...sub, ...data }
          inMemorySubs.set(where.id, updated)
          return updated
        }),
      },
      platformPayment: {
        create: vi.fn(async ({ data }: any) => {
          const rec = { id: `ppay_${Date.now()}`, ...data }
          inMemoryPayments.set(rec.id, rec)
          return rec
        }),
      },
    }
  })

  it('detects and repairs deterministic safe drift (status, dates, cancelAtPeriodEnd)', async () => {
    const localPeriodStart = new Date('2026-09-01T00:00:00Z')
    const localPeriodEnd = new Date('2026-10-01T00:00:00Z')

    // Local DB has outdated status and dates
    const sub = {
      id: 'sub_drift_1',
      organizationId: 'org_drift_1',
      stripeSubscriptionId: 'sub_stripe_drift_1',
      status: 'PAST_DUE',
      currentPeriodStart: localPeriodStart,
      currentPeriodEnd: localPeriodEnd,
      cancelAtPeriodEnd: false,
    }
    inMemorySubs.set(sub.id, sub)

    // Authoritative Stripe has updated dates, active status, cancel_at_period_end
    const stripePeriodStart = Math.floor(new Date('2026-09-10T00:00:00Z').getTime() / 1000)
    const stripePeriodEnd = Math.floor(new Date('2026-10-10T00:00:00Z').getTime() / 1000)

    mockSubRetrieve.mockResolvedValueOnce({
      id: 'sub_stripe_drift_1',
      status: 'active',
      current_period_start: stripePeriodStart,
      current_period_end: stripePeriodEnd,
      cancel_at_period_end: true,
    })

    const service = new StripeReconciliationService(dbMock)
    const result = await service.reconcileSubscription('sub_drift_1')

    expect(result.repairedCount).toBe(4) // status, start, end, cancelAtPeriodEnd
    expect(result.manualReviewRequired).toBe(false)

    // Verify DB was updated
    const updatedSub = inMemorySubs.get('sub_drift_1')
    expect(updatedSub.status).toBe('ACTIVE')
    expect(updatedSub.cancelAtPeriodEnd).toBe(true)
    expect(updatedSub.currentPeriodStart.getTime()).toBe(stripePeriodStart * 1000)
    expect(updatedSub.currentPeriodEnd.getTime()).toBe(stripePeriodEnd * 1000)
  })

  it('flags ambiguous financial discrepancies for manual review without fabricating fake payment', async () => {
    const sub = {
      id: 'sub_ambiguous_1',
      organizationId: 'org_ambiguous_1',
      stripeSubscriptionId: 'sub_stripe_ambiguous_1',
      status: 'ACTIVE',
      currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
      currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
      cancelAtPeriodEnd: false,
    }
    inMemorySubs.set(sub.id, sub)

    // Local invoice is PENDING
    const inv = {
      id: 'inv_ambiguous_1',
      subscriptionId: sub.id,
      stripeInvoiceId: 'in_stripe_ambiguous_1',
      status: 'PENDING',
    }
    inMemoryInvoices.set(inv.id, inv)

    // Stripe reports invoice is PAID
    mockSubRetrieve.mockResolvedValueOnce({
      id: 'sub_stripe_ambiguous_1',
      status: 'active',
      current_period_start: Math.floor(new Date('2026-09-01T00:00:00Z').getTime() / 1000),
      current_period_end: Math.floor(new Date('2026-10-01T00:00:00Z').getTime() / 1000),
      cancel_at_period_end: false,
      latest_invoice: 'in_stripe_ambiguous_1',
    })

    mockInvRetrieve.mockResolvedValueOnce({
      id: 'in_stripe_ambiguous_1',
      status: 'paid',
    })

    const service = new StripeReconciliationService(dbMock)
    const result = await service.reconcileSubscription('sub_ambiguous_1')

    // Discrepancy flagged for manual review
    expect(result.manualReviewRequired).toBe(true)
    const invDiscrepancy = result.discrepancies.find((d) => d.field === 'invoiceStatus')
    expect(invDiscrepancy?.requiresManualReview).toBe(true)
    expect(invDiscrepancy?.repaired).toBe(false)

    // CRITICAL INVARIANT: Zero fake payments fabricated!
    expect(inMemoryPayments.size).toBe(0)
  })
})
