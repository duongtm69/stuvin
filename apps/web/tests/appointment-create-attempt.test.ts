import { describe, expect, it } from 'vitest'
import {
  StaffAppointmentAttemptTracker,
  isDefinitiveAppointmentRejection,
  readAppointmentCustomerChoices,
  readStaffAppointmentReceipt,
  restoreStaffAppointment, storeStaffAppointment, clearStoredStaffAppointment,
  staffAppointmentStorageKey, STAFF_APPOINTMENT_ATTEMPT_TTL,
  storeStaffAppointmentRetryKey, isAppointmentReviewConflict, readStaffAppointmentLookup,
  redactStoredStaffAppointment,
  type AppointmentCommandStorage,
  type StaffAppointmentDraft,
} from '../lib/appointment-create-attempt'

const draft: StaffAppointmentDraft = {
  customerProfileId: 'customer-a', offeringId: 'service-a', teacherId: 'teacher-a',
  startAt: '2026-11-01T09:00:00', durationMinutes: 60, autoConfirm: true,
}
const scope = JSON.stringify(['organization-a', 'actor-a', 'session-a', 'https://studio.example.invalid'])

function tabStorage(): AppointmentCommandStorage {
  const values = new Map<string, string>()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: key => { values.delete(key) } }
}

describe('Staff appointment reload recovery', () => {
  const storageKey = staffAppointmentStorageKey('organization-a', 'actor-a')
  const createdAt = Date.UTC(2026, 9, 28, 9)
  const commandKey = 'staff_appointment_test_command_a'
  const attempt = () => new StaffAppointmentAttemptTracker().begin(scope, draft, 'STUVIN customer fixture', () => commandKey, createdAt)!.attempt

  it('restores the exact serialized command in a new mounted form after reloading the tab', () => {
    const storage = tabStorage(), original = attempt()
    expect(storeStaffAppointment(storage, storageKey, original)).toBe(true)
    const recovered = restoreStaffAppointment(storage, storageKey, scope, createdAt + 60000)
    expect(recovered.status).toBe('RESTORED')
    if (recovered.status !== 'RESTORED') throw new Error('Expected a recoverable pending command')
    const reloadedForm = new StaffAppointmentAttemptTracker()
    reloadedForm.restore(recovered.attempt)
    const retry = reloadedForm.begin(scope, { ...draft, customerProfileId: 'customer-b' }, 'other customer', () => 'must-not-create-a-new-key', createdAt + 60000)!
    expect(retry.attempt.body).toBe(original.body)
    expect(retry.attempt.key).toBe(commandKey)
    expect(retry.attempt.customerName).toBe(original.customerName)
  })

  it('retains only an unresolved command marker at expiry and refuses a new command', () => {
    const storage = tabStorage()
    storeStaffAppointment(storage, storageKey, attempt())
    const result = restoreStaffAppointment(storage, storageKey, scope, createdAt + STAFF_APPOINTMENT_ATTEMPT_TTL)
    expect(result).toMatchObject({ status: 'REVIEW', key: commandKey, storageAvailable: true })
    const marker = JSON.parse(storage.getItem(storageKey)!)
    expect(marker).toEqual({ version: 1, state: 'REVIEW', scopeKey: scope, key: commandKey, reason: 'EXPIRED' })
    expect(storage.getItem(storageKey)).not.toContain('customer-a')
    expect(storage.getItem(storageKey)).not.toContain('STUVIN customer fixture')
    const form = new StaffAppointmentAttemptTracker()
    form.setScope(scope); form.requireReview()
    expect(() => form.begin(scope, draft, 'next customer', () => 'new-key', createdAt + STAFF_APPOINTMENT_ATTEMPT_TTL)).toThrow('APPOINTMENT_REVIEW_REQUIRED')
    expect(restoreStaffAppointment(storage, storageKey, scope, createdAt + 10 * STAFF_APPOINTMENT_ATTEMPT_TTL)).toMatchObject({ status: 'REVIEW', key: commandKey })
  })

  it.each(['broken-json', JSON.stringify({ version: 1, state: 'PENDING', scopeKey: scope, key: 'staff_appointment_test_command_a', body: 'broken-json' })])('keeps corrupt unresolved data blocked for review: %s', serialized => {
    const storage = tabStorage()
    storage.setItem(storageKey, serialized)
    expect(restoreStaffAppointment(storage, storageKey, scope, createdAt)).toMatchObject({ status: 'REVIEW' })
    expect(JSON.parse(storage.getItem(storageKey)!).state).toBe('REVIEW')
    expect(JSON.parse(storage.getItem(storageKey)!)).not.toHaveProperty('body')
  })

  it('does not mistake a corrupt record with a different scope for a safe account switch', () => {
    const storage = tabStorage()
    storage.setItem(storageKey, JSON.stringify({ version: 1, state: 'PENDING', scopeKey: 'corrupt-scope', key: commandKey, body: 'broken-json' }))
    expect(restoreStaffAppointment(storage, storageKey, scope, createdAt)).toMatchObject({ status: 'REVIEW', key: commandKey })
  })

  it('redacts the draft and preserves its lookup key when the same actor signs in with a new session', () => {
    const storage = tabStorage()
    storeStaffAppointment(storage, storageKey, attempt())
    const nextScope = JSON.stringify(['organization-a', 'actor-a', 'session-b', 'https://studio.example.invalid'])
    expect(restoreStaffAppointment(storage, storageKey, nextScope, createdAt + 1000)).toEqual({ status: 'REVIEW', key: commandKey, storageAvailable: true })
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ version: 1, state: 'REVIEW', scopeKey: nextScope, key: commandKey, reason: 'SESSION_CHANGED' })
    expect(storage.getItem(storageKey)).not.toContain('customer-a')
  })

  it.each([
    ['organization-b', 'actor-a', 'session-b', 'https://studio.example.invalid'],
    ['organization-a', 'actor-b', 'session-b', 'https://studio.example.invalid'],
    ['organization-a', 'actor-a', 'session-b', 'https://other.example.invalid'],
  ])('does not restore customer data into another principal/origin: %s', (...parts) => {
    const storage = tabStorage()
    storeStaffAppointment(storage, storageKey, attempt())
    expect(restoreStaffAppointment(storage, storageKey, JSON.stringify(parts), createdAt + 1000)).toEqual({ status: 'EMPTY' })
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ version: 1, state: 'REVIEW', scopeKey: scope, key: commandKey, reason: 'SCOPE_CHANGED' })
  })

  it('redacts on logout/account change without forgetting the original actor’s unresolved key', () => {
    const storage = tabStorage()
    storeStaffAppointment(storage, storageKey, attempt())
    expect(redactStoredStaffAppointment(storage, storageKey, scope)).toBe(true)
    expect(JSON.parse(storage.getItem(storageKey)!)).toEqual({ version: 1, state: 'REVIEW', scopeKey: scope, key: commandKey, reason: 'SCOPE_CHANGED' })
    expect(restoreStaffAppointment(storage, storageKey, scope, createdAt + 1000)).toMatchObject({ status: 'REVIEW', key: commandKey })
  })

  it('removes recovery only after the caller has a definitive outcome', () => {
    const storage = tabStorage()
    storeStaffAppointment(storage, storageKey, attempt())
    expect(clearStoredStaffAppointment(storage, storageKey)).toBe(true)
    expect(restoreStaffAppointment(storage, storageKey, scope, createdAt + 1000)).toEqual({ status: 'EMPTY' })
    expect(staffAppointmentStorageKey('organization-b', 'actor-a')).not.toBe(storageKey)
    expect(staffAppointmentStorageKey('organization-a', 'actor-b')).not.toBe(storageKey)
  })

  it('reports unavailable storage instead of claiming reload recovery', () => {
    const unavailable: AppointmentCommandStorage = {
      getItem: () => { throw new Error('Storage disabled') }, setItem: () => { throw new Error('Storage disabled') }, removeItem: () => { throw new Error('Storage disabled') },
    }
    expect(restoreStaffAppointment(unavailable, storageKey, scope, createdAt)).toEqual({ status: 'UNAVAILABLE' })
    expect(storeStaffAppointment(unavailable, storageKey, attempt())).toBe(false)
    expect(clearStoredStaffAppointment(unavailable, storageKey)).toBe(false)
  })

  it('pins a verified-empty key across editing, reload and a later validation rejection', () => {
    const storage = tabStorage()
    storeStaffAppointmentRetryKey(storage, storageKey, scope, commandKey)
    const recovery = restoreStaffAppointment(storage, storageKey, scope, createdAt)
    expect(recovery).toEqual({ status: 'RETRY_KEY', key: commandKey })
    const reloaded = new StaffAppointmentAttemptTracker()
    reloaded.setScope(scope)
    reloaded.allowNewDraftWithKey(commandKey)
    const next = reloaded.begin(scope, { ...draft, customerProfileId: 'customer-b' }, 'next customer', () => 'must-not-mint-a-key', createdAt)!
    expect(next.attempt.key).toBe(commandKey)
    expect(next.attempt.retainKeyOnRejection).toBe(true)
    storeStaffAppointment(storage, storageKey, next.attempt)
    const pendingRecovery = restoreStaffAppointment(storage, storageKey, scope, createdAt + 1000)
    if (pendingRecovery.status !== 'RESTORED') throw new Error('Expected a recoverable pending command')
    const anotherReload = new StaffAppointmentAttemptTracker()
    anotherReload.restore(pendingRecovery.attempt)
    const rejected = anotherReload.begin(scope, draft, 'fixture', () => 'unused-key', createdAt + 1000)!
    anotherReload.finish(rejected, 'REJECTED')
    expect(anotherReload.retainedKeyFor(scope)).toBe(commandKey)
    expect(anotherReload.begin(scope, draft, 'fixture', () => 'must-not-mint-a-key', createdAt + 2000)!.attempt.key).toBe(commandKey)
  })

  it('does not mint a new key when a still-mounted unknown attempt expires', () => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => commandKey, createdAt)!
    commands.finish(first, 'UNKNOWN')
    expect(() => commands.begin(scope, draft, 'next customer', () => 'new-key', createdAt + STAFF_APPOINTMENT_ATTEMPT_TTL)).toThrow('APPOINTMENT_REVIEW_REQUIRED')
    expect(commands.pendingFor(scope)?.key).toBe(commandKey)
  })
})

