import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  StripeCustomerService,
  CrossTenantStripeResourceError,
} from '../src/stripe/stripe-customer.service.ts'

const mockCustomersCreate = vi.fn()
const mockCustomersRetrieve = vi.fn()

vi.mock('../src/stripe/stripe-client.ts', () => ({
  getStripeClient: () => ({
    customers: {
      create: mockCustomersCreate,
      retrieve: mockCustomersRetrieve,
    },
  }),
  validateStripeSecretKey: vi.fn().mockReturnValue({ secretKey: 'sk_test_mock', isLiveMode: false }),
}))

describe('Gate R3: Canonical Stripe Customer Mapping & Concurrency Safety', () => {
  let inMemoryMappings: Map<string, any>
  let inMemorySubs: Map<string, any>
  let dbMock: any

  beforeEach(() => {
    vi.clearAllMocks()
    inMemoryMappings = new Map()
    inMemorySubs = new Map()

    const activeLocks = new Set<string>()
    const waitQueue: Array<() => void> = []

    dbMock = {
      providerCustomerMapping: {
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.domain_entityId_provider) {
            const key = `${where.domain_entityId_provider.domain}:${where.domain_entityId_provider.entityId}:${where.domain_entityId_provider.provider}`
            return inMemoryMappings.get(key) || null
          }
          if (where.provider_externalCustomerId) {
            for (const m of inMemoryMappings.values()) {
              if (m.provider === where.provider_externalCustomerId.provider && m.externalCustomerId === where.provider_externalCustomerId.externalCustomerId) {
                return m
              }
            }
          }
          return null
        }),
        create: vi.fn(async ({ data }: any) => {
          const key = `${data.domain}:${data.entityId}:${data.provider}`
          if (inMemoryMappings.has(key)) {
            const err = new Error('Unique constraint failed')
            ;(err as any).code = 'P2002'
            throw err
          }
          const record = { id: `pcm_${Date.now()}_${Math.random()}`, ...data }
          inMemoryMappings.set(key, record)
          return record
        }),
      },
      platformSubscription: {
        updateMany: vi.fn(async ({ where, data }: any) => {
          const existing = inMemorySubs.get(where.organizationId)
          if (existing) {
            inMemorySubs.set(where.organizationId, { ...existing, ...data })
          }
          return { count: 1 }
        }),
      },
      $executeRawUnsafe: vi.fn(async (_sql: string, id: string) => {
        while (activeLocks.has(id)) {
          await new Promise<void>((resolve) => waitQueue.push(resolve))
        }
        activeLocks.add(id)
        return 1
      }),
      $transaction: vi.fn(async (callback: any) => {
        let lockedOrg: string | null = null
        try {
          return await callback({
            ...dbMock,
            $executeRawUnsafe: async (sql: string, id: string) => {
              lockedOrg = id
              return await dbMock.$executeRawUnsafe(sql, id)
            },
          })
        } finally {
          if (lockedOrg) {
            activeLocks.delete(lockedOrg)
            const next = waitQueue.shift()
            if (next) next()
          }
        }
      }),
    }
  })

  it('creates canonical Stripe Customer and ProviderCustomerMapping on first call', async () => {
    mockCustomersCreate.mockResolvedValueOnce({
      id: 'cus_stripe_abc123',
      name: 'Studio Alpha',
      email: 'owner@alpha.com',
      metadata: { organizationId: 'org_alpha', domain: 'PLATFORM' },
    })

    const service = new StripeCustomerService(dbMock)
    const mapping = await service.getOrCreatePlatformCustomer({
      organizationId: 'org_alpha',
      orgName: 'Studio Alpha',
      ownerEmail: 'owner@alpha.com',
    })

    expect(mapping).toBeDefined()
    expect(mapping.externalCustomerId).toBe('cus_stripe_abc123')
    expect(mapping.domain).toBe('PLATFORM')
    expect(mapping.entityId).toBe('org_alpha')
    expect(mapping.provider).toBe('STRIPE')
    expect(mockCustomersCreate).toHaveBeenCalledTimes(1)
  })

  it('20 concurrent customer creation attempts create exactly ONE Stripe customer and ONE mapping', async () => {
    let createdCount = 0
    mockCustomersCreate.mockImplementation(async () => {
      createdCount++
      // Simulate Stripe latency
      await new Promise((resolve) => setTimeout(resolve, 10))
      return {
        id: 'cus_concurrent_999',
        name: 'Concurrent Studio',
        email: 'concurrent@studio.com',
      }
    })

    const service = new StripeCustomerService(dbMock)

    // Fire 20 parallel requests for the same organization
    const results = await Promise.all(
      Array.from({ length: 20 }).map(() =>
        service.getOrCreatePlatformCustomer({
          organizationId: 'org_concurrent_1',
          orgName: 'Concurrent Studio',
          ownerEmail: 'concurrent@studio.com',
        }),
      ),
    )

    // All 20 must receive the exact same externalCustomerId
    expect(results).toHaveLength(20)
    for (const res of results) {
      expect(res.externalCustomerId).toBe('cus_concurrent_999')
      expect(res.entityId).toBe('org_concurrent_1')
    }

    // Underlying mapping created exactly once
    expect(inMemoryMappings.size).toBe(1)
    expect(createdCount).toBe(1)
  })

  it('cross-tenant customer verification rejects unauthorized access fail-closed', async () => {
    // Seed Studio A mapping
    inMemoryMappings.set('PLATFORM:org_studio_A:STRIPE', {
      id: 'pcm_A',
      domain: 'PLATFORM',
      entityId: 'org_studio_A',
      provider: 'STRIPE',
      externalCustomerId: 'cus_studio_A',
    })

    const service = new StripeCustomerService(dbMock)

    // Studio A verifying its own customer succeeds
    await expect(service.verifyCustomerOwnership('org_studio_A', 'cus_studio_A')).resolves.toBeUndefined()

    // Studio B attempting to verify or use Studio A customer throws CrossTenantStripeResourceError
    await expect(service.verifyCustomerOwnership('org_studio_B', 'cus_studio_A')).rejects.toThrow(
      CrossTenantStripeResourceError,
    )
  })
})
