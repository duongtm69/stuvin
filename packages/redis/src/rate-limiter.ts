/**
 * packages/redis/src/rate-limiter.ts
 *
 * Atomic Sliding-Window Rate Limiter using Redis Lua script.
 * Features a bounded in-memory degraded fallback when Redis is unavailable.
 */

import type Redis from 'ioredis'
import { getRedisClient } from './redis-client'

// Bounded local fallback store to prevent memory leaks in degraded mode
interface FallbackRateLimitEntry {
  count: number
  resetAt: number
}

const fallbackStore = new Map<string, FallbackRateLimitEntry>()
const MAX_FALLBACK_ENTRIES = 2_000
let lastDegradedLogTime = 0
const LOG_THROTTLE_MS = 30_000

function pruneFallbackStore(now: number): void {
  if (fallbackStore.size > MAX_FALLBACK_ENTRIES) {
    for (const [k, v] of fallbackStore.entries()) {
      if (v.resetAt < now) {
        fallbackStore.delete(k)
      }
    }
    // If still over capacity after pruning expired items, evict oldest entries
    if (fallbackStore.size > MAX_FALLBACK_ENTRIES) {
      const keysToDelete = Array.from(fallbackStore.keys()).slice(0, 500)
      for (const k of keysToDelete) {
        fallbackStore.delete(k)
      }
    }
  }
}

function checkFallbackRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  pruneFallbackStore(now)

  const entry = fallbackStore.get(key)
  if (!entry || entry.resetAt < now) {
    fallbackStore.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }

  if (entry.count >= limit) {
    return false
  }

  entry.count++
  return true
}

// Atomic Redis Lua script for Fixed/Sliding Window counter
const RATE_LIMIT_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])

local current = redis.call('INCR', key)
if current == 1 then
  redis.call('PEXPIRE', key, windowMs)
end

if current > limit then
  return 0
else
  return 1
end
`

export class RateLimitUnavailableError extends Error {
  readonly code = 'RATE_LIMIT_UNAVAILABLE'
  constructor(cause: unknown) {
    super('Shared rate limiter is unavailable', { cause })
    this.name = 'RateLimitUnavailableError'
  }
}

export interface RateLimitOptions {
  ip: string
  endpoint: string
  limit?: number
  windowMs?: number
  redisClient?: Redis
  /** Reject instead of falling back to a per-process counter when Redis fails. */
  requireRedis?: boolean
}

export async function checkRateLimit(options: RateLimitOptions): Promise<boolean> {
  const {
    ip,
    endpoint,
    limit = 20,
    windowMs = 60_000,
    redisClient,
    requireRedis = false,
  } = options

  // Deterministic normalized key namespace
  const cleanIp = (ip || '127.0.0.1').trim().replace(/[^a-zA-Z0-9.:_-]/g, '')
  const cleanEndpoint = endpoint.trim().replace(/[^a-zA-Z0-9/_-]/g, '')
  const redisKey = `stuvin:rl:${cleanEndpoint}:${cleanIp}`

  try {
    const client = redisClient ?? getRedisClient()

    // Execute atomic Lua evaluation
    const result = await client.eval(
      RATE_LIMIT_LUA,
      1,
      redisKey,
      limit.toString(),
      windowMs.toString(),
    )

    return result === 1
  } catch (error) {
    if (requireRedis) throw new RateLimitUnavailableError(error)
    // Redis unavailable or timed out → Fall back gracefully to bounded in-memory limiter
    const now = Date.now()
    if (now - lastDegradedLogTime > LOG_THROTTLE_MS) {
      lastDegradedLogTime = now
      console.warn(
        '[RateLimiter] ⚠️  Redis rate limiter degraded to process-local fallback. ' +
        'Protection remains active but per-replica.'
      )
    }
    return checkFallbackRateLimit(redisKey, limit, windowMs)
  }
}

export function resetFallbackRateLimitStore(): void {
  fallbackStore.clear()
}