describe('Staff appointment command recovery', () => {
  it('blocks a concurrent click before React can render its pending state', () => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    expect(commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-second')).toBeNull()
    expect(commands.isCurrent(first)).toBe(true)
  })

  it('retries the exact original body and key after a lost response, even if a new draft is supplied', () => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    expect(commands.finish(first, 'UNKNOWN')).toBe(true)
    const retry = commands.begin(scope, { ...draft, customerProfileId: 'customer-b', durationMinutes: 30, notes: 'changed form' }, 'other customer', () => 'key-second')!
    expect(retry.attempt).toBe(first.attempt)
    expect(JSON.parse(retry.attempt.body)).toEqual({ ...draft, idempotencyKey: 'key-first' })
    expect(commands.isCurrent(first)).toBe(false)
    expect(commands.finish(first, 'SUCCESS')).toBe(false)
    expect(commands.isCurrent(retry)).toBe(true)
  })

  it.each(['SUCCESS', 'REJECTED'] as const)('permits a new command only after %s', outcome => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    commands.finish(first, outcome)
    const next = commands.begin(scope, { ...draft, customerProfileId: 'customer-b' }, 'next customer', () => 'key-next')!
    expect(next.attempt.key).toBe('key-next')
    expect(JSON.parse(next.attempt.body).customerProfileId).toBe('customer-b')
  })

  it.each(['organization-b', 'actor-b', 'session-b', 'https://other.example.invalid'])('invalidates old callbacks when scope changes to %s', changed => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    commands.setScope(changed)
    expect(commands.pendingFor(scope)).toBeNull()
    expect(commands.isCurrent(first)).toBe(false)
    expect(commands.finish(first, 'UNKNOWN')).toBe(false)
    const next = commands.begin(changed, draft, 'STUVIN customer fixture', () => 'key-next')!
    expect(next.attempt.key).toBe('key-next')
  })

  it('clears memory on unmount/logout without allowing a late response to resurrect a command', () => {
    const commands = new StaffAppointmentAttemptTracker()
    const first = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    commands.setScope(null)
    expect(commands.finish(first, 'SUCCESS')).toBe(false)
    expect(commands.pendingFor(scope)).toBeNull()
  })

  it('distinguishes definitive validation/permission errors from outcomes that need the same command', () => {
    for (const status of [400, 401, 403, 404, 409, 422]) expect(isDefinitiveAppointmentRejection(status)).toBe(true)
    for (const status of [200, 408, 425, 429, 499, 500, 502, 503, 504]) expect(isDefinitiveAppointmentRejection(status)).toBe(false)
  })
})

