import { describe, it, expect, afterEach } from 'vitest'
import { getRedisClient, closeRedisConnection, isRedisHealthy } from '../src/redis-client'

describe('@stuvin/redis: Client Singleton', () => {
  afterEach(async () => {
    await closeRedisConnection()
  })

  it('CLIENT-01: Instantiates client singleton with fast-fail options', () => {
    const client = getRedisClient({
      url: 'redis://localhost:6379',
      connectTimeout: 500,
      commandTimeout: 100,
    })

    expect(client).toBeDefined()
    const client2 = getRedisClient()
    expect(client2).toBe(client) // Same singleton instance
  })

  it('CLIENT-02: Disconnected client reports healthy status accurately', () => {
    const client = getRedisClient()
    expect(client).toBeDefined()
    expect(isRedisHealthy()).toBe(false)
  })
})
