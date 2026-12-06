export const STAFF_APPOINTMENT_ATTEMPT_TTL = 2 * 60 * 60 * 1000

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

export interface StaffAppointmentDraft {
  customerProfileId?: string | undefined
  customerName?: string | undefined
  customerPhone?: string | undefined
  offeringId: string
  teacherId: string
  locationId?: string | undefined
  catalogQuoteId?: string | undefined
  catalogQuoteHash?: string | undefined
  roomId?: string | undefined
  startAt: string
  durationMinutes: number
  notes?: string | undefined
  autoConfirm: boolean
}

export interface AppointmentCustomerChoice {
  id: string
  fullName: string
  phone: string | null
}

export interface StaffAppointmentAttempt {
  readonly scopeKey: string
  readonly key: string
  readonly body: string
  readonly customerName: string
  readonly customerProfileId: string | undefined
  readonly createdAt: number
  readonly expiresAt: number
  readonly retainKeyOnRejection: boolean
}

export interface StaffAppointmentLease {
  readonly attempt: StaffAppointmentAttempt
  readonly sequence: number
}

/** A mounted form keeps one exact command until the server gives a definitive answer. */
export class StaffAppointmentAttemptTracker {
  private scopeKey: string | null = null
  private pending: StaffAppointmentAttempt | null = null
  private active: StaffAppointmentLease | null = null
  private sequence = 0
  private reviewRequired = false
  private retryKey: string | null = null

  setScope(scopeKey: string | null) {
    if (this.scopeKey === scopeKey) return
    this.scopeKey = scopeKey
    this.pending = null
    this.active = null
    this.reviewRequired = false
    this.retryKey = null
  }

  restore(attempt: StaffAppointmentAttempt) {
    this.setScope(attempt.scopeKey)
    if (this.active) throw new Error('APPOINTMENT_ATTEMPT_BUSY')
    this.pending = Object.freeze(attempt)
    this.retryKey = attempt.retainKeyOnRejection ? attempt.key : null
  }

  allowNewDraftWithKey(key: string) {
    this.pending = null
    this.active = null
    this.reviewRequired = false
    this.retryKey = key
  }

  retainedKeyFor(scopeKey: string | null): string | null {
    return scopeKey !== null && this.scopeKey === scopeKey ? this.retryKey : null
  }

  acknowledgeRecorded() {
    this.pending = null
    this.active = null
    this.reviewRequired = false
    this.retryKey = null
  }

  requireReview() {
    this.pending = null
    this.active = null
    this.reviewRequired = true
  }

  pendingFor(scopeKey: string | null): StaffAppointmentAttempt | null {
    return scopeKey !== null && this.scopeKey === scopeKey ? this.pending : null
  }

  begin(scopeKey: string, draft: StaffAppointmentDraft, customerName: string, createKey: () => string, now = Date.now()): StaffAppointmentLease | null {
    this.setScope(scopeKey)
    if (this.reviewRequired || (this.pending && this.pending.expiresAt <= now)) throw new Error('APPOINTMENT_REVIEW_REQUIRED')
    if (this.active) return null
    if (!this.pending) {
      const key = this.retryKey ?? createKey()
      this.pending = Object.freeze({
        scopeKey, key, body: JSON.stringify({ ...draft, idempotencyKey: key }),
        customerName, customerProfileId: draft.customerProfileId,
        createdAt: now, expiresAt: now + STAFF_APPOINTMENT_ATTEMPT_TTL,
        retainKeyOnRejection: this.retryKey !== null,
      })
    }
    this.active = Object.freeze({ attempt: this.pending, sequence: ++this.sequence })
    return this.active
  }

  isCurrent(lease: StaffAppointmentLease): boolean {
    return this.active === lease && this.scopeKey === lease.attempt.scopeKey
  }

  finish(lease: StaffAppointmentLease, outcome: 'SUCCESS' | 'REJECTED' | 'UNKNOWN'): boolean {
    if (!this.isCurrent(lease)) return false
    this.active = null
    if (outcome !== 'UNKNOWN') this.pending = null
    if (outcome === 'SUCCESS') this.retryKey = null
    return true
  }
}

