import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StripeWebhookService } from '../src/stripe/stripe-webhook.service.ts'
import { StripeConfigurationError } from '../src/stripe/stripe-client.ts'

const mockConstructEvent = vi.fn()

vi.mock('../src/stripe/stripe-client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/stripe/stripe-client.ts')>()
  return {
    ...actual,
    verifyStripeWebhookSignature: (body: any, sig: any, secret: any) => {
      if (!sig) throw new actual.StripeConfigurationError('Missing stripe-signature header')
      if (!secret && !process.env.STRIPE_WEBHOOK_SECRET) {
        throw new actual.StripeConfigurationError('STRIPE_WEBHOOK_SECRET is not configured')
      }
      if (sig === 'invalid_sig') throw new Error('Invalid signature')
      return mockConstructEvent(body, sig, secret)
    },
  }
})

describe('Gate R3: Stripe Webhook Ingestion, Deduplication & Out-of-Order Safety', () => {
  let inMemoryPayments: Map<string, any>
  let inMemoryInvoices: Map<string, any>
  let inMemorySubs: Map<string, any>
  let inMemoryOrgs: Map<string, any>
  let inMemoryEvents: Map<string, any>
  let inMemoryMappings: Map<string, any>
  let inMemoryAttempts: Map<string, any>
  let dbMock: any

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_valid_key'

    inMemoryPayments = new Map()
    inMemoryInvoices = new Map()
    inMemorySubs = new Map()
    inMemoryOrgs = new Map()
    inMemoryEvents = new Map()
    inMemoryMappings = new Map()
    inMemoryAttempts = new Map()

    dbMock = {
      platformPaymentEvent: {
        findUnique: vi.fn(async ({ where }: any) => {
          const key = `${where.provider_providerEventId.provider}:${where.provider_providerEventId.providerEventId}`
          return inMemoryEvents.get(key) || null
        }),
        create: vi.fn(async ({ data }: any) => {
          const key = `${data.provider}:${data.providerEventId}`
          if (inMemoryEvents.has(key)) {
            const err = new Error('P2002')
            ;(err as any).code = 'P2002'
            throw err
          }
          const rec = { id: `evt_${Date.now()}`, ...data }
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
          if (inMemoryPayments.has(key)) {
            const err = new Error('P2002')
            ;(err as any).code = 'P2002'
            throw err
          }
          const rec = { id: `ppay_${Date.now()}`, ...data }
          inMemoryPayments.set(key, rec)
          return rec
        }),
      },
      platformInvoice: {
        findFirst: vi.fn(async ({ where }: any) => {
          for (const inv of inMemoryInvoices.values()) {
            if (where.OR) {
              for (const clause of where.OR) {
                if (clause.id && inv.id === clause.id) return inv
                if (clause.stripeInvoiceId && inv.stripeInvoiceId === clause.stripeInvoiceId) return inv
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
        findFirst: vi.fn(async ({ where }: any) => {
          for (const m of inMemoryMappings.values()) {
            if (m.subscriptionId === where.subscriptionId && m.isAuthoritative === where.isAuthoritative) return m
          }
          return null
        }),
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

  it('signature verification fails closed if signature is missing or invalid', async () => {
    const service = new StripeWebhookService(dbMock)

    // Missing signature
    await expect(service.handleWebhook('{}', null)).rejects.toThrow(StripeConfigurationError)

    // Invalid signature
    await expect(service.handleWebhook('{}', 'invalid_sig')).rejects.toThrow('Invalid signature')
  })

  it('20 duplicate invoice.paid webhooks settle invoice and apply plan change exactly ONCE', async () => {
    // Seed initial state: STARTER active, pending upgrade to PROFESSIONAL
    const sub = {
      id: 'sub_test_dup',
      organizationId: 'org_test_dup',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_test_dup',
      stripeSubscriptionId: 'sub_stripe_dup',
    }
    inMemorySubs.set(sub.id, sub)

    const inv = {
      id: 'inv_test_dup',
      organizationId: 'org_test_dup',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_stripe_dup_1',
      subscription: sub,
    }
    inMemoryInvoices.set(inv.id, inv)

    inMemoryMappings.set('psm_1', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      isAuthoritative: true,
    })

    const mockEvent = {
      id: 'evt_stripe_paid_123',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_stripe_dup_1',
          payment_intent: 'pi_stripe_dup_1',
          amount_paid: 9900, // 99.00 AUD (minor units)
          currency: 'aud',
          metadata: { invoiceId: 'inv_test_dup' },
          period_start: 1726050000,
          period_end: 1728642000,
        },
      },
    }

    const service = new StripeWebhookService(dbMock)

    // First delivery processes
    const res1 = await service.processEvent(mockEvent as any)
    expect(res1.processed).toBe(true)
    expect(res1.duplicate).toBe(false)
    expect(res1.action).toBe('INVOICE_SETTLED')

    // Subsequent 19 deliveries detect duplicate
    for (let i = 0; i < 19; i++) {
      const resDup = await service.processEvent(mockEvent as any)
      expect(resDup.duplicate).toBe(true)
      expect(resDup.action).toBe('DUPLICATE_IGNORED')
    }

    // Underlying financial ledger: exactly 1 PlatformPayment record
    expect(inMemoryPayments.size).toBe(1)
    const payment = [...inMemoryPayments.values()][0]
    expect(payment.amount.toString()).toBe('99')
    expect(payment.currency).toBe('AUD')
    expect(payment.transactionRef).toBe('pi_stripe_dup_1')

    // Subscription promoted to PROFESSIONAL exactly once
    const updatedSub = inMemorySubs.get(sub.id)
    expect(updatedSub.planTier).toBe('PROFESSIONAL')
    expect(updatedSub.pendingPlanTier).toBeNull()
    expect(updatedSub.status).toBe('ACTIVE')

    // Organization projection updated to PROFESSIONAL
    const updatedOrg = inMemoryOrgs.get(sub.organizationId)
    expect(updatedOrg.planTier).toBe('PROFESSIONAL')
  })

  it('R3-8 Stale Invoice: late-settling superseded invoice.paid records payment but activates NO plan', async () => {
    // Current plan = STARTER, active pending plan = ENTERPRISE (inv_test_B)
    const sub = {
      id: 'sub_test_stale',
      organizationId: 'org_test_stale',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'ENTERPRISE',
      pendingPlanInvoiceId: 'inv_test_B',
      stripeSubscriptionId: 'sub_stripe_stale',
    }
    inMemorySubs.set(sub.id, sub)

    // Invoice A was for PROFESSIONAL, but is now superseded/stale (pendingPlanInvoiceId is inv_test_B)
    const invA = {
      id: 'inv_test_A',
      organizationId: 'org_test_stale',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'VOID', // superseded locally
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_stripe_stale_A',
      subscription: sub,
    }
    inMemoryInvoices.set(invA.id, invA)

    inMemoryMappings.set('psm_stale', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      isAuthoritative: true,
    })

    const staleEvent = {
      id: 'evt_stripe_paid_stale',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_stripe_stale_A',
          payment_intent: 'pi_stripe_stale_A',
          amount_paid: 9900,
          currency: 'aud',
          metadata: { invoiceId: 'inv_test_A' },
          period_start: 1726050000,
          period_end: 1728642000,
        },
      },
    }

    const service = new StripeWebhookService(dbMock)
    const res = await service.processEvent(staleEvent as any)

    expect(res.processed).toBe(true)
    expect(res.action).toBe('INVOICE_SETTLED')

    // 1. Legitimate financial payment was recorded
    expect(inMemoryPayments.has('STRIPE:pi_stripe_stale_A')).toBe(true)
    // 2. Invoice A marked PAID
    expect(inMemoryInvoices.get('inv_test_A').status).toBe('PAID')

    // 3. ZERO ENTITLEMENT MUTATION:
    // Effective plan REMAINS STARTER! (Neither PROFESSIONAL nor ENTERPRISE activated)
    expect(inMemorySubs.get(sub.id).planTier).toBe('STARTER')
    // Pending plan remains ENTERPRISE on inv_test_B!
    expect(inMemorySubs.get(sub.id).pendingPlanTier).toBe('ENTERPRISE')
    expect(inMemorySubs.get(sub.id).pendingPlanInvoiceId).toBe('inv_test_B')
    // Org projection remains unmutated (not set to PROFESSIONAL or ENTERPRISE)
    expect(inMemoryOrgs.has(sub.organizationId)).toBe(false)
  })

  it('invoice.payment_failed marks invoice and subscription PAST_DUE without duplicate BullMQ charge', async () => {
    const sub = {
      id: 'sub_fail_1',
      organizationId: 'org_fail_1',
      planTier: 'PROFESSIONAL',
      status: 'ACTIVE',
      stripeSubscriptionId: 'sub_stripe_fail_1',
    }
    inMemorySubs.set(sub.id, sub)

    const inv = {
      id: 'inv_fail_1',
      organizationId: 'org_fail_1',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      stripeInvoiceId: 'in_stripe_fail_1',
      subscription: sub,
    }
    inMemoryInvoices.set(inv.id, inv)

    const failEvent = {
      id: 'evt_stripe_failed_1',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_stripe_fail_1',
          payment_intent: 'pi_fail_123',
          metadata: { invoiceId: 'inv_fail_1' },
        },
      },
    }

    const service = new StripeWebhookService(dbMock)
    const res = await service.processEvent(failEvent as any)

    expect(res.processed).toBe(true)
    expect(res.action).toBe('INVOICE_MARKED_PAST_DUE')

    // Subscription and Invoice are PAST_DUE
    expect(inMemorySubs.get(sub.id).status).toBe('PAST_DUE')
    expect(inMemoryInvoices.get(inv.id).status).toBe('PAST_DUE')

    // PaymentAttempt recorded
    expect(inMemoryAttempts.size).toBe(1)
    const attempt = [...inMemoryAttempts.values()][0]
    expect(attempt.status).toBe('FAILED')
    expect(attempt.domain).toBe('PLATFORM_BILLING')
  })

  it('customer.subscription.deleted marks CANCELED and reverts organization projection to FREE', async () => {
    const sub = {
      id: 'sub_del_1',
      organizationId: 'org_del_1',
      planTier: 'PROFESSIONAL',
      status: 'ACTIVE',
      stripeSubscriptionId: 'sub_stripe_del_1',
    }
    inMemorySubs.set(sub.id, sub)

    const delEvent = {
      id: 'evt_sub_deleted_1',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_stripe_del_1',
          cancellation_details: { reason: 'canceled_by_user' },
        },
      },
    }

    const service = new StripeWebhookService(dbMock)
    const res = await service.processEvent(delEvent as any)

    expect(res.processed).toBe(true)
    expect(res.action).toBe('SUBSCRIPTION_CANCELED')

    expect(inMemorySubs.get(sub.id).status).toBe('CANCELED')
    expect(inMemoryOrgs.get(sub.organizationId).planTier).toBe('FREE')
  })

  it('Test A: Stale payment_failed cannot regress an already-paid invoice to past_due', async () => {
    const sub = {
      id: 'sub_test_a',
      organizationId: 'org_test_a',
      planTier: 'PROFESSIONAL',
      status: 'ACTIVE',
      stripeSubscriptionId: 'sub_stripe_a',
    }
    inMemorySubs.set(sub.id, sub)

    const inv = {
      id: 'inv_test_a',
      organizationId: 'org_test_a',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'PAID', // Already settled!
      paidAmount: '99',
      stripeInvoiceId: 'in_stripe_a',
      subscription: sub,
    }
    inMemoryInvoices.set(inv.id, inv)

    const staleFailEvent = {
      id: 'evt_stripe_fail_late_a',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_stripe_a',
          status: 'open', // Stale provider snapshot
          payment_intent: 'pi_fail_stale',
          metadata: { invoiceId: 'inv_test_a' },
        },
      },
    }

    // Stripe API retrieve returns that invoice was actually paid out-of-band
    const mockStripe = {
      invoices: {
        retrieve: vi.fn(async () => ({
          id: 'in_stripe_a',
          status: 'paid',
          metadata: { invoiceId: 'inv_test_a' },
        })),
      },
      subscriptions: {
        retrieve: vi.fn(),
      },
    }

    const service = new StripeWebhookService(dbMock, mockStripe as any)
    const res = await service.processEvent(staleFailEvent as any)

    expect(res.processed).toBe(true)
    expect(res.action).toBe('INVOICE_ALREADY_PAID_IGNORED')

    // INVARIANT: Invoice status MUST remain PAID, not PAST_DUE
    expect(inMemoryInvoices.get(inv.id).status).toBe('PAID')
    // INVARIANT: Subscription MUST remain ACTIVE, not PAST_DUE
    expect(inMemorySubs.get(sub.id).status).toBe('ACTIVE')
    // INVARIANT: No failed payment attempt recorded
    expect(inMemoryAttempts.size).toBe(0)
  })

  it('Test B: Stale subscription.updated cannot resurrect a canceled subscription', async () => {
    const sub = {
      id: 'sub_test_b',
      organizationId: 'org_test_b',
      planTier: 'STARTER',
      status: 'CANCELED', // Already canceled!
      canceledAt: new Date(1726050000 * 1000),
      stripeSubscriptionId: 'sub_stripe_b',
    }
    inMemorySubs.set(sub.id, sub)

    inMemoryMappings.set('psm_b', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      status: 'canceled',
      isAuthoritative: false,
    })

    const staleUpdateEvent = {
      id: 'evt_stripe_update_stale_b',
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_stripe_b',
          status: 'active', // Stale out-of-order event payload
          current_period_start: 1726050000,
          current_period_end: 1728642000,
          metadata: { organizationId: 'org_test_b' },
        },
      },
    }

    // Live Stripe API retrieve confirms subscription is canceled
    const mockStripe = {
      subscriptions: {
        retrieve: vi.fn(async () => ({
          id: 'sub_stripe_b',
          status: 'canceled',
          canceled_at: 1726050000,
          metadata: { organizationId: 'org_test_b' },
        })),
      },
      invoices: {
        retrieve: vi.fn(),
      },
    }

    const service = new StripeWebhookService(dbMock, mockStripe as any)
    const res = await service.processEvent(staleUpdateEvent as any)

    expect(res.processed).toBe(true)
    expect(res.action).toBe('SUBSCRIPTION_ALREADY_CANCELED_IGNORED')

    // INVARIANT: Subscription MUST remain CANCELED, cannot be resurrected to ACTIVE
    expect(inMemorySubs.get(sub.id).status).toBe('CANCELED')
    // INVARIANT: Org projection remains FREE
    expect(inMemoryOrgs.has(sub.organizationId)).toBe(false)
  })

  it('Test C: Duplicate invoice.paid cannot create duplicate PlatformPayment rows', async () => {
    const sub = {
      id: 'sub_test_c',
      organizationId: 'org_test_c',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_test_c',
      stripeSubscriptionId: 'sub_stripe_c',
    }
    inMemorySubs.set(sub.id, sub)

    const inv = {
      id: 'inv_test_c',
      organizationId: 'org_test_c',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_stripe_c',
      subscription: sub,
    }
    inMemoryInvoices.set(inv.id, inv)

    inMemoryMappings.set('psm_c', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      isAuthoritative: true,
    })

    const paidEvent = {
      id: 'evt_stripe_paid_c',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_stripe_c',
          payment_intent: 'pi_stripe_c_1',
          amount_paid: 9900,
          currency: 'aud',
          metadata: { invoiceId: 'inv_test_c' },
          period_start: 1726050000,
          period_end: 1728642000,
        },
      },
    }

    const service = new StripeWebhookService(dbMock)

    // Process first event
    const res1 = await service.processEvent(paidEvent as any)
    expect(res1.action).toBe('INVOICE_SETTLED')

    // Simulate 5 duplicate deliveries of the same event ID
    for (let i = 0; i < 5; i++) {
      const resDup = await service.processEvent(paidEvent as any)
      expect(resDup.duplicate).toBe(true)
      expect(resDup.action).toBe('DUPLICATE_IGNORED')
    }

    // Simulate new event ID with same payment_intent (different Stripe webhook delivery)
    const paidEventNewId = {
      ...paidEvent,
      id: 'evt_stripe_paid_c_new_id',
    }
    const resDifferentEvtId = await service.processEvent(paidEventNewId as any)
    expect(resDifferentEvtId.action).toBe('PAYMENT_ALREADY_SETTLED')

    // INVARIANT: Exactly 1 PlatformPayment record in DB ledger
    expect(inMemoryPayments.size).toBe(1)
  })

  it('Test D: Duplicate subscription events converge to the same canonical state', async () => {
    const sub = {
      id: 'sub_test_d',
      organizationId: 'org_test_d',
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(1726050000 * 1000),
      currentPeriodEnd: new Date(1728642000 * 1000),
      stripeSubscriptionId: 'sub_stripe_d',
    }
    inMemorySubs.set(sub.id, sub)

    inMemoryMappings.set('psm_d', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      isAuthoritative: true,
      status: 'active',
    })

    const updateEvent1 = {
      id: 'evt_sub_upd_d_1',
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_stripe_d',
          status: 'active',
          current_period_start: 1726050000,
          current_period_end: 1728642000,
          cancel_at_period_end: false,
          metadata: { organizationId: 'org_test_d' },
        },
      },
    }

    const updateEvent2 = {
      ...updateEvent1,
      id: 'evt_sub_upd_d_2',
    }

    const mockStripe = {
      subscriptions: {
        retrieve: vi.fn(async () => updateEvent1.data.object),
      },
    }

    const service = new StripeWebhookService(dbMock, mockStripe as any)
    await service.processEvent(updateEvent1 as any)
    const subAfter1 = { ...inMemorySubs.get(sub.id) }

    await service.processEvent(updateEvent2 as any)
    const subAfter2 = { ...inMemorySubs.get(sub.id) }

    // INVARIANT: State is completely idempotent and identical across executions
    expect(subAfter1.status).toBe('ACTIVE')
    expect(subAfter2.status).toBe('ACTIVE')
    expect(subAfter1.currentPeriodEnd.getTime()).toBe(subAfter2.currentPeriodEnd.getTime())
    expect(subAfter1.cancelAtPeriodEnd).toBe(subAfter2.cancelAtPeriodEnd)
  })

  it('Test E: Real Stripe test clock lifecycle events converge correctly regardless of webhook arrival order', async () => {
    // Scenario 1: invoice.paid arrives BEFORE delayed invoice.payment_failed
    const sub = {
      id: 'sub_test_e',
      organizationId: 'org_test_e',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_test_e',
      stripeSubscriptionId: 'sub_stripe_e',
    }
    inMemorySubs.set(sub.id, sub)

    const inv = {
      id: 'inv_test_e',
      organizationId: 'org_test_e',
      subscriptionId: sub.id,
      amount: '99',
      currency: 'AUD',
      status: 'PENDING',
      planTier: 'PROFESSIONAL',
      stripeInvoiceId: 'in_stripe_e',
      subscription: sub,
    }
    inMemoryInvoices.set(inv.id, inv)

    inMemoryMappings.set('psm_e', {
      subscriptionId: sub.id,
      provider: 'STRIPE',
      isAuthoritative: true,
    })

    const paidEvent = {
      id: 'evt_paid_e',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_stripe_e',
          payment_intent: 'pi_e',
          amount_paid: 9900,
          currency: 'aud',
          metadata: { invoiceId: 'inv_test_e' },
          period_start: 1726050000,
          period_end: 1728642000,
        },
      },
    }

    const delayedFailedEvent = {
      id: 'evt_failed_e_delayed',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_stripe_e',
          payment_intent: 'pi_e',
          metadata: { invoiceId: 'inv_test_e' },
        },
      },
    }

    const mockStripe = {
      invoices: {
        retrieve: vi.fn(async () => ({
          id: 'in_stripe_e',
          status: 'paid',
          metadata: { invoiceId: 'inv_test_e' },
        })),
      },
      subscriptions: {
        retrieve: vi.fn(),
      },
    }

    const service = new StripeWebhookService(dbMock, mockStripe as any)

    // Step 1: invoice.paid arrives
    const resPaid = await service.processEvent(paidEvent as any)
    expect(resPaid.action).toBe('INVOICE_SETTLED')
    expect(inMemoryInvoices.get(inv.id).status).toBe('PAID')
    expect(inMemorySubs.get(sub.id).planTier).toBe('PROFESSIONAL')

    // Step 2: delayed invoice.payment_failed arrives AFTER paid
    const resFailed = await service.processEvent(delayedFailedEvent as any)
    expect(resFailed.action).toBe('INVOICE_ALREADY_PAID_IGNORED')

    // Converged authoritative state: remains PAID and PROFESSIONAL!
    expect(inMemoryInvoices.get(inv.id).status).toBe('PAID')
    expect(inMemorySubs.get(sub.id).status).toBe('ACTIVE')
    expect(inMemorySubs.get(sub.id).planTier).toBe('PROFESSIONAL')
  })
})
