import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StripeWebhookService } from '../src/stripe/stripe-webhook.service.ts'

describe('Gate R3: Stripe Test Clock Recurring Lifecycle Simulation (R3-30)', () => {
  let inMemorySubs: Map<string, any>
  let inMemoryInvoices: Map<string, any>
  let inMemoryPayments: Map<string, any>
  let inMemoryOrgs: Map<string, any>
  let inMemoryEvents: Map<string, any>
  let inMemoryAttempts: Map<string, any>
  let dbMock: any

  beforeEach(() => {
    inMemorySubs = new Map()
    inMemoryInvoices = new Map()
    inMemoryPayments = new Map()
    inMemoryOrgs = new Map()
    inMemoryEvents = new Map()
    inMemoryAttempts = new Map()

    dbMock = {
      platformPaymentEvent: {
        findUnique: vi.fn(async ({ where }: any) => {
          const key = `${where.provider_providerEventId.provider}:${where.provider_providerEventId.providerEventId}`
          return inMemoryEvents.get(key) || null
        }),
        create: vi.fn(async ({ data }: any) => {
          const key = `${data.provider}:${data.providerEventId}`
          const rec = { id: `evt_${Date.now()}_${Math.random()}`, ...data }
          inMemoryEvents.set(key, rec)
          return rec
        }),
      },
      platformPayment: {
        findUnique: vi.fn(async ({ where }: any) => {
          const key = `${where.provider_transactionRef.provider}:${where.provider_transactionRef.transactionRef}`
          return inMemoryPayments.get(key) || null
        }),
        create: vi.fn(async ({ data }: any) => {
          const key = `${data.provider}:${data.transactionRef}`
          const rec = { id: `ppay_${Date.now()}_${Math.random()}`, ...data }
          inMemoryPayments.set(key, rec)
          return rec
        }),
      },
      platformInvoice: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const inv of inMemoryInvoices.values()) {
            if (where.OR) {
              for (const clause of where.OR) {
                if (clause.id && inv.id === clause.id) {
                  return { ...inv, subscription: inMemorySubs.get(inv.subscriptionId) }
                }
                if (clause.stripeInvoiceId && inv.stripeInvoiceId === clause.stripeInvoiceId) {
                  return { ...inv, subscription: inMemorySubs.get(inv.subscriptionId) }
                }
              }
            }
          }
          return null
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const inv = inMemoryInvoices.get(where.id)
          const updated = { ...inv, ...data }
          inMemoryInvoices.set(where.id, updated)
          return updated
        }),
      },
      platformSubscription: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const s of inMemorySubs.values()) {
            if (where.OR) {
              for (const clause of where.OR) {
                if (clause.stripeSubscriptionId && s.stripeSubscriptionId === clause.stripeSubscriptionId) return s
                if (clause.organizationId && s.organizationId === clause.organizationId) return s
              }
            }
          }
          return null
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const sub = inMemorySubs.get(where.id)
          const updated = { ...sub, ...data }
          inMemorySubs.set(where.id, updated)
          return updated
        }),
      },
      organization: {
        update: vi.fn(async ({ where, data }: any) => {
          const org = inMemoryOrgs.get(where.id) || { id: where.id }
          const updated = { ...org, ...data }
          inMemoryOrgs.set(where.id, updated)
          return updated
        }),
      },
      providerSubscriptionMapping: {
        findFirst: vi.fn(async () => ({ isAuthoritative: true, provider: 'STRIPE' })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      paymentAttempt: {
        create: vi.fn(async ({ data }: any) => {
          const rec = { id: `att_${Date.now()}`, ...data }
          inMemoryAttempts.set(rec.id, rec)
          return rec
        }),
      },
      $transaction: vi.fn(async (cb: any) => cb(dbMock)),
    }
  })

  it('certifies full recurring lifecycle: trial -> active -> failed renewal (PAST_DUE) -> retry success -> cancel_at_period_end -> boundary expiration', async () => {
    const orgId = 'org_test_clock_studio'
    const subId = 'sub_test_clock_1'
    const stripeSubId = 'sub_stripe_clock_123'
    const service = new StripeWebhookService(dbMock)

    // T0: Initial subscription creation with 14-day trial
    const t0 = 1726050000 // 2026-09-11T10:20:00Z
    const tTrialEnd = t0 + 14 * 86400

    inMemoryOrgs.set(orgId, { id: orgId, planTier: 'FREE' })
    inMemorySubs.set(subId, {
      id: subId,
      organizationId: orgId,
      planTier: 'FREE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_clock_initial',
      status: 'TRIALING',
      trialEndsAt: new Date(tTrialEnd * 1000),
      currentPeriodStart: new Date(t0 * 1000),
      currentPeriodEnd: new Date(tTrialEnd * 1000),
      stripeSubscriptionId: stripeSubId,
      cancelAtPeriodEnd: false,
    })

    const initialInv = {
      id: 'inv_clock_initial',
      organizationId: orgId,
      subscriptionId: subId,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_clock_001',
      subscription: inMemorySubs.get(subId),
    }
    inMemoryInvoices.set(initialInv.id, initialInv)

    // STAGE 1 (T+14 days): Trial ends, first payment settles
    const t1PeriodEnd = tTrialEnd + 30 * 86400
    const trialConvertedEvent = {
      id: 'evt_clock_trial_paid',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_clock_001',
          payment_intent: 'pi_clock_001',
          amount_paid: 9900,
          currency: 'aud',
          metadata: { invoiceId: 'inv_clock_initial' },
          period_start: tTrialEnd,
          period_end: t1PeriodEnd,
        },
      },
    }

    await service.processEvent(trialConvertedEvent as any)

    // Invariant check: Paid tier now ACTIVE, effective plan is PROFESSIONAL
    expect(inMemorySubs.get(subId).status).toBe('ACTIVE')
    expect(inMemorySubs.get(subId).planTier).toBe('PROFESSIONAL')
    expect(inMemorySubs.get(subId).pendingPlanTier).toBeNull()
    expect(inMemoryOrgs.get(orgId).planTier).toBe('PROFESSIONAL')
    expect(inMemoryPayments.size).toBe(1)

    // STAGE 2 (T+44 days): First monthly renewal fails (insufficient funds)
    const renewalInvId = 'inv_clock_renewal_1'
    inMemoryInvoices.set(renewalInvId, {
      id: renewalInvId,
      organizationId: orgId,
      subscriptionId: subId,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_clock_002',
    })

    const renewalFailedEvent = {
      id: 'evt_clock_renewal_fail',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_clock_002',
          payment_intent: 'pi_clock_002_failed',
          metadata: { invoiceId: renewalInvId },
        },
      },
    }

    await service.processEvent(renewalFailedEvent as any)

    // Invariant check: Subscription and invoice transitioned to PAST_DUE
    expect(inMemorySubs.get(subId).status).toBe('PAST_DUE')
    expect(inMemoryInvoices.get(renewalInvId).status).toBe('PAST_DUE')
    // Crucial: effective plan remains PROFESSIONAL during legitimate renewal failure
    expect(inMemorySubs.get(subId).planTier).toBe('PROFESSIONAL')
    expect(inMemoryAttempts.size).toBe(1)

    // STAGE 3 (T+47 days): Stripe Smart Retry succeeds!
    const t2PeriodEnd = t1PeriodEnd + 30 * 86400
    const retrySuccessEvent = {
      id: 'evt_clock_retry_success',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_clock_002',
          payment_intent: 'pi_clock_002_succeeded',
          amount_paid: 9900,
          currency: 'aud',
          metadata: { invoiceId: renewalInvId },
          period_start: t1PeriodEnd,
          period_end: t2PeriodEnd,
        },
      },
    }

    await service.processEvent(retrySuccessEvent as any)

    // Invariant check: Subscription recovered to ACTIVE, period extended
    expect(inMemorySubs.get(subId).status).toBe('ACTIVE')
    expect(inMemoryInvoices.get(renewalInvId).status).toBe('PAID')
    expect(inMemoryPayments.size).toBe(2)

    // STAGE 4 (T+50 days): Studio owner requests cancel_at_period_end
    const cancelRequestedEvent = {
      id: 'evt_clock_cancel_update',
      type: 'customer.subscription.updated',
      created: t1PeriodEnd + 3 * 86400,
      data: {
        object: {
          id: stripeSubId,
          status: 'active',
          cancel_at_period_end: true,
          current_period_start: t1PeriodEnd,
          current_period_end: t2PeriodEnd,
        },
      },
    }

    await service.processEvent(cancelRequestedEvent as any)

    // Invariant check: Still ACTIVE with cancelAtPeriodEnd true
    expect(inMemorySubs.get(subId).status).toBe('ACTIVE')
    expect(inMemorySubs.get(subId).cancelAtPeriodEnd).toBe(true)
    expect(inMemoryOrgs.get(orgId).planTier).toBe('PROFESSIONAL')

    // STAGE 5 (T+75 days): Test Clock reaches period boundary -> subscription deleted
    const periodEndedEvent = {
      id: 'evt_clock_period_end_deleted',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: stripeSubId,
          cancellation_details: { reason: 'canceled_at_period_end' },
        },
      },
    }

    await service.processEvent(periodEndedEvent as any)

    // Invariant check: Now CANCELED, projection reverted to FREE
    expect(inMemorySubs.get(subId).status).toBe('CANCELED')
    expect(inMemoryOrgs.get(orgId).planTier).toBe('FREE')
  })
})
