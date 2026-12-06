import { afterEach, describe, expect, it } from 'vitest'
import { focusManager, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import { resolveTeacherListScope, teacherDrawerQueryKey, teacherListQueryKey, teacherListQueryOptions, visibleTeacherListRows, type TeacherListScope } from '../lib/teacher-list-scope'
import type { TeacherItem } from '../app/(dashboard)/teachers/teachers-client'

// Actual QueryClient/QueryObserver cache and scheduling. Declared DTO/fetch doubles only.
// No React mounting, browser, HTTP, auth/session, tenant RLS or PostgreSQL acceptance claim.
const scope: TeacherListScope = { organizationId: 'org-a', viewerUserId: 'user-a', viewerSessionId: 'session-a', origin: 'https://studio.example.invalid' }
const row = (organizationId = scope.organizationId): TeacherItem => ({ id: 'teacher-' + organizationId, organizationId, fullName: 'STUVIN declared query DTO', email: null, phone: null, status: 'ACTIVE', bio: null, specialties: [], notes: null, defaultPayRate: '-', appointmentPriceLevel: '-', classCount: 0, appointmentCount: 0, createdAt: '2026-11-17T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z' })
const clients: QueryClient[] = []
function client() {
  const value = new QueryClient({ defaultOptions: { queries: { staleTime: 120_000, gcTime: 300_000, retry: 3 } } })
  clients.push(value); return value
}
function held<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(ready => { resolve = ready }); return { promise, resolve } }
afterEach(() => { for (const value of clients.splice(0)) value.clear(); focusManager.setFocused(undefined); onlineManager.setOnline(true) })

