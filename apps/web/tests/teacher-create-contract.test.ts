import { describe, expect, it } from 'vitest'
import { TEACHER_CREATE_MAX_BODY_BYTES, TeacherCreateError, assertTeacherCreateExpectedScope, parseTeacherCreateCommandKey, parseTeacherCreateInput, readTeacherCreateBody, readTeacherCreateResult, teacherCreateCanonicalJson } from '../lib/teacher-create-contract'

const input = { fullName: ' STUVIN   giáo viên ', email: ' CONTACT@EXAMPLE.INVALID ', phone: '  +84 1234 ', specialties: [' Yoga ', 'Pilates', 'Yoga'], notes: '  Ghi chú\nliên hệ  ' }
const actor = { organizationId: 'studio-one', userId: 'actor-one', sessionId: 'session-one' }
const key = '12345678-1234-4234-8234-123456789abc'
const code = (expected: string) => expect.objectContaining({ code: expected })

describe('Teacher CREATE browser-safe strict contract — no database/network execution', () => {
  it('normalizes contact fields and canonical tag order without granting identity', () => {
    expect(parseTeacherCreateInput(input)).toEqual({ fullName: 'STUVIN giáo viên', email: 'contact@example.invalid', phone: '+84 1234', specialties: ['Pilates', 'Yoga'], notes: 'Ghi chú\nliên hệ' })
    expect(parseTeacherCreateInput({ fullName: 'STUVIN', email: '', phone: null, notes: ' ' })).toEqual({ fullName: 'STUVIN', email: null, phone: null, specialties: [], notes: null })
  })
  it('uses equivalent Unicode and whitespace as one canonical intent', () => {
    const a = { fullName: 'Jose\u0301   STUVIN', specialties: [' Yoga', 'Pilates', 'Yoga'] }
    const b = { specialties: ['Pilates', 'Yoga'], fullName: 'José\nSTUVIN', notes: null, phone: null, email: null }
    expect(teacherCreateCanonicalJson(parseTeacherCreateInput(a))).toBe(teacherCreateCanonicalJson(parseTeacherCreateInput(b)))
    expect(parseTeacherCreateInput({ fullName: 'A' + ' '.repeat(250) + 'B' }).fullName).toBe('A B')
  })
  it.each(['userId', 'role', 'organizationId', 'status', 'bio', 'payRateAmount', 'payRateType', 'commandKey'])('rejects injected or unrelated field %s', field => {
    expect(() => parseTeacherCreateInput({ ...input, [field]: 'injected' })).toThrow(code('TEACHER_CREATE_INPUT_INVALID'))
  })
  it.each([null, [], { fullName: 1 }, { ...input, email: {} }, { ...input, phone: 3 }, { ...input, notes: [] }, { ...input, specialties: 'Yoga' }, { ...input, specialties: [null] }, { ...input, email: 'not-an-address' }])('rejects malformed data without coercing values (%j)', value => {
    expect(() => parseTeacherCreateInput(value)).toThrow(code('TEACHER_CREATE_INPUT_INVALID'))
  })
  it('enforces exact bounds on all stored text and tags', () => {
    expect(parseTeacherCreateInput({ fullName: 'a'.repeat(200), phone: '1'.repeat(60), notes: 'n'.repeat(4000), specialties: Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(80, 'a')) }).specialties).toHaveLength(20)
    for (const delta of [{ fullName: 'a'.repeat(201) }, { email: 'e'.repeat(245) + '@example.invalid' }, { phone: '1'.repeat(61) }, { notes: 'n'.repeat(4001) }, { specialties: ['a'.repeat(81)] }, { specialties: Array(21).fill('Yoga') }]) expect(() => parseTeacherCreateInput({ ...input, ...delta })).toThrow(code('TEACHER_CREATE_INPUT_INVALID'))
  })
  it('rejects NUL, unpaired surrogates and one-line contact control characters', () => {
    for (const delta of [{ fullName: 'STUVIN\u0000' }, { fullName: '\ud800' }, { phone: '123\n456' }, { email: 'a\tb@example.invalid' }, { notes: 'text\u0001' }]) expect(() => parseTeacherCreateInput({ ...input, ...delta })).toThrow(code('TEACHER_CREATE_INPUT_INVALID'))
  })
  it('validates UUID keys independently from body fields', () => {
    expect(parseTeacherCreateCommandKey(key.toUpperCase())).toBe(key)
    for (const value of [null, '', 'new-key', '12345678-1234-0234-8234-123456789abc']) expect(() => parseTeacherCreateCommandKey(value)).toThrow(code('TEACHER_CREATE_COMMAND_KEY_INVALID'))
  })
  it('requires all selectors and rejects a changed actual actor/session/studio', () => {
    const headers = new Headers({ 'x-stuvin-expected-organization-id': actor.organizationId, 'x-stuvin-expected-user-id': actor.userId, 'x-stuvin-expected-session-id': actor.sessionId })
    expect(() => assertTeacherCreateExpectedScope(headers, actor)).not.toThrow()
    for (const name of [...headers.keys()]) {
      const missing = new Headers(headers); missing.delete(name)
      expect(() => assertTeacherCreateExpectedScope(missing, actor)).toThrow(code('TEACHER_CREATE_EXPECTED_SCOPE_REQUIRED'))
      const foreign = new Headers(headers); foreign.set(name, 'changed')
      expect(() => assertTeacherCreateExpectedScope(foreign, actor)).toThrow(code('STUDIO_CONTEXT_CHANGED'))
    }
  })
  it('reads actual UTF-8 Request streams without performing a request', async () => {
    const request = new Request('https://studio.example.invalid/api/teachers', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(input) })
    expect(await readTeacherCreateBody(request)).toEqual(input)
  })
  it('rejects oversized UTF-8 bytes before parsing the body', async () => {
    const request = new Request('https://studio.example.invalid/api/teachers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ notes: 'é'.repeat(TEACHER_CREATE_MAX_BODY_BYTES / 2) }) })
    await expect(readTeacherCreateBody(request)).rejects.toMatchObject({ code: 'TEACHER_CREATE_BODY_TOO_LARGE', status: 413 })
  })
  it('cancels a bounded stream even if the stream cancellation reports its own error', async () => {
    let cancelled = false
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({ start(controller) { controller.enqueue(new Uint8Array(TEACHER_CREATE_MAX_BODY_BYTES + 1)) }, cancel() { cancelled = true; throw new Error('declared stream cancellation error') } })
    await expect(readTeacherCreateBody({ body: stream, headers: new Headers({ 'content-type': 'application/json' }) })).rejects.toMatchObject({ code: 'TEACHER_CREATE_BODY_TOO_LARGE', status: 413 })
    expect(cancelled).toBe(true)
  })
  it('rejects unsupported content types, invalid JSON and invalid UTF-8 with controlled errors', async () => {
    await expect(readTeacherCreateBody(new Request('https://studio.example.invalid', { method: 'POST', body: '{}' }))).rejects.toMatchObject({ code: 'TEACHER_CREATE_CONTENT_TYPE_REQUIRED', status: 415 })
    for (const body of ['{', new Uint8Array([0xff])]) await expect(readTeacherCreateBody(new Request('https://studio.example.invalid', { method: 'POST', headers: { 'content-type': 'application/json' }, body }))).rejects.toMatchObject({ code: 'TEACHER_CREATE_JSON_INVALID', status: 400 })
  })
  it('validates the immutable original result without adopting a foreign studio or malformed record', () => {
    const fields = parseTeacherCreateInput(input)
    const result = { ...fields, id: 'instructor-one', organizationId: actor.organizationId, staffProfileId: 'staff-one', status: 'ACTIVE', bio: fields.notes, defaultPayRate: '-', appointmentPriceLevel: '-', classCount: 0, appointmentCount: 0, createdAt: '2026-11-17T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z' }
    expect(readTeacherCreateResult(result, actor.organizationId)).toEqual(result)
    for (const delta of [{ organizationId: 'foreign' }, { fullName: '' }, { bio: 'changed' }, { createdAt: 'invalid' }, { classCount: 1 }, { status: 'ARCHIVED' }]) expect(() => readTeacherCreateResult({ ...result, ...delta }, actor.organizationId)).toThrow(code('TEACHER_CREATE_RESULT_INVALID'))
    expect(new TeacherCreateError('TEACHER_CREATE_INPUT_INVALID', 400, 'STUVIN').status).toBe(400)
  })
})
