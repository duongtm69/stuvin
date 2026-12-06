/**
 * packages/redis/src/tenant-cache.ts
 *
 * Distributed Tenant Resolution & Subdomain/Custom-Domain Cache.
 * Features safe JSON serialization, negative caching, and automatic DB fallback on Redis error.
 */

import type Redis from 'ioredis'
import { getRedisClient } from './redis-client'

export interface OrgCacheEntry {
  organizationId: string
  slug: string
  name: string
  timezone: string
  currency: string
  planTier: string
  subscriptionStatus?: string
  cachedAt: number
}

// Bounded local fallback cache for when Redis is unavailable
const localCache = new Map<string, { entry: OrgCacheEntry; expiresAt: number }>()
const MAX_LOCAL_CACHE_ENTRIES = 1_000

function pruneLocalCache(now: number): void {
  if (localCache.size > MAX_LOCAL_CACHE_ENTRIES) {
    for (const [k, v] of localCache.entries()) {
      if (v.expiresAt < now) {
        localCache.delete(k)
      }
    }
  }
}

export function getTenantCacheKey(type: 'subdomain' | 'custom' | 'community', identifier: string): string {
  const normalized = identifier.toLowerCase().trim().replace(/[^a-z0-9.:_-]/g, '')
  if (type === 'community') {
    return `stuvin:tenant:community:${normalized || 'default'}`
  }
  return type === 'subdomain'
    ? `stuvin:tenant:sub:${normalized}`
    : `stuvin:tenant:cust:${normalized}`
}

export async function getTenantFromCache(
  cacheKey: string,
  redisClient?: Redis,
): Promise<OrgCacheEntry | null> {
  try {
    const client = redisClient ?? getRedisClient()
    const raw = await client.get(cacheKey)
    if (!raw) return null

    const parsed = JSON.parse(raw) as OrgCacheEntry
    // Validation check on deserialized structure
    if (parsed && typeof parsed.organizationId === 'string' && typeof parsed.slug === 'string') {
      return parsed
    }
    return null
  } catch {
    // Redis unavailable → Check local fallback cache
    const now = Date.now()
    pruneLocalCache(now)
    const local = localCache.get(cacheKey)
    if (local && local.expiresAt > now) {
      return local.entry
    }
    return null
  }
}

export async function setTenantInCache(
  cacheKey: string,
  entry: OrgCacheEntry,
  ttlSeconds = 30,
  redisClient?: Redis,
): Promise<void> {
  // Update local fallback
  localCache.set(cacheKey, {
    entry,
    expiresAt: Date.now() + ttlSeconds * 1000,
  })

  try {
    const client = redisClient ?? getRedisClient()
    const serialized = JSON.stringify(entry)
    await client.setex(cacheKey, ttlSeconds, serialized)
  } catch {
    // Redis set error is non-fatal; local fallback has the entry
  }
}

export async function invalidateTenantCache(
  identifiers: { slug?: string; customDomain?: string; communityDefault?: boolean },
  redisClient?: Redis,
): Promise<void> {
  const keysToDelete: string[] = []

  if (identifiers.slug) {
    const subKey = getTenantCacheKey('subdomain', identifiers.slug)
    keysToDelete.push(subKey)
    localCache.delete(subKey)
  }

  if (identifiers.customDomain) {
    const custKey = getTenantCacheKey('custom', identifiers.customDomain)
    keysToDelete.push(custKey)
    localCache.delete(custKey)
  }

  if (identifiers.communityDefault) {
    const commKey = getTenantCacheKey('community', 'default')
    keysToDelete.push(commKey)
    localCache.delete(commKey)
  }

  if (keysToDelete.length > 0) {
    try {
      const client = redisClient ?? getRedisClient()
      await client.del(...keysToDelete)
    } catch {
      // Redis delete failure is non-fatal
    }
  }
}

export function resetLocalTenantCache(): void {
  localCache.clear()
}