describe('Staff appointment server evidence', () => {
  it('keeps identity/idempotency conflicts in review and accepts only verified lookup states', () => {
    expect(isAppointmentReviewConflict(409, 'IDEMPOTENCY_CONFLICT')).toBe(true)
    expect(isAppointmentReviewConflict(409, 'STUDIO_CONTEXT_CHANGED')).toBe(true)
    expect(isAppointmentReviewConflict(409, 'CUSTOMER_IDENTITY_AMBIGUOUS')).toBe(false)
    expect(readStaffAppointmentLookup({ data: { state: 'NOT_RECORDED' } })).toEqual({ state: 'NOT_RECORDED' })
    expect(readStaffAppointmentLookup({ data: { state: 'RECORDED', appointmentId: 'appointment-a', status: 'CONFIRMED', version: 2, removed: false } })).toEqual({ state: 'RECORDED', appointmentId: 'appointment-a', status: 'CONFIRMED', version: 2, removed: false })
    for (const value of [null, { data: { state: 'RECORDED' } }, { data: { state: 'UNKNOWN' } }, { data: { state: 'RECORDED', appointmentId: 'appointment-a', status: 'CONFIRMED', version: 0, removed: false } }]) expect(() => readStaffAppointmentLookup(value)).toThrow()
  })
  it('keeps only operational actual-tenant choices and distinguishes duplicate names by stable ID and phone', () => {
    const common = { organizationId: 'organization-a', fullName: 'STUVIN customer fixture', status: 'ACTIVE', deletedAt: null, archivedAt: null }
    expect(readAppointmentCustomerChoices({ items: [
      { ...common, id: 'a', phone: '0900000001' }, { ...common, id: 'b', phone: '0900000002' },
      { ...common, id: 'archived', phone: null, archivedAt: '2026-01-01' },
    ] }, 'organization-a')).toEqual([
      { id: 'a', fullName: common.fullName, phone: '0900000001' }, { id: 'b', fullName: common.fullName, phone: '0900000002' },
    ])
    expect(() => readAppointmentCustomerChoices({ items: [{ ...common, organizationId: 'organization-b', id: 'foreign', phone: null }] }, 'organization-a')).toThrow()
  })

  it('requires a persisted appointment receipt for the requested tenant and canonical participant', () => {
    const commands = new StaffAppointmentAttemptTracker()
    const { attempt } = commands.begin(scope, draft, 'STUVIN customer fixture', () => 'key-first')!
    expect(readStaffAppointmentReceipt({ data: { id: 'appointment-a', organizationId: 'organization-a', customerProfileId: 'customer-a' } }, 'organization-a', attempt)).toBe('appointment-a')
    for (const data of [null, { id: 'appointment-a' }, { id: 'appointment-a', organizationId: 'organization-b', customerProfileId: 'customer-a' }, { id: 'appointment-a', organizationId: 'organization-a', customerProfileId: 'customer-b' }]) {
      expect(() => readStaffAppointmentReceipt({ data }, 'organization-a', attempt)).toThrow()
    }
  })
})