/** Proxy timeouts, early responses and rate limits retain the same command for retry. */
export function isDefinitiveAppointmentRejection(status: number): boolean {
  return status >= 400 && status < 500 && ![408, 425, 429, 499].includes(status)
}

export function isAppointmentReviewConflict(status: number, code: unknown): boolean {
  return status === 409 && typeof code === 'string'
    && ['IDEMPOTENCY_CONFLICT', 'STUDIO_CONTEXT_CHANGED', 'APPOINTMENT_IDEMPOTENCY_CONFLICT', 'APPOINTMENT_IDENTITY_CONFLICT', 'APPOINTMENT_IDEMPOTENCY_LEGACY_UNBOUND', 'STUDIO_SCOPE_MISMATCH'].includes(code)
}

export interface AppointmentCommandStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
export function staffAppointmentStorageKey(organizationId: string, actorId: string): string {
  return `stuvin:staff-appointment:v1:${encodeURIComponent(organizationId)}:${encodeURIComponent(actorId)}`
}
export function clearStoredStaffAppointment(storage: AppointmentCommandStorage | null, key: string): boolean {
  try { if (!storage) return false; storage.removeItem(key); return true } catch { return false }
}
export function storeStaffAppointment(storage: AppointmentCommandStorage | null, key: string, attempt: StaffAppointmentAttempt): boolean {
  try {
    if (!storage) return false
    storage.setItem(key, JSON.stringify({ version: 1, state: 'PENDING', ...attempt }))
    return true
  } catch { return false }
}
export function markStoredStaffAppointmentForReview(
  storage: AppointmentCommandStorage | null, storageKey: string, scopeKey: string,
  commandKey: string | null, reason: 'EXPIRED' | 'CORRUPT' | 'CONFLICT' | 'SCOPE_CHANGED' | 'SESSION_CHANGED',
): boolean {
  try {
    if (!storage) return false
    // Retain only the command marker. Expired or malformed customer drafts are removed.
    storage.setItem(storageKey, JSON.stringify({ version: 1, state: 'REVIEW', scopeKey, key: commandKey, reason }))
    return true
  } catch { return false }
}
function scopeParts(value: unknown): string[] | null {
  try {
    const parts: unknown = typeof value === 'string' ? JSON.parse(value) : null
    return Array.isArray(parts) && parts.length === 4 && parts.every(part => typeof part === 'string' && part.length > 0) ? parts as string[] : null
  } catch { return null }
}

/** Logout/account changes remove customer drafts while preserving a recoverable command marker. */
export function redactStoredStaffAppointment(storage: AppointmentCommandStorage | null, storageKey: string, fallbackScope: string): boolean {
  try {
    if (!storage) return false
    const serialized = storage.getItem(storageKey)
    if (serialized === null) return true
    let value: Record<string, unknown> | null = null
    try { value = record(JSON.parse(serialized)) } catch { /* Preserve an unresolved marker without guessing the body. */ }
    const key = typeof value?.key === 'string' && /^[A-Za-z0-9_-]{16,255}$/.test(value.key) ? value.key : null
    const scope = typeof value?.scopeKey === 'string' && scopeParts(value.scopeKey) ? value.scopeKey : fallbackScope
    return markStoredStaffAppointmentForReview(storage, storageKey, scope, key, 'SCOPE_CHANGED')
  } catch { return false }
}
export function storeStaffAppointmentRetryKey(storage: AppointmentCommandStorage | null, storageKey: string, scopeKey: string, key: string): boolean {
  try {
    if (!storage) return false
    storage.setItem(storageKey, JSON.stringify({ version: 1, state: 'RETRY_KEY', scopeKey, key }))
    return true
  } catch { return false }
}
export type StaffAppointmentRecovery =
  | { status: 'EMPTY' | 'UNAVAILABLE' }
  | { status: 'RESTORED'; attempt: StaffAppointmentAttempt }
  | { status: 'REVIEW'; key: string | null; storageAvailable: boolean }
  | { status: 'RETRY_KEY'; key: string }

