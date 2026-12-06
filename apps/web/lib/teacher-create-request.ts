import { parseTeacherCreateCommandKey, parseTeacherCreateInput, readTeacherCreateResult, teacherCreateCanonicalJson, type TeacherCreateInput, type TeacherCreateResult } from './teacher-create-contract'
import { teacherListHeaders, type TeacherListScope } from './teacher-list-scope'

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export interface TeacherCreateIntent { readonly commandKey: string; readonly input: TeacherCreateInput }
type Phase = 'LOADING' | 'IDLE' | 'PENDING' | 'UNCERTAIN' | 'REJECTED' | 'CONFIRMED' | 'BLOCKED'
export interface TeacherCreateSnapshot { phase: Phase; intent: TeacherCreateIntent | null; error: string | null; appliedSequence: number }
interface Journal { schema: 1; organizationId: string; viewerUserId: string; origin: string; intent: TeacherCreateIntent; phase: 'PENDING' | 'UNCERTAIN' | 'REJECTED' }
const uncertainMessage = 'Chưa xác nhận được kết quả tạo giáo viên. Yêu cầu đã được giữ nguyên; hãy đối chiếu bằng chính yêu cầu này trước khi tạo tiếp.'
const storageMessage = 'Chưa truy cập hoặc lưu được dữ liệu khôi phục. Chưa thể gửi yêu cầu mới.'
const definitive = new Map<string, number>([
  ['TEACHER_CREATE_INPUT_INVALID', 400], ['TEACHER_CREATE_JSON_INVALID', 400], ['TEACHER_CREATE_BODY_TOO_LARGE', 413],
  ['TEACHER_CREATE_CONTENT_TYPE_REQUIRED', 415], ['TEACHER_CREATE_COMMAND_KEY_INVALID', 400], ['TEACHER_CREATE_EXPECTED_SCOPE_REQUIRED', 400],
  ['TEACHER_CREATE_ORIGIN_REQUIRED', 403], ['TEACHER_CREATE_SESSION_UNAVAILABLE', 401], ['TEACHER_CREATE_PERMISSION_REQUIRED', 403],
  ['TEACHER_CREATE_QUOTA_EXCEEDED', 409], ['STUDIO_CONTEXT_CHANGED', 409],
])
export const teacherCreateStorageKey = (scope: TeacherListScope) => 'STUVIN:teacher-create:v1:' + JSON.stringify([scope.origin, scope.organizationId, scope.viewerUserId])
export function browserTeacherCreateStorage(): DraftStorage { return window.sessionStorage }
const intentEquals = (left: TeacherCreateIntent, right: TeacherCreateIntent) => left.commandKey === right.commandKey && teacherCreateCanonicalJson(left.input) === teacherCreateCanonicalJson(right.input)
function frozenIntent(commandKey: string, raw: unknown): TeacherCreateIntent {
  const input = parseTeacherCreateInput(raw)
  Object.freeze(input.specialties); Object.freeze(input)
  return Object.freeze({ commandKey: parseTeacherCreateCommandKey(commandKey), input })
}

