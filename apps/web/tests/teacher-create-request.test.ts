import { describe, expect, it } from 'vitest'
import { TeacherCreateRequests, teacherCreateStorageKey } from '../lib/teacher-create-request'
import { parseTeacherCreateInput, type TeacherCreateResult } from '../lib/teacher-create-contract'
import type { TeacherListScope } from '../lib/teacher-list-scope'

// Actual controller/storage scheduling with declared fetch DTO doubles. No HTTP, DB, login or React DOM proof.
const scope: TeacherListScope = { organizationId: 'org-a', viewerUserId: 'user-a', viewerSessionId: 'session-a', origin: 'https://studio.example.invalid' }
const key = '11111111-1111-4111-8111-111111111111', anotherKey = '22222222-2222-4222-8222-222222222222'
const raw = { fullName: '  STUVIN   teacher  ', email: ' PERSON@EXAMPLE.INVALID ', phone: ' 0900 ', notes: ' Draft\nnotes ', specialties: [' Yoga ', 'Pilates', 'Yoga'] }
const input = parseTeacherCreateInput(raw)
const result = (organizationId = scope.organizationId): TeacherCreateResult => ({ id: 'teacher-a', organizationId, ...input, status: 'ACTIVE', bio: input.notes, staffProfileId: 'staff-a', defaultPayRate: '-', appointmentPriceLevel: '-', classCount: 0, appointmentCount: 0, createdAt: '2026-11-17T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z' })
function memory() {
  const map = new Map<string, string>()
  return { map, failGet: false, failSet: false, failRemove: false,
    getItem(key: string) { if (this.failGet) throw new Error('Declared get failure'); return map.get(key) ?? null },
    setItem(key: string, value: string) { if (this.failSet) throw new Error('Declared set failure'); map.set(key, value) },
    removeItem(key: string) { if (this.failRemove) throw new Error('Declared remove failure'); map.delete(key) },
  }
}
function held<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
function fixture(fetcher?: typeof fetch, storage = memory(), currentScope = scope) {
  const gate = held<Response>(), calls: Array<{ url: string; init: RequestInit | undefined }> = [], applied: TeacherCreateResult[] = []
  let keyCalls = 0
  const requests = new TeacherCreateRequests(currentScope, { storage: () => storage, uuid: () => (++keyCalls === 1 ? key : anotherKey),
    fetcher: (url, init) => { calls.push({ url: String(url), init }); return fetcher ? fetcher(url, init) : gate.promise } })
  requests.applied = row => { applied.push(row) }
  requests.setAllowed(true); requests.activate(); requests.restore()
  return { requests, storage, gate, calls, applied, keyCalls: () => keyCalls }
}

