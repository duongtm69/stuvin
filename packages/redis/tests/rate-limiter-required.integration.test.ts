import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import Redis from 'ioredis'
import { checkRateLimit, RateLimitUnavailableError } from '../src/rate-limiter'

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379'
const isolated = process.env.STUVIN_REDIS_INTEGRATION === 'true' && (() => {
  try { return ['localhost', '127.0.0.1'].includes(new URL(redisUrl).hostname) } catch { return false }
})()

describe.skipIf(!isolated)('Required shared rate limiting with real local Redis/TCP', () => {
  it('shares an atomic limit across two separate clients', async () => {
    const clients = [new Redis(redisUrl, { lazyConnect: true, commandTimeout: 2000, maxRetriesPerRequest: 0 }), new Redis(redisUrl, { lazyConnect: true, commandTimeout: 2000, maxRetriesPerRequest: 0 })]
    const ip = `verify-${randomUUID()}`, endpoint = 'customer-plan-change-required-test'
    const key = `stuvin:rl:${endpoint}:${ip}`
    try {
      await Promise.all(clients.map(client => client.connect()))
      const responses = await Promise.all(Array.from({ length: 12 }, (_, index) => checkRateLimit({ ip, endpoint, limit: 4, windowMs: 20000, requireRedis: true, redisClient: clients[index % 2]! })))
      expect(responses.filter(Boolean)).toHaveLength(4)
      expect(responses.filter(result => !result)).toHaveLength(8)
      expect(await clients[0]!.pttl(key)).toBeGreaterThan(0)
    } finally {
      if (clients[0]!.status === 'ready') await clients[0]!.del(key)
      clients.forEach(client => client.disconnect())
    }
  }, 30000)

  it('fails closed on an actual unavailable TCP connection instead of accepting a local fallback', async () => {
    const client = new Redis('redis://127.0.0.1:1', { lazyConnect: true, connectTimeout: 100, commandTimeout: 200, maxRetriesPerRequest: 0, retryStrategy: () => null })
    client.on('error', () => { /* Expected connection refusal; assertions inspect the returned failure. */ })
    try {
      await client.connect().catch(() => undefined)
      await expect(checkRateLimit({ ip: randomUUID(), endpoint: 'customer-plan-change-required-test', requireRedis: true, redisClient: client })).rejects.toBeInstanceOf(RateLimitUnavailableError)
    } finally { client.disconnect() }
  }, 30000)
})
