import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from '../src/index'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const baseUrl = 'https://api.example.invalid'
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('HTTP lifecycle using explicit transport doubles', () => {
  it('returns an invalid-password error without refreshing or logging out the current session', async () => {
    const refreshToken = vi.fn(), onUnauthenticated = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => json({ code: 'INVALID_PASSWORD', error: 'Incorrect password' }, 400)))
    const client = createApiClient({ baseUrl, refreshToken, onUnauthenticated })
    await expect(client.mobile.requestAccountDeletion('incorrect-password')).rejects.toMatchObject({ status: 400, rawCode: 'INVALID_PASSWORD', code: 'VALIDATION_ERROR' })
    expect(refreshToken).not.toHaveBeenCalled()
    expect(onUnauthenticated).not.toHaveBeenCalled()
  })
  it('does not send headers resolved after the account or studio changes', async () => {
    let context = 1
    const headers = deferred<Record<string, string>>()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient({ baseUrl, getContextVersion: () => context, getHeaders: () => headers.promise })
    const request = client.mobile.profileSummary()
    context = 2; headers.resolve({ Cookie: 'old-account' })
    await expect(request).rejects.toMatchObject({ code: 'NETWORK_UNAVAILABLE' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each([false, true])('does not replay or log out a new context after an old refresh settles (reject=%s)', async reject => {
    let context = 1
    const refresh = deferred<boolean>()
    const started = deferred<void>()
    const onUnauthenticated = vi.fn()
    const fetch = vi.fn(async () => json({ error: 'expired' }, 401))
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient({ baseUrl, getContextVersion: () => context, refreshToken: () => { started.resolve(); return refresh.promise }, onUnauthenticated })
    const result = client.mobile.profileSummary()
    await started.promise; context = 2
    if (reject) refresh.reject(new Error('Old refresh failed'))
    else refresh.resolve(true)
    await expect(result).rejects.toMatchObject({ code: 'NETWORK_UNAVAILABLE' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(onUnauthenticated).not.toHaveBeenCalled()
  })
  it('gives a new context its own refresh while an old refresh is pending', async () => {
    let context = 1
    const first = deferred<boolean>(), firstStarted = deferred<void>()
    const refreshToken = vi.fn().mockImplementationOnce(() => { firstStarted.resolve(); return first.promise }).mockResolvedValueOnce(true)
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>
      return json({ success: true }, headers.Context === '2' && refreshToken.mock.calls.length === 2 ? 200 : 401)
    }))
    const client = createApiClient({ baseUrl, getContextVersion: () => context, getHeaders: () => ({ Context: String(context) }), refreshToken })
    const old = client.mobile.profileSummary()
    await firstStarted.promise; context = 2
    await expect(client.mobile.profileSummary()).resolves.toEqual({ success: true })
    first.resolve(false)
    await expect(old).rejects.toMatchObject({ code: 'NETWORK_UNAVAILABLE' })
    expect(refreshToken).toHaveBeenCalledTimes(2)
  })
  it('shares same-context refresh and preserves the mutation idempotency key on replay', async () => {
    const refresh = deferred<boolean>(), started = deferred<void>()
    let refreshed = false
    const seen: RequestInit[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { seen.push(init); return json({ success: true }, refreshed ? 200 : 401) }))
    const refreshToken = vi.fn(() => { started.resolve(); return refresh.promise })
    const client = createApiClient({ baseUrl, getContextVersion: () => 1, refreshToken })
    const results = [client.portal.bookClass('class', { idempotencyKey: 'stable-one' }), client.portal.bookClass('class', { idempotencyKey: 'stable-two' })]
    await started.promise; refreshed = true; refresh.resolve(true)
    await Promise.all(results)
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(seen.map(init => (init.headers as Record<string, string>)['Idempotency-Key']).sort()).toEqual(['stable-one','stable-one','stable-two','stable-two'])
  })
  it.each(['caller', 'session', 'timeout'])('keeps %s cancellation active while the response body is still arriving', async source => {
    vi.useFakeTimers()
    const caller = new AbortController(), session = new AbortController(), started = deferred<void>()
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => ({
      status: 200, ok: true, headers: new Headers({ 'content-type': 'application/json' }),
      json: () => new Promise((_resolve, reject) => { started.resolve(); init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }) }),
    })))
    const client = createApiClient({ baseUrl, timeoutMs: 100, getSignal: () => session.signal })
    const result = client.mobile.profileSummary({ signal: caller.signal })
    const assertion = expect(result).rejects.toMatchObject({ code: 'NETWORK_UNAVAILABLE', status: 0 })
    await started.promise
    if (source === 'timeout') await vi.advanceTimersByTimeAsync(100)
    else (source === 'caller' ? caller : session).abort()
    await assertion
    expect(vi.getTimerCount()).toBe(0)
  })
  it('rejects stale body results even when a transport ignores abort', async () => {
    let context = 1
    const body = deferred<unknown>(), started = deferred<void>()
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: () => { started.resolve(); return body.promise } })))
    const client = createApiClient({ baseUrl, getContextVersion: () => context })
    const result = client.mobile.profileSummary()
    await started.promise; context = 2; body.resolve({ data: 'old account' })
    await expect(result).rejects.toMatchObject({ code: 'NETWORK_UNAVAILABLE' })
  })
})
