import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StudioSubscriptionService } from '../src/studio-subscription.service.ts'

const { inMemoryState, mockPrisma } = vi.hoisted(() => {
  const inMemoryState = {
    orgs: new Map<string, any>(),
    subscriptions: new Map<string, any>(),
    invoices: new Map<string, any>(),
    payments: new Map<string, any>(),
  }

  const activeLocks = new Set<string>()
  const waitQueue: Array<() => void> = []

  const mockPrisma = {
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        const org = inMemoryState.orgs.get(where.id)
        if (!org) return null
        const sub = inMemoryState.subscriptions.get(where.id)
        return {
          ...org,
          platformSubscription: sub || null,
        }
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const org = inMemoryState.orgs.get(where.id) || { id: where.id }
        const updated = { ...org, ...data }
        inMemoryState.orgs.set(where.id, updated)
        return updated
      }),
    },
    platformSubscription: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.organizationId) {
          return inMemoryState.subscriptions.get(where.organizationId) || null
        }
        if (where.id) {
          for (const s of inMemoryState.subscriptions.values()) {
            if (s.id === where.id) return s
          }
        }
        return null
      }),
      create: vi.fn(async ({ data }: any) => {
        const rec = { id: `psub_${Date.now()}_${Math.random()}`, createdAt: new Date(), updatedAt: new Date(), ...data }
        inMemoryState.subscriptions.set(data.organizationId, rec)
        return rec
      }),
      update: vi.fn(async ({ where, data }: any) => {
        let sub: any = null
        if (where.id) {
          for (const s of inMemoryState.subscriptions.values()) {
            if (s.id === where.id) {
              sub = s
              break
            }
          }
        }
        if (!sub) sub = inMemoryState.subscriptions.get(where.organizationId)
        if (!sub) throw new Error('Subscription not found')
        const updated = { ...sub, ...data }
        inMemoryState.subscriptions.set(sub.organizationId, updated)
        return updated
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = inMemoryState.subscriptions.get(where.organizationId)
        if (existing) {
          const updated = { ...existing, ...update }
          inMemoryState.subscriptions.set(where.organizationId, updated)
          return updated
        }
        const created = { id: `psub_${Date.now()}`, ...create }
        inMemoryState.subscriptions.set(where.organizationId, created)
        return created
      }),
    },
    platformInvoice: {
      findUnique: vi.fn(async ({ where, include }: any) => {
        const inv = inMemoryState.invoices.get(where.id)
        if (!inv) return null
        if (include?.subscription) {
          const sub = inMemoryState.subscriptions.get(inv.organizationId)
          return { ...inv, subscription: sub }
        }
        return inv
      }),
      create: vi.fn(async ({ data }: any) => {
        const rec = { id: `pinv_${Date.now()}_${Math.random()}`, createdAt: new Date(), updatedAt: new Date(), ...data }
        inMemoryState.invoices.set(rec.id, rec)
        return rec
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const inv = inMemoryState.invoices.get(where.id)
        const updated = { ...inv, ...data }
        inMemoryState.invoices.set(where.id, updated)
        return updated
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0
        for (const [id, inv] of inMemoryState.invoices.entries()) {
          if (inv.id === where.id && inv.status === where.status) {
            inMemoryState.invoices.set(id, { ...inv, ...data })
            count++
          }
        }
        return { count }
      }),
    },
    platformPayment: {
      create: vi.fn(async ({ data }: any) => {
        const rec = { id: `ppay_${Date.now()}`, ...data }
        inMemoryState.payments.set(rec.id, rec)
        return rec
      }),
    },
    $executeRawUnsafe: vi.fn(async (_sql: string, id: string) => {
      while (activeLocks.has(id)) {
        await new Promise<void>((resolve) => waitQueue.push(resolve))
      }
      activeLocks.add(id)
      return 1
    }),
    $transaction: vi.fn(async (cb: any) => {
      let lockedId: string | null = null
      try {
        return await cb({
          ...mockPrisma,
          $executeRawUnsafe: async (sql: string, id: string) => {
            lockedId = id
            return await mockPrisma.$executeRawUnsafe(sql, id)
          },
        })
      } finally {
        if (lockedId) {
          activeLocks.delete(lockedId)
          const next = waitQueue.shift()
          if (next) next()
        }
      }
    }),
  }

  return { inMemoryState, mockPrisma }
})

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  const { platformSettlementUnitAdapter } = await import('./helpers/platform-settlement-unit-adapter.ts')
  const adapter = platformSettlementUnitAdapter({
    invoice: id => inMemoryState.invoices.get(id),
    subscription: id => [...inMemoryState.subscriptions.values()].find(row => row.id === id),
    payments: () => [...inMemoryState.payments.values()],
    savePayment: payment => { inMemoryState.payments.set(payment.id, payment) },
  }, actual.Prisma.Decimal)
  Object.assign(mockPrisma, {
    $queryRaw: adapter.queryRaw,
    auditLogBusiness: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'unit-stale-plan-audit', ...data })) },
  })
  Object.assign(mockPrisma.platformPayment, {
    findUnique: vi.fn(async ({ where }: { where: { provider_transactionRef: { provider: string; transactionRef: string } } }) => adapter.findPayment(where.provider_transactionRef.provider, where.provider_transactionRef.transactionRef)),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { provider_transactionRef: { provider: string; transactionRef: string } } }) => {
      const row = adapter.findPayment(where.provider_transactionRef.provider, where.provider_transactionRef.transactionRef)
      if (!row) throw new Error('Unit payment not found')
      return row
    }),
  })
  const originalTransaction = mockPrisma.$transaction.getMockImplementation()!
  mockPrisma.$transaction.mockImplementation(cb => adapter.transaction(() => originalTransaction(cb)))
  return { ...actual, prisma: mockPrisma, platformPrisma: mockPrisma }
})

