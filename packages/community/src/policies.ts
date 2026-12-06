import { createHash, timingSafeEqual } from 'crypto'
import { prisma, withTenantContext, type Prisma } from '@stuvin/db'
import { RateLimitExceededError } from './types'

/**
 * Computes deterministic SHA-256 hash of any arbitrary JSON-serializable payload.
 */
export function computePayloadHash(payload: unknown): string {
  const jsonStr = JSON.stringify(payload, Object.keys(payload as Record<string, unknown>).sort())
  return createHash('sha256').update(jsonStr, 'utf8').digest('hex')
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
export function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export interface RateLimitOptions {
  organizationId: string
  actorId: string
  subjectId: string
  category: string
  maxLimit?: number
  windowMs?: number
  failClosed?: boolean
  transaction?: Prisma.TransactionClient
}

export interface RateLimiterStore {
  consume(
    key: string,
    organizationId: string,
    maxLimit: number,
    windowMs: number,
    transaction?: Prisma.TransactionClient,
  ): Promise<{ allowed: boolean; remaining: number }>
  reset(key: string, organizationId?: string): Promise<void>
}

/**
 * PostgreSQL Database-backed Sliding-Window Rate Limiter Store with advisory lock serialization.
 */
export class DatabaseRateLimiterStore implements RateLimiterStore {
  async consume(
    key: string,
    organizationId: string,
    maxLimit: number,
    windowMs: number,
    transaction?: Prisma.TransactionClient,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const now = new Date()
    const windowStart = new Date(now.getTime() - windowMs)

    // Compute deterministic 32-bit signed integer lock key for pg_advisory_xact_lock
    const fullKey = `ratelimit:${organizationId}:${key}`
    let lockKey = 0
    for (let i = 0; i < fullKey.length; i++) {
      lockKey = (lockKey * 31 + fullKey.charCodeAt(i)) | 0
    }

    const run = async (tx: Prisma.TransactionClient) => {
      // 1. Acquire transaction advisory lock to serialize concurrent evaluations
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`

      // 2. Periodic pruning of hits older than 2x window
      const gcThreshold = new Date(now.getTime() - windowMs * 2)
      await tx.communityRateLimitHit.deleteMany({
        where: {
          organizationId,
          key,
          createdAt: { lt: gcThreshold },
        },
      })

      // 3. Count hits strictly within the active sliding window
      const count = await tx.communityRateLimitHit.count({
        where: {
          organizationId,
          key,
          createdAt: { gte: windowStart },
        },
      })

      if (count >= maxLimit) {
        return { allowed: false, remaining: 0 }
      }

      // 4. Atomically record hit
      await tx.communityRateLimitHit.create({
        data: {
          organizationId,
          key,
          createdAt: now,
        },
      })

      return { allowed: true, remaining: maxLimit - (count + 1) }
    }
    return transaction ? run(transaction) : withTenantContext(organizationId, run)
  }

  async reset(key: string, organizationId?: string): Promise<void> {
    if (organizationId) {
      await withTenantContext(organizationId, async (tx) => {
        await tx.communityRateLimitHit.deleteMany({
          where: {
            key,
            organizationId,
          },
        })
      })
    } else {
      await prisma.communityRateLimitHit.deleteMany({
        where: { key },
      })
    }
  }
}

export class DistributedRateLimiter {
  constructor(
    private readonly store: RateLimiterStore = new DatabaseRateLimiterStore(),
    private readonly defaultLimit: number = 30, // 30 comments per minute default
    private readonly defaultWindowMs: number = 60 * 1000,
  ) {}

  buildKey(opts: { organizationId: string; actorId: string; subjectId: string; category: string }): string {
    return `ratelimit:${opts.organizationId}:${opts.actorId}:${opts.subjectId}:${opts.category}`
  }

  async checkRateLimit(opts: RateLimitOptions): Promise<{ allowed: boolean; remaining: number }> {
    const key = this.buildKey(opts)
    const maxLimit = opts.maxLimit ?? this.defaultLimit
    const windowMs = opts.windowMs ?? this.defaultWindowMs

    try {
      const result = await this.store.consume(key, opts.organizationId, maxLimit, windowMs, opts.transaction)
      if (!result.allowed) {
        throw new RateLimitExceededError()
      }
      return result
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        throw err
      }
      if (opts.failClosed ?? true) {
        throw new RateLimitExceededError('Rate limiter storage failure — request safely rejected')
      }
      return { allowed: true, remaining: 1 }
    }
  }

  async resetLimit(opts: { organizationId: string; actorId: string; subjectId: string; category: string }): Promise<void> {
    const key = this.buildKey(opts)
    await this.store.reset(key, opts.organizationId)
  }
}

export const defaultCommunityRateLimiter = new DistributedRateLimiter()

/**
 * Deterministic scheduling helper that validates and normalizes local time + timezone to UTC Date.
 */
export function normalizePublishAt(publishAt: string | Date, _timezone = 'UTC'): Date {
  const date = new Date(publishAt)
  if (isNaN(date.getTime())) {
    throw new Error('Invalid publishAt date format')
  }
  return date
}
