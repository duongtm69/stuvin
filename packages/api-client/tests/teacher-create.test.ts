import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from '../src/index'

// Explicit HTTP transport doubles; no server, login, PostgreSQL or RLS execution.
const scope = { organizationId: 'org-a', viewerUserId: 'user-a', viewerSessionId: 'session-a' }
const key = '20000000-0000-4000-8000-000000000001'
const input = { fullName: 'STUVIN SDK Teacher', email: 'teacher@example.invalid' }
const teacher = { id: 'teacher-a', organizationId: 'org-a', ...input }
const reply = () => Response.json({ data: teacher }, { status: 201 })
afterEach(() => vi.unstubAllGlobals())

describe('Teacher CREATE scoped SDK transport', () => {
  it('replaces stale selector headers with the exact scope and preserves the command key', async () => {
    const calls: RequestInit[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { calls.push(init); return reply() }))
    const client = createApiClient({ baseUrl: 'https://api.example.invalid', getHeaders: () => ({
      'X-STUVIN-EXPECTED-ORGANIZATION-ID': 'old-org', 'X-Stuvin-Expected-User-Id': 'old-user',
      'X-STUVIN-EXPECTED-SESSION-ID': 'old-session',
    }) })
    await expect(client.teachers.create(input, key, { expectedScope: scope })).resolves.toEqual(teacher)
    expect(calls).toHaveLength(1)
    const init = calls[0]!, headers = new Headers(init.headers)
    expect(headers.get('x-stuvin-expected-organization-id')).toBe(scope.organizationId)
    expect(headers.get('x-stuvin-expected-user-id')).toBe(scope.viewerUserId)
    expect(headers.get('x-stuvin-expected-session-id')).toBe(scope.viewerSessionId)
    expect(headers.get('idempotency-key')).toBe(key)
    expect(init.method).toBe('POST'); expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual(input)
  })
  it('allows explicit retry with the same frozen command after an uncertain transport failure', async () => {
    const calls: RequestInit[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      calls.push(init)
      if (calls.length === 1) throw new TypeError('Declared lost response')
      return reply()
    }))
    const client = createApiClient({ baseUrl: 'https://api.example.invalid' })
    await expect(client.teachers.create(input, key, { expectedScope: scope })).rejects.toMatchObject({ status: 0 })
    expect(calls).toHaveLength(1)
    await expect(client.teachers.create(input, key, { expectedScope: { ...scope, viewerSessionId: 'renewed-session' } })).resolves.toEqual(teacher)
    expect(calls).toHaveLength(2)
    expect(calls.map(value => new Headers(value.headers).get('idempotency-key'))).toEqual([key, key])
    expect(calls[0]!.body).toBe(calls[1]!.body)
    expect(new Headers(calls[1]!.headers).get('x-stuvin-expected-session-id')).toBe('renewed-session')
  })
  it('keeps caller cancellation connected to the scoped CREATE request without replay', async () => {
    const caller = new AbortController()
    let markStarted!: () => void
    const started = new Promise<void>(resolve => { markStarted = resolve })
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      markStarted()
      return await new Promise<Response>((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }))
    })
    vi.stubGlobal('fetch', send)
    const pending = createApiClient({ baseUrl: 'https://api.example.invalid' }).teachers.create(input, key, { expectedScope: scope, signal: caller.signal })
    const assertion = expect(pending).rejects.toMatchObject({ status: 0 })
    await started; caller.abort(); await assertion
    expect(send).toHaveBeenCalledTimes(1)
  })
})
