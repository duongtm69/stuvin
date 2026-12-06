import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ProviderMappingService } from '../src/provider-mapping.service.ts'

const createMockDb = () => ({
  providerSubscriptionMapping: {
    updateMany: vi.fn(),
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn(),
  },
  platformSubscription: {
    update: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn().mockResolvedValue([{ ready: true }]),
  platformRuntimeConfig: {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn().mockResolvedValue({ id: 'config_default', value: { provider: 'POLAR', scope: 'NEW_SIGNUPS_ONLY' } }),
  },
  adminAuditLog: { create: vi.fn() },
  memberProviderSubscriptionMapping: { findFirst: vi.fn() },
  $transaction: vi.fn(),
})

describe('Provider Mappings & Subscription Authority (R1-7, R1-8, R1-16)', () => {
  let mockDb: ReturnType<typeof createMockDb>
  let service: ProviderMappingService

  beforeEach(() => {
    mockDb = createMockDb()
    mockDb.$transaction.mockImplementation(async (cb: (tx: typeof mockDb) => Promise<unknown>) => cb(mockDb))
    service = new ProviderMappingService(mockDb as unknown as NonNullable<ConstructorParameters<typeof ProviderMappingService>[0]>)
  })

  it('allows Stripe and Polar mappings to coexist historically on a single subscription', async () => {
    const subscriptionId = 'sub_stuvin_1'

    mockDb.providerSubscriptionMapping.findMany.mockResolvedValue([
      {
        id: 'map_polar_1',
        subscriptionId,
        provider: 'POLAR',
        externalSubscriptionId: 'pol_sub_999',
        status: 'ACTIVE',
        isAuthoritative: true,
        createdAt: new Date('2026-09-01'),
      },
      {
        id: 'map_stripe_1',
        subscriptionId,
        provider: 'STRIPE',
        externalSubscriptionId: 'sub_stripe_123',
        status: 'CANCELED',
        isAuthoritative: false,
        createdAt: new Date('2026-01-01'),
      },
    ])

    const history = await service.getSubscriptionProviderHistory(subscriptionId)
    expect(history).toHaveLength(2)
    expect(history[0]!.provider).toBe('POLAR')
    expect(history[1]!.provider).toBe('STRIPE')
  })

  it('INVARIANT: Enforces exactly ONE active authoritative provider per subscription', async () => {
    const subscriptionId = 'sub_stuvin_2'

    mockDb.providerSubscriptionMapping.upsert.mockResolvedValue({
      id: 'map_polar_new',
      subscriptionId,
      provider: 'POLAR',
      externalSubscriptionId: 'pol_sub_888',
      isAuthoritative: true,
    })

    await service.registerSubscriptionMapping({
      subscriptionId,
      provider: 'POLAR',
      externalSubscriptionId: 'pol_sub_888',
      isAuthoritative: true,
    })

    // Verified that prior authoritative mappings for this subscription were demoted
    expect(mockDb.providerSubscriptionMapping.updateMany).toHaveBeenCalledWith({
      where: { subscriptionId, isAuthoritative: true },
      data: { isAuthoritative: false },
    })

    // PlatformSubscription was updated with the authoritative provider
    expect(mockDb.platformSubscription.update).toHaveBeenCalledWith({
      where: { id: subscriptionId },
      data: { preferredProvider: 'POLAR' },
    })
  })

  it('INVARIANT: Changing global default provider does NOT mutate existing subscriptions', async () => {
    const result = await service.updatePlatformDefaultProvider('POLAR', 'NEW_SIGNUPS_ONLY', { actorId: 'unit-platform-admin' })

    expect(result.newDefault).toBe('POLAR')
    expect(result.scope).toBe('NEW_SIGNUPS_ONLY')
    expect(result.mutatedExistingCount).toBe(0)
    // No existing subscription queries were mutated
    expect(mockDb.platformSubscription.update).not.toHaveBeenCalled()
    expect(mockDb.platformRuntimeConfig.upsert).toHaveBeenCalledOnce()
    expect(mockDb.adminAuditLog.create).toHaveBeenCalledOnce()
  })

  it('refuses to acknowledge a default change when the database migration is not ready', async () => {
    mockDb.$queryRaw.mockResolvedValue([{ ready: false }])
    await expect(service.updatePlatformDefaultProvider('POLAR', 'NEW_SIGNUPS_ONLY', { actorId: 'unit-platform-admin' })).rejects.toThrow('PROVIDER_DEFAULT_NOT_READY')
    expect(mockDb.platformRuntimeConfig.upsert).not.toHaveBeenCalled()
    expect(mockDb.adminAuditLog.create).not.toHaveBeenCalled()
  })

  describe('Unified Provider Mapping Lookup (R4A-4)', () => {
    it('resolves Domain B PLATFORM_BILLING subscription by externalSubscriptionId', async () => {
      mockDb.providerSubscriptionMapping.findFirst.mockResolvedValueOnce({
        id: 'map_stripe_plat',
        subscriptionId: 'psub_123',
        isAuthoritative: true,
        status: 'ACTIVE',
      })

      const resolved = await service.resolveSubscriptionByExternalId('STRIPE', 'sub_plat_999')
      expect(resolved).toEqual({
        domain: 'PLATFORM_BILLING',
        subscriptionId: 'psub_123',
        isAuthoritative: true,
        status: 'ACTIVE',
      })
    })

    it('resolves Domain A MEMBER_COMMERCE subscription by externalSubscriptionId', async () => {
      mockDb.providerSubscriptionMapping.findFirst.mockResolvedValueOnce(null)
      mockDb.memberProviderSubscriptionMapping = {
        findFirst: vi.fn().mockResolvedValueOnce({
          id: 'map_member_sub',
          memberSubscriptionId: 'msub_456',
          organizationId: 'org_studio_1',
          isAuthoritative: true,
          status: 'ACTIVE',
        }),
      }

      const resolved = await service.resolveSubscriptionByExternalId('STRIPE', 'sub_member_888')
      expect(resolved).toEqual({
        domain: 'MEMBER_COMMERCE',
        subscriptionId: 'msub_456',
        organizationId: 'org_studio_1',
        isAuthoritative: true,
        status: 'ACTIVE',
      })
    })

    it('throws fatal collision error if externalSubscriptionId exists in both mapping systems', async () => {
      mockDb.providerSubscriptionMapping.findFirst.mockResolvedValueOnce({
        id: 'map_plat_collision',
        subscriptionId: 'psub_collision',
      })
      mockDb.memberProviderSubscriptionMapping = {
        findFirst: vi.fn().mockResolvedValueOnce({
          id: 'map_member_collision',
          memberSubscriptionId: 'msub_collision',
        }),
      }

      await expect(
        service.resolveSubscriptionByExternalId('STRIPE', 'sub_collision_token'),
      ).rejects.toThrow('Fatal Provider Mapping Collision')
    })

    it('returns null if provider subscription ID is unknown to both mapping systems', async () => {
      mockDb.providerSubscriptionMapping.findFirst.mockResolvedValueOnce(null)
      mockDb.memberProviderSubscriptionMapping = {
        findFirst: vi.fn().mockResolvedValueOnce(null),
      }

      const resolved = await service.resolveSubscriptionByExternalId('STRIPE', 'sub_unknown_000')
      expect(resolved).toBeNull()
    })
  })
})
