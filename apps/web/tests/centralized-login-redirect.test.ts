import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy, invalidateSlugCache } from '../proxy'

describe('Centralized Universal Login Architecture (Phương án B)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invalidateSlugCache('studio1')
    invalidateSlugCache('pilot-studio')
  })

  it('1. Redirects http://studio1.localhost:4000/login to central root login via instant HTML meta-refresh', async () => {
    const req = new NextRequest('http://studio1.localhost:4000/login', {
      headers: {
        host: 'studio1.localhost:4000',
      },
    })

    const res = await proxy(req)

    // On localhost dev, returns 200 with HTML meta-refresh to avoid Next.js dev server 302 loop
    expect(res.status).toBe(200)
    const redirectTarget = res.headers.get('x-stuvin-redirect')
    expect(redirectTarget).toBeDefined()

    const redirectUrl = new URL(redirectTarget!)
    expect(redirectUrl.origin).toBe('http://localhost:4000')
    expect(redirectUrl.pathname).toBe('/login')
    expect(redirectUrl.searchParams.get('studio')).toBe('studio1')
    expect(redirectUrl.searchParams.get('returnUrl')).toBe('http://studio1.localhost:4000/dashboard')

    const body = await res.text()
    expect(body).toContain('meta http-equiv="refresh"')
    expect(body).toContain('window.location.replace')
  })

  it('2. Redirects http://studio1.localhost:4000/sign-in to central root login', async () => {
    const req = new NextRequest('http://studio1.localhost:4000/sign-in', {
      headers: {
        host: 'studio1.localhost:4000',
      },
    })

    const res = await proxy(req)

    expect(res.status).toBe(200)
    const redirectTarget = res.headers.get('x-stuvin-redirect')
    expect(redirectTarget).toBeDefined()

    const redirectUrl = new URL(redirectTarget!)
    expect(redirectUrl.origin).toBe('http://localhost:4000')
    expect(redirectUrl.pathname).toBe('/login')
    expect(redirectUrl.searchParams.get('studio')).toBe('studio1')
  })

  it('3. Preserves custom returnUrl on subdomain and qualifies relative paths', async () => {
    const req = new NextRequest('http://pilot-studio.localhost:4000/login?returnUrl=%2Fclasses%3Fdate%3D2026-09-15', {
      headers: {
        host: 'pilot-studio.localhost:4000',
      },
    })

    const res = await proxy(req)

    expect(res.status).toBe(200)
    const redirectTarget = res.headers.get('x-stuvin-redirect')
    const redirectUrl = new URL(redirectTarget!)

    expect(redirectUrl.origin).toBe('http://localhost:4000')
    expect(redirectUrl.searchParams.get('studio')).toBe('pilot-studio')
    expect(redirectUrl.searchParams.get('returnUrl')).toBe('http://pilot-studio.localhost:4000/classes?date=2026-09-15')
  })

  it('4. Allows direct access to Root Domain http://localhost:4000/login without redirect', async () => {
    const req = new NextRequest('http://localhost:4000/login', {
      headers: {
        host: 'localhost:4000',
      },
    })

    const res = await proxy(req)

    // Should NOT be a redirect
    expect(res.status).not.toBe(302)
    expect(res.headers.get('x-stuvin-redirect')).toBeNull()
  })

  it('5. Performs standard HTTP 302 redirect in production domains (*.stuvin.com)', async () => {
    const req = new NextRequest('http://pilot-studio.stuvin.com/login', {
      headers: {
        host: 'pilot-studio.stuvin.com',
      },
    })

    const res = await proxy(req)

    // In production with real hostnames, standard HTTP 302 is issued
    expect(res.status).toBe(302)
    const location = res.headers.get('location')
    expect(location).toBeDefined()

    const redirectUrl = new URL(location!)
    const expectedOrigin = process.env.NEXT_PUBLIC_APP_URL || 'https://localhost'
    expect(redirectUrl.origin).toBe(expectedOrigin)
    expect(redirectUrl.pathname).toBe('/login')
    expect(redirectUrl.searchParams.get('studio')).toBe('pilot-studio')
  })
})