describe('Teacher CREATE durable exact-scope controller', () => {
  it('uses the shared canonical payload and closes the synchronous duplicate-submit gap', async () => {
    const f = fixture(), pending = f.requests.submit(raw)
    await f.requests.submit({ fullName: 'A different edited form' })
    expect(f.calls).toHaveLength(1); expect(f.keyCalls()).toBe(1)
    expect(f.requests.state.phase).toBe('PENDING')
    expect(f.calls[0]!.url).toBe(scope.origin + '/api/teachers')
    expect(f.calls[0]!.init).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': key, 'x-stuvin-expected-organization-id': scope.organizationId,
      'x-stuvin-expected-user-id': scope.viewerUserId, 'x-stuvin-expected-session-id': scope.viewerSessionId,
    } })
    expect(JSON.parse(f.calls[0]!.init!.body as string)).toEqual(input)
    expect(f.storage.map.size).toBe(1)
    f.gate.resolve(Response.json({ data: result() }, { status: 201 })); await pending
    expect(f.applied).toEqual([result()]); expect(f.storage.map.size).toBe(0)
    expect(f.requests.state.appliedSequence).toBe(1)
  })
  it('recovers a lost acknowledgement using the frozen payload/key even after the form caller changes input', async () => {
    let attempt = 0
    const f = fixture(async () => { if (++attempt === 1) throw new TypeError('Declared lost acknowledgement'); return Response.json({ data: result() }) })
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('UNCERTAIN')
    await f.requests.submit({ fullName: 'Changed form must not create a new intent' })
    expect(f.calls).toHaveLength(1)
    await f.requests.recover()
    expect(f.calls).toHaveLength(2); expect(f.calls[1]!.init?.body).toBe(f.calls[0]!.init?.body)
    expect(f.calls[1]!.init?.headers).toEqual(f.calls[0]!.init?.headers)
    expect(f.applied).toHaveLength(1); expect(f.storage.map.size).toBe(0)
  })
  it('restores after reload/session renewal without implicit POST and uses fresh actual session selectors for explicit recovery', async () => {
    const first = fixture(async () => { throw new TypeError('Declared lost ACK') })
    await first.requests.submit(raw); first.requests.deactivate()
    const renewed = fixture(async () => Response.json({ data: result() }), first.storage, { ...scope, viewerSessionId: 'session-renewed' })
    expect(renewed.calls).toHaveLength(0); expect(renewed.requests.state.phase).toBe('UNCERTAIN')
    await renewed.requests.recover()
    expect(renewed.calls).toHaveLength(1)
    expect(renewed.calls[0]!.init?.headers).toMatchObject({ 'Idempotency-Key': key, 'x-stuvin-expected-session-id': 'session-renewed' })
    expect(renewed.applied).toHaveLength(1)
  })
  it.each(['http', 'network'] as const)('does not resurrect a cleared A journal after A→B→A and a late old %s failure', async failure => {
    const oldA = fixture(), oldPending = oldA.requests.submit(raw)
    oldA.requests.deactivate()
    expect(oldA.calls[0]!.init?.signal?.aborted).toBe(true)
    const b = fixture(undefined, oldA.storage, { ...scope, viewerUserId: 'user-b' })
    expect(b.requests.state.intent).toBeNull(); expect(b.calls).toHaveLength(0)
    b.requests.deactivate()
    const newA = fixture(async () => Response.json({ data: result() }), oldA.storage)
    await newA.requests.recover()
    expect(oldA.storage.map.size).toBe(0)
    if (failure === 'http') oldA.gate.resolve(Response.json({ error: 'Declared error' }, { status: 500 }))
    else oldA.gate.reject(new TypeError('Late old network failure'))
    await oldPending
    expect(oldA.storage.map.size).toBe(0); expect(oldA.applied).toHaveLength(0); expect(newA.applied).toHaveLength(1)
  })
  it('separates tenant, actor and origin restoration slots while retaining the known prior request', async () => {
    const f = fixture(async () => { throw new TypeError('Declared uncertainty') })
    await f.requests.submit(raw)
    const saved = [...f.storage.map.entries()]
    for (const other of [{ ...scope, organizationId: 'org-b' }, { ...scope, viewerUserId: 'user-b' }, { ...scope, origin: 'https://other.example.invalid' }]) {
      const next = fixture(undefined, f.storage, other)
      expect(next.requests.state.intent).toBeNull(); expect(next.calls).toHaveLength(0)
    }
    expect([...f.storage.map.entries()]).toEqual(saved)
  })
  it('allows explicit editing only after a first authoritative rejection, clearing the old key before a new intent', async () => {
    const f = fixture(async () => Response.json({ error: 'Quota full', code: 'TEACHER_CREATE_QUOTA_EXCEEDED' }, { status: 409 }))
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('REJECTED')
    expect(f.requests.editRejected()).toEqual(input)
    expect(f.storage.map.size).toBe(0); expect(f.calls).toHaveLength(1)
    await f.requests.submit({ fullName: 'Changed teacher' })
    expect(f.calls).toHaveLength(2)
    expect(f.calls[1]!.init?.headers).toMatchObject({ 'Idempotency-Key': anotherKey })
  })
  it('keeps uncertainty sticky when replay later encounters a controlled quota denial', async () => {
    let attempt = 0
    const f = fixture(async () => { if (++attempt === 1) throw new TypeError('Lost ACK'); return Response.json({ error: 'Quota full', code: 'TEACHER_CREATE_QUOTA_EXCEEDED' }, { status: 409 }) })
    await f.requests.submit(raw); await f.requests.recover()
    expect(f.requests.state.phase).toBe('UNCERTAIN'); expect(f.requests.editRejected()).toBeNull()
    expect(f.storage.map.size).toBe(1)
    const restored = fixture(undefined, f.storage)
    expect(restored.requests.state.phase).toBe('UNCERTAIN')
  })
  it('always retains a command conflict as unresolved', async () => {
    const f = fixture(async () => Response.json({ error: 'Conflict', code: 'TEACHER_CREATE_COMMAND_CONFLICT' }, { status: 409 }))
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('UNCERTAIN'); expect(f.requests.editRejected()).toBeNull(); expect(f.storage.map.size).toBe(1)
  })
  it('does not treat a malformed negative receipt as authoritative permission to replace the request', async () => {
    const f = fixture(async () => Response.json({ code: 'TEACHER_CREATE_QUOTA_EXCEEDED' }, { status: 409 }))
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('UNCERTAIN'); expect(f.requests.editRejected()).toBeNull()
  })
  it.each(['missing-data', 'invalid-json', 'foreign', 'different-intent', 'accepted-only'] as const)('does not claim success for %s acknowledgement', async kind => {
    const f = fixture(async () => {
      if (kind === 'missing-data') return Response.json({})
      if (kind === 'invalid-json') return new Response('not JSON')
      if (kind === 'foreign') return Response.json({ data: result('org-foreign') })
      if (kind === 'different-intent') return Response.json({ data: { ...result(), fullName: 'Another teacher' } })
      return Response.json({ data: result() }, { status: 202 })
    })
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('UNCERTAIN'); expect(f.applied).toHaveLength(0); expect(f.storage.map.size).toBe(1)
  })
  it('does not send if durable storage fails and preserves malformed recovery bytes', async () => {
    const storage = memory(), f = fixture(undefined, storage)
    storage.failSet = true
    await f.requests.submit(raw)
    expect(f.calls).toHaveLength(0); expect(f.requests.state.phase).toBe('BLOCKED')
    storage.failSet = false; storage.map.set(teacherCreateStorageKey(scope), '{malformed')
    f.requests.restore(); await f.requests.submit(raw)
    expect(f.calls).toHaveLength(0); expect(storage.map.get(teacherCreateStorageKey(scope))).toBe('{malformed')
  })
  it('verifies that the storage write persisted before issuing HTTP', async () => {
    const storage = memory(), f = fixture(undefined, storage)
    storage.setItem = () => {}
    await f.requests.submit(raw)
    expect(f.calls).toHaveLength(0); expect(f.requests.state.phase).toBe('BLOCKED')
  })
  it('treats timeout as uncertain, keeping the exact request instead of an automatic retry', async () => {
    const storage = memory()
    let calls = 0
    const requests = new TeacherCreateRequests(scope, { storage: () => storage, uuid: () => key, timeoutMs: 1,
      fetcher: async (_url, init) => { calls++; return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Declared timeout', 'AbortError')), { once: true })) } })
    requests.setAllowed(true); requests.activate(); requests.restore()
    await requests.submit(raw)
    expect(calls).toBe(1); expect(requests.state.phase).toBe('UNCERTAIN')
    expect(requests.state.intent).toEqual({ commandKey: key, input }); expect(storage.map.size).toBe(1)
  })
  it('blocks a new create after successful HTTP when local cleanup fails, then completes locally without another POST', async () => {
    const storage = memory(), f = fixture(async () => Response.json({ data: result() }), storage)
    storage.failRemove = true
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('CONFIRMED'); expect(f.applied).toHaveLength(0)
    await f.requests.submit(raw)
    expect(f.calls).toHaveLength(1)
    storage.failRemove = false; f.requests.completeConfirmed(); f.requests.completeConfirmed()
    expect(f.calls).toHaveLength(1); expect(f.applied).toHaveLength(1); expect(storage.map.size).toBe(0)
  })
  it('suppresses old-scope successful feedback and leaves its durable request for explicit recovery', async () => {
    const f = fixture(), pending = f.requests.submit(raw)
    const saved = f.storage.map.get(teacherCreateStorageKey(scope))
    f.requests.deactivate(); f.gate.resolve(Response.json({ data: result() })); await pending
    expect(f.applied).toHaveLength(0)
    expect(f.storage.map.get(teacherCreateStorageKey(scope))).toBe(saved)
  })
  it('blocks sends without write authority and preserves pending intent through permission loss', async () => {
    const f = fixture()
    f.requests.setAllowed(false); await f.requests.submit(raw); expect(f.calls).toHaveLength(0)
    f.requests.setAllowed(true); const pending = f.requests.submit(raw)
    f.requests.setAllowed(false); expect(f.calls[0]!.init?.signal?.aborted).toBe(true)
    f.requests.setAllowed(true); f.gate.resolve(Response.json({ data: result() })); await pending
    expect(f.applied).toHaveLength(0); expect(f.requests.state.phase).toBe('UNCERTAIN'); expect(f.storage.map.size).toBe(1)
  })
  it('does not turn an acknowledged commit into uncertainty if a presentation callback throws', async () => {
    const f = fixture(async () => Response.json({ data: result() }))
    f.requests.applied = () => { throw new Error('Declared presentation failure') }
    await f.requests.submit(raw)
    expect(f.requests.state.phase).toBe('IDLE'); expect(f.storage.map.size).toBe(0); expect(f.requests.state.appliedSequence).toBe(1)
  })
  it('validates before allocating a key, saving storage or dispatching', async () => {
    const f = fixture()
    await f.requests.submit({ fullName: '' })
    expect(f.calls).toHaveLength(0); expect(f.keyCalls()).toBe(0); expect(f.storage.map.size).toBe(0)
    expect(f.requests.state.error).toBeTruthy()
  })
})
