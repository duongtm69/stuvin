import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { middleware, invalidateSlugCache } from '../proxy'
import { prisma } from '@stuvin/db'
import { resetFallbackRateLimitStore, resetLocalTenantCache, invalidateTenantCache } from '@stuvin/redis'

// Mock Prisma
vi.mock('@stuvin/db', () => {
  const prisma = {
    organization: {
      findUnique: vi.fn(),
    },
    customDomain: {
      findFirst: vi.fn(),
    },
  }
  return { prisma, platformPrisma: prisma }
})

describe('Middleware Redis Integration & Rate Limiting', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    resetFallbackRateLimitStore()
    resetLocalTenantCache()
    invalidateSlugCache('studio1')
    await invalidateTenantCache({ customDomain: 'portal.yogalife.vn' })
  })

  it('RATE-01: Rejects requests exceeding 20 attempts on sensitive auth route with 429', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      id: 'org_studio1',
      slug: 'studio1',
      name: 'Studio One',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'PRO',
    } as any)

    const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`

    // Send 20 allowed requests
    for (let i = 0; i < 20; i++) {
      const req = new NextRequest('http://studio1.localhost:4000/api/auth/sign-in', {
        headers: {
          host: 'studio1.localhost:4000',
          'x-forwarded-for': testIp,
        },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(429)
    }

    // 21st request should be rejected with 429
    const blockedReq = new NextRequest('http://studio1.localhost:4000/api/auth/sign-in', {
      headers: {
        host: 'studio1.localhost:4000',
        'x-forwarded-for': testIp,
      },
    })
    const blockedRes = await middleware(blockedReq)
    expect(blockedRes.status).toBe(429)
    const json = await blockedRes.json()
    expect(json.error).toBe('too_many_requests')
  })

  it('CACHE-01: Caches subdomain tenant resolution and avoids redundant database queries', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      id: 'org_studio1',
      slug: 'studio1',
      name: 'Studio One',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'PRO',
    } as any)

    const req = new NextRequest('http://studio1.localhost:4000/dashboard', {
      headers: { host: 'studio1.localhost:4000' },
    })

    // First request: Cache Miss -> DB Query
    const res1 = await middleware(req)
    expect(prisma.organization.findUnique).toHaveBeenCalledTimes(1)
    expect(res1.headers.get('x-middleware-request-x-org-id')).toBe('org_studio1')

    // Second request: Cache Hit -> Zero new DB queries
    const res2 = await middleware(req)
    expect(prisma.organization.findUnique).toHaveBeenCalledTimes(1)
    expect(res2.headers.get('x-middleware-request-x-org-id')).toBe('org_studio1')
  })

  it('CACHE-02: Resolves and caches Active Custom Domains accurately', async () => {
    vi.mocked(prisma.customDomain.findFirst).mockResolvedValue({
      id: 'cd_123',
      domain: 'portal.yogalife.vn',
      status: 'ACTIVE',
      organization: {
        id: 'org_yogalife',
        slug: 'yogalife',
        name: 'YogaLife Vietnam',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'ENTERPRISE',
      },
    } as any)

    const req = new NextRequest('http://portal.yogalife.vn/dashboard', {
      headers: { host: 'portal.yogalife.vn' },
    })

    const res = await middleware(req)
    expect(prisma.customDomain.findFirst).toHaveBeenCalledTimes(1)
    expect(res.headers.get('x-middleware-request-x-org-id')).toBe('org_yogalife')
    expect(res.headers.get('x-middleware-request-x-org-slug')).toBe('yogalife')

    // Subsequent request hits cache
    const res2 = await middleware(req)
    expect(prisma.customDomain.findFirst).toHaveBeenCalledTimes(1)
    expect(res2.headers.get('x-middleware-request-x-org-id')).toBe('org_yogalife')
  })
})
