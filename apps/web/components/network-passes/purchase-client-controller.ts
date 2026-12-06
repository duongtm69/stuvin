import { networkPurchaseExpectedHeaders, networkPurchaseIntent, parseNetworkPurchaseCommand, type NetworkPurchaseScope } from '@stuvin/organization/network-pass-purchase-contract'
/** C3 client scheduling only. Server receipts and live tenant authority remain authoritative. */
export interface PurchaseClientScope { origin: string; issuerOrganizationId: string; actorId: string; sessionId: string }
export interface PurchaseJournalStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export type PurchaseClientIntent = ReturnType<typeof networkPurchaseIntent>
export interface PurchasePending {
  schemaVersion: 1
  owner: { origin: string; issuerOrganizationId: string; actorId: string }
  commandKey: string
  intent: PurchaseClientIntent
  canonicalIntent: string
  localIntentHash: string
}
export interface PurchaseClientState<R> { phase: 'RESTORING' | 'IDLE' | 'PENDING' | 'UNCERTAIN' | 'RECORDED' | 'REJECTED' | 'BLOCKED'; pending: PurchasePending | null; receipt: R | null; error: string | null; rejected?: PurchasePending }
export interface PurchaseClientDependencies<R> {
  storage: PurchaseJournalStorage
  fetch: typeof fetch
  uuid(): string
  /** Shared pure contract canonicalization; the same input always yields the same bytes. */
  canonicalize(intent: PurchaseClientIntent): string
  digest(value: string): Promise<string>
  readReceipt(raw: unknown, pending: PurchasePending): R
  request(pending: PurchasePending, scope: PurchaseClientScope): { endpoint: string; body: unknown }
  lookup(pending: PurchasePending): string
  verifySession(scope: PurchaseClientScope): Promise<boolean>
  /** Only a documented first-attempt no-commit error may release an intent. */
  canRelease?(status: number, body: unknown): boolean
  /** Cross-tab exclusive lock. Return false if busy; never run work without a real lock. */
  exclusive(work: () => Promise<void>): Promise<boolean>
}
export const purchaseIdentityKey = (scope: PurchaseClientScope) => JSON.stringify([scope.origin, scope.issuerOrganizationId, scope.actorId])
export const purchaseRenderKey = (scope: PurchaseClientScope) => JSON.stringify([scope.origin, scope.issuerOrganizationId, scope.actorId, scope.sessionId])
export const purchaseStorageKey = (scope: PurchaseClientScope) => `STUVIN:network-purchase:v1:${purchaseIdentityKey(scope)}`
export function purchaseExpectedHeaders(scope: PurchaseClientScope) {
  return networkPurchaseExpectedHeaders(scope)
}
const safeEndpoint = (value: string) => /^\/api\/network-pass-purchases\/commands(?:\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$/.test(value)
const commandKey = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const failure = (cause: unknown) => cause instanceof Error ? cause.message : 'STUVIN_REQUEST_UNCERTAIN'

/** Scope owner survives panel close. Recreating it requires explicit recovery, never implicit POST. */
export class PurchaseClientController<R> {
  private state: PurchaseClientState<R> = { phase: 'RESTORING', pending: null, receipt: null, error: null }
  private listeners = new Set<() => void>()
  private active = true
  private generation = 0
  private inFlight = false
  private transport: AbortController | null = null
  private restored = false
  private allowed = false
  private mayWrite = false
  private lockContended = false
  readonly scope: PurchaseClientScope
  constructor(scope: PurchaseClientScope, private readonly dependencies: PurchaseClientDependencies<R>) {
    this.scope = Object.freeze({ ...scope })
  }
  getSnapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private emit(value: PurchaseClientState<R>) { this.state = value; for (const listener of this.listeners) listener() }
  activate() { this.active = true }
  setAllowed(allowed: boolean, mayWrite = allowed) {
    const writeRevoked = this.mayWrite && !mayWrite
    this.allowed = allowed; this.mayWrite = mayWrite
    if (!allowed || writeRevoked) { this.generation++; this.transport?.abort() }
  }
  deactivate() { this.active = false; this.generation++; this.transport?.abort() }
  private current(generation: number) { return this.active && this.allowed && this.generation === generation }
  private block(cause: unknown, pending = this.state.pending) { this.lockContended = false; this.emit({ phase: 'BLOCKED', pending, receipt: null, error: failure(cause) }) }
  private terminalFailure() { return this.state.phase === 'BLOCKED' && !this.lockContended }
  private persist(pending: PurchasePending) {
    const value = JSON.stringify(pending), key = purchaseStorageKey(this.scope)
    if (this.dependencies.storage.getItem(key) !== null) throw new Error('STUVIN_JOURNAL_ALREADY_PENDING')
    this.dependencies.storage.setItem(key, value)
    if (this.dependencies.storage.getItem(key) !== value) throw new Error('STUVIN_JOURNAL_WRITE_FAILED')
  }
  private clear(pending: PurchasePending) {
    const key = purchaseStorageKey(this.scope)
    if (this.dependencies.storage.getItem(key) !== JSON.stringify(pending)) throw new Error('STUVIN_JOURNAL_CHANGED')
    this.dependencies.storage.removeItem(key)
    if (this.dependencies.storage.getItem(key) !== null) throw new Error('STUVIN_JOURNAL_CLEANUP_FAILED')
  }
  private async restoreLocked() {
    if (this.restored || this.inFlight) return
    this.inFlight = true
    const generation = this.generation
    try {
      const raw = this.dependencies.storage.getItem(purchaseStorageKey(this.scope))
      if (raw === null) {
        if (this.active && generation === this.generation) { this.restored = true; this.emit({ phase: 'IDLE', pending: null, receipt: null, error: null }) }
        return
      }
      const pending = JSON.parse(raw) as PurchasePending
      validatePurchaseClientIntent(pending.intent, this.scope)
      if (pending?.schemaVersion !== 1 || !pending.owner || purchaseIdentityKey({ ...this.scope, ...pending.owner }) !== purchaseIdentityKey(this.scope)
        || !commandKey(pending.commandKey) || !pending.intent
        || pending.intent.operation !== 'PURCHASE'
        || this.dependencies.canonicalize(pending.intent) !== pending.canonicalIntent
        || !/^[a-f0-9]{64}$/.test(pending.localIntentHash)
        || await this.dependencies.digest(pending.canonicalIntent) !== pending.localIntentHash) throw new Error('STUVIN_JOURNAL_INVALID')
      if (this.active && generation === this.generation) { this.restored = true; this.emit({ phase: 'UNCERTAIN', pending, receipt: null, error: null }) }
    } catch (cause) { if (this.active && generation === this.generation) this.block(cause) }
    finally {
      this.inFlight = false
      // React Strict Mode may deactivate/reactivate while hashing restored bytes.
      // The public lock wrapper reschedules a restore canceled by Strict Mode.
    }
  }
  /** Locks synchronously, persists immutable key/hash/body before the first network call. */
  private async submitLocked(intent: PurchaseClientIntent) {
    if (!this.active || !this.allowed || !this.mayWrite || !this.restored || this.inFlight || this.state.pending || ['BLOCKED', 'REJECTED'].includes(this.state.phase)) return
    this.inFlight = true
    const generation = this.generation
    let pending: PurchasePending | null = null
    try {
      const ownedIntent = validatePurchaseClientIntent(JSON.parse(JSON.stringify(intent)) as unknown, this.scope)
      const canonicalIntent = this.dependencies.canonicalize(ownedIntent), localIntentHash = await this.dependencies.digest(canonicalIntent)
      if (!this.current(generation)) return
      pending = { schemaVersion: 1, owner: { origin: this.scope.origin, issuerOrganizationId: this.scope.issuerOrganizationId, actorId: this.scope.actorId }, commandKey: this.dependencies.uuid(), intent: ownedIntent, canonicalIntent, localIntentHash }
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
  private async recoverLocked(mode: 'LOOKUP' | 'REPLAY') {
    if (!this.active || !this.allowed || (mode === 'REPLAY' && !this.mayWrite) || !this.restored || this.inFlight || !this.state.pending || this.state.phase === 'BLOCKED') return
    this.inFlight = true
    const generation = this.generation, pending = this.state.pending
    this.emit({ phase: 'PENDING', pending, receipt: null, error: null })
    await this.dispatch(pending, true, mode === 'LOOKUP', generation)
  }
  private acquiring = false
  private async exclusive(work: () => Promise<void>) {
    if (this.acquiring || this.terminalFailure()) return
    this.acquiring = true
    const generation = this.generation
    try {
      const acquired = await this.dependencies.exclusive(async () => {
        if (this.active && generation === this.generation && !this.terminalFailure()) await work()
      })
      if (!acquired && this.active && generation === this.generation && !this.terminalFailure()) {
        this.block(new Error('STUVIN_JOURNAL_IN_USE')); this.lockContended = true
      }
    } catch (cause) { if (this.active && generation === this.generation && !this.terminalFailure()) this.block(cause) }
    finally {
      this.acquiring = false
      if (this.active && !this.restored && this.state.phase === 'RESTORING') queueMicrotask(() => { void this.restore() })
    }
  }
  restore() { return this.exclusive(() => this.restoreLocked()) }
  submit(intent: PurchaseClientIntent) { return this.exclusive(() => this.submitLocked(intent)) }
  recover(mode: 'LOOKUP' | 'REPLAY') { return this.exclusive(() => this.recoverLocked(mode)) }
  /** Explicitly resync transient cross-tab contention; never clears corruption or sends a purchase. */
  resync() {
    if (!this.active || !this.allowed || this.inFlight || this.state.phase !== 'BLOCKED' || !this.lockContended) return Promise.resolve()
    return this.exclusive(async () => {
      const pending = this.state.pending
      if (pending) {
        const current = this.dependencies.storage.getItem(purchaseStorageKey(this.scope))
        if (current === null) this.persist(pending)
        else if (current !== JSON.stringify(pending)) { this.block(new Error('STUVIN_JOURNAL_CHANGED'), pending); return }
      }
      this.restored = false
      this.lockContended = false
      this.emit({ phase: 'RESTORING', pending, receipt: null, error: null })
      await this.restoreLocked()
    })
  }
  private async dispatch(pending: PurchasePending, uncertainBeforeSend: boolean, lookup: boolean, generation: number) {
    const controller = new AbortController(); this.transport = controller
    try {
      if (!await this.dependencies.verifySession(this.scope)) throw new Error('STUVIN_SESSION_CHANGED')
      if (!this.current(generation)) return
      if (this.dependencies.storage.getItem(purchaseStorageKey(this.scope)) !== JSON.stringify(pending)) throw new Error('STUVIN_JOURNAL_CHANGED')
      const request = this.dependencies.request(pending, this.scope), endpoint = lookup ? this.dependencies.lookup(pending) : request.endpoint
      if (!safeEndpoint(endpoint)) throw new Error('STUVIN_ENDPOINT_INVALID')
      const response = await this.dependencies.fetch(endpoint, { method: lookup ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        headers: { ...purchaseExpectedHeaders(this.scope), ...(lookup ? {} : { 'content-type': 'application/json' }) }, ...(lookup ? {} : { body: JSON.stringify(request.body) }) })
      const value: unknown = await response.json()
      if (!this.current(generation)) return
      const envelope = value as { data?: unknown; code?: unknown; definitiveRejection?: unknown }
      if (!response.ok) {
        const code = typeof envelope?.code === 'string' ? envelope.code : ''
        if (!uncertainBeforeSend && this.dependencies.canRelease?.(response.status, value)) {
          try { this.clear(pending) } catch (cause) { this.block(cause, pending); return }
          this.emit({ phase: 'REJECTED', pending: null, receipt: null, rejected: pending, error: code || `HTTP_${response.status}` }); return
        }
        throw new Error(code || `HTTP_${response.status}`)
      }
      const receipt = this.dependencies.readReceipt(envelope?.data, pending)
      try { this.clear(pending) } catch (cause) { this.block(cause, pending); return }
      this.emit({ phase: 'RECORDED', pending: null, receipt, error: null })
    } catch (cause) {
      // Old A must never recreate a journal after renewed A has recovered/cleared it.
      if (this.current(generation)) this.emit({ phase: 'UNCERTAIN', pending, receipt: null, error: failure(cause) })
    } finally { this.inFlight = false; if (this.transport === controller) this.transport = null }
  }
}

const placeholderKey = '00000000-0000-4000-8000-000000000000'
export function validatePurchaseClientIntent(raw: unknown, scope: NetworkPurchaseScope): PurchaseClientIntent {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('STUVIN_PURCHASE_INTENT_INVALID')
  const keys = ['schemaVersion', 'operation', 'quoteId', 'expectedQuoteHash', 'acceptedTermsHash']
  if (Reflect.ownKeys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key))) throw new Error('STUVIN_PURCHASE_INTENT_INVALID')
  return networkPurchaseIntent(parseNetworkPurchaseCommand({ ...raw, commandKey: placeholderKey, confirmed: true,
    expectedScope: { issuerOrganizationId: scope.issuerOrganizationId, actorId: scope.actorId, sessionId: scope.sessionId } }))
}