/** One controller per exact page scope. Restoration never sends HTTP. */
export class TeacherCreateRequests {
  private snapshot: TeacherCreateSnapshot = { phase: 'LOADING', intent: null, error: null, appliedSequence: 0 }
  private active = false
  private allowed = false
  private generation = 0
  private inFlight: AbortController | null = null
  private confirmed: TeacherCreateResult | null = null
  changed: () => void = () => {}
  applied: (teacher: TeacherCreateResult) => void = () => {}
  constructor(readonly scope: TeacherListScope, private readonly options: {
    storage?: () => DraftStorage; fetcher?: typeof fetch; uuid?: () => string; timeoutMs?: number;
  } = {}) {}
  get state(): TeacherCreateSnapshot { return this.snapshot }
  get canWrite(): boolean { return this.active && this.allowed }
  private storage() { return (this.options.storage ?? browserTeacherCreateStorage)() }
  private publish(update: Partial<TeacherCreateSnapshot>) { this.snapshot = { ...this.snapshot, ...update }; if (this.active) this.changed() }
  activate() { this.active = true }
  deactivate() {
    this.active = false; this.generation++; this.inFlight?.abort()
    if (this.snapshot.phase === 'PENDING') this.snapshot = { ...this.snapshot, phase: 'UNCERTAIN', error: uncertainMessage }
  }
  /** Called during the owner render; it must not schedule a React update from render. */
  setAllowed(value: boolean) {
    if (this.allowed && !value) {
      this.generation++; this.inFlight?.abort()
      if (this.snapshot.phase === 'PENDING') this.snapshot = { ...this.snapshot, phase: 'UNCERTAIN', error: uncertainMessage }
    }
    this.allowed = value
  }
  private readJournal(): Journal | null {
    const raw = this.storage().getItem(teacherCreateStorageKey(this.scope))
    if (raw === null) return null
    if (raw.length > 131072) throw new Error(storageMessage)
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(storageMessage)
    const row = value as Record<string, unknown>
    if (Object.keys(row).some(key => !['schema', 'organizationId', 'viewerUserId', 'origin', 'intent', 'phase'].includes(key)) || row.schema !== 1
      || row.organizationId !== this.scope.organizationId || row.viewerUserId !== this.scope.viewerUserId || row.origin !== this.scope.origin
      || typeof row.phase !== 'string' || !['PENDING', 'UNCERTAIN', 'REJECTED'].includes(row.phase) || !row.intent || typeof row.intent !== 'object' || Array.isArray(row.intent)) throw new Error(storageMessage)
    const rawIntent = row.intent as Record<string, unknown>
    if (Object.keys(rawIntent).some(key => !['commandKey', 'input'].includes(key)) || typeof rawIntent.commandKey !== 'string') throw new Error(storageMessage)
    const intent = frozenIntent(rawIntent.commandKey, rawIntent.input)
    if (JSON.stringify(intent.input) !== JSON.stringify(rawIntent.input)) throw new Error(storageMessage)
    return { schema: 1, organizationId: this.scope.organizationId, viewerUserId: this.scope.viewerUserId, origin: this.scope.origin, intent, phase: row.phase as Journal['phase'] }
  }
  private store(intent: TeacherCreateIntent, phase: Journal['phase']) {
    const prior = this.readJournal()
    if (prior && !intentEquals(prior.intent, intent)) throw new Error(storageMessage)
    const serialized = JSON.stringify({ schema: 1, organizationId: this.scope.organizationId, viewerUserId: this.scope.viewerUserId, origin: this.scope.origin, intent, phase })
    this.storage().setItem(teacherCreateStorageKey(this.scope), serialized)
    if (this.storage().getItem(teacherCreateStorageKey(this.scope)) !== serialized) throw new Error(storageMessage)
  }
  private clear(intent: TeacherCreateIntent) {
    const prior = this.readJournal()
    if (prior && !intentEquals(prior.intent, intent)) throw new Error(storageMessage)
    this.storage().removeItem(teacherCreateStorageKey(this.scope))
    if (this.storage().getItem(teacherCreateStorageKey(this.scope)) !== null) throw new Error(storageMessage)
  }
  restore() {
    if (this.inFlight || this.snapshot.phase === 'CONFIRMED') return
    try {
      const saved = this.readJournal()
      this.publish(saved ? { phase: saved.phase === 'REJECTED' ? 'REJECTED' : 'UNCERTAIN', intent: saved.intent,
        error: saved.phase === 'REJECTED' ? 'Yêu cầu trước đã bị từ chối. Có thể thử lại nguyên yêu cầu hoặc chỉnh sửa trước khi gửi.' : uncertainMessage }
        : { phase: 'IDLE', intent: null, error: null })
    } catch { this.publish({ phase: 'BLOCKED', intent: null, error: storageMessage }) }
  }
  async submit(raw: unknown): Promise<void> {
    if (!this.canWrite || this.inFlight || this.snapshot.phase !== 'IDLE' || this.snapshot.intent) return
    let intent: TeacherCreateIntent
    try {
      const input = parseTeacherCreateInput(raw)
      intent = frozenIntent((this.options.uuid ?? (() => crypto.randomUUID()))(), input)
    }
    catch (error) { this.publish({ error: error instanceof Error ? error.message : 'Thông tin giáo viên chưa hợp lệ.' }); return }
    await this.dispatch(intent, false)
  }
  async recover(): Promise<void> {
    const { intent, phase } = this.snapshot
    if (!this.canWrite || this.inFlight || !intent || !['UNCERTAIN', 'REJECTED'].includes(phase)) return
    await this.dispatch(intent, phase !== 'REJECTED')
  }
  /** Only a first-attempt authoritative rejection permits replacing a known intent. */
  editRejected(): TeacherCreateInput | null {
    const { intent, phase } = this.snapshot
    if (!this.canWrite || this.inFlight || phase !== 'REJECTED' || !intent) return null
    try { this.clear(intent) } catch { this.publish({ error: storageMessage }); return null }
    this.publish({ phase: 'IDLE', intent: null, error: null })
    return parseTeacherCreateInput(intent.input)
  }
  /** A valid server receipt was received, but local journal cleanup failed. No POST is needed. */
  completeConfirmed() {
    if (!this.canWrite || this.inFlight || this.snapshot.phase !== 'CONFIRMED' || !this.snapshot.intent || !this.confirmed) return
    this.finish(this.snapshot.intent, this.confirmed)
  }
  private finish(intent: TeacherCreateIntent, result: TeacherCreateResult) {
    try { this.clear(intent) } catch {
      this.confirmed = result
      this.publish({ phase: 'CONFIRMED', intent, error: 'Giáo viên đã được tạo. Chưa dọn được dữ liệu khôi phục; hãy hoàn tất trước khi tạo tiếp.' })
      return
    }
    this.confirmed = null
    this.publish({ phase: 'IDLE', intent: null, error: null, appliedSequence: this.snapshot.appliedSequence + 1 })
    // A presentation/cache callback failure cannot make an acknowledged database commit uncertain.
    try { void Promise.resolve(this.applied(result)).catch(() => {}) } catch { /* The confirmed result and cleared journal remain authoritative. */ }
  }
  private async dispatch(intent: TeacherCreateIntent, priorUncertain: boolean) {
    // The synchronous controller guard closes the gap before React paints disabled controls.
    const abort = new AbortController(), generation = this.generation
    this.inFlight = abort
    try { this.store(intent, 'PENDING') } catch {
      this.inFlight = null; this.publish({ phase: 'BLOCKED', error: storageMessage }); return
    }
    this.publish({ phase: 'PENDING', intent, error: null })
    const timeout = setTimeout(() => abort.abort(), this.options.timeoutMs ?? 30_000)
    const ownsAttempt = () => this.active && this.generation === generation && this.allowed
    try {
      const response = await (this.options.fetcher ?? fetch)(new URL('/api/teachers', this.scope.origin).toString(), {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: abort.signal,
        headers: { ...teacherListHeaders(this.scope), 'Content-Type': 'application/json', 'Idempotency-Key': intent.commandKey }, body: JSON.stringify(intent.input),
      })
      const body: unknown = await response.json()
      // An A→B→A owner may already have reconciled and cleared this same journal.
      // Stale owners must never rewrite it, even to record a failure/uncertainty.
      if (!ownsAttempt()) return
      if (!response.ok) {
        const failure = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null
        const code = typeof failure?.code === 'string' ? failure.code : ''
        const rejected = !priorUncertain && typeof failure?.error === 'string' && failure.error.length > 0 && definitive.get(code) === response.status
        this.store(intent, rejected ? 'REJECTED' : 'UNCERTAIN')
        this.publish({ phase: rejected ? 'REJECTED' : 'UNCERTAIN', intent,
          error: rejected && typeof failure?.error === 'string' ? failure.error : uncertainMessage })
        return
      }
      if (![200, 201].includes(response.status) || !body || typeof body !== 'object' || Array.isArray(body) || !('data' in body)) throw new Error('Receipt unavailable')
      const result = readTeacherCreateResult(body.data, this.scope.organizationId)
      const receiptInput = { fullName: result.fullName, email: result.email, phone: result.phone, specialties: result.specialties, notes: result.notes }
      if (teacherCreateCanonicalJson(receiptInput) !== teacherCreateCanonicalJson(intent.input)) throw new Error('Receipt belongs to another intent')
      this.finish(intent, result)
      // An old-scope receipt never clears its journal or produces feedback; recovery stays explicit.
    } catch {
      if (!ownsAttempt()) return
      try { this.store(intent, 'UNCERTAIN') } catch { /* A prior durable PENDING journal remains recoverable. */ }
      this.publish({ phase: 'UNCERTAIN', intent, error: uncertainMessage })
    } finally {
      clearTimeout(timeout)
      if (this.inFlight === abort) this.inFlight = null
    }
  }
}