describe('Teacher list exact-scope QueryClient regression coverage', () => {
  it('requires matching identity, actual user/session, origin and team.read before resolving a list scope', () => {
    const identity = { organizationId: scope.organizationId, viewerUserId: scope.viewerUserId }, session = { userId: scope.viewerUserId, sessionId: scope.viewerSessionId }
    expect(resolveTeacherListScope(identity, session, scope.origin, true)).toEqual(scope)
    for (const value of [resolveTeacherListScope(null, session, scope.origin, true), resolveTeacherListScope(identity, null, scope.origin, true), resolveTeacherListScope(identity, { ...session, userId: 'other-user' }, scope.origin, true), resolveTeacherListScope(identity, { ...session, sessionId: '' }, scope.origin, true), resolveTeacherListScope(identity, session, null, true), resolveTeacherListScope(identity, session, scope.origin, false), resolveTeacherListScope(identity, session, scope.origin + '/path', true)]) expect(value).toBeNull()
  })
  it('keeps org/user/session/origin entries separate without breaking list/drawer invalidation prefixes', async () => {
    const value = client(), key = teacherListQueryKey(scope)
    value.setQueryData(key, { data: [row()] })
    for (const other of [{ ...scope, organizationId: 'org-b' }, { ...scope, viewerUserId: 'user-b' }, { ...scope, viewerSessionId: 'session-b' }, { ...scope, origin: 'https://another.example.invalid' }]) {
      expect(value.getQueryData(teacherListQueryKey(other))).toBeUndefined()
      expect(teacherDrawerQueryKey(other, 'teacher-a')).not.toEqual(teacherDrawerQueryKey(scope, 'teacher-a'))
    }
    expect(key[0]).toBe('teachers'); expect(teacherDrawerQueryKey(scope, 'teacher-a').slice(0, 2)).toEqual(['teacher', 'teacher-a'])
    await value.invalidateQueries({ queryKey: ['teachers'] })
    expect(value.getQueryState(key)?.isInvalidated).toBe(true)
  })
  it('never adopts the old unscoped cache even when global defaults keep it fresh', async () => {
    const value = client(), gate = held<Response>()
    value.setQueryData(['teachers'], { data: [row('org-old')] })
    const options = teacherListQueryOptions<TeacherItem>(scope, () => gate.promise), observer = new QueryObserver(value, options), stop = observer.subscribe(() => {})
    try {
      expect(visibleTeacherListRows(scope, observer.getCurrentResult())).toEqual([])
      gate.resolve(Response.json({ data: [row()] })); await value.fetchQuery(options)
      expect(visibleTeacherListRows(scope, observer.getCurrentResult())).toEqual([row()])
    } finally { stop() }
  })
  it('withholds retained rows while fetching and after403 even though QueryClient still has the prior data', async () => {
    const value = client(), gate = held<Response>(), key = teacherListQueryKey(scope)
    value.setQueryData(key, { data: [row()] })
    let calls = 0
    const pending = value.fetchQuery(teacherListQueryOptions<TeacherItem>(scope, () => { calls++; return gate.promise }))
    expect(value.getQueryState(key)?.fetchStatus).toBe('fetching')
    expect(value.getQueryState(key)?.data).toEqual({ data: [row()] })
    expect(visibleTeacherListRows(scope, value.getQueryState<{ data: TeacherItem[] }>(key)!)).toEqual([])
    gate.resolve(Response.json({ error: 'Declared permission revocation' }, { status: 403 }))
    await expect(pending).rejects.toThrow()
    expect(value.getQueryState(key)?.data).toEqual({ data: [row()] })
    expect(visibleTeacherListRows(scope, value.getQueryState<{ data: TeacherItem[] }>(key)!)).toEqual([])
    expect(calls).toBe(1)
  })
  it('does not deliver a late A resolution into the observer now bound to B', async () => {
    const value = client(), a = held<Response>(), b = held<Response>(), other = { ...scope, organizationId: 'org-b', viewerUserId: 'user-b', viewerSessionId: 'session-b' }
    const aOptions = teacherListQueryOptions<TeacherItem>(scope, () => a.promise), bOptions = teacherListQueryOptions<TeacherItem>(other, () => b.promise)
    const observer = new QueryObserver(value, aOptions), stop = observer.subscribe(() => {})
    try {
      observer.setOptions(bOptions)
      a.resolve(Response.json({ data: [row()] })); await Promise.resolve(); await Promise.resolve()
      expect(visibleTeacherListRows(other, observer.getCurrentResult())).toEqual([])
      b.resolve(Response.json({ data: [row('org-b')] })); await value.fetchQuery(bOptions)
      expect(visibleTeacherListRows(other, observer.getCurrentResult())).toEqual([row('org-b')])
      expect(value.getQueryData(teacherListQueryKey(other))).toEqual({ data: [row('org-b')] })
    } finally { stop() }
  })
  it('passes all three expected selectors, exact origin/no-store and the abort signal consumed by QueryClient', () => {
    const value = client(), gate = held<Response>(), calls: Array<{ url: string; init: RequestInit | undefined }> = []
    const observer = new QueryObserver(value, teacherListQueryOptions<TeacherItem>(scope, (url, init) => { calls.push({ url: String(url), init }); return gate.promise }))
    const stop = observer.subscribe(() => {})
    expect(calls).toHaveLength(1); expect(calls[0]!.url).toBe(scope.origin + '/api/teachers')
    expect(calls[0]!.init?.cache).toBe('no-store')
    expect(calls[0]!.init?.headers).toEqual({ 'x-stuvin-expected-organization-id': scope.organizationId, 'x-stuvin-expected-user-id': scope.viewerUserId, 'x-stuvin-expected-session-id': scope.viewerSessionId })
    expect(calls[0]!.init?.signal?.aborted).toBe(false)
    stop(); expect(calls[0]!.init?.signal?.aborted).toBe(true)
    gate.resolve(Response.json({ data: [row()] }))
  })
  it.each(['focus', 'reconnect'] as const)('actually revalidates on %s and hides cached rows until the fresh200', async event => {
    const value = client(), gate = held<Response>(), started = held<void>()
    let calls = 0
    const options = teacherListQueryOptions<TeacherItem>(scope, async () => {
      calls++; if (calls === 1) return Response.json({ data: [row()] })
      started.resolve(); return gate.promise
    })
    value.mount()
    const observer = new QueryObserver(value, options), stop = observer.subscribe(() => {})
    try {
      await value.fetchQuery(options)
      expect(visibleTeacherListRows(scope, observer.getCurrentResult())).toEqual([row()])
      if (event === 'focus') { focusManager.setFocused(false); focusManager.setFocused(true) }
      else { onlineManager.setOnline(false); onlineManager.setOnline(true) }
      await started.promise
      expect(calls).toBe(2); expect(observer.getCurrentResult().fetchStatus).toBe('fetching')
      expect(value.getQueryData(teacherListQueryKey(scope))).toEqual({ data: [row()] })
      expect(visibleTeacherListRows(scope, observer.getCurrentResult())).toEqual([])
      gate.resolve(Response.json({ data: [row()] })); await value.fetchQuery(options)
      expect(visibleTeacherListRows(scope, observer.getCurrentResult())).toEqual([row()])
    } finally { stop(); value.unmount() }
  })
  it.each([{ data: [row('org-foreign')] }, { data: [row(), row('org-foreign')] }, { data: null }, {}])('rejects malformed/foreign declared DTO before caching (%j)', async body => {
    const value = client(), options = teacherListQueryOptions<TeacherItem>(scope, async () => Response.json(body))
    await expect(value.fetchQuery(options)).rejects.toThrow('Danh sách giáo viên không khớp studio hiện tại.')
    expect(value.getQueryData(options.queryKey)).toBeUndefined()
  })
})
