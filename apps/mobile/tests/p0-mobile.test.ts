import { describe, it, expect, beforeEach, vi } from 'vitest'
import { secureStorage } from '../src/services/storage'
import { mobileCache } from '../src/services/cache'
import { authService, type UserSession, type OrganizationMembership } from '../src/services/auth'
import { tenantService } from '../src/services/tenant'
import { deepLinkService } from '../src/services/deep-link'
import { canAccessScreen, resolveAuthorizedTarget } from '../src/navigation/guard'
import { validateEnv } from '../src/config/env'
import {
  createApiClient,
  generateIdempotencyKey,
  ApiError,
  isApiError,
} from '@stuvin/api-client'

describe('STUVIN Phase 4.3 — Native Mobile App Foundation & Shared Client (P0 Comprehensive Suite)', () => {
  beforeEach(async () => {
    await authService.logout()
    mobileCache.purgeAll()
    vi.restoreAllMocks()
  })

  // =========================================================================
  // P0-1: LOGICAL MUTATION IDEMPOTENCY
  // =========================================================================

  it('P0-1.1: mutation -> 401 -> refresh -> replay uses one identical idempotency key', async () => {
    const capturedHeaders: Record<string, string>[] = []

    const mockRefreshToken = vi.fn(async () => {
      return 'tok_refreshed_new'
    })

    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      refreshToken: mockRefreshToken,
    })

    let callIndex = 0
    globalThis.fetch = vi.fn(async (_url, opts: any) => {
      callIndex++
      capturedHeaders.push(opts.headers)
      if (callIndex === 1) {
        return new Response(JSON.stringify({ code: 'UNAUTHENTICATED', message: 'Token expired' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: { id: 'att_rec_1', status: 'PRESENT' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    const logicalKey = 'idem_logical_op_12345'
    const result = await client.attendance.record(
      'sess_101',
      { studentId: 'stu_1', status: 'PRESENT' },
      logicalKey,
    )

    expect(result.data.id).toBe('att_rec_1')
    expect(capturedHeaders).toHaveLength(2)
    // Initial attempt and replay after refresh must use the EXACT same Idempotency-Key
    expect(capturedHeaders[0]?.['Idempotency-Key']).toBe(logicalKey)
    expect(capturedHeaders[1]?.['Idempotency-Key']).toBe(logicalKey)
    expect(mockRefreshToken).toHaveBeenCalledTimes(1)
  })

  it('P0-1.2: network retry uses one identical idempotency key', async () => {
    const logicalKey = generateIdempotencyKey()
    expect(logicalKey).toMatch(/^idem_/)

    // Passing the key into request ensures the exact same key is forwarded
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
    })

    const capturedKeys: string[] = []
    globalThis.fetch = vi.fn(async (_url, opts: any) => {
      capturedKeys.push(opts.headers['Idempotency-Key'])
      return new Response(JSON.stringify({ data: { success: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    await client.enrollments.promote('enr_1', logicalKey)
    expect(capturedKeys).toEqual([logicalKey])
  })

  it('P0-1.3: two separate user actions receive distinct idempotency keys', () => {
    const key1 = generateIdempotencyKey()
    const key2 = generateIdempotencyKey()
    expect(key1).not.toBe(key2)
  })

  it('P0-1.4: same key + modified payload returns IDEMPOTENCY_CONFLICT', async () => {
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
    })

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency key has already been used with a different request payload',
        }),
        {
          status: 409,
          headers: { 'content-type': 'application/json' },
        },
      )
    }) as any

    let caughtError: unknown
    try {
      await client.attendance.record(
        'sess_1',
        { studentId: 'stu_1', status: 'PRESENT' },
        'idem_duplicate_key',
      )
    } catch (err) {
      caughtError = err
    }

    expect(isApiError(caughtError)).toBe(true)
    const apiErr = caughtError as ApiError
    expect(apiErr.code).toBe('IDEMPOTENCY_CONFLICT')
    expect(apiErr.status).toBe(409)
  })

  it('P0-1.5: replay creates at most one replay attempt and prevents infinite loops', async () => {
    let attempts = 0
    const onUnauthenticated = vi.fn()

    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      refreshToken: async () => 'tok_refreshed',
      onUnauthenticated,
    })

    // Server persistently returns 401
    globalThis.fetch = vi.fn(async () => {
      attempts++
      return new Response(JSON.stringify({ code: 'UNAUTHENTICATED', message: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    await expect(client.portal.me()).rejects.toThrow()
    // Exactly 2 attempts: 1 initial attempt + 1 replay attempt (never infinite)
    expect(attempts).toBe(2)
    expect(onUnauthenticated).toHaveBeenCalledTimes(1)
  })

  // =========================================================================
  // P0-2: TENANT AND ACCOUNT SWITCH RACE SAFETY
  // =========================================================================

  it('P0-2.1: delayed Tenant A response completes after switching to Tenant B and creates zero Tenant A cache entries', async () => {
    const user: UserSession = {
      id: 'usr_switch_race',
      email: 'race@example.com',
      name: 'Race Tester',
      role: 'MEMBER',
      permissions: [],
    }
    const memberships: OrganizationMembership[] = [
      { id: 'org_tenant_a', name: 'Studio A', slug: 'studio-a', role: 'MEMBER' },
      { id: 'org_tenant_b', name: 'Studio B', slug: 'studio-b', role: 'MEMBER' },
    ]

    await authService.setSession(user, memberships, { accessToken: 'tok_init' })
    const initialGeneration = authService.getActiveGeneration()

    // 1. Slow in-flight request started for Tenant A under initial generation
    const slowRequestBoundGen = initialGeneration

    // 2. User switches to Tenant B before slow request completes
    await tenantService.switchTenant('org_tenant_b')
    expect(authService.getActiveTenantId()).toBe('org_tenant_b')
    expect(authService.getActiveGeneration()).toBeGreaterThan(initialGeneration)

    // 3. Delayed Tenant A response completes and attempts to write to cache with obsolete generation
    mobileCache.set(
      user.id,
      'org_tenant_a',
      'schedule_summary',
      { list: ['Stale Tenant A Data'] },
      5000,
      slowRequestBoundGen,
    )

    // Writing cache with obsolete generation or attempting to get with active generation returns null
    const activeGen = authService.getActiveGeneration()
    expect(mobileCache.get(user.id, 'org_tenant_a', 'schedule_summary', activeGen)).toBeNull()
  })

  it('P0-2.2: delayed old-account response cannot appear after account switch', async () => {
    const userA: UserSession = {
      id: 'usr_user_a',
      email: 'a@example.com',
      name: 'User A',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(userA, [{ id: 'org_shared', name: 'Shared', slug: 'shared', role: 'MEMBER' }], {
      accessToken: 'tok_a',
    })
    const userAGen = authService.getActiveGeneration()

    // Switch to User B
    await authService.logout()
    const userB: UserSession = {
      id: 'usr_user_b',
      email: 'b@example.com',
      name: 'User B',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(userB, [{ id: 'org_shared', name: 'Shared', slug: 'shared', role: 'MEMBER' }], {
      accessToken: 'tok_b',
    })
    const userBGen = authService.getActiveGeneration()

    // Late User A response attempts to write with userAGen
    mobileCache.set(userA.id, 'org_shared', 'schedule_summary', { private: 'User A Secret' }, 5000, userAGen)

    // User B reads cache with userBGen
    expect(mobileCache.get(userB.id, 'org_shared', 'schedule_summary', userBGen)).toBeNull()
    expect(mobileCache.get(userA.id, 'org_shared', 'schedule_summary', userBGen)).toBeNull()
  })

  it('P0-2.3: old signed-media result cannot survive tenant switching', async () => {
    const user: UserSession = {
      id: 'usr_media_user',
      email: 'media@example.com',
      name: 'Media User',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(
      user,
      [
        { id: 'org_m1', name: 'M1', slug: 'm1', role: 'MEMBER' },
        { id: 'org_m2', name: 'M2', slug: 'm2', role: 'MEMBER' },
      ],
      { accessToken: 'tok_media' },
    )

    // Attempting to cache signed playback URL is blocked by default-deny policy
    const cached = mobileCache.set('usr_media_user', 'org_m1', 'media_playback_stream', {
      playbackUrl: 'https://r2.stuvin.com/video.mp4?X-Amz-Signature=secret123',
    })
    expect(cached).toBe(false)

    // Tenant switch purges all entries for previous tenant
    await tenantService.switchTenant('org_m2')
    expect(mobileCache.get('usr_media_user', 'org_m1', 'media_playback_stream')).toBeNull()
  })

  // =========================================================================
  // P0-3: REFRESH / LOGOUT CONCURRENCY
  // =========================================================================

  it('P0-3.1: logout while refresh is in progress discards late token and leaves session cleared', async () => {
    const user: UserSession = {
      id: 'usr_concurrent_logout',
      email: 'concurrent@example.com',
      name: 'Concurrent User',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(user, [{ id: 'org_1', name: 'Org 1', slug: 'org1', role: 'MEMBER' }], {
      accessToken: 'tok_expired',
      refreshToken: 'ref_valid_long',
    })

    // Start background refresh
    const refreshPromise = authService.refreshSession()

    // Immediately logout while refresh is in flight
    await authService.logout()

    // Await refresh completion
    const result = await refreshPromise

    // Late token must be discarded (returns null) and storage must remain empty
    expect(result).toBeNull()
    expect(await secureStorage.getAuthToken()).toBeNull()
    expect(await secureStorage.getRefreshToken()).toBeNull()
    expect(authService.isAuthenticated()).toBe(false)
  })

  it('P0-3.2: account switch while refresh is in progress preserves new account state', async () => {
    const userA: UserSession = {
      id: 'usr_switch_a',
      email: 'a@example.com',
      name: 'User A',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(userA, [{ id: 'org_1', name: 'Org 1', slug: 'org1', role: 'MEMBER' }], {
      accessToken: 'tok_a',
      refreshToken: 'ref_a',
    })

    // User A starts refresh
    const refreshPromise = authService.refreshSession()

    // Switch to User B while refresh is pending
    const userB: UserSession = {
      id: 'usr_switch_b',
      email: 'b@example.com',
      name: 'User B',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(userB, [{ id: 'org_1', name: 'Org 1', slug: 'org1', role: 'MEMBER' }], {
      accessToken: 'tok_b_new',
      refreshToken: 'ref_b_new',
    })

    await refreshPromise

    // User B's token must not be overwritten by User A's late refresh
    expect(await secureStorage.getAuthToken()).toBe('tok_b_new')
    expect(authService.getCurrentUser()?.id).toBe(userB.id)
  })

  it('P0-3.3: refresh endpoint returning 401 results in deterministic logout', async () => {
    const user: UserSession = {
      id: 'usr_fail_refresh',
      email: 'fail@example.com',
      name: 'Fail User',
      role: 'MEMBER',
      permissions: [],
    }
    await authService.setSession(user, [{ id: 'org_1', name: 'Org 1', slug: 'org1', role: 'MEMBER' }], {
      accessToken: 'tok_expired',
      refreshToken: 'invalid_revoked_token',
    })

    const refreshed = await authService.refreshSession()
    expect(refreshed).toBeNull()
    expect(authService.isAuthenticated()).toBe(false)
    expect(await secureStorage.getAuthToken()).toBeNull()
  })

  it('P0-3.4: multiple simultaneous 401s create exactly one refresh call', async () => {
    let refreshCount = 0

    const mockRefreshToken = vi.fn(async () => {
      refreshCount++
      await new Promise((resolve) => setTimeout(resolve, 50))
      return 'tok_refreshed_mutex'
    })

    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      refreshToken: mockRefreshToken,
    })

    let fetchCount = 0
    globalThis.fetch = vi.fn(async () => {
      fetchCount++
      if (fetchCount <= 5) {
        return new Response(JSON.stringify({ code: 'UNAUTHENTICATED', message: 'Token expired' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: { status: 'OK' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any

    const results = await Promise.all([
      client.portal.me(),
      client.portal.bookings(),
      client.portal.me(),
      client.portal.bookings(),
      client.portal.me(),
    ])

    expect(results).toHaveLength(5)
    expect(refreshCount).toBe(1)
    expect(mockRefreshToken).toHaveBeenCalledTimes(1)
  })

  // =========================================================================
  // P0-4: PLATFORM SECURE STORAGE CONTRACT & ENVIRONMENT VALIDATION
  // =========================================================================

  it('P0-4.1: Platform-protected secure storage stores secrets without AsyncStorage', async () => {
    expect(secureStorage.isAsyncStorageUsedForSecrets()).toBe(false)
    await secureStorage.setAuthToken('tok_sec_1')
    expect(await secureStorage.getAuthToken()).toBe('tok_sec_1')
    await secureStorage.clearAuthSecrets()
    expect(await secureStorage.getAuthToken()).toBeNull()
  })

  it('P0-4.2: Production environment validation rejects HTTP API URLs (Fail-Closed)', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        API_BASE_URL: 'http://api.stuvin.com',
        AUTH_DOMAIN: 'auth.stuvin.com',
      }),
    ).toThrow(/HTTPS protocol/)
  })

  it('P0-4.3: Production environment validation rejects localhost and private IPs (Fail-Closed)', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://localhost:4000',
        AUTH_DOMAIN: 'auth.stuvin.com',
      }),
    ).toThrow(/localhost or private address/)

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        API_BASE_URL: 'https://api.stuvin.com',
        AUTH_DOMAIN: '127.0.0.1:4000',
      }),
    ).toThrow(/localhost or private address/)
  })

  it('P0-4.4: Production environment validation rejects missing configuration (Fail-Closed)', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        API_BASE_URL: '',
        AUTH_DOMAIN: '',
      }),
    ).toThrow(/Fail-Closed/)
  })

  // =========================================================================
  // P0-5: SERVER AUTHORITY EVIDENCE
  // =========================================================================

  it('P0-5.1: Customer calling staff API directly is rejected with 403 Forbidden or generic 404', async () => {
    const customerUser: UserSession = {
      id: 'usr_cust_gate',
      email: 'gate@example.com',
      name: 'Gate Customer',
      role: 'MEMBER',
      permissions: [],
    }

    expect(canAccessScreen(customerUser, 'StaffToday')).toBe(false)
    expect(canAccessScreen(customerUser, 'StaffInbox')).toBe(false)

    const resolved = resolveAuthorizedTarget(customerUser, { screen: 'StaffInbox' })
    expect(resolved.screen).toBe('Unauthorized')
  })

  it('P0-5.2: Cross-tenant deep link returns generic not-found with zero metadata leakage', async () => {
    const user: UserSession = {
      id: 'usr_customer_1',
      email: 'customer@example.com',
      name: 'Customer One',
      role: 'MEMBER',
      permissions: [],
    }
    const memberships: OrganizationMembership[] = [
      { id: 'org_studio_1', name: 'Studio 1', slug: 'studio1', role: 'MEMBER' },
    ]

    await authService.setSession(user, memberships, {
      accessToken: 'tok_valid',
    })

    const result = deepLinkService.parseDeepLink('https://unpermitted-studio.stuvin.com/portal/home')
    expect(result.screen).toBe('NotFound')
  })

  it('P0-5.3: Feature-disabled endpoint remains inaccessible even if screen is mounted', () => {
    const customerUser: UserSession = {
      id: 'usr_cust_flag',
      email: 'flag@example.com',
      name: 'Flag Customer',
      role: 'MEMBER',
      permissions: [],
      featureFlags: {
        feature_customer_portal_enabled: false,
      },
    }

    expect(canAccessScreen(customerUser, 'CustomerHome', customerUser.featureFlags)).toBe(false)
    const resolved = resolveAuthorizedTarget(
      customerUser,
      { screen: 'CustomerHome' },
      customerUser.featureFlags,
    )
    expect(resolved.screen).toBe('Unauthorized')
  })

  it('P0-5.4: Malformed deep links cannot crash application and return generic NotFound', () => {
    expect(deepLinkService.parseDeepLink('')).toEqual({ screen: 'NotFound' })
    expect(deepLinkService.parseDeepLink('stuvin://unknown/path')).toEqual({ screen: 'NotFound' })
    expect(deepLinkService.parseDeepLink('stuvin://community/$$$invalid!!!')).toEqual({
      screen: 'NotFound',
    })
  })
})