export function restoreStaffAppointment(
  storage: AppointmentCommandStorage | null, storageKey: string, scopeKey: string, now = Date.now(),
): StaffAppointmentRecovery {
  let serialized: string | null
  try { if (!storage) return { status: 'UNAVAILABLE' }; serialized = storage.getItem(storageKey) }
  catch { return { status: 'UNAVAILABLE' } }
  if (serialized === null) return { status: 'EMPTY' }
  let value: Record<string, unknown> | null = null
  try { value = record(JSON.parse(serialized)) } catch { /* A corrupt record must never silently start a second command. */ }
  const savedKey = typeof value?.key === 'string' && /^[A-Za-z0-9_-]{16,255}$/.test(value.key) ? value.key : null
  const savedScopeParts = scopeParts(value?.scopeKey), currentScopeParts = scopeParts(scopeKey)
  const recognizedScope = savedScopeParts !== null
  if (!currentScopeParts) return { status: 'REVIEW', key: savedKey, storageAvailable: false }
  if (value?.version === 1 && savedScopeParts && currentScopeParts && value.scopeKey !== scopeKey) {
    const samePrincipal = savedScopeParts[0] === currentScopeParts[0] && savedScopeParts[1] === currentScopeParts[1] && savedScopeParts[3] === currentScopeParts[3]
    const storageAvailable = markStoredStaffAppointmentForReview(storage, storageKey,
      samePrincipal ? scopeKey : value.scopeKey as string, savedKey, samePrincipal ? 'SESSION_CHANGED' : 'SCOPE_CHANGED')
    return samePrincipal ? { status: 'REVIEW', key: savedKey, storageAvailable } : { status: storageAvailable ? 'EMPTY' : 'UNAVAILABLE' }
  }
  if (value?.version === 1 && value.state === 'RETRY_KEY' && recognizedScope && savedKey !== null) {
    return { status: 'RETRY_KEY', key: savedKey }
  }
  if (value?.version === 1 && value.state === 'REVIEW' && recognizedScope && ['EXPIRED', 'CORRUPT', 'CONFLICT', 'SCOPE_CHANGED', 'SESSION_CHANGED'].includes(String(value.reason))) {
    return { status: 'REVIEW', key: savedKey, storageAvailable: true }
  }
  let body: Record<string, unknown> | null = null
  try { if (typeof value?.body === 'string' && value.body.length < 20000) body = record(JSON.parse(value.body)) } catch { /* Preserve an unresolved command marker below. */ }
  const allowed = ['customerProfileId', 'customerName', 'customerPhone', 'offeringId', 'teacherId', 'locationId', 'catalogQuoteId', 'catalogQuoteHash', 'roomId', 'startAt', 'durationMinutes', 'notes', 'autoConfirm', 'idempotencyKey']
  const nonEmptyString = (item: unknown, maximum: number) => typeof item === 'string' && item.trim().length > 0 && item.length <= maximum
  const valid = value?.version === 1 && value.state === 'PENDING' && recognizedScope && value.scopeKey === scopeKey && savedKey !== null
    && typeof value.body === 'string' && nonEmptyString(value.customerName, 200)
    && typeof value.createdAt === 'number' && Number.isSafeInteger(value.createdAt) && value.createdAt <= now + 60000
    && typeof value.expiresAt === 'number' && value.expiresAt === value.createdAt + STAFF_APPOINTMENT_ATTEMPT_TTL
    && typeof value.retainKeyOnRejection === 'boolean'
    && body && Object.keys(body).every(key => allowed.includes(key)) && body.idempotencyKey === savedKey
    && nonEmptyString(body.offeringId, 255) && nonEmptyString(body.teacherId, 255) && nonEmptyString(body.startAt, 100)
    && typeof body.durationMinutes === 'number' && Number.isInteger(body.durationMinutes) && body.durationMinutes > 0
    && typeof body.autoConfirm === 'boolean'
    && (body.customerProfileId === undefined ? nonEmptyString(body.customerName, 200) : nonEmptyString(body.customerProfileId, 255))
    && body.customerProfileId === value.customerProfileId
    && (body.customerPhone === undefined || typeof body.customerPhone === 'string')
    && (body.locationId === undefined || nonEmptyString(body.locationId,255))
    && ((body.catalogQuoteId === undefined && body.catalogQuoteHash === undefined) || (nonEmptyString(body.catalogQuoteId,200) && typeof body.catalogQuoteHash === 'string' && /^[a-f0-9]{64}$/.test(body.catalogQuoteHash)))
    && (body.roomId === undefined || typeof body.roomId === 'string')
    && (body.notes === undefined || typeof body.notes === 'string')
  if (valid && typeof value?.expiresAt === 'number' && value.expiresAt > now) {
    return { status: 'RESTORED', attempt: Object.freeze({
      scopeKey, key: savedKey!, body: value.body as string, customerName: value.customerName as string,
      customerProfileId: typeof value.customerProfileId === 'string' ? value.customerProfileId : undefined,
      createdAt: value.createdAt as number, expiresAt: value.expiresAt,
      retainKeyOnRejection: value.retainKeyOnRejection as boolean,
    }) }
  }
  return { status: 'REVIEW', key: savedKey,
    storageAvailable: markStoredStaffAppointmentForReview(storage, storageKey, scopeKey, savedKey, valid ? 'EXPIRED' : 'CORRUPT') }
}


