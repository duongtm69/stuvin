import { networkPassC2ExpectedHeaders } from '@stuvin/organization/network-pass-eligibility-http'
/** C2 client scheduling only. Server receipts and live tenant authority remain authoritative. */
export interface C2ClientScope { origin: string; organizationId: string; actorId: string; sessionId: string }
export interface C2JournalStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export interface C2ClientIntent { operation: 'SAVE_CONFIG' | 'REVOKE_CONFIG' | 'PUBLISH_LINK' | 'REVOKE_LINK'; passId: string; payload: unknown }
export interface C2Pending {
  schemaVersion: 1
  owner: { origin: string; organizationId: string; actorId: string }
  commandKey: string
  intent: C2ClientIntent
  canonicalIntent: string
  localIntentHash: string
}
export interface C2ClientState<R> { phase: 'RESTORING' | 'IDLE' | 'PENDING' | 'UNCERTAIN' | 'RECORDED' | 'REJECTED' | 'BLOCKED'; pending: C2Pending | null; receipt: R | null; error: string | null; rejected?: C2Pending }
export interface C2ClientDependencies<R> {
  storage: C2JournalStorage
  fetch: typeof fetch
  uuid(): string
  /** Shared pure contract canonicalization; the same input always yields the same bytes. */
  canonicalize(intent: C2ClientIntent): string
  digest(value: string): Promise<string>
  readReceipt(raw: unknown, pending: C2Pending): R
  request(pending: C2Pending, scope: C2ClientScope): { endpoint: string; body: unknown }
  lookup(pending: C2Pending): string
  verifySession(scope: C2ClientScope): Promise<boolean>
  /** Only a documented first-attempt no-commit error may release an intent. */
  canRelease?(status: number, body: unknown): boolean
}
export const c2IdentityKey = (scope: C2ClientScope) => JSON.stringify([scope.origin, scope.organizationId, scope.actorId])
export const c2RenderKey = (scope: C2ClientScope) => JSON.stringify([scope.origin, scope.organizationId, scope.actorId, scope.sessionId])
export const c2StorageKey = (scope: C2ClientScope) => `STUVIN:network-c2:v1:${c2IdentityKey(scope)}`
export function c2ExpectedHeaders(scope: C2ClientScope) {
  return networkPassC2ExpectedHeaders(scope)
}
const safeEndpoint = (value: string) => /^\/api\/networks\/passes\/[A-Za-z0-9_%.-]+\/(?:eligibility(?:\/revoke)?|share-links(?:\/[A-Za-z0-9_%.-]+\/revoke)?|commands\/[A-Za-z0-9_-]+)$/.test(value) && !value.includes('..')
const commandKey = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const failure = (cause: unknown) => cause instanceof Error ? cause.message : 'STUVIN_REQUEST_UNCERTAIN'

