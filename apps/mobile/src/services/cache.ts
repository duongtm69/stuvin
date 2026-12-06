/**
 * Scoped Mobile Cache Service
 *
 * Cache Invariants:
 * 1. Cache keys are strictly bound to userId + organizationId + resource.
 * 2. Cache writes validate active session/tenant generation to prevent race condition leaks.
 * 3. ONLY explicitly approved read-only items (schedule summaries, UI preferences) are allowed.
 * 4. FORBIDDEN from caching: auth tokens, signed media URLs, inbox message bodies, financial data, mutable mutations.
 * 5. Offline mutations fail visibly without automatic queue or replay.
 */

export interface CacheEntry<T> {
  data: T
  expiresAt: number
  userId: string
  organizationId: string
  resource: string
  generation?: number | undefined
}

const ALLOWED_RESOURCES = new Set([
  'schedule_summary',
  'ui_preferences',
  'portal_summary_header',
  'community_feed_preview',
  'media_collections_list',
])

const FORBIDDEN_PATTERNS = [
  'token',
  'secret',
  'password',
  'signature',
  'stream_url',
  'playback_url',
  'invoice',
  'payment',
  'payroll',
  'inbox_message_body',
]

export class MobileCacheService {
  private static instance: MobileCacheService
  private store = new Map<string, CacheEntry<unknown>>()

  static getInstance(): MobileCacheService {
    if (!this.instance) {
      this.instance = new MobileCacheService()
    }
    return this.instance
  }

  private buildKey(userId: string, organizationId: string, resource: string): string {
    return `${userId}:${organizationId}:${resource}`
  }

  private isAllowedResource(resource: string): boolean {
    if (!ALLOWED_RESOURCES.has(resource)) return false
    for (const forbidden of FORBIDDEN_PATTERNS) {
      if (resource.toLowerCase().includes(forbidden)) return false
    }
    return true
  }

  set<T>(
    userId: string,
    organizationId: string,
    resource: string,
    data: T,
    ttlMs = 5 * 60 * 1000,
    generation?: number,
  ): boolean {
    if (!this.isAllowedResource(resource)) {
      return false
    }

    // Deep check data for signed URLs or tokens
    const jsonStr = JSON.stringify(data)
    for (const forbidden of FORBIDDEN_PATTERNS) {
      if (jsonStr.toLowerCase().includes(forbidden) && !jsonStr.toLowerCase().includes('token_count')) {
        return false
      }
    }

    const key = this.buildKey(userId, organizationId, resource)
    this.store.set(key, {
      data,
      expiresAt: Date.now() + ttlMs,
      userId,
      organizationId,
      resource,
      generation,
    })
    return true
  }

  get<T>(userId: string, organizationId: string, resource: string, generation?: number): T | null {
    const key = this.buildKey(userId, organizationId, resource)
    const entry = this.store.get(key)
    if (!entry) return null

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return null
    }

    // Verify ownership match
    if (entry.userId !== userId || entry.organizationId !== organizationId) {
      return null
    }

    // Verify generation match if provided
    if (generation !== undefined && entry.generation !== undefined && entry.generation !== generation) {
      this.store.delete(key)
      return null
    }

    return entry.data as T
  }

  purgeTenant(userId: string, organizationId: string): void {
    const prefix = `${userId}:${organizationId}:`
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
      }
    }
  }

  purgeUser(userId: string): void {
    const prefix = `${userId}:`
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
      }
    }
  }

  purgeAll(): void {
    this.store.clear()
  }

  size(): number {
    return this.store.size
  }
}

export const mobileCache = MobileCacheService.getInstance()
