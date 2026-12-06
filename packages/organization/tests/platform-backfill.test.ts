import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  PlatformBackfillService,
  normalizeLegacyPlanId,
  normalizeLegacySubscriptionStatus,
} from '../src/platform-backfill.service'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    organization: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    platformSubscription: {
      create: vi.fn(),
    },
    platformPayment: {
      create: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  withTenantContext: vi.fn(async (_orgId: string, cb: any) => cb(mockPrisma)),
}))

describe('PlatformBackfillService Unit & Invariant Tests (Gate R2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Legacy Mapping Utilities', () => {
    it('normalizes legacy plan IDs deterministically', () => {
      expect(normalizeLegacyPlanId('business')).toBe('PRO')
      expect(normalizeLegacyPlanId('pro')).toBe('PRO')
      expect(normalizeLegacyPlanId('enterprise')).toBe('SCALE')
      expect(normalizeLegacyPlanId('scale')).toBe('SCALE')
      expect(normalizeLegacyPlanId('individual')).toBe('STARTER')
      expect(normalizeLegacyPlanId('starter')).toBe('STARTER')
      expect(normalizeLegacyPlanId('basic')).toBe('STARTER')
      expect(normalizeLegacyPlanId('free')).toBe('FREE')
      expect(normalizeLegacyPlanId(null)).toBe('FREE')
      expect(normalizeLegacyPlanId('unknown_custom')).toBe('FREE')
    })

    it('normalizes legacy subscription statuses deterministically', () => {
      expect(normalizeLegacySubscriptionStatus('ACTIVE')).toBe('ACTIVE')
      expect(normalizeLegacySubscriptionStatus('TRIALING')).toBe('TRIALING')
      expect(normalizeLegacySubscriptionStatus('PAST_DUE')).toBe('PAST_DUE')
      expect(normalizeLegacySubscriptionStatus('CANCELED')).toBe('CANCELLED')
      expect(normalizeLegacySubscriptionStatus('CANCELLED')).toBe('CANCELLED')
      expect(normalizeLegacySubscriptionStatus(null)).toBe('ACTIVE')
    })
  })

  describe('Backfill Logic & Financial Invariants', () => {
    it('backfills missing PlatformSubscription from legacy Subscription', async () => {
      const now = new Date()
      mockPrisma.organization.findMany.mockResolvedValue([
        {
          id: 'org_legacy_sub',
          name: 'Legacy Studio',
          planTier: 'STARTER',
          createdAt: now,
          platformSubscription: null,
        },
      ])

      mockPrisma.subscription.findUnique.mockResolvedValue({
        id: 'sub_old',
        organizationId: 'org_legacy_sub',
        planId: 'business',
        status: 'ACTIVE',
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * 86400000),
      })

      const res = await PlatformBackfillService.backfillAll({ dryRun: false })

      expect(res.totalScanned).toBe(1)
      expect(res.backfilled).toBe(1)
      expect(res.repaired).toBe(0)
      expect(res.alreadyAuthoritative).toBe(0)

      expect(mockPrisma.platformSubscription.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: 'org_legacy_sub',
          planTier: 'PRO', // Mapped from 'business'
          status: 'ACTIVE',
        }),
      })

      // Derived projection updated to match canonical tier
      expect(mockPrisma.organization.update).toHaveBeenCalledWith({
        where: { id: 'org_legacy_sub' },
        data: { planTier: 'PRO' },
      })

      // STRICT FINANCIAL INVARIANT: Zero fake PlatformPayment created
      expect(mockPrisma.platformPayment.create).not.toHaveBeenCalled()
    })

    it('backfills missing PlatformSubscription from organization.planTier when no legacy subscription exists', async () => {
      const now = new Date()
      mockPrisma.organization.findMany.mockResolvedValue([
        {
          id: 'org_no_sub',
          name: 'Fresh Studio',
          planTier: 'STARTER',
          createdAt: now,
          platformSubscription: null,
        },
      ])

      mockPrisma.subscription.findUnique.mockResolvedValue(null)

      const res = await PlatformBackfillService.backfillAll({ dryRun: false })

      expect(res.backfilled).toBe(1)
      expect(mockPrisma.platformSubscription.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: 'org_no_sub',
          planTier: 'STARTER',
          status: 'ACTIVE',
        }),
      })

      // STRICT FINANCIAL INVARIANT: Zero fake PlatformPayment created
      expect(mockPrisma.platformPayment.create).not.toHaveBeenCalled()
    })

    it('repairs drifted organization.planTier when PlatformSubscription is canonical source of truth', async () => {
      const now = new Date()
      mockPrisma.organization.findMany.mockResolvedValue([
        {
          id: 'org_drifted',
          name: 'Drifted Studio',
          planTier: 'FREE', // Org says FREE
          createdAt: now,
          platformSubscription: {
            id: 'psub_1',
            planTier: 'ENTERPRISE', // Canonical says ENTERPRISE
            status: 'ACTIVE',
            currentPeriodStart: now,
            currentPeriodEnd: new Date(now.getTime() + 30 * 86400000),
          },
        },
      ])

      const res = await PlatformBackfillService.backfillAll({ dryRun: false })

      expect(res.repaired).toBe(1)
      expect(res.backfilled).toBe(0)
      expect(mockPrisma.organization.update).toHaveBeenCalledWith({
        where: { id: 'org_drifted' },
        data: { planTier: 'ENTERPRISE' },
      })
    })

    it('is completely idempotent when all records are already canonical and clean', async () => {
      const now = new Date()
      mockPrisma.organization.findMany.mockResolvedValue([
        {
          id: 'org_clean_1',
          name: 'Clean Studio 1',
          planTier: 'FREE',
          createdAt: now,
          platformSubscription: {
            id: 'psub_1',
            planTier: 'FREE',
            status: 'ACTIVE',
          },
        },
        {
          id: 'org_clean_2',
          name: 'Clean Studio 2',
          planTier: 'PROFESSIONAL',
          createdAt: now,
          platformSubscription: {
            id: 'psub_2',
            planTier: 'PROFESSIONAL',
            status: 'ACTIVE',
          },
        },
      ])

      const res = await PlatformBackfillService.backfillAll({ dryRun: false })

      expect(res.totalScanned).toBe(2)
      expect(res.backfilled).toBe(0)
      expect(res.repaired).toBe(0)
      expect(res.alreadyAuthoritative).toBe(2)
      expect(mockPrisma.platformSubscription.create).not.toHaveBeenCalled()
      expect(mockPrisma.organization.update).not.toHaveBeenCalled()
    })

    it('does NOT write to database in dryRun mode', async () => {
      const now = new Date()
      mockPrisma.organization.findMany.mockResolvedValue([
        {
          id: 'org_dry',
          name: 'Dry Studio',
          planTier: 'FREE',
          createdAt: now,
          platformSubscription: null,
        },
      ])
      mockPrisma.subscription.findUnique.mockResolvedValue(null)

      const res = await PlatformBackfillService.backfillAll({ dryRun: true })

      expect(res.backfilled).toBe(1)
      expect(res.dryRun).toBe(true)
      expect(mockPrisma.platformSubscription.create).not.toHaveBeenCalled()
      expect(mockPrisma.organization.update).not.toHaveBeenCalled()
    })
  })
})
