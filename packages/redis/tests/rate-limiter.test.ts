import { describe, it, expect, vi, beforeEach } from 'vitest'
import { checkRateLimit, resetFallbackRateLimitStore } from '../src/rate-limiter'

describe('@stuvin/redis: Rate Limiter', () => {
  beforeEach(() => {
    resetFallbackRateLimitStore()
  })

  it('RATE-01: Allows requests under limit using mock Redis client', async () => {
    let callCount = 0
    const mockRedis = {
      eval: vi.fn(async () => {
        callCount++
        return callCount <= 5 ? 1 : 0
      }),
    } as any

    for (let i = 0; i < 5; i++) {
      const allowed = await checkRateLimit({
        ip: '192.168.1.1',
        endpoint: '/api/auth/login',
        limit: 5,
        windowMs: 60_000,
        redisClient: mockRedis,
      })
      expect(allowed).toBe(true)
    }

    const blocked = await checkRateLimit({
      ip: '192.168.1.1',
      endpoint: '/api/auth/login',
      limit: 5,
      windowMs: 60_000,
      redisClient: mockRedis,
    })
    expect(blocked).toBe(false)
  })

  it('RATE-02: Gracefully falls back to bounded in-memory limiter on Redis error', async () => {
    const failingRedis = {
      eval: vi.fn().mockRejectedValue(new Error('Connection lost')),
    } as any

    for (let i = 0; i < 3; i++) {
      const allowed = await checkRateLimit({
        ip: '10.0.0.1',
        endpoint: '/api/pos/checkout',
        limit: 3,
        windowMs: 60_000,
        redisClient: failingRedis,
      })
      expect(allowed).toBe(true)
    }

    const blocked = await checkRateLimit({
      ip: '10.0.0.1',
      endpoint: '/api/pos/checkout',
      limit: 3,
      windowMs: 60_000,
      redisClient: failingRedis,
    })
    expect(blocked).toBe(false)
  })

  it('RATE-03: Normalizes IPv4 and IPv6 keys deterministically', async () => {
    const evalSpy = vi.fn().mockResolvedValue(1)
    const mockRedis = { eval: evalSpy } as any

    await checkRateLimit({
      ip: '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      endpoint: '/api/trial/book',
      limit: 10,
      windowMs: 60_000,
      redisClient: mockRedis,
    })

    expect(evalSpy).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'stuvin:rl:/api/trial/book:2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      '10',
      '60000',
    )
  })
})
