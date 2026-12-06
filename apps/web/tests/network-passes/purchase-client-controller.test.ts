import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { PurchaseClientController, purchaseExpectedHeaders, purchaseIdentityKey, purchaseRenderKey, purchaseStorageKey, type PurchaseClientDependencies, type PurchaseClientIntent, type PurchaseClientScope, type PurchaseJournalStorage, type PurchasePending } from '../../components/network-passes/purchase-client-controller'

/** Scheduling tests use declared fetch/receipt DTO doubles. No HTTP, React, auth or PostgreSQL proof. */
const scope = { origin: 'https://studio.example.invalid', issuerOrganizationId: 'studio-a', actorId: 'actor-a', sessionId: 'session-a' }
const intent: PurchaseClientIntent = { schemaVersion: 1, operation: 'PURCHASE', quoteId: 'quote-a', expectedQuoteHash: 'a'.repeat(64), acceptedTermsHash: 'b'.repeat(64) }
const key = '97f48f5b-1eb2-4da8-8bf9-4d3a4c92dd62'
const digest = async (text: string) => createHash('sha256').update(text).digest('hex')
class Storage implements PurchaseJournalStorage {
  values = new Map<string, string>(); failWrite = false; failRemove = false
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { if (this.failWrite) throw Error('WRITE_FAILED'); this.values.set(key, value) }
  removeItem(key: string) { if (this.failRemove) throw Error('REMOVE_FAILED'); this.values.delete(key) }
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (value: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const receipt = (pending: PurchasePending) => ({ commandKey: pending.commandKey, localIntentHash: pending.localIntentHash, quoteId: pending.intent.quoteId, expectedQuoteHash: pending.intent.expectedQuoteHash, acceptedTermsHash: pending.intent.acceptedTermsHash, issuerOrganizationId: pending.owner.issuerOrganizationId, actorId: pending.owner.actorId })
type Receipt = ReturnType<typeof receipt>
function harness(storage = new Storage(), owner: PurchaseClientScope = scope, overrides: Partial<PurchaseClientDependencies<Receipt>> = {}) {
  const calls: Array<{ endpoint: string; init: RequestInit }> = []
  const dependencies: PurchaseClientDependencies<Receipt> = {
    storage, exclusive: async work => { await work(); return true }, uuid: () => key, canonicalize: value => JSON.stringify(value), digest, verifySession: async () => true,
    request: (pending, current) => ({ endpoint: '/api/network-pass-purchases/commands', body: { ...pending.intent, commandKey: pending.commandKey, expectedScope: { issuerOrganizationId: current.issuerOrganizationId, actorId: current.actorId, sessionId: current.sessionId } } }),
    lookup: pending => `/api/network-pass-purchases/commands/${pending.commandKey}`,
    readReceipt: (raw, pending) => { if (JSON.stringify(raw) !== JSON.stringify(receipt(pending))) throw Error('RECEIPT_INVALID'); return raw as Receipt },
    fetch: async (url, init) => { calls.push({ endpoint: String(url), init: init! }); const saved = JSON.parse(storage.getItem(purchaseStorageKey(owner))!) as PurchasePending; return Response.json({ data: receipt(saved) }) }, ...overrides,
  }
  const controller = new PurchaseClientController(owner, dependencies); controller.setAllowed(true)
  return { controller, dependencies, storage, calls }
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('STUVIN C3 durable controller scheduling', () => {
  it('separates origin/organization/actor while allowing explicit session-renewal recovery', () => {
    for (const delta of [{ origin: 'https://other.example.invalid' }, { issuerOrganizationId: 'studio-b' }, { actorId: 'actor-b' }]) expect(purchaseIdentityKey({ ...scope, ...delta })).not.toBe(purchaseIdentityKey(scope))
    expect(purchaseStorageKey({ ...scope, sessionId: 'renewed' })).toBe(purchaseStorageKey(scope))
    expect(purchaseRenderKey({ ...scope, sessionId: 'renewed' })).not.toBe(purchaseRenderKey(scope))
  })
  it('persists key/hash/immutable intent before POST and synchronously rejects a double submit', async () => {
    const pause = deferred<string>(), h = harness(undefined, scope, { digest: () => pause.promise })
    await h.controller.restore()
    const changed = structuredClone(intent), one = h.controller.submit(changed), two = h.controller.submit(intent)
    ;changed.quoteId = 'late-edit'
    expect(h.calls).toHaveLength(0); pause.resolve(await digest(JSON.stringify(intent)))
    await Promise.all([one, two]); expect(h.calls).toHaveLength(1)
    const body = JSON.parse(h.calls[0]!.init.body as string)
    expect(body.quoteId).toBe('quote-a'); expect(body.commandKey).toBe(key)
    expect(h.controller.getSnapshot().phase).toBe('RECORDED'); expect(h.storage.values.size).toBe(0)
  })
  it('does not send when durable storage rejects the intent', async () => {
    const h = harness(); await h.controller.restore(); h.storage.failWrite = true
    await h.controller.submit(intent); expect(h.calls).toHaveLength(0); expect(h.controller.getSnapshot().phase).toBe('BLOCKED')
  })
  it('fails closed for corrupt storage, wrong owner, changed bytes and changed hash', async () => {
    const source = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await source.controller.restore(); await source.controller.submit(intent)
    const original = JSON.parse(source.storage.getItem(purchaseStorageKey(scope))!) as PurchasePending
    for (const value of ['{', JSON.stringify({ ...original, owner: { ...original.owner, issuerOrganizationId: 'studio-b' } }), JSON.stringify({ ...original, canonicalIntent: '{}' }), JSON.stringify({ ...original, localIntentHash: '0'.repeat(64) })]) {
      const storage = new Storage(); storage.setItem(purchaseStorageKey(scope), value); const h = harness(storage); await h.controller.restore()
      expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); await h.controller.submit(intent); expect(h.calls).toHaveLength(0)
    }
  })
  it('retains a lost-ACK key/body/hash through close/reopen and reload without automatic POST', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const bytes = h.storage.getItem(purchaseStorageKey(scope)); h.controller.deactivate()
    const reopened = harness(h.storage); await reopened.controller.restore(); expect(reopened.calls).toHaveLength(0); expect(reopened.controller.getSnapshot().phase).toBe('UNCERTAIN')
    expect(reopened.storage.getItem(purchaseStorageKey(scope))).toBe(bytes)
    await reopened.controller.recover('REPLAY'); expect(reopened.calls).toHaveLength(1)
    expect(JSON.parse(reopened.calls[0]!.init.body as string).commandKey).toBe(key); expect(reopened.controller.getSnapshot().phase).toBe('RECORDED')
  })
  it('looks up the saved key with GET, all3 fresh selectors, no body, and no implicit replay', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent); h.controller.deactivate()
    const next = harness(h.storage, { ...scope, sessionId: 'session-renewed' }); await next.controller.restore(); expect(next.calls).toHaveLength(0)
    await next.controller.recover('LOOKUP'); const call = next.calls[0]!
    expect(call.endpoint.endsWith(`/commands/${key}`)).toBe(true); expect(call.init.method).toBe('GET'); expect(call.init.body).toBeUndefined()
    expect(call.init.headers).toEqual(purchaseExpectedHeaders({ ...scope, sessionId: 'session-renewed' })); expect(call.init.cache).toBe('no-store'); expect(call.init.credentials).toBe('same-origin')
  })
  it('renews only expected session selectors on explicit replay without changing key or business hash', async () => {
    const h = harness(undefined, scope, { fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const old = h.controller.getSnapshot().pending!; h.controller.deactivate()
    const next = harness(h.storage, { ...scope, sessionId: 'session-renewed' }); await next.controller.restore()
    expect(next.controller.getSnapshot().pending!.localIntentHash).toBe(old.localIntentHash)
    await next.controller.recover('REPLAY'); const body = JSON.parse(next.calls[0]!.init.body as string)
    expect(body.commandKey).toBe(old.commandKey); expect(body.quoteId).toBe(old.intent.quoteId); expect(body.expectedQuoteHash).toBe(old.intent.expectedQuoteHash); expect(body.acceptedTermsHash).toBe(old.intent.acceptedTermsHash); expect(body.expectedScope.sessionId).toBe('session-renewed')
  })
  it('retains uncertain intent after every later controlled rejection, including conflict/permission/OCC', async () => {
    const h = harness(undefined, scope, { canRelease: () => true, fetch: async () => { throw Error('lost') } }); await h.controller.restore(); await h.controller.submit(intent)
    const bytes = h.storage.getItem(purchaseStorageKey(scope))
    h.dependencies.fetch = async () => Response.json({ code: 'DECLARED_REJECTION' }, { status: 409 })
    await h.controller.recover('REPLAY'); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(bytes); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN')
  })
  it('blocks new intent after receipt cleanup failure even if the response succeeded', async () => {
    const h = harness(); await h.controller.restore(); h.storage.failRemove = true; await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.controller.getSnapshot().pending).not.toBeNull(); expect(h.storage.values.size).toBe(1)
    await h.controller.submit({ ...intent, quoteId: 'quote-b' }); expect(h.calls).toHaveLength(1)
  })
  it('retains the journal for malformed/mismatched success receipts', async () => {
    const h = harness(undefined, scope, { fetch: async () => Response.json({ data: { ...receipt(JSON.parse(h.storage.getItem(purchaseStorageKey(scope))!)), actorId: 'actor-b' } }) })
    await h.controller.restore(); await h.controller.submit(intent); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN'); expect(h.storage.values.size).toBe(1)
  })
  it('aborts scope-departed fetch and suppresses late receipt/cleanup', async () => {
    const reply = deferred<Response>(); let signal: AbortSignal | undefined
    const h = harness(undefined, scope, { fetch: async (_, init) => { signal = init!.signal!; return reply.promise } }); await h.controller.restore(); const request = h.controller.submit(intent); await flush()
    const bytes = h.storage.getItem(purchaseStorageKey(scope)); h.controller.deactivate(); expect(signal!.aborted).toBe(true)
    reply.resolve(Response.json({ data: receipt(JSON.parse(bytes!)) })); await request
    expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(bytes); expect(h.controller.getSnapshot().receipt).toBeNull()
  })
  it('does not resurrect A journal after A→B→A explicit recovery and old A late failure', async () => {
    const reply = deferred<Response>(); const oldA = harness(undefined, scope, { fetch: () => reply.promise }); await oldA.controller.restore(); const request = oldA.controller.submit(intent); await flush(); oldA.controller.deactivate()
    const b = harness(oldA.storage, { ...scope, issuerOrganizationId: 'studio-b' }); await b.controller.restore(); b.controller.deactivate()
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
      fetch: async () => { calls++; return Response.json({ code: 'NETWORK_PURCHASE_CONFIG_CHANGED', definitiveRejection: true }, { status: 409 }) } })
    await h.controller.restore(); await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('REJECTED'); expect(h.storage.values.size).toBe(0)
    await h.controller.submit(intent); expect(calls).toBe(1)
    h.controller.editRejected(); expect(h.controller.getSnapshot().phase).toBe('IDLE'); expect(calls).toBe(1)
    await h.controller.submit(intent); expect(calls).toBe(2)
  })
  it('fails closed if first definitive rejection cannot clear its journal', async () => {
    const h = harness(undefined, scope, { canRelease: () => true, fetch: async () => Response.json({ code: 'NETWORK_PURCHASE_CONFIG_CHANGED', definitiveRejection: true }, { status: 409 }) })
    await h.controller.restore(); h.storage.failRemove = true; await h.controller.submit(intent)
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.storage.values.size).toBe(1)
  })

  it('keeps a second tab from overwriting or posting while the first owns the journal lock', async () => {
    let held = false
    const exclusive = async (work: () => Promise<void>) => { if (held) return false; held = true; try { await work(); return true } finally { held = false } }
    const reply = deferred<Response>(), one = harness(undefined, scope, { exclusive, fetch: () => reply.promise })
    const two = harness(one.storage, scope, { exclusive })
    await one.controller.restore(); await two.controller.restore()
    const request = one.controller.submit(intent); await flush()
    const bytes = one.storage.getItem(purchaseStorageKey(scope))!
    await two.controller.submit({ ...intent, quoteId: 'second-tab-quote' })
    expect(two.calls).toHaveLength(0); expect(two.controller.getSnapshot().phase).toBe('BLOCKED')
    expect(one.storage.getItem(purchaseStorageKey(scope))).toBe(bytes)
    reply.resolve(Response.json({ data: receipt(JSON.parse(bytes)) })); await request
    expect(one.controller.getSnapshot().phase).toBe('RECORDED')
    await two.controller.resync(); expect(two.controller.getSnapshot().phase).toBe('IDLE'); expect(two.calls).toHaveLength(0)
  })
  it('never clears a journal that another owner replaced during a response', async () => {
    const reply = deferred<Response>(), h = harness(undefined, scope, { fetch: () => reply.promise })
    await h.controller.restore(); const request = h.controller.submit(intent); await flush()
    const original = JSON.parse(h.storage.getItem(purchaseStorageKey(scope))!) as PurchasePending
    const replacement = JSON.stringify({ ...original, commandKey: '11234567-89ab-4cde-8123-456789abcdef' })
    h.storage.setItem(purchaseStorageKey(scope), replacement)
    reply.resolve(Response.json({ data: receipt(original) })); await request
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(replacement)
  })
  it('rejects tokens, buyer data and extra business fields before any journal or request', async () => {
    for (const name of ['shareToken', 'buyerCustomerProfileId', 'amount', 'paymentVerified']) {
      const h = harness(); await h.controller.restore(); await h.controller.submit({ ...intent, [name]: 'injected' })
      expect(h.calls).toHaveLength(0); expect(h.storage.values.size).toBe(0); expect(h.controller.getSnapshot().phase).toBe('BLOCKED')
    }
  })

  it('cancels an unsent purchase if write authority changes while hashing', async () => {
    const pause = deferred<string>(), h = harness(undefined, scope, { digest: () => pause.promise })
    await h.controller.restore(); const submitted = h.controller.submit(intent)
    h.controller.setAllowed(true, false); pause.resolve(await digest(JSON.stringify(intent))); await submitted
    expect(h.calls).toHaveLength(0); expect(h.storage.values.size).toBe(0)
  })

  it('resyncs an already pending lock loser with the original key and never an implicit POST', async () => {
    let busy = false
    const h = harness(undefined, scope, { exclusive: async work => { if (busy) return false; await work(); return true }, fetch: async () => { throw Error('lost') } })
    await h.controller.restore(); await h.controller.submit(intent)
    const original = h.storage.getItem(purchaseStorageKey(scope))!
    busy = true; await h.controller.recover('LOOKUP'); expect(h.controller.getSnapshot().error).toBe('STUVIN_JOURNAL_IN_USE')
    h.storage.removeItem(purchaseStorageKey(scope)); busy = false
    const before = h.calls.length
    await h.controller.resync(); expect(h.controller.getSnapshot().phase).toBe('UNCERTAIN')
    expect(h.calls).toHaveLength(before); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(original)
    expect(h.controller.getSnapshot().pending!.commandKey).toBe(key)
  })
  it('does not overwrite a different journal or reset cleanup failures during resync', async () => {
    let busy = false
    const h = harness(undefined, scope, { exclusive: async work => { if (busy) return false; await work(); return true }, fetch: async () => { throw Error('lost') } })
    await h.controller.restore(); await h.controller.submit(intent); busy = true; await h.controller.recover('LOOKUP'); busy = false
    const original = JSON.parse(h.storage.getItem(purchaseStorageKey(scope))!) as PurchasePending
    const changed = JSON.stringify({ ...original, commandKey: '11234567-89ab-4cde-8123-456789abcdef' })
    h.storage.setItem(purchaseStorageKey(scope), changed); await h.controller.resync()
    expect(h.controller.getSnapshot().error).toBe('STUVIN_JOURNAL_CHANGED'); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(changed)
    await h.controller.resync(); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(changed)
    const clean = harness(); await clean.controller.restore(); clean.storage.failRemove = true; await clean.controller.submit(intent)
    const bytes = clean.storage.getItem(purchaseStorageKey(scope)), failure = clean.controller.getSnapshot().error
    expect(clean.controller.getSnapshot().phase).toBe('BLOCKED'); expect(failure).not.toBe('STUVIN_JOURNAL_IN_USE')
    await clean.controller.resync()
    expect(clean.controller.getSnapshot().error).toBe(failure); expect(clean.storage.getItem(purchaseStorageKey(scope))).toBe(bytes)
  })

  it('never converts a cleanup failure to recoverable contention through busy public calls', async () => {
    let busy = false
    const h = harness(undefined, scope, { exclusive: async work => { if (busy) return false; await work(); return true } })
    await h.controller.restore(); h.storage.failRemove = true; await h.controller.submit(intent)
    const failure = h.controller.getSnapshot().error, bytes = h.storage.getItem(purchaseStorageKey(scope))
    busy = true; await h.controller.recover('LOOKUP'); await h.controller.restore(); await h.controller.submit(intent)
    expect(h.controller.getSnapshot().error).toBe(failure)
    busy = false; await h.controller.resync()
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.controller.getSnapshot().error).toBe(failure); expect(h.storage.getItem(purchaseStorageKey(scope))).toBe(bytes)
  })
  it('requires actual lock contention provenance rather than an exception with the same text', async () => {
    const h = harness(), getItem = h.storage.getItem.bind(h.storage)
    h.storage.getItem = () => { throw Error('STUVIN_JOURNAL_IN_USE') }
    await h.controller.restore(); h.storage.getItem = getItem
    await h.controller.resync()
    expect(h.controller.getSnapshot().phase).toBe('BLOCKED'); expect(h.calls).toHaveLength(0)
  })

})