describe('Gate R3: Stale Invoice Guard (R3-8) & One Pending Plan Change Policy (R3-9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VIETQR_BANK_ID', 'MB')
    vi.stubEnv('VIETQR_ACCOUNT_NUMBER', '9988776655')
    vi.stubEnv('VIETQR_ACCOUNT_NAME', 'STUVIN TEST ACCOUNT')
    inMemoryState.orgs.clear()
    inMemoryState.subscriptions.clear()
    inMemoryState.invoices.clear()
    inMemoryState.payments.clear()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('R3-8 Guard: Settled stale Invoice A (PRO) CANNOT activate superseded Invoice B (SCALE)', async () => {
    const orgId = 'org_stale_guard_test'
    inMemoryState.orgs.set(orgId, {
      id: orgId,
      name: 'Stale Test Studio',
      planTier: 'STARTER',
    })

    // 1. Initial State: Current STARTER active
    const subRecord = {
      id: 'sub_initial',
      organizationId: orgId,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    inMemoryState.subscriptions.set(orgId, subRecord)

    // 2. Step 1: User requests upgrade to PRO -> Invoice A created
    const upgA = await StudioSubscriptionService.processTierUpgrade(orgId, {
      planId: 'pro',
      tier: 'PRO',
    })
    const invoiceAId = upgA!.invoice!.id
    expect(invoiceAId).toBeDefined()
    expect(inMemoryState.subscriptions.get(orgId).pendingPlanTier).toBe('PRO')
    expect(inMemoryState.subscriptions.get(orgId).pendingPlanInvoiceId).toBe(invoiceAId)

    // 3. Step 2: User changes mind and requests upgrade to SCALE -> Invoice B created
    const upgB = await StudioSubscriptionService.processTierUpgrade(orgId, {
      planId: 'scale',
      tier: 'SCALE',
    })
    const invoiceBId = upgB!.invoice!.id
    expect(invoiceBId).toBeDefined()
    expect(invoiceBId).not.toBe(invoiceAId)

    // Subscription pending plan is now SCALE (Invoice B)
    const subBeforeSettlement = inMemoryState.subscriptions.get(orgId)
    expect(subBeforeSettlement.pendingPlanTier).toBe('SCALE')
    expect(subBeforeSettlement.pendingPlanInvoiceId).toBe(invoiceBId)
    // Effective tier remains STARTER
    expect(subBeforeSettlement.planTier).toBe('STARTER')

    // 4. Step 3: Late webhook for Invoice A arrives and settles Invoice A
    const settlementA = await StudioSubscriptionService.settlePlatformInvoice({
      invoiceId: invoiceAId,
      paidAmount: 799000,
          currency: 'VND',
      provider: 'SEPAY',
      transactionRef: 'TX_LATE_INVOICE_A',
    })

    // Receipt remains recorded; the cancelled invoice stays VOID for reconciliation.
    expect(settlementA.invoice.status).toBe('VOID')
    expect(settlementA.payment.amount.toString()).toBe('799000')
    expect(settlementA.reconciliationRequired).toBe(true)
    expect(settlementA.alreadySettled).toBe(false)
    expect((settlementA as any).staleSettlement).toBe(true)
    expect((settlementA as any).settlementResult).toBe('STALE_PLAN_INVOICE_SETTLED')

    // CRITICAL R3-8 INVARIANT:
    // 1. Subscription's planTier remains current STARTER (DO NOT activate PRO!)
    // 2. Subscription's pendingPlanTier remains SCALE (DO NOT activate SCALE!)
    // 3. Invoice B remains the active pending plan request
    // 4. Derived projection org.planTier strictly remains STARTER (zero entitlement mutation!)
    const subAfterSettlement = inMemoryState.subscriptions.get(orgId)
    expect(subAfterSettlement.planTier).toBe('STARTER')
    expect(subAfterSettlement.pendingPlanTier).toBe('SCALE')
    expect(subAfterSettlement.pendingPlanInvoiceId).toBe(invoiceBId)

    // Derived projection is STARTER (neither PRO nor SCALE activated)
    expect(inMemoryState.orgs.get(orgId).planTier).toBe('STARTER')
  })

  it('R3-9 Policy: 20 simultaneous upgrade requests produce deterministic single pending plan change without duplicate actionable invoices', async () => {
    const orgId = 'org_concurrent_upgrades'
    inMemoryState.orgs.set(orgId, {
      id: orgId,
      name: 'Concurrent Upgrade Studio',
      planTier: 'STARTER',
    })

    inMemoryState.subscriptions.set(orgId, {
      id: 'sub_concurrent',
      organizationId: orgId,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    })

    // Fire 20 parallel upgrade requests
    const results = await Promise.all(
      Array.from({ length: 20 }).map(() =>
        StudioSubscriptionService.processTierUpgrade(orgId, {
          planId: 'pro',
          tier: 'PRO',
        }),
      ),
    )

    expect(results).toHaveLength(20)

    // Check all invoices in memory for this organization
    const allInvoices = [...inMemoryState.invoices.values()].filter((i) => i.organizationId === orgId)
    const pendingInvoices = allInvoices.filter((i) => i.status === 'PENDING')
    const voidedInvoices = allInvoices.filter((i) => i.status === 'VOID')

    // Exactly ONE actionable PENDING invoice remains
    expect(pendingInvoices).toHaveLength(1)
    // All 19 prior intermediate invoices were safely VOIDed
    expect(voidedInvoices).toHaveLength(19)

    // Subscription pendingPlanInvoiceId points to the single PENDING invoice
    const finalSub = inMemoryState.subscriptions.get(orgId)
    expect(finalSub.pendingPlanInvoiceId).toBe(pendingInvoices[0].id)
    expect(finalSub.pendingPlanTier).toBe('PRO')
    // Effective tier strictly un-elevated
    expect(finalSub.planTier).toBe('STARTER')
  })

  it('Policy A: superseding an existing pending Stripe upgrade invoice calls stripe.invoices.voidInvoice and marks local invoice VOID', async () => {
    const orgId = 'org_policy_a_studio'
    inMemoryState.orgs.set(orgId, {
      id: orgId,
      name: 'Policy A Studio',
      planTier: 'STARTER',
    })

    const priorStripeInvoice = {
      id: 'inv_prior_stripe_upgrade',
      organizationId: orgId,
      subscriptionId: 'sub_policy_a_org',
      planTier: 'PRO',
      status: 'PENDING',
      stripeInvoiceId: 'in_stripe_open_123',
    }
    inMemoryState.invoices.set(priorStripeInvoice.id, priorStripeInvoice)

    inMemoryState.subscriptions.set(orgId, {
      id: 'sub_policy_a_org',
      organizationId: orgId,
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PRO',
      pendingPlanInvoiceId: priorStripeInvoice.id,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    })

    const mockStripeClient = {
      invoices: {
        retrieve: vi.fn(async () => ({ id: 'in_stripe_open_123', status: 'open' })),
        voidInvoice: vi.fn(async () => ({ id: 'in_stripe_open_123', status: 'void' })),
      },
    }

    const upgradeResult = await StudioSubscriptionService.processTierUpgrade(orgId, {
      planId: 'scale',
      tier: 'SCALE',
      stripeClient: mockStripeClient,
    })

    expect(upgradeResult).toBeDefined()
    // Provider-side void was executed
    expect(mockStripeClient.invoices.voidInvoice).toHaveBeenCalledWith('in_stripe_open_123')
    // Local invoice was voided
    expect(inMemoryState.invoices.get('inv_prior_stripe_upgrade').status).toBe('VOID')
    // New pending plan invoice created for SCALE
    expect(inMemoryState.subscriptions.get(orgId).pendingPlanTier).toBe('SCALE')
    expect(inMemoryState.subscriptions.get(orgId).planTier).toBe('STARTER')
  })

  it('Policy A: if previous pending Stripe invoice was already paid in Stripe, rejects with PLAN_CHANGE_ALREADY_PENDING_PAID', async () => {
    const orgId = 'org_policy_a_race_paid'
    inMemoryState.orgs.set(orgId, {
      id: orgId,
      name: 'Race Paid Studio',
      planTier: 'STARTER',
    })

    const priorStripeInvoice = {
      id: 'inv_prior_paid_race',
      organizationId: orgId,
      subscriptionId: 'sub_race_paid',
      planTier: 'PRO',
      status: 'PENDING',
      stripeInvoiceId: 'in_stripe_race_paid_456',
    }
    inMemoryState.invoices.set(priorStripeInvoice.id, priorStripeInvoice)

    inMemoryState.subscriptions.set(orgId, {
      id: 'sub_race_paid',
      organizationId: orgId,
      planTier: 'STARTER',
      status: 'ACTIVE',
      pendingPlanTier: 'PRO',
      pendingPlanInvoiceId: priorStripeInvoice.id,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    })

    const mockStripeClient = {
      invoices: {
        retrieve: vi.fn(async () => ({ id: 'in_stripe_race_paid_456', status: 'paid' })),
        voidInvoice: vi.fn(),
      },
    }

    await expect(
      StudioSubscriptionService.processTierUpgrade(orgId, {
        planId: 'scale',
        tier: 'SCALE',
        stripeClient: mockStripeClient,
      }),
    ).rejects.toThrow('PLAN_CHANGE_ALREADY_PENDING_PAID')

    // Did NOT call voidInvoice
    expect(mockStripeClient.invoices.voidInvoice).not.toHaveBeenCalled()
    // Did NOT void local invoice
    expect(inMemoryState.invoices.get('inv_prior_paid_race').status).toBe('PENDING')
  })
})
