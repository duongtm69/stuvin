import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getTenantCacheKey,
  getTenantFromCache,
  setTenantInCache,
  invalidateTenantCache,
  resetLocalTenantCache,
  type OrgCacheEntry,
} from '../src/tenant-cache'

describe('@stuvin/redis: Tenant & Slug Cache', () => {
  beforeEach(() => {
    resetLocalTenantCache()
  })

  const sampleEntry: OrgCacheEntry = {
    organizationId: 'org_pilot_123',
    slug: 'pilot-studio',
    name: 'Pilot Studio Vietnam',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
    cachedAt: Date.now(),
  }

  it('CACHE-01: Normalizes subdomain and custom domain cache keys', () => {
    expect(getTenantCacheKey('subdomain', 'Pilot-Studio')).toBe('stuvin:tenant:sub:pilot-studio')
    expect(getTenantCacheKey('custom', 'Portal.YogaLife.VN:443')).toBe('stuvin:tenant:cust:portal.yogalife.vn:443')
  })

  it('CACHE-02: Serializes and deserializes OrgCacheEntry via Redis', async () => {
    const store = new Map<string, string>()
    const mockRedis = {
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      setex: vi.fn(async (k: string, _ttl: number, val: string) => {
        store.set(k, val)
        return 'OK'
      }),
    } as any

    const key = getTenantCacheKey('subdomain', 'pilot-studio')
    await setTenantInCache(key, sampleEntry, 30, mockRedis)

    const fetched = await getTenantFromCache(key, mockRedis)
    expect(fetched).toEqual(sampleEntry)
    expect(mockRedis.setex).toHaveBeenCalledWith(key, 30, JSON.stringify(sampleEntry))
  })

  it('CACHE-03: Safely handles malformed/corrupt JSON by returning null', async () => {
    const mockRedis = {
      get: vi.fn(async () => '{ invalid-json-corrupt-payload }'),
    } as any

    const key = getTenantCacheKey('subdomain', 'corrupt-entry')
    const result = await getTenantFromCache(key, mockRedis)
    expect(result).toBeNull()
  })

  it('CACHE-04: Falls back to local in-memory cache when Redis is down', async () => {
    const failingRedis = {
      get: vi.fn().mockRejectedValue(new Error('Redis connection refused')),
      setex: vi.fn().mockRejectedValue(new Error('Redis connection refused')),
    } as any

    const key = getTenantCacheKey('subdomain', 'fallback-studio')
    await setTenantInCache(key, sampleEntry, 30, failingRedis)

    const fetched = await getTenantFromCache(key, failingRedis)
    expect(fetched).toEqual(sampleEntry)
  })

  it('CACHE-05: Invalidates both subdomain and custom domain keys', async () => {
    const delSpy = vi.fn().mockResolvedValue(2)
    const mockRedis = { del: delSpy } as any

    await invalidateTenantCache(
      { slug: 'pilot-studio', customDomain: 'portal.yogalife.vn' },
      mockRedis,
    )

    expect(delSpy).toHaveBeenCalledWith(
      'stuvin:tenant:sub:pilot-studio',
      'stuvin:tenant:cust:portal.yogalife.vn',
    )
  })
})
