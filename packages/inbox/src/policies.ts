import { createHash, timingSafeEqual } from 'crypto'
import { prisma, withTenantContext } from '@stuvin/db'
import {
  InvalidCommunicationPurposeError,
  RateLimitExceededError,
  WebhookTimestampExpiredError,
  WebhookTimestampFutureError,
} from './types'

export const MAX_MESSAGE_BODY_LENGTH = 20000
export const MAX_BODY_PREVIEW_LENGTH = 500
export const RATE_LIMIT_MAX_MESSAGES_PER_WINDOW = 50
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000 // 10 minutes
export const MAX_WEBHOOK_REPLAY_WINDOW_MS = 5 * 60 * 1000 // 5 minutes

export function validateCommunicationPurpose(purpose: string): void {
  if (purpose === 'MARKETING' || (purpose as unknown) === 'PROMOTIONAL') {
    throw new InvalidCommunicationPurposeError(
      'Marketing purpose is not allowed in Unified Inbox. Direct marketing must use Marketing Campaigns or Journeys.',
    )
  }
  if (!['SUPPORT', 'TRANSACTIONAL', 'INTERNAL'].includes(purpose)) {
    throw new InvalidCommunicationPurposeError(`Unknown communication purpose: ${purpose}`)
  }
}

export function computePayloadHash(payload: unknown): string {
  const serialized = JSON.stringify(payload, Object.keys(payload as Record<string, unknown>).sort())
  return createHash('sha256').update(serialized).digest('hex')
}

export function generateBodyPreview(body: string): string {
  const sanitized = body.replace(/<[^>]*>?/gm, '').replace(/\s+/g, ' ').trim()
  if (sanitized.length <= MAX_BODY_PREVIEW_LENGTH) {
    return sanitized
  }
  return sanitized.slice(0, MAX_BODY_PREVIEW_LENGTH - 3) + '...'
}

export function timingSafeCompare(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export function validateWebhookTimestamp(
  timestampStr: string,
  maxWindowMs = MAX_WEBHOOK_REPLAY_WINDOW_MS,
): number {
  const timestampMs = new Date(timestampStr).getTime()
  if (isNaN(timestampMs)) {
    throw new WebhookTimestampExpiredError('Invalid webhook timestamp format')
  }

  const now = Date.now()
  const diff = now - timestampMs

  if (diff > maxWindowMs) {
    throw new WebhookTimestampExpiredError(
      `Webhook timestamp expired: ${diff}ms older than allowed replay window of ${maxWindowMs}ms`,
    )
  }

  if (timestampMs - now > maxWindowMs) {
    throw new WebhookTimestampFutureError(
      `Webhook timestamp excessively in the future: ${timestampMs - now}ms ahead of server clock`,
    )
  }

  return timestampMs
}

// -------------------------------------------------------------
// Distributed Rate Limiting Architecture
// -------------------------------------------------------------
export interface RateLimitCheckOptions {
  organizationId: string
  actorId: string
  subjectId: string
  category: string
  maxLimit?: number
  windowMs?: number
  failClosed?: boolean
}

export interface RateLimiterStore {
  consume(
    key: string,
    organizationId: string,
    maxLimit: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; remaining: number }>
  reset(key: string, organizationId?: string): Promise<void>
}

export class DatabaseRateLimiterStore implements RateLimiterStore {
  async consume(
    key: string,
    organizationId: string,
    maxLimit: number,
    windowMs: number,
  ): Promise<{ allowed: boolean; remaining: number }> {
    const now = new Date()
    const windowStart = new Date(now.getTime() - windowMs)

    // Compute deterministic 32-bit signed integer lock key for pg_advisory_xact_lock
    const fullKey = `ratelimit:${organizationId}:${key}`
    let lockKey = 0
    for (let i = 0; i < fullKey.length; i++) {
      lockKey = (lockKey * 31 + fullKey.charCodeAt(i)) | 0
    }

    return withTenantContext(organizationId, async (tx) => {
      // 1. Acquire transaction advisory lock to serialize concurrent evaluations
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`

      // 2. Periodic pruning of hits older than 2x window
      const gcThreshold = new Date(now.getTime() - windowMs * 2)
      await tx.inboxRateLimitHit.deleteMany({
        where: {
          organizationId,
          key,
          createdAt: { lt: gcThreshold },
        },
      })

      // 3. Count hits strictly within the active sliding window
      const count = await tx.inboxRateLimitHit.count({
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
      await tx.inboxRateLimitHit.create({
        data: {
          organizationId,
          key,
          createdAt: now,
        },
      })

      return { allowed: true, remaining: maxLimit - (count + 1) }
    })
  }

  async reset(key: string, organizationId?: string): Promise<void> {
    await prisma.inboxRateLimitHit.deleteMany({
      where: {
        key,
        ...(organizationId ? { organizationId } : {}),
      },
    })
  }
}

export class DistributedRateLimiter {
  constructor(
    private readonly store: RateLimiterStore = new DatabaseRateLimiterStore(),
  ) {}

  buildKey(options: {
    organizationId: string
    actorId: string
    subjectId: string
    category: string
  }): string {
    return `ratelimit:${options.organizationId}:${options.actorId}:${options.subjectId}:${options.category}`
  }

  async checkRateLimit(options: RateLimitCheckOptions): Promise<void> {
    const {
      organizationId,
      actorId,
      subjectId,
      category,
      maxLimit = RATE_LIMIT_MAX_MESSAGES_PER_WINDOW,
      windowMs = RATE_LIMIT_WINDOW_MS,
      failClosed = true,
    } = options

    const key = this.buildKey({ organizationId, actorId, subjectId, category })

    try {
      const result = await this.store.consume(key, organizationId, maxLimit, windowMs)
      if (!result.allowed) {
        throw new RateLimitExceededError(
          `Rate limit of ${maxLimit} operations per ${windowMs / 1000}s exceeded for ${category}`,
        )
      }
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        throw err
      }

      // Storage Failure Policy
      if (failClosed) {
        throw new RateLimitExceededError(
          `Rate limiting store unavailable for critical operation ${category} (fail-closed policy enforced)`,
        )
      } else {
        console.warn(`[DistributedRateLimiter] Store unavailable for non-critical operation ${category}, allowing request (fail-open)`)
      }
    }
  }

  async resetLimit(options: {
    organizationId: string
    actorId: string
    subjectId: string
    category: string
  }): Promise<void> {
    const key = this.buildKey(options)
    await this.store.reset(key, options.organizationId)
  }
}

export const defaultDistributedRateLimiter = new DistributedRateLimiter()

// In-memory sliding rate limiter for local tests / single-node operations
const rateLimitMap = new Map<string, number[]>()

export function checkRateLimit(key: string, maxLimit = RATE_LIMIT_MAX_MESSAGES_PER_WINDOW): void {
  const now = Date.now()
  const timestamps = rateLimitMap.get(key) ?? []
  const validTimestamps = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS)

  if (validTimestamps.length >= maxLimit) {
    throw new RateLimitExceededError(
      `Rate limit of ${maxLimit} messages per 10 minutes exceeded for ${key}`,
    )
  }

  validTimestamps.push(now)
  rateLimitMap.set(key, validTimestamps)
}

export function clearRateLimits(): void {
  rateLimitMap.clear()
}

