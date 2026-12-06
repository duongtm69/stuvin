import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StripeSubscriptionService } from '../src/stripe/stripe-subscription.service.ts'

const mockSubCreate = vi.fn()
const mockSubUpdate = vi.fn()
const mockSubCancel = vi.fn()
const mockPortalCreate = vi.fn()
const mockPmRetrieve = vi.fn()
const mockPmAttach = vi.fn()
const mockCustCreate = vi.fn()
const mockInvoiceRetrieve = vi.fn()
const mockInvoiceVoid = vi.fn()

vi.mock('../src/stripe/stripe-client.ts', () => ({
  getStripeClient: () => ({
    customers: {
      create: mockCustCreate,
      retrieve: vi.fn(),
    },
    invoices: {
      retrieve: mockInvoiceRetrieve,
      voidInvoice: mockInvoiceVoid,
    },
    subscriptions: {
      create: mockSubCreate,
      update: mockSubUpdate,
      cancel: mockSubCancel,
    },
    billingPortal: {
      sessions: {
        create: mockPortalCreate,
      },
    },
    paymentMethods: {
      retrieve: mockPmRetrieve,
      attach: mockPmAttach,
    },
  }),
  validateStripeSecretKey: vi.fn().mockReturnValue({ secretKey: 'sk_test_mock', isLiveMode: false }),
}))

type FixtureData = Record<string, unknown>
type FixtureRow = FixtureData & { id: string }
type FixtureCreate = FixtureData & { id?: string }
type SubscriptionRow = FixtureRow & { organizationId: string }
type SubscriptionCreate = FixtureCreate & { organizationId: string }
type ById = { where: { id: string } }
type ByIdUpdate = ById & { data: FixtureData }
type MappingIdentity = { provider_externalSubscriptionId: { provider: string; externalSubscriptionId: string } }
type InjectedDb = NonNullable<ConstructorParameters<typeof StripeSubscriptionService>[0]>

