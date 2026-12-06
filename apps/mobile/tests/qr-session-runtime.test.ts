/** Actual auth state, SDK and token signer; declared HTTP protocol fixtures, no device or database claim. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signMemberCheckInQrToken } from '@stuvin/crypto'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { qrCheckInService } from '../src/services/qr-checkin'
import { canAccessScreen } from '../src/navigation/guard'

const snapshot = {
  session: { id: 'qr-session-a' }, user: { id: 'qr-user', email: 'qr@example.invalid', name: 'STUVIN Customer' },
  memberships: ['qr-studio-a', 'qr-studio-b'].map(id => ({ id, slug: id, name: `STUVIN ${id}`, role: 'MEMBER', featureFlags: { feature_customer_portal_enabled: true, feature_mobile_qr_attendance_enabled: true } })),
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
function token(organizationId = 'qr-studio-a') {
  const signed = signMemberCheckInQrToken({ organizationId, customerId: 'qr-customer' }, 'declared-test-signing-secret-32-bytes')
  return { success: true, organizationId: organizationId, viewerUserId: snapshot.user.id, viewerSessionId: authService.getCurrentSessionId() ?? snapshot.session.id, customerProfileId: 'qr-customer', token: signed.token, expiresAt: signed.expiresAt.toISOString(), issuedAt: new Date(signed.payload.issuedAt).toISOString(), ttlSeconds: 90, customerName: 'STUVIN Customer', organizationName: `STUVIN ${organizationId}` }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { promise, resolve } }
function transport(read: (init: RequestInit) => Promise<Response>) {
  const send = vi.fn(async (url: string, init: RequestInit) => new URL(url).pathname === '/api/mobile/session' ? json(snapshot) : read(init))
  vi.stubGlobal('fetch', send); return send
}
beforeEach(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T12:30:00.000Z'))
  authService.incrementGeneration(); authService.setSessionForTest(null); qrCheckInService.clear()
  await secureStorage.setAuthToken('better-auth.session_token=declared-qr-session.signature')
  transport(async () => json(token()))
  expect(await authService.restoreSession()).toBe(true)
})
afterEach(async () => {
  qrCheckInService.clear(); authService.incrementGeneration(); authService.setSessionForTest(null)
  await secureStorage.clearAuthSecrets(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers()
})

describe('Member QR cache and in-flight ownership', () => {
  it('gates QR screens on an enabled server flag rather than treating a missing flag as enabled', () => {
    const user = authService.getCurrentUser()!
    for (const screen of ['QrCheckInModal', 'CustomerQrScanner'] as const) {
      expect(canAccessScreen(user, screen, {})).toBe(false)
      expect(canAccessScreen(user, screen, { feature_mobile_qr_attendance_enabled: false })).toBe(false)
      expect(canAccessScreen(user, screen, { feature_mobile_qr_attendance_enabled: true })).toBe(true)
    }
  })
  it('reuses a fresh token only in the same current session and studio', async () => {
    const value = token(), send = transport(async () => json(value))
    expect(await qrCheckInService.getMemberQrToken()).toMatchObject({ token: value.token })
    expect(await qrCheckInService.getMemberQrToken()).toMatchObject({ token: value.token })
    expect(send).toHaveBeenCalledTimes(1)
    expect(new Headers(send.mock.calls[0]![1].headers).get('x-stuvin-expected-session-id')).toBe(snapshot.session.id)
    expect(new Headers(send.mock.calls[0]![1].headers).get('x-stuvin-expected-user-id')).toBe(snapshot.user.id)
    expect(new Headers(send.mock.calls[0]![1].headers).get('x-stuvin-expected-organization-id')).toBe('qr-studio-a')
  })
  it('fetches for the new studio even when the old token is still valid', async () => {
    const send = transport(async init => json(token(new Headers(init.headers).get('x-tenant-id')!)))
    expect((await qrCheckInService.getMemberQrToken())?.organizationName).toBe('STUVIN qr-studio-a')
    authService.setActiveTenantId('qr-studio-b')
    expect((await qrCheckInService.getMemberQrToken())?.organizationName).toBe('STUVIN qr-studio-b')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('does not return a cached token after a same-user server session replacement', async () => {
    const first = token(); transport(async () => json(first))
    await qrCheckInService.getMemberQrToken()
    vi.stubGlobal('fetch', vi.fn(async () => json({ ...snapshot, session: { id: 'qr-session-b' } })))
    await authService.refreshSession()
    const next = token()
    const send = transport(async () => json(next))
    expect((await qrCheckInService.getMemberQrToken())?.token).toBe(next.token)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('returns no cached QR and makes no request after logout', async () => {
    await qrCheckInService.getMemberQrToken()
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: true })))
    await authService.logout()
    const send = transport(async () => json(token()))
    expect(await qrCheckInService.getMemberQrToken()).toBeNull()
    expect(send).not.toHaveBeenCalled(); expect(qrCheckInService.getRemainingSeconds()).toBe(0)
  })
  it('clear aborts a pending request and prevents a late response from repopulating cache', async () => {
    const response = deferred<Response>(), value = token()
    const send = transport(async () => response.promise)
    const request = qrCheckInService.getMemberQrToken()
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    qrCheckInService.clear(); response.resolve(json(value))
    expect(await request).toBeNull(); expect(qrCheckInService.getRemainingSeconds()).toBe(0)
  })
  it('keeps the replacement single-flight owned when an earlier cleared request settles', async () => {
    const old = deferred<Response>(), current = deferred<Response>(); let calls = 0
    const send = transport(async () => ++calls === 1 ? old.promise : current.promise)
    const a = qrCheckInService.getMemberQrToken(); let b: ReturnType<typeof qrCheckInService.getMemberQrToken> | undefined
    try {
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
      qrCheckInService.clear()
      b = qrCheckInService.getMemberQrToken(); await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
      old.resolve(json(token())); expect(await a).toBeNull()
      const c = qrCheckInService.getMemberQrToken()
      current.resolve(json(token())); expect(await b).not.toBeNull(); expect(await c).toEqual(await b)
      expect(send).toHaveBeenCalledTimes(2)
    } finally {
      old.resolve(json(token())); current.resolve(json(token())); await Promise.allSettled([a, b])
    }
  })
  it('does not expose a previous token after a forced refresh fails', async () => {
    transport(async () => json(token())); await qrCheckInService.getMemberQrToken()
    const send = transport(async () => json({ error: 'Access revoked' }, 403))
    expect(await qrCheckInService.getMemberQrToken(true)).toBeNull()
    expect(await qrCheckInService.getMemberQrToken()).toBeNull()
    expect(send).toHaveBeenCalledTimes(2); expect(qrCheckInService.getRemainingSeconds()).toBe(0)
  })
  it.each(['expires-invalid', 'expired', 'ttl-zero', 'ttl-too-long', 'expiry-too-long', 'too-short', 'issued-future', 'wrong-studio', 'wrong-viewer', 'wrong-session', 'missing-profile'])('rejects malformed, mismatched or stale %s metadata without inventing a TTL', async kind => {
    const value = token()
    if (kind === 'expires-invalid') value.expiresAt = 'not-a-date'
    if (kind === 'expired') value.expiresAt = new Date(Date.now() - 1).toISOString()
    if (kind === 'ttl-zero') value.ttlSeconds = 0
    if (kind === 'ttl-too-long') value.ttlSeconds = 3600
    if (kind === 'expiry-too-long') value.expiresAt = new Date(Date.now() + 3600000).toISOString()
    if (kind === 'too-short') { value.issuedAt = new Date(Date.now() - 87000).toISOString(); value.expiresAt = new Date(Date.now() + 3000).toISOString() }
    if (kind === 'issued-future') { value.issuedAt = new Date(Date.now() + 60000).toISOString(); value.expiresAt = new Date(Date.now() + 150000).toISOString() }
    if (kind === 'wrong-studio') value.organizationId = 'foreign-studio'
    if (kind === 'wrong-viewer') value.viewerUserId = 'foreign-viewer'
    if (kind === 'wrong-session') value.viewerSessionId = 'foreign-session'
    if (kind === 'missing-profile') value.customerProfileId = ''
    transport(async () => json(value))
    expect(await qrCheckInService.getMemberQrToken()).toBeNull()
    expect(qrCheckInService.getRemainingSeconds()).toBe(0)
  })
  it('uses zero for an invalid expiry and never renders NaN seconds', () => {
    expect(qrCheckInService.getRemainingSeconds('not-a-date')).toBe(0)
  })
})
