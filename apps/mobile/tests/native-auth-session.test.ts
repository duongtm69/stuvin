import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { mergeNativeAuthCookies, nativeSessionCookie } from '../src/services/native-auth-transport'
import { getApiClient } from '../src/services/api'
import { env } from '../src/config/env'

const cookie = 'better-auth.session_token=isolated-server-session.signature'
const data = { session: { id: 'native-server-session' }, user: { id: 'native-member', email: 'member@example.invalid', name: 'STUVIN Server Member' }, memberships: [{ id: 'native-org', slug: 'native-org', name: 'STUVIN Server Studio', role: 'MEMBER', featureFlags: { feature_customer_portal_enabled: true } }] }
const response = (body: unknown, cookieValue?: string, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...(cookieValue ? { 'set-cookie': `${cookieValue}; Path=/; HttpOnly` } : {}) } })

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response({ success: true })))
  await authService.logout()
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.stubGlobal('fetch', vi.fn(async () => response({ success: true })))
  await authService.logout()
  vi.unstubAllGlobals()
})

describe('Native session service with explicit server protocol doubles', () => {
  it('uses the server identity, signed cookie and actual membership flags without a generated refresh token', async () => {
    const requests: Array<{ path: string; options: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
      requests.push({ path: new URL(url).pathname, options })
      return new URL(url).pathname.endsWith('/sign-in/email') ? response({ user: data.user }, cookie) : response(data)
    }))
    expect(await authService.signIn(' MEMBER@example.invalid ', 'supplied-password')).toBe('AUTHENTICATED')
    expect(authService.getCurrentUser()).toMatchObject({ ...data.user, featureFlags: data.memberships[0]!.featureFlags })
    expect(authService.getMemberships()).toEqual(data.memberships)
    expect(authService.getCurrentSessionId()).toBe(data.session.id)
    expect(await secureStorage.getAuthToken()).toBe(cookie)
    expect(await secureStorage.getRefreshToken()).toBeNull()
    expect(requests.map(row => row.path)).toEqual(['/api/auth/sign-in/email', '/api/mobile/session'])
    expect(requests[0]!.options.credentials).toBe('omit')
    expect(requests[1]!.options.headers).toMatchObject({ cookie, origin: 'stuvin://' })
  })
  it('keeps the challenge in memory until the server verifies the second factor', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
      const path = new URL(url).pathname; requests.push(path)
      if (path.endsWith('/sign-in/email')) return response({ twoFactorRedirect: true }, 'better-auth.two_factor=isolated-challenge.signature')
      if (path.endsWith('/verify-backup-code')) {
        expect(options.headers).toMatchObject({ cookie: 'better-auth.two_factor=isolated-challenge.signature' })
        return response({ user: data.user }, cookie)
      }
      return response(data)
    }))
    expect(await authService.signIn(data.user.email, 'supplied-password')).toBe('TWO_FACTOR_REQUIRED')
    expect(authService.isAuthenticated()).toBe(false)
    expect(await secureStorage.getAuthToken()).toBeNull()
    await authService.verifySecondFactor('one-time-backup', true)
    expect(authService.isAuthenticated()).toBe(true)
    expect(requests).toContain('/api/auth/two-factor/verify-backup-code')
    expect(await secureStorage.getAuthToken()).toBe(cookie)
  })
  it('restores a persisted session and shares one refresh HTTP request across concurrent callers', async () => {
    await secureStorage.setAuthToken(cookie)
    let release!: () => void
    const waiting = new Promise<void>(resolve => { release = resolve })
    const send = vi.fn(async () => { await waiting; return response(data) })
    vi.stubGlobal('fetch', send)
    const refreshes = Array.from({ length: 5 }, () => authService.refreshSession())
    release()
    expect(await Promise.all(refreshes)).toEqual(Array(5).fill(cookie))
    expect(send).toHaveBeenCalledTimes(1)
    expect(authService.getCurrentUser()?.id).toBe(data.user.id)
  })
  it('keeps the generation for the same server session but invalidates old requests when that session changes', async () => {
    await secureStorage.setAuthToken(cookie)
    vi.stubGlobal('fetch', vi.fn(async () => response(data)))
    await authService.restoreSession()
    const generation = authService.getActiveGeneration(), oldSignal = authService.getAbortSignal()
    await authService.refreshSession()
    expect(authService.getActiveGeneration()).toBe(generation)
    expect(oldSignal.aborted).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => response({ ...data, session: { id: 'next-server-session' } })))
    expect(await authService.refreshSession()).toBeNull()
    expect(oldSignal.aborted).toBe(true)
    expect(authService.getActiveGeneration()).toBe(generation + 1)
    expect(authService.getCurrentSessionId()).toBe('next-server-session')
  })
  it('discards an HTTP refresh that finishes after logout', async () => {
    await secureStorage.setAuthToken(cookie)
    let release!: () => void, started!: () => void
    const inFlight = new Promise<void>(resolve => { started = resolve }), waiting = new Promise<void>(resolve => { release = resolve })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (new URL(url).pathname === '/api/mobile/session') { started(); await waiting; return response(data) }
      return response({ success: true })
    }))
    const refresh = authService.refreshSession()
    await inFlight
    await authService.logout()
    release()
    expect(await refresh).toBeNull()
    expect(await secureStorage.getAuthToken()).toBeNull()
    expect(authService.isAuthenticated()).toBe(false)
  })
  it('clears revoked sessions and never accepts a malformed server snapshot', async () => {
    await secureStorage.setAuthToken(cookie)
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: 'Unauthorized' }, undefined, 401)))
    expect(await authService.refreshSession()).toBeNull()
    expect(await secureStorage.getAuthToken()).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new URL(url).pathname.endsWith('/sign-in/email') ? response({ user: data.user }, cookie) : response({ user: data.user, memberships: [{ id: 'forged' }] })))
    await expect(authService.signIn(data.user.email, 'supplied-password')).rejects.toThrow()
    expect(authService.isAuthenticated()).toBe(false)
  })
  it('does not authenticate if Keychain persistence fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new URL(url).pathname.endsWith('/sign-in/email') ? response({ user: data.user }, cookie) : response(data)))
    const write = SecureStore.setItemAsync
    vi.spyOn(SecureStore, 'setItemAsync').mockImplementation((key, value, options) => key === 'stuvin_secure_auth_token' ? Promise.reject(new Error('Keychain write failed')) : write(key, value, options))
    await expect(authService.signIn(data.user.email, 'supplied-password')).rejects.toThrow('Keychain write failed')
    expect(authService.isAuthenticated()).toBe(false)
    expect(authService.getCurrentSessionId()).toBeNull()
    expect(await secureStorage.getAuthToken()).toBeNull()
  })
  it('sends tenant API requests to the selected studio with Cookie authentication and replays once after server renewal', async () => {
    await secureStorage.setAuthToken(cookie)
    vi.stubGlobal('fetch', vi.fn(async () => response(data)))
    await authService.restoreSession()
    const requests: Array<{ url: string; options: RequestInit }> = []
    let first = true
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
      requests.push({ url, options })
      if (new URL(url).pathname === '/api/mobile/session') return response(data, 'better-auth.session_token=renewed-server-session.signature')
      if (first) { first = false; return response({ error: 'expired' }, undefined, 401) }
      return response({ success: true, data: { customerProfileId: 'server-profile' } })
    }))
    await getApiClient().portal.me()
    expect(requests.map(row => new URL(row.url).pathname)).toEqual(['/api/portal/me', '/api/mobile/session', '/api/portal/me'])
    expect(new URL(requests[0]!.url).hostname).toBe('localhost')
    expect(requests[0]!.options.headers).toMatchObject({ Cookie: cookie, 'x-tenant-id': 'native-org', 'x-tenant-slug': 'native-org' })
    expect(requests[2]!.options.headers).toMatchObject({ Cookie: 'better-auth.session_token=renewed-server-session.signature' })
    expect(requests[2]!.options.credentials).toBe('omit')
    expect(requests[2]!.options.headers).not.toHaveProperty('Authorization')
  })
  it('authenticates reliably when AbortSignal.timeout is undefined (Hermes / React Native runtime)', async () => {
    const originalTimeout = AbortSignal.timeout
    try {
      // @ts-expect-error simulating Hermes where AbortSignal.timeout is not present
      delete AbortSignal.timeout
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        return new URL(url).pathname.endsWith('/sign-in/email')
          ? response({ user: data.user }, cookie)
          : response(data)
      }))
      expect(await authService.signIn(data.user.email, 'password123')).toBe('AUTHENTICATED')
      expect(authService.isAuthenticated()).toBe(true)
    } finally {
      AbortSignal.timeout = originalTimeout
    }
  })
  it.each(['http://192.168.1.24:4000', 'http://[fd12:3456::1]:4000'])('preserves %s and binds studio headers through the actual SDK', async origin => {
    const original = env.API_BASE_URL
    try {
      env.API_BASE_URL = origin
      await secureStorage.setAuthToken(cookie)
      vi.stubGlobal('fetch', vi.fn(async () => response(data)))
      await authService.restoreSession()
      const send = vi.fn(async () => response({ success: true, data: { customerProfileId: 'server-profile' } }))
      vi.stubGlobal('fetch', send)
      await getApiClient().portal.me()
      expect(send).toHaveBeenCalledTimes(1)
      const [url, init] = vi.mocked(fetch).mock.calls[0]!
      expect(new URL(String(url)).origin).toBe(origin)
      expect(init?.headers).toMatchObject({ Cookie: cookie, 'x-tenant-id': 'native-org', 'x-tenant-slug': 'native-org' })
      expect(init?.credentials).toBe('omit')
    } finally {
      env.API_BASE_URL = original
    }
  })
})

it('parses combined native Set-Cookie headers without confusing the Expires comma or retaining a challenge as a session', () => {
  const headers = { get: () => 'better-auth.two_factor=challenge; Path=/, better-auth.session_token=server.signature; Expires=Wed, 31 Dec 2036 23:59:59 GMT; HttpOnly' } as unknown as Headers
  const merged = mergeNativeAuthCookies('', headers)
  expect(nativeSessionCookie(merged)).toBe('better-auth.session_token=server.signature')
  expect(mergeNativeAuthCookies(merged, new Headers({ 'set-cookie': 'better-auth.session_token=; Max-Age=0; Path=/' }))).toBe('better-auth.two_factor=challenge')
})
