import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockState, mockPrisma } = vi.hoisted(() => {
  const mockState = {
    mockOrg: null as any,
    mockSubscription: null as any,
    mockInvoices: [] as any[],
    mockPayments: [] as any[],
  }

  const mockPrisma = {
    organization: {
      findUnique: vi.fn(async () => mockState.mockOrg),
      update: vi.fn(async ({ data }: any) => {
        mockState.mockOrg = { ...mockState.mockOrg, ...data }
        return mockState.mockOrg
      }),
    },
    platformSubscription: {
      findUnique: vi.fn(async () => mockState.mockSubscription),
      create: vi.fn(async ({ data }: any) => {
        mockState.mockSubscription = { id: 'psub_1', ...data }
        mockState.mockOrg.platformSubscription = mockState.mockSubscription
        return mockState.mockSubscription
      }),
      update: vi.fn(async ({ data }: any) => {
        mockState.mockSubscription = { ...mockState.mockSubscription, ...data }
        mockState.mockOrg.platformSubscription = mockState.mockSubscription
        return mockState.mockSubscription
      }),
      upsert: vi.fn(async ({ create, update }: any) => {
        if (!mockState.mockSubscription) {
          mockState.mockSubscription = { id: 'psub_1', ...create }
        } else {
          mockState.mockSubscription = { ...mockState.mockSubscription, ...update }
        }
        mockState.mockOrg.platformSubscription = mockState.mockSubscription
        return mockState.mockSubscription
      }),
    },
    platformInvoice: {
      findUnique: vi.fn(async ({ where }: any) => {
        const inv = mockState.mockInvoices.find((i) => i.id === where.id)
        if (!inv) return null
        return { ...inv, subscription: mockState.mockSubscription }
      }),
      create: vi.fn(async ({ data }: any) => {
        const inv = { id: `pinv_${Date.now()}_${Math.random()}`, ...data, createdAt: new Date() }
        mockState.mockInvoices.push(inv)
        return inv
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = mockState.mockInvoices.findIndex((i) => i.id === where.id)
        if (idx === -1) throw new Error('Invoice not found')
        mockState.mockInvoices[idx] = { ...mockState.mockInvoices[idx], ...data }
        return mockState.mockInvoices[idx]
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0
        for (let i = 0; i < mockState.mockInvoices.length; i++) {
          if (mockState.mockInvoices[i].id === where.id && (!where.status || mockState.mockInvoices[i].status === where.status)) {
            mockState.mockInvoices[i] = { ...mockState.mockInvoices[i], ...data }
            count++
          }
        }
        return { count }
      }),
    },
    platformPayment: {
      create: vi.fn(async ({ data }: any) => {
        if (mockState.mockPayments.some((p) => p.invoiceId === data.invoiceId)) {
          const p2002Err = new Error('Unique constraint failed on the fields: (`invoiceId`)') as any
          p2002Err.code = 'P2002'
          throw p2002Err
        }
        const payment = { id: `ppay_${Date.now()}_${Math.random()}`, ...data }
        mockState.mockPayments.push(payment)
        return payment
      }),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  }

  return { mockState, mockPrisma }
})

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  const { platformSettlementUnitAdapter } = await import('./helpers/platform-settlement-unit-adapter.ts')
  const adapter = platformSettlementUnitAdapter({
    invoice: id => mockState.mockInvoices.find(row => row.id === id),
    subscription: id => mockState.mockSubscription?.id === id ? mockState.mockSubscription : undefined,
    payments: () => mockState.mockPayments,
    savePayment: payment => { mockState.mockPayments.push(payment) },
  }, actual.Prisma.Decimal)
  Object.assign(mockPrisma, {
    $queryRaw: adapter.queryRaw,
    $executeRawUnsafe: vi.fn(async () => 1),
    auditLogBusiness: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'unit-plan-audit', ...data })) },
  })
  Object.assign(mockPrisma.platformPayment, {
    findUnique: vi.fn(async ({ where }: { where: { provider_transactionRef: { provider: string; transactionRef: string } } }) => adapter.findPayment(where.provider_transactionRef.provider, where.provider_transactionRef.transactionRef)),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { provider_transactionRef: { provider: string; transactionRef: string } } }) => {
      const row = adapter.findPayment(where.provider_transactionRef.provider, where.provider_transactionRef.transactionRef)
      if (!row) throw new Error('Unit payment not found')
      return row
    }),
  })
  mockPrisma.$transaction.mockImplementation(cb => adapter.transaction(() => cb(mockPrisma)))
  return { ...actual, prisma: mockPrisma, platformPrisma: mockPrisma }
})

import { StudioSubscriptionService } from '../src/studio-subscription.service'
import { resolveEffectivePlanTier } from '@stuvin/auth'

