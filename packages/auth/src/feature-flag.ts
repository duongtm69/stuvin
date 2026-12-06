/**
 * packages/auth/src/feature-flag.ts — Per-tenant Feature Flag
 *
 * Kiểm tra feature flag theo tổ chức.
 * Cache 5 phút, invalidate qua Event Bus khi flag thay đổi.
 */

import { prisma } from '@stuvin/db'
import { eventBus } from '@stuvin/events'

// Cache: "${organizationId}:${flagKey}" → { enabled, cachedAt }
const flagCache = new Map<string, { enabled: boolean; cachedAt: number }>()
const FLAG_CACHE_TTL_MS = 5 * 60 * 1000

function getFlagCacheKey(organizationId: string, flagKey: string): string {
  return `${organizationId}:${flagKey}`
}

/**
 * Kiểm tra feature flag cho một organization.
 * Trả về false nếu flag không tồn tại (default-off).
 */
export async function isFeatureEnabled(
  organizationId: string,
  flagKey: string,
): Promise<boolean> {
  const cacheKey = getFlagCacheKey(organizationId, flagKey)
  const cached = flagCache.get(cacheKey)

  if (cached && Date.now() - cached.cachedAt < FLAG_CACHE_TTL_MS) {
    return cached.enabled
  }

  const flag = await prisma.featureFlag.findUnique({
    where: { organizationId_key: { organizationId, key: flagKey } },
    select: { enabled: true },
  })

  const enabled = flag?.enabled ?? false
  flagCache.set(cacheKey, { enabled, cachedAt: Date.now() })

  return enabled
}

/**
 * Invalidate flag cache — gọi sau khi cập nhật feature flag.
 */
export function invalidateFlagCache(
  organizationId: string,
  flagKey?: string,
): void {
  if (flagKey) {
    flagCache.delete(getFlagCacheKey(organizationId, flagKey))
  } else {
    // Invalidate tất cả flags của org này
    for (const key of flagCache.keys()) {
      if (key.startsWith(`${organizationId}:`)) {
        flagCache.delete(key)
      }
    }
  }
}

// Subscribe Organization events để invalidate cache khi org thay đổi
eventBus.subscribe('organization.updated', (event) => {
  invalidateFlagCache(event.organizationId)
})