describe('Stripe subscription adapter unit fixtures and period synchronization', () => {
  let inMemorySubs: Map<string, SubscriptionRow>
  let inMemoryInvoices: Map<string, FixtureRow>
  let inMemoryMappings: Map<string, FixtureRow>
  let inMemoryCustMappings: Map<string, FixtureRow>
  let inMemoryOrgs: Map<string, FixtureRow>
  let dbMock: InjectedDb

  beforeEach(() => {
    vi.clearAllMocks()
    inMemorySubs = new Map()
    inMemoryInvoices = new Map()
    inMemoryMappings = new Map()
    inMemoryCustMappings = new Map()
    inMemoryOrgs = new Map()

    dbMock = {
      platformSubscription: {
        findUnique: vi.fn(async ({ where }: { where: { organizationId?: string; id?: string } }) => {
          if (where.organizationId) {
            for (const sub of inMemorySubs.values()) {
              if (sub.organizationId === where.organizationId) return sub
            }
          }
          if (where.id) return inMemorySubs.get(where.id) || null
          return null
        }),
        upsert: vi.fn(async ({ where, create, update }: { where: { organizationId: string }; create: SubscriptionCreate; update: FixtureData }) => {
          const existing = inMemorySubs.get(where.organizationId)
          if (existing) {
            const updated = { ...existing, ...update }
            inMemorySubs.set(where.organizationId, updated)
            return updated
          }
          const created = { ...create, id: create.id ?? `psub_${Date.now()}` }
          inMemorySubs.set(where.organizationId, created)
          return created
        }),
        update: vi.fn(async ({ where, data }: ByIdUpdate) => {
          const sub = inMemorySubs.get(where.id) || [...inMemorySubs.values()].find((s) => s.id === where.id)
          if (!sub) throw new Error('Not found')
          const updated = { ...sub, ...data }
          inMemorySubs.set(sub.organizationId, updated)
          return updated
        }),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      platformInvoice: {
        findUnique: vi.fn(async ({ where }: ById) => {
          return inMemoryInvoices.get(where.id) || null
        }),
        create: vi.fn(async ({ data }: { data: FixtureCreate }) => {
          const record = { ...data, id: data.id ?? `pinv_${Date.now()}` }
          inMemoryInvoices.set(record.id, record)
          return record
        }),
        update: vi.fn(async ({ where, data }: ByIdUpdate) => {
          const inv = inMemoryInvoices.get(where.id)
          if (!inv) throw new Error('Invoice not found in unit fixture')
          const updated = { ...inv, ...data }
          inMemoryInvoices.set(where.id, updated)
          return updated
        }),
      },
      providerSubscriptionMapping: {
        findUnique: vi.fn(async ({ where }: { where: MappingIdentity }) => {
          const key = `${where.provider_externalSubscriptionId.provider}:${where.provider_externalSubscriptionId.externalSubscriptionId}`
          return inMemoryMappings.get(key) || null
        }),
        findFirst: vi.fn(async ({ where }: { where: { subscriptionId: string; isAuthoritative: boolean } }) => {
          for (const m of inMemoryMappings.values()) {
            if (m.subscriptionId === where.subscriptionId && m.isAuthoritative === where.isAuthoritative) {
              return m
            }
          }
          return null
        }),
        updateMany: vi.fn(async ({ where, data }: { where: { subscriptionId: string }; data: FixtureData }) => {
          let count = 0
          for (const [id, m] of inMemoryMappings.entries()) {
            if (m.subscriptionId === where.subscriptionId) {
              inMemoryMappings.set(id, { ...m, ...data })
              count++
            }
          }
          return { count }
        }),
        upsert: vi.fn(async ({ where, create, update }: { where: MappingIdentity; create: FixtureCreate; update: FixtureData }) => {
          const key = `${where.provider_externalSubscriptionId.provider}:${where.provider_externalSubscriptionId.externalSubscriptionId}`
          if (inMemoryMappings.has(key)) {
            const updated = { ...inMemoryMappings.get(key)!, ...update }
            inMemoryMappings.set(key, updated)
            return updated
          }
          const created = { ...create, id: create.id ?? `psm_${Date.now()}` }
          inMemoryMappings.set(key, created)
          return created
        }),
      },
      providerCustomerMapping: {
        findUnique: vi.fn(async ({ where }: { where: { domain_entityId_provider?: { domain: string; entityId: string; provider: string } } }) => {
          if (where.domain_entityId_provider) {
            const key = `${where.domain_entityId_provider.domain}:${where.domain_entityId_provider.entityId}:${where.domain_entityId_provider.provider}`
            return inMemoryCustMappings.get(key) || null
          }
          return null
        }),
        create: vi.fn(async ({ data }: { data: FixtureCreate & { domain: string; entityId: string; provider: string } }) => {
          const key = `${data.domain}:${data.entityId}:${data.provider}`
          const rec = { ...data, id: data.id ?? `pcm_${Date.now()}` }
          inMemoryCustMappings.set(key, rec)
          return rec
        }),
      },
      providerPriceMapping: {
        findFirst: vi.fn(async () => null),
      },
      organization: {
        update: vi.fn(async ({ where, data }: ByIdUpdate) => {
          const org = inMemoryOrgs.get(where.id) || { id: where.id }
          inMemoryOrgs.set(where.id, { ...org, ...data })
          return inMemoryOrgs.get(where.id)
        }),
      },
      $transaction: vi.fn(async (cb: (tx: InjectedDb) => Promise<unknown>) => cb(dbMock)),
      $executeRawUnsafe: vi.fn(async () => 1),
      $executeRaw: vi.fn(async () => 1),
    } as unknown as InjectedDb
  })

  it('creates native Stripe subscription with incomplete status, pending plan tier, and authoritative mapping', async () => {
    const periodStart = Math.floor(Date.now() / 1000)
    const periodEnd = periodStart + 30 * 86400

    mockCustCreate.mockResolvedValueOnce({
      id: 'cus_stripe_au_1',
      name: 'Sydney Yoga Studio',
    })

    mockSubCreate.mockResolvedValueOnce({
      id: 'sub_stripe_prod_1',
      status: 'incomplete',
      current_period_start: periodStart,
      current_period_end: periodEnd,
      cancel_at_period_end: false,
      latest_invoice: {
        id: 'in_stripe_prod_1',
        hosted_invoice_url: 'https://pay.stripe.com/inv_1',
        payment_intent: {
          id: 'pi_stripe_prod_1',
          client_secret: 'pi_stripe_prod_1_secret_abc',
        },
      },
    })

    const service = new StripeSubscriptionService(dbMock)
    const result = await service.createNativeStripeSubscription({
      organizationId: 'org_studio_au',
      planTier: 'PRO',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      ownerEmail: 'owner@studio.com.au',
      orgName: 'Sydney Yoga Studio',
    })

    expect(result).toBeDefined()
    expect(result.stripeSubscriptionId).toBe('sub_stripe_prod_1')
    expect(result.clientSecret).toBe('pi_stripe_prod_1_secret_abc')

    // INVARIANT CHECK: Paid tier is NOT effective yet (remains FREE)
    expect(result.subscription.planTier).toBe('FREE')
    expect(result.subscription.pendingPlanTier).toBe('PRO')
    expect(result.subscription.status).toBe('PENDING_ACTIVATION')
    expect(result.invoice.status).toBe('PENDING')
    expect(result.invoice.amount.toString()).toBe('69')
    expect(result.invoice.currency).toBe('AUD')

    // Period dates must exactly mirror Stripe timestamps
    expect(result.subscription.currentPeriodStart.getTime()).toBe(periodStart * 1000)
    expect(result.subscription.currentPeriodEnd.getTime()).toBe(periodEnd * 1000)

    // Authoritative mapping registered
    const authMapping = await dbMock.providerSubscriptionMapping.findFirst({
      where: { subscriptionId: result.subscription.id, isAuthoritative: true },
    })
    expect(authMapping).toBeDefined()
    expect(authMapping!.provider).toBe('STRIPE')
    expect(authMapping!.externalSubscriptionId).toBe('sub_stripe_prod_1')
  })

  it('cancellation at period end keeps status ACTIVE and cancelAtPeriodEnd true until period ends', async () => {
    // Seed active subscription
    const subRecord = {
      id: 'psub_existing',
      organizationId: 'org_cancel_test',
      planTier: 'PROFESSIONAL',
      status: 'ACTIVE',
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: 'sub_stripe_cancel_1',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 15 * 86400000),
    }
    inMemorySubs.set('org_cancel_test', subRecord)

    mockSubUpdate.mockResolvedValueOnce({
      id: 'sub_stripe_cancel_1',
      cancel_at_period_end: true,
      current_period_end: Math.floor(Date.now() / 1000) + 15 * 86400,
    })

    const service = new StripeSubscriptionService(dbMock)
    const result = await service.cancelStripeSubscription('org_cancel_test', {
      atPeriodEnd: true,
      reason: 'Studio closing next month',
    })

    expect(result.canceled).toBe(true)
    expect(result.atPeriodEnd).toBe(true)

    // Verify subscription still ACTIVE in DB
    const sub = inMemorySubs.get('org_cancel_test')!
    expect(sub.cancelAtPeriodEnd).toBe(true)
    expect(sub.status).toBe('ACTIVE')
    expect(mockSubUpdate).toHaveBeenCalledWith(
      'sub_stripe_cancel_1',
      { cancel_at_period_end: true },
      { idempotencyKey: expect.stringMatching(/^platform-subscription-cancel:/) },
    )
  })

  it('creates Stripe Customer Portal session validating organization ownership', async () => {
    inMemoryCustMappings.set('PLATFORM:org_portal_test:STRIPE', {
      id: 'pcm_portal',
      domain: 'PLATFORM',
      entityId: 'org_portal_test',
      provider: 'STRIPE',
      externalCustomerId: 'cus_stripe_portal_123',
    })

    mockPortalCreate.mockResolvedValueOnce({
      url: 'https://billing.stripe.com/p/session/portal_session_123',
    })

    const service = new StripeSubscriptionService(dbMock)
    const session = await service.createCustomerPortalSession(
      'org_portal_test',
      'https://studio.stuvin.com/settings/billing',
    )

    expect(session.url).toBe('https://billing.stripe.com/p/session/portal_session_123')
    expect(mockPortalCreate).toHaveBeenCalledWith({
      customer: 'cus_stripe_portal_123',
      return_url: 'https://studio.stuvin.com/settings/billing',
    })
  })

  it('Policy A: superseding an existing pending upgrade invoice voids provider-side Stripe invoice and local STUVIN invoice', async () => {
    // Seed existing subscription with a pending upgrade invoice
    const sub = {
      id: 'sub_policy_a',
      organizationId: 'org_policy_a',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_prior_stripe',
      stripeSubscriptionId: 'sub_stripe_old',
    }
    inMemorySubs.set('org_policy_a', sub)

    const priorInv = {
      id: 'inv_prior_stripe',
      subscriptionId: 'sub_policy_a',
      organizationId: 'org_policy_a',
      status: 'PENDING',
      stripeInvoiceId: 'in_prior_stripe_123',
      amount: '99',
      currency: 'AUD',
    }
    inMemoryInvoices.set('inv_prior_stripe', priorInv)

    inMemoryCustMappings.set('PLATFORM:org_policy_a:STRIPE', {
      id: 'pcm_a',
      domain: 'PLATFORM',
      entityId: 'org_policy_a',
      provider: 'STRIPE',
      externalCustomerId: 'cus_stripe_a',
    })

    // Stripe invoices.retrieve reports invoice is open
    mockInvoiceRetrieve.mockResolvedValueOnce({
      id: 'in_prior_stripe_123',
      status: 'open',
    })
    // Stripe invoices.voidInvoice succeeds
    mockInvoiceVoid.mockResolvedValueOnce({
      id: 'in_prior_stripe_123',
      status: 'void',
    })

    mockSubCreate.mockResolvedValueOnce({
      id: 'sub_stripe_new_a',
      status: 'incomplete',
      current_period_start: 1726050000,
      current_period_end: 1728642000,
      latest_invoice: { id: 'in_new_a' },
    })

    const service = new StripeSubscriptionService(dbMock)
    await service.createNativeStripeSubscription({
      organizationId: 'org_policy_a',
      planTier: 'ENTERPRISE',
      businessOperationId: 'biz_op_upgrade_enterprise_1',
    })

    // INVARIANT 1: stripe.invoices.voidInvoice called with previous stripeInvoiceId
    expect(mockInvoiceVoid).toHaveBeenCalledWith('in_prior_stripe_123')

    // INVARIANT 2: Previous STUVIN invoice marked VOID
    expect(inMemoryInvoices.get('inv_prior_stripe')!.status).toBe('VOID')

    // INVARIANT 3: New Stripe subscription created with durable businessOperationId key
    expect(mockSubCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          businessOperationId: 'biz_op_upgrade_enterprise_1',
        }),
      }),
      { idempotencyKey: 'platform-subscription-create:biz_op_upgrade_enterprise_1' },
    )
  })

  it('Policy A: if previous pending Stripe invoice was already paid in Stripe during race, rejects with PLAN_CHANGE_ALREADY_PENDING_PAID', async () => {
    const sub = {
      id: 'sub_policy_a_paid',
      organizationId: 'org_policy_a_paid',
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PROFESSIONAL',
      pendingPlanInvoiceId: 'inv_prior_paid',
    }
    inMemorySubs.set('org_policy_a_paid', sub)

    const priorInv = {
      id: 'inv_prior_paid',
      subscriptionId: 'sub_policy_a_paid',
      organizationId: 'org_policy_a_paid',
      status: 'PENDING',
      stripeInvoiceId: 'in_race_paid_123',
      amount: '99',
      currency: 'AUD',
    }
    inMemoryInvoices.set('inv_prior_paid', priorInv)

    inMemoryCustMappings.set('PLATFORM:org_policy_a_paid:STRIPE', {
      id: 'pcm_paid',
      domain: 'PLATFORM',
      entityId: 'org_policy_a_paid',
      provider: 'STRIPE',
      externalCustomerId: 'cus_stripe_paid',
    })

    // Stripe invoices.retrieve reveals that the prior invoice has already been paid!
    mockInvoiceRetrieve.mockResolvedValueOnce({
      id: 'in_race_paid_123',
      status: 'paid',
    })

    const service = new StripeSubscriptionService(dbMock)
    await expect(
      service.createNativeStripeSubscription({
        organizationId: 'org_policy_a_paid',
        planTier: 'ENTERPRISE',
      }),
    ).rejects.toThrow('PLAN_CHANGE_ALREADY_PENDING_PAID')

    // Does NOT void the paid invoice in Stripe or STUVIN
    expect(mockInvoiceVoid).not.toHaveBeenCalled()
    // Does NOT create new subscription in Stripe
    expect(mockSubCreate).not.toHaveBeenCalled()
  })
})
