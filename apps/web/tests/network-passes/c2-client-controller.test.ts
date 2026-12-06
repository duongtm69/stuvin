import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { C2ClientController, c2ExpectedHeaders, c2IdentityKey, c2RenderKey, c2StorageKey, type C2ClientDependencies, type C2ClientIntent, type C2ClientScope, type C2JournalStorage, type C2Pending } from '../../components/network-passes/c2-client-controller'

/** Scheduling tests use declared fetch/receipt DTO doubles. No HTTP, React, auth or PostgreSQL proof. */
const scope = { origin: 'https://studio.example.invalid', organizationId: 'studio-a', actorId: 'actor-a', sessionId: 'session-a' }
const intent: C2ClientIntent = { operation: 'SAVE_CONFIG', passId: 'pass-a', payload: { expectedConfigVersion: 0, targets: [] } }
const key = '97f48f5b-1eb2-4da8-8bf9-4d3a4c92dd62'
const digest = async (text: string) => createHash('sha256').update(text).digest('hex')
class Storage implements C2JournalStorage {
  values = new Map<string, string>(); failWrite = false; failRemove = false
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { if (this.failWrite) throw Error('WRITE_FAILED'); this.values.set(key, value) }
  removeItem(key: string) { if (this.failRemove) throw Error('REMOVE_FAILED'); this.values.delete(key) }
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (value: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const receipt = (pending: C2Pending) => ({ commandKey: pending.commandKey, localIntentHash: pending.localIntentHash, operation: pending.intent.operation, passId: pending.intent.passId, organizationId: pending.owner.organizationId, actorId: pending.owner.actorId })
type Receipt = ReturnType<typeof receipt>
function harness(storage = new Storage(), owner: C2ClientScope = scope, overrides: Partial<C2ClientDependencies<Receipt>> = {}) {
  const calls: Array<{ endpoint: string; init: RequestInit }> = []
  const dependencies: C2ClientDependencies<Receipt> = {
    storage, uuid: () => key, canonicalize: value => JSON.stringify(value), digest, verifySession: async () => true,
    request: (pending, current) => ({ endpoint: `/api/networks/passes/${pending.intent.passId}/eligibility`, body: { ...pending.intent, commandKey: pending.commandKey, expectedScope: { organizationId: current.organizationId, actorId: current.actorId, sessionId: current.sessionId } } }),
    lookup: pending => `/api/networks/passes/${pending.intent.passId}/commands/${pending.commandKey}`,
    readReceipt: (raw, pending) => { if (JSON.stringify(raw) !== JSON.stringify(receipt(pending))) throw Error('RECEIPT_INVALID'); return raw as Receipt },
    fetch: async (url, init) => { calls.push({ endpoint: String(url), init: init! }); const saved = JSON.parse(storage.getItem(c2StorageKey(owner))!) as C2Pending; return Response.json({ data: receipt(saved) }) }, ...overrides,
  }
  const controller = new C2ClientController(owner, dependencies); controller.setAllowed(true)
  return { controller, dependencies, storage, calls }
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('STUVIN C2 durable controller scheduling', () => {
  it('separates origin/organization/actor while allowing explicit session-renewal recovery', () => {
    for (const delta of [{ origin: 'https://other.example.invalid' }, { organizationId: 'studio-b' }, { actorId: 'actor-b' }]) expect(c2IdentityKey({ ...scope, ...delta })).not.toBe(c2IdentityKey(scope))
    expect(c2StorageKey({ ...scope, sessionId: 'renewed' })).toBe(c2StorageKey(scope))
    expect(c2RenderKey({ ...scope, sessionId: 'renewed' })).not.toBe(c2RenderKey(scope))
  })
  it('persists key/hash/immutable intent before POST and synchronously rejects a double submit', async () => {
    const pause = deferred<string>(), h = harness(undefined, scope, { digest: () => pause.promise })
    await h.controller.restore()
    const changed = structuredClone(intent), one = h.controller.submit(changed), two = h.controller.submit(intent)
    ;(changed.payload as { targets: unknown[] }).targets.push('late-edit')
    expect(h.calls).toHaveLength(0); pause.resolve(await digest(JSON.stringify(intent)))
    await Promise.all([one, two]); expect(h.calls).toHaveLength(1)
    const body = JSON.parse(h.calls[0]!.init.body as string)
    expect(body.payload.targets).toEqual([]); expect(body.commandKey).toBe(key)
    expect(h.controller.getSnapshot().phase).toBe('RECORDED'); expect(h.storage.values.size).toBe(0)
  })
  it('does not send when durable storage rejects the intent', async () => {
    const h = harness(); await h.controller.restore(); h.storage.failWrite = true
    await h.controller.submit(intent); expect(h.calls).toHaveLength(0); expect(h.controller.getSnapshot().phase).toBe('BLOCKED')
  })
  it('fails closed for corrupt storage, wrong owner, changed bytes and changed hash', async () => {
    const source = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await source.controller.restore(); await source.controller.submit(intent)
    const original = JSON.parse(source.storage.getItem(c2StorageKey(scope))!) as C2Pending
    for (const value of ['{', JSON.stringify({ ...original, owner: { ...original.owner, organizationId: 'studio-b' } }), JSON.stringify({ ...original, canonicalIntent: '{}' }), JSON.stringify({ ...original, localIntentHash: '0'.repeat(64) })]) {
      const storage = new Storage(); storage.setItem(c2StorageKey(scope), value); const h = harness(storage); await h.controller.restore()
      expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); await h.controller.submit(intent); expect(h.calls).toHaveLength(0)
    }
  })
  it('retains a lost-ACK key/body/hash through close/reopen and reload without automatic POST', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const bytes = h.storage.getItem(c2StorageKey(scope)); h.controller.deactivate()
    const reopened = harness(h.storage); await reopened.controller.restore(); expect(reopened.calls).toHaveLength(0); expect(reopened.controller.getSnapshot().phase).toBe('UNCERTAIN')
    expect(reopened.storage.getItem(c2StorageKey(scope))).toBe(bytes)
    await reopened.controller.recover('REPLAY'); expect(reopened.calls).toHaveLength(1)
    expect(JSON.parse(reopened.calls[0]!.init.body as string).commandKey).toBe(key); expect(reopened.controller.getSnapshot().phase).toBe('RECORDED')
  })
  it('looks up the saved key with GET, all3 fresh selectors, no body, and no implicit replay', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent); h.controller.deactivate()
    const next = harness(h.storage, { ...scope, sessionId: 'session-renewed' }); await next.controller.restore(); expect(next.calls).toHaveLength(0)
    await next.controller.recover('LOOKUP'); const call = next.calls[0]!
    expect(call.endpoint.endsWith(`/commands/${key}`)).toBe(true); expect(call.init.method).toBe('GET'); expect(call.init.body).toBeUndefined()
    expect(call.init.headers).toEqual(c2ExpectedHeaders({ ...scope, sessionId: 'session-renewed' })); expect(call.init.cache).toBe('no-store'); expect(call.init.credentials).toBe('same-origin')
  })
  it('renews only expected session selectors on explicit replay without changing key or business hash', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const old = h.controller.getSnapshot().pending!; h.controller.deactivate()
    const next = harness(h.storage, { ...scope, sessionId: 'session-renewed' }); await next.controller.restore()
    expect(next.controller.getSnapshot().pending!.localIntentHash).toBe(old.localIntentHash)
    await next.controller.recover('REPLAY'); const body = JSON.parse(next.calls[0]!.init.body as string)
    expect(body.commandKey).toBe(old.commandKey); expect(body.payload).toEqual(old.intent.payload); expect(body.expectedScope.sessionId).toBe('session-renewed')
  })
  it('retains uncertain intent after every later controlled rejection, including conflict/permission/OCC', async () => {
    const h = harness(undefined, scope, { canRelease: () => true, fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const bytes = h.storage.getItem(c2StorageKey(scope))
    h.dependencies.fetch = async () => Response.json({ code: 'DECLARED_REJECTION' }, { status: 409 })
    await h.controller.recover('REPLAY'); expect(h.storage.getItem(c2StorageKey(scope))).toBe(bytes); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN')
  })
  it('blocks new intent after receipt cleanup failure even if the response succeeded', async () => {
    const h = harness(); await h.controller.restore(); h.storage.failRemove = true; await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.controller.getSnapshot().pending).not.toBeNull(); expect(h.storage.values.size).toBe(1)
    await h.controller.submit({ ...intent, passId: 'pass-b' }); expect(h.calls).toHaveLength(1)
  })
  it('retains the journal for malformed/mismatched success receipts', async () => {
    const h = harness(undefined, scope, { fetch: async () => Response.json({ data: { ...receipt(JSON.parse(h.storage.getItem(c2StorageKey(scope))!)), actorId: 'actor-b' } }) })
    await h.controller.restore(); await h.controller.submit(intent); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN'); expect(h.storage.values.size).toBe(1)
  })
  it('aborts scope-departed fetch and suppresses late receipt/cleanup', async () => {
    const reply = deferred<Response>(); let signal: AbortSignal | undefined
    const h = harness(undefined, scope, { fetch: async (_, init) => { signal = init!.signal!; return reply.promise } }); await h.controller.restore(); const request = h.controller.submit(intent); await flush()
    const bytes = h.storage.getItem(c2StorageKey(scope)); h.controller.deactivate(); expect(signal!.aborted).toBe(true)
    reply.resolve(Response.json({ data: receipt(JSON.parse(bytes!)) })); await request
    expect(h.storage.getItem(c2StorageKey(scope))).toBe(bytes); expect(h.controller.getSnapshot().receipt).toBeNull()
  })
  it('does not resurrect A journal after A→B→A explicit recovery and old A late failure', async () => {
    const reply = deferred<Response>(); const oldA = harness(undefined, scope, { fetch: () => reply.promise }); await oldA.controller.restore(); const request = oldA.controller.submit(intent); await flush(); oldA.controller.deactivate()
    const b = harness(oldA.storage, { ...scope, organizationId: 'studio-b' }); await b.controller.restore(); b.controller.deactivate()
    const renewedA = harness(oldA.storage, { ...scope, sessionId: 'renewed-a' }); await renewedA.controller.restore(); await renewedA.controller.recover('REPLAY')
    expect(oldA.storage.values.size).toBe(0); reply.reject(Error('late failure')); await request
    expect(oldA.storage.values.size).toBe(0); expect(renewedA.controller.getSnapshot().phase).toBe('RECORDED')
  })
  it('verifies current session before send and leaves durable intent recoverable on expiry', async () => {
    const h = harness(undefined, scope, { verifySession: async () => false }); await h.controller.restore(); await h.controller.submit(intent)
    expect(h.calls).toHaveLength(0); expect(h.storage.values.size).toBe(1); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN')
  })
  it('read-only authority can lookup but cannot submit or replay a pending command', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent); h.controller.deactivate()
    const next = harness(h.storage); next.controller.setAllowed(true, false); await next.controller.restore(); await next.controller.submit(intent); await next.controller.recover('REPLAY'); expect(next.calls).toHaveLength(0)
    await next.controller.recover('LOOKUP'); expect(next.calls).toHaveLength(1)
  })
  it('does not stall restore across Strict Mode deactivate/reactivate while digest is pending', async () => {
    const source = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await source.controller.restore(); await source.controller.submit(intent)
    const hash = deferred<string>(), next = harness(source.storage, scope, { digest: () => hash.promise })
    const first = next.controller.restore(); next.controller.deactivate(); next.controller.activate(); void next.controller.restore(); hash.resolve(await digest(JSON.stringify(intent))); await first; await flush()
    expect(next.controller.getSnapshot().phase).toBe('UNCERTAIN'); expect(next.calls).toHaveLength(0)
  })
  it('requires explicit edit after a first definitive rejection before generating a new intent', async () => {
    let calls = 0
    const h = harness(undefined, scope, { canRelease: (status, body) => status === 409 && (body as { definitiveRejection?: unknown }).definitiveRejection === true,
      fetch: async () => { calls++; return Response.json({ code: 'NETWORK_PASS_C2_CONFIG_CHANGED', definitiveRejection: true }, { status: 409 }) } })
    await h.controller.restore(); await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('REJECTED'); expect(h.storage.values.size).toBe(0)
    await h.controller.submit(intent); expect(calls).toBe(1)
    h.controller.editRejected(); expect(h.controller.getSnapshot().phase).toBe('IDLE'); expect(calls).toBe(1)
    await h.controller.submit(intent); expect(calls).toBe(2)
  })
  it('fails closed if first definitive rejection cannot clear its journal', async () => {
    const h = harness(undefined, scope, { canRelease: () => true, fetch: async () => Response.json({ code: 'NETWORK_PASS_C2_CONFIG_CHANGED', definitiveRejection: true }, { status: 409 }) })
    await h.controller.restore(); h.storage.failRemove = true; await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.storage.values.size).toBe(1)
  })

})