describe('Paid Plan Activation Semantics & Invariants (Gate R2 Closing)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VIETQR_BANK_ID', 'MB')
    vi.stubEnv('VIETQR_ACCOUNT_NUMBER', '9988776655')
    vi.stubEnv('VIETQR_ACCOUNT_NAME', 'STUVIN TEST ACCOUNT')
    mockState.mockInvoices = []
    mockState.mockPayments = []
    mockState.mockSubscription = null
    mockState.mockOrg = {
      id: 'org_test_semantics',
      name: 'Test Studio',
      slug: 'test-studio',
      planTier: 'STARTER',
      platformSubscription: null,
    }
  })
  afterEach(() => vi.unstubAllEnvs())

  it('STARTER -> PRO request with invoice PENDING leaves effective tier and projection as STARTER', async () => {
    // Current state: STARTER (ACTIVE)
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    // 1. Studio requests upgrade to PRO
    const upgradeRes = await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })

    expect(upgradeRes).not.toBeNull()
    expect(upgradeRes?.invoice?.status).toBe('PENDING')
    expect(upgradeRes?.pendingPlanTier).toBe('PRO')

    // INVARIANT: Current effective tier returned from resolver MUST REMAIN STARTER!
    const effectiveTier = resolveEffectivePlanTier(mockState.mockOrg)
    expect(effectiveTier).toBe('STARTER')

    // INVARIANT: Derived projection organization.planTier MUST REMAIN STARTER!
    expect(mockState.mockOrg.planTier).toBe('STARTER')

    // INVARIANT: Subscription effective planTier remains STARTER
    expect(mockState.mockSubscription.planTier).toBe('STARTER')
    expect(mockState.mockSubscription.pendingPlanTier).toBe('PRO')
  })

  it('PRO -> SCALE request with invoice PENDING leaves effective tier and projection as PRO', async () => {
    mockState.mockSubscription = {
      id: 'psub_pro',
      organizationId: mockState.mockOrg.id,
      planTier: 'PRO',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'PRO'

    const upgradeRes = await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'scale',
      tier: 'SCALE',
    })

    expect(upgradeRes?.invoice?.status).toBe('PENDING')
    expect(upgradeRes?.pendingPlanTier).toBe('SCALE')

    // INVARIANT: Resolver evaluates to PRO
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('PRO')
    // INVARIANT: Projection remains PRO
    expect(mockState.mockOrg.planTier).toBe('PRO')
  })

  it('exact authoritative settlement transitions invoice to PAID, creates PlatformPayment, and applies requested tier exactly once', async () => {
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    // 1. Request upgrade
    const upgradeRes = await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })
    const invoiceId = upgradeRes!.invoice!.id

    // 2. Authoritative exact settlement
    const settlementRes = await StudioSubscriptionService.settlePlatformInvoice({
      invoiceId,
      paidAmount: 799000,
          currency: 'VND',
      provider: 'SEPAY',
      transactionRef: 'tx_exact_123',
    })

    expect(settlementRes.alreadySettled).toBe(false)
    expect(settlementRes.invoice.status).toBe('PAID')
    expect(settlementRes.effectivePlanTier).toBe('PRO')
    expect(mockState.mockPayments.length).toBe(1)

    // INVARIANT: Now effective tier is PRO
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('PRO')
    // INVARIANT: Projection is synchronized to PRO
    expect(mockState.mockOrg.planTier).toBe('PRO')
    // INVARIANT: Pending fields are cleared
    expect(mockState.mockSubscription.pendingPlanTier).toBeNull()
  })

  it('underpayment keeps invoice PENDING and does NOT activate requested plan tier', async () => {
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })

    // Underpayment scenario: invoice remains PENDING
    expect(mockState.mockInvoices[0].status).toBe('PENDING')
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('STARTER')
    expect(mockState.mockOrg.planTier).toBe('STARTER')
    expect(mockState.mockSubscription.planTier).toBe('STARTER')
  })

  it('overpayment keeps invoice PENDING and does NOT auto-activate requested plan tier', async () => {
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })

    // Overpayment scenario: invoice remains PENDING
    expect(mockState.mockInvoices[0].status).toBe('PENDING')
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('STARTER')
    expect(mockState.mockOrg.planTier).toBe('STARTER')
  })

  it('20 concurrent exact webhooks settle invoice and apply plan change exactly once', async () => {
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    const upgradeRes = await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })
    const invoiceId = upgradeRes!.invoice!.id

    // 20 concurrent replays
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        StudioSubscriptionService.settlePlatformInvoice({
          invoiceId,
          paidAmount: 799000,
          currency: 'VND',
          provider: 'SEPAY',
          transactionRef: 'tx_replay_same_bank_receipt',
        }),
      ),
    )

    // Exactly one call performed full settlement; 19 were marked alreadySettled
    const newlySettled = results.filter((r) => !r.alreadySettled)
    const alreadySettled = results.filter((r) => r.alreadySettled)

    expect(newlySettled.length).toBe(1)
    expect(alreadySettled.length).toBe(19)
    expect(mockState.mockPayments.length).toBe(1)
    expect(mockState.mockOrg.planTier).toBe('PRO')
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('PRO')
  })

  it('canceling pending upgrade voids pending invoice and restores clean state with old plan effective', async () => {
    mockState.mockSubscription = {
      id: 'psub_1',
      organizationId: mockState.mockOrg.id,
      planTier: 'STARTER',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    }
    mockState.mockOrg.platformSubscription = mockState.mockSubscription
    mockState.mockOrg.planTier = 'STARTER'

    await StudioSubscriptionService.processTierUpgrade(mockState.mockOrg.id, {
      planId: 'pro',
      tier: 'PRO',
    })

    expect(mockState.mockSubscription.pendingPlanTier).toBe('PRO')
    expect(mockState.mockInvoices[0].status).toBe('PENDING')

    // Cancel pending upgrade
    const cancelRes = await StudioSubscriptionService.cancelPendingUpgrade(mockState.mockOrg.id)

    expect(cancelRes?.pendingPlanTier).toBeNull()
    expect(cancelRes?.pendingPlanInvoiceId).toBeNull()
    expect(mockState.mockInvoices[0].status).toBe('VOID')
    expect(resolveEffectivePlanTier(mockState.mockOrg)).toBe('STARTER')
    expect(mockState.mockOrg.planTier).toBe('STARTER')
  })
})
