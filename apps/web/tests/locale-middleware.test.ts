/**
 * apps/web/tests/locale-middleware.test.ts
 *
 * Tests for middleware locale auto-detection and persistence:
 * - VN visitor -> vi + set-cookie stuvin_locale=vi
 * - International visitor -> en + set-cookie stuvin_locale=en
 * - Manual cookie stuvin_locale -> preserved (no override)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { middleware } from '../proxy'

vi.mock('@stuvin/redis', () => ({
  checkRateLimit: vi.fn().mockResolvedValue(true),
  getTenantFromCache: vi.fn().mockResolvedValue(null),
  setTenantInCache: vi.fn().mockResolvedValue(undefined),
  getTenantCacheKey: vi.fn((type: string, key: string) => `tenant:${type}:${key}`),
  invalidateTenantCache: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@stuvin/db', () => ({
  prisma: {
    organization: { findUnique: vi.fn().mockResolvedValue(null) },
    customDomain: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}))

describe('Middleware Locale Auto-Detection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('auto-selects "vi" for Vietnam visitor via cf-ipcountry and sets cookie', async () => {
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'cf-ipcountry': 'VN',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('vi')

    // Check Set-Cookie response header
    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toContain('stuvin_locale=vi')

    // Check downstream forwarded request cookie header
    const downstreamCookie = res.headers.get('x-middleware-request-cookie')
    expect(downstreamCookie).toContain('stuvin_locale=vi')
  })

  it('auto-selects "en" for International visitor (e.g. US) via cf-ipcountry and sets cookie', async () => {
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'cf-ipcountry': 'US',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('en')

    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toContain('stuvin_locale=en')

    const downstreamCookie = res.headers.get('x-middleware-request-cookie')
    expect(downstreamCookie).toContain('stuvin_locale=en')
  })

  it('auto-selects "en" for Singapore visitor via x-vercel-ip-country', async () => {
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'x-vercel-ip-country': 'SG',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('en')

    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toContain('stuvin_locale=en')
  })

  it('auto-selects "vi" via Accept-Language when no country headers present', async () => {
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'accept-language': 'vi-VN,vi;q=0.9,en-US;q=0.8',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('vi')
    expect(res.headers.get('set-cookie')).toContain('stuvin_locale=vi')
  })

  it('auto-selects "en" via Accept-Language when international browser accesses without geo headers', async () => {
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'accept-language': 'en-US,en;q=0.9',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('en')
    expect(res.headers.get('set-cookie')).toContain('stuvin_locale=en')
  })

  it('strictly preserves manual user cookie selection and does NOT override with geo header', async () => {
    // User in VN explicitly chose English ('stuvin_locale=en')
    const req = new NextRequest('http://localhost:4000/', {
      headers: {
        host: 'localhost:4000',
        'cf-ipcountry': 'VN',
        cookie: 'stuvin_locale=en',
      },
    })

    const res = await middleware(req)
    expect(res.headers.get('x-stuvin-locale')).toBe('en')
    // Does NOT try to reset the cookie to 'vi'
    const setCookie = res.headers.get('set-cookie') || ''
    expect(setCookie).not.toContain('stuvin_locale=vi')
  })
})