/** Scope owner survives panel close. Recreating it requires explicit recovery, never implicit POST. */
export class C2ClientController<R> {
  private state: C2ClientState<R> = { phase: 'RESTORING', pending: null, receipt: null, error: null }
  private listeners = new Set<() => void>()
  private active = true
  private generation = 0
  private inFlight = false
  private transport: AbortController | null = null
  private restored = false
  private allowed = false
  private mayWrite = false
  constructor(readonly scope: C2ClientScope, private readonly dependencies: C2ClientDependencies<R>) {}
  getSnapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private emit(value: C2ClientState<R>) { this.state = value; for (const listener of this.listeners) listener() }
  activate() { this.active = true }
  setAllowed(allowed: boolean, mayWrite = allowed) { this.allowed = allowed; this.mayWrite = mayWrite; if (!allowed) { this.generation++; this.transport?.abort() } }
  deactivate() { this.active = false; this.generation++; this.transport?.abort() }
  private current(generation: number) { return this.active && this.allowed && this.generation === generation }
  private block(cause: unknown, pending = this.state.pending) { this.emit({ phase: 'BLOCKED', pending, receipt: null, error: failure(cause) }) }
  private persist(pending: C2Pending) {
    const value = JSON.stringify(pending), key = c2StorageKey(this.scope)
    this.dependencies.storage.setItem(key, value)
    if (this.dependencies.storage.getItem(key) !== value) throw new Error('STUVIN_JOURNAL_WRITE_FAILED')
  }
  private clear() {
    const key = c2StorageKey(this.scope)
    this.dependencies.storage.removeItem(key)
    if (this.dependencies.storage.getItem(key) !== null) throw new Error('STUVIN_JOURNAL_CLEANUP_FAILED')
  }
  async restore() {
    if (this.restored || this.inFlight) return
    this.inFlight = true
    const generation = this.generation
    try {
      const raw = this.dependencies.storage.getItem(c2StorageKey(this.scope))
      if (raw === null) {
        if (this.active && generation === this.generation) { this.restored = true; this.emit({ phase: 'IDLE', pending: null, receipt: null, error: null }) }
        return
      }
      const pending = JSON.parse(raw) as C2Pending
      if (pending?.schemaVersion !== 1 || !pending.owner || c2IdentityKey({ ...this.scope, ...pending.owner }) !== c2IdentityKey(this.scope)
        || !commandKey(pending.commandKey) || !pending.intent
        || !['SAVE_CONFIG', 'REVOKE_CONFIG', 'PUBLISH_LINK', 'REVOKE_LINK'].includes(pending.intent.operation)
        || typeof pending.intent.passId !== 'string' || !pending.intent.passId
        || this.dependencies.canonicalize(pending.intent) !== pending.canonicalIntent
        || !/^[a-f0-9]{64}$/.test(pending.localIntentHash)
        || await this.dependencies.digest(pending.canonicalIntent) !== pending.localIntentHash) throw new Error('STUVIN_JOURNAL_INVALID')
      if (this.active && generation === this.generation) { this.restored = true; this.emit({ phase: 'UNCERTAIN', pending, receipt: null, error: null }) }
    } catch (cause) { if (this.active && generation === this.generation) this.block(cause) }
    finally {
      this.inFlight = false
      // React Strict Mode may deactivate/reactivate while hashing restored bytes.
      if (this.active && !this.restored && this.state.phase === 'RESTORING') void this.restore()
    }
  }
  /** Locks synchronously, persists immutable key/hash/body before the first network call. */
  async submit(intent: C2ClientIntent) {
    if (!this.active || !this.allowed || !this.mayWrite || !this.restored || this.inFlight || this.state.pending || ['BLOCKED', 'REJECTED'].includes(this.state.phase)) return
    this.inFlight = true
    const generation = this.generation
    let pending: C2Pending | null = null
    try {
      const ownedIntent = JSON.parse(JSON.stringify(intent)) as C2ClientIntent
      const canonicalIntent = this.dependencies.canonicalize(ownedIntent), localIntentHash = await this.dependencies.digest(canonicalIntent)
      if (!this.current(generation)) return
      pending = { schemaVersion: 1, owner: { origin: this.scope.origin, organizationId: this.scope.organizationId, actorId: this.scope.actorId }, commandKey: this.dependencies.uuid(), intent: ownedIntent, canonicalIntent, localIntentHash }
      if (!commandKey(pending.commandKey)) throw new Error('STUVIN_COMMAND_KEY_INVALID')
      this.persist(pending)
      this.emit({ phase: 'PENDING', pending, receipt: null, error: null })
    } catch (cause) { if (this.current(generation)) this.block(cause, pending); return }
    finally { if (!pending || !this.current(generation) || this.state.phase === 'BLOCKED') this.inFlight = false }
    if (!pending || !this.current(generation)) return
    await this.dispatch(pending, false, false, generation)
  }
  editRejected() {
    if (this.active && this.allowed && !this.inFlight && this.state.phase === 'REJECTED') this.emit({ phase: 'IDLE', pending: null, receipt: null, error: null })
  }
  async recover(mode: 'LOOKUP' | 'REPLAY') {
    if (!this.active || !this.allowed || (mode === 'REPLAY' && !this.mayWrite) || !this.restored || this.inFlight || !this.state.pending || this.state.phase === 'BLOCKED') return
    this.inFlight = true
    const generation = this.generation, pending = this.state.pending
    this.emit({ phase: 'PENDING', pending, receipt: null, error: null })
    await this.dispatch(pending, true, mode === 'LOOKUP', generation)
  }
  private async dispatch(pending: C2Pending, uncertainBeforeSend: boolean, lookup: boolean, generation: number) {
    const controller = new AbortController(); this.transport = controller
    try {
      if (!await this.dependencies.verifySession(this.scope)) throw new Error('STUVIN_SESSION_CHANGED')
      if (!this.current(generation)) return
      const request = this.dependencies.request(pending, this.scope), endpoint = lookup ? this.dependencies.lookup(pending) : request.endpoint
      if (!safeEndpoint(endpoint)) throw new Error('STUVIN_ENDPOINT_INVALID')
      const response = await this.dependencies.fetch(endpoint, { method: lookup ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        headers: { ...c2ExpectedHeaders(this.scope), ...(lookup ? {} : { 'content-type': 'application/json' }) }, ...(lookup ? {} : { body: JSON.stringify(request.body) }) })
      const value: unknown = await response.json()
      if (!this.current(generation)) return
      const envelope = value as { data?: unknown; code?: unknown; definitiveRejection?: unknown }
      if (!response.ok) {
        const code = typeof envelope?.code === 'string' ? envelope.code : ''
        if (!uncertainBeforeSend && this.dependencies.canRelease?.(response.status, value)) {
          try { this.clear() } catch (cause) { this.block(cause, pending); return }
          this.emit({ phase: 'REJECTED', pending: null, receipt: null, rejected: pending, error: code || `HTTP_${response.status}` }); return
        }
        throw new Error(code || `HTTP_${response.status}`)
      }
      const receipt = this.dependencies.readReceipt(envelope?.data, pending)
      try { this.clear() } catch (cause) { this.block(cause, pending); return }
      this.emit({ phase: 'RECORDED', pending: null, receipt, error: null })
    } catch (cause) {
      // Old A must never recreate a journal after renewed A has recovered/cleared it.
      if (this.current(generation)) this.emit({ phase: 'UNCERTAIN', pending, receipt: null, error: failure(cause) })
    } finally { this.inFlight = false; if (this.transport === controller) this.transport = null }
  }
}