export function readAppointmentCustomerChoices(raw: unknown, organizationId: string): AppointmentCustomerChoice[] {
  const result = record(raw)
  if (!Array.isArray(result?.items)) throw new Error('CUSTOMER_SEARCH_RESPONSE_INVALID')
  return result.items.flatMap((rawItem: unknown) => {
    const item = record(rawItem)
    if (!item || item.organizationId !== organizationId || typeof item.id !== 'string' || !item.id
      || typeof item.fullName !== 'string' || !item.fullName || (item.phone !== null && typeof item.phone !== 'string')) {
      throw new Error('CUSTOMER_SEARCH_RESPONSE_INVALID')
    }
    if (item.status !== 'ACTIVE' || item.deletedAt != null || item.archivedAt != null) return []
    return [{ id: item.id, fullName: item.fullName, phone: item.phone }]
  })
}

/** An HTTP success without a matching persisted appointment is still an unknown outcome. */
export function readStaffAppointmentReceipt(raw: unknown, organizationId: string, attempt: StaffAppointmentAttempt): string {
  const data = record(record(raw)?.data)
  if (!data || typeof data.id !== 'string' || !data.id || data.organizationId !== organizationId
    || typeof data.customerProfileId !== 'string' || !data.customerProfileId
    || (attempt.customerProfileId !== undefined && data.customerProfileId !== attempt.customerProfileId)) {
    throw new Error('APPOINTMENT_RECEIPT_INVALID')
  }
  return data.id
}

export type StaffAppointmentLookup =
  | { state: 'NOT_RECORDED' }
  | { state: 'RECORDED'; appointmentId: string; status: string; version: number; removed: boolean }
export function readStaffAppointmentLookup(raw: unknown): StaffAppointmentLookup {
  const data = record(record(raw)?.data)
  if (data?.state === 'NOT_RECORDED') return { state: 'NOT_RECORDED' }
  if (data?.state === 'RECORDED' && typeof data.appointmentId === 'string' && data.appointmentId.length > 0
    && typeof data.status === 'string' && ['REQUESTED', 'HELD', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'DECLINED', 'NO_SHOW', 'EXPIRED'].includes(data.status)
    && typeof data.version === 'number' && Number.isInteger(data.version) && data.version >= 1 && typeof data.removed === 'boolean') {
    return { state: 'RECORDED', appointmentId: data.appointmentId, status: data.status, version: data.version, removed: data.removed }
  }
  throw new Error('APPOINTMENT_LOOKUP_INVALID')
}
