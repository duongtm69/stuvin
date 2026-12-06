import { afterEach, describe, expect, it, vi } from 'vitest'
import { getRedisConnectionOptions } from '../src/queue-registry'

afterEach(() => vi.unstubAllEnvs())

describe('Worker Redis connection configuration', () => {
  it('keeps the database, decoded credentials and endpoint from a valid URL', () => {
    expect(getRedisConnectionOptions('redis://studio%2Bworker:p%40ss%3Aword@redis.internal:6380/12')).toMatchObject({
      host: 'redis.internal', port: 6380, db: 12,
      username: 'studio+worker', password: 'p@ss:word',
      maxRetriesPerRequest: null, enableReadyCheck: false,
    })
  })

  it('requires TLS with hostname validation for rediss', () => {
    expect(getRedisConnectionOptions('rediss://cache.internal:6381/4')).toMatchObject({
      host: 'cache.internal', port: 6381, db: 4,
      tls: { servername: 'cache.internal', rejectUnauthorized: true },
    })
  })

  it('keeps IPv6 socket addresses without URL brackets', () => {
    expect(getRedisConnectionOptions('redis://[::1]:6388/3')).toMatchObject({ host: '::1', port: 6388, db: 3 })
  })

  it('uses the explicit URL before the environment value', () => {
    vi.stubEnv('REDIS_URL', 'redis://other.internal:6382/2')
    expect(getRedisConnectionOptions('redis://selected.internal/5')).toMatchObject({ host: 'selected.internal', db: 5 })
    expect(getRedisConnectionOptions()).toMatchObject({ host: 'other.internal', port: 6382, db: 2 })
  })

  it('allows the development default and rejects missing production configuration', () => {
    vi.stubEnv('REDIS_URL', undefined)
    vi.stubEnv('NODE_ENV', 'development')
    expect(getRedisConnectionOptions()).toMatchObject({ host: 'localhost', port: 6379, db: 0 })
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => getRedisConnectionOptions()).toThrow(/REDIS_URL is missing/)
  })

  it.each([
    '', 'invalid-url', 'https://redis.internal/0', 'redis://redis.internal:0/0',
    'redis://redis.internal/-1', 'redis://redis.internal/1.5', 'redis://redis.internal/1/more',
    'redis://redis.internal/01', 'redis://redis.internal/2147483648',
    'redis://redis.internal/0?db=2', 'redis://redis.internal/0#fragment',
    'redis://user:bad%XX@redis.internal/0',
  ])('rejects invalid configuration without falling back or exposing credentials (%#)', url => {
    expect(() => getRedisConnectionOptions(url)).toThrow(/^REDIS_URL is invalid$/)
  })
})
