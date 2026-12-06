/** Browser-safe CREATE contract. Contact details do not grant login or membership. */
export const TEACHER_CREATE_MAX_BODY_BYTES = 32768
export const TEACHER_CREATE_LIMITS = Object.freeze({ fullName: 200, email: 254, phone: 60, notes: 4000, specialties: 20, specialty: 80 })
export interface TeacherCreateInput { fullName: string; email: string | null; phone: string | null; specialties: string[]; notes: string | null }
export interface TeacherCreateAuthority { organizationId: string; userId: string; sessionId: string }
export interface TeacherCreateResult {
  id: string; organizationId: string; fullName: string; email: string | null; phone: string | null;
  status: 'ACTIVE'; bio: string | null; specialties: string[]; notes: string | null; staffProfileId: string;
  defaultPayRate: '-'; appointmentPriceLevel: '-'; classCount: 0; appointmentCount: 0; createdAt: string; updatedAt: string;
}
export class TeacherCreateError extends Error {
  constructor(readonly code: string, readonly status: number, message: string, readonly quota?: { resourceKey: string; limit: number }) {
    super(message); this.name = 'TeacherCreateError'
  }
}
const invalid = (): never => { throw new TeacherCreateError('TEACHER_CREATE_INPUT_INVALID', 400, 'Thông tin giáo viên chưa hợp lệ.') }
function hasControls(value: string): boolean {
  for (const character of value) {
    const point = character.charCodeAt(0)
    if (point <= 8 || point === 11 || point === 12 || (point >= 14 && point <= 31) || point === 127) return true
  }
  return false
}
const unpairedSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u
function normalized(value: unknown, maximum: number, multiline = false): string {
  if (typeof value !== 'string' || unpairedSurrogate.test(value) || hasControls(value)) return invalid()
  const result = value.normalize('NFC').trim()
  if ((!multiline && /[\r\n\t]/u.test(result)) || result.length > maximum) return invalid()
  return result
}
function optional(value: unknown, maximum: number, multiline = false): string | null {
  if (value === undefined || value === null) return null
  return normalized(value, maximum, multiline) || null
}
function oneLine(value: unknown, maximum: number): string {
  // Whitespace in names/tags is presentation only, including pasted line breaks.
  if (typeof value !== 'string') return invalid()
  const result = normalized(value.replace(/[\r\n\t]/gu, ' ').normalize('NFC').trim().replace(/\s+/gu, ' '), maximum)
  if (!result) return invalid()
  return result
}
export function parseTeacherCreateInput(raw: unknown): TeacherCreateInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid()
  const value = raw as Record<string, unknown>
  if (Object.keys(value).some(key => !['fullName', 'email', 'phone', 'specialties', 'notes'].includes(key))) return invalid()
  const fullName = oneLine(value.fullName, TEACHER_CREATE_LIMITS.fullName)
  const email = optional(value.email, TEACHER_CREATE_LIMITS.email)?.toLowerCase() ?? null
  if (email && (email.length > TEACHER_CREATE_LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))) return invalid()
  const phone = optional(value.phone, TEACHER_CREATE_LIMITS.phone), notes = optional(value.notes, TEACHER_CREATE_LIMITS.notes, true)
  if (value.specialties !== undefined && !Array.isArray(value.specialties)) return invalid()
  const rawSpecialties = value.specialties ?? []
  if (!Array.isArray(rawSpecialties) || rawSpecialties.length > TEACHER_CREATE_LIMITS.specialties) return invalid()
  const specialties = [...new Set(rawSpecialties.map(item => oneLine(item, TEACHER_CREATE_LIMITS.specialty)))].sort()
  return { fullName, email, phone, specialties, notes }
}
export function parseTeacherCreateCommandKey(value: string | null): string {
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value))
    throw new TeacherCreateError('TEACHER_CREATE_COMMAND_KEY_INVALID', 400, 'Thiếu mã yêu cầu tạo giáo viên hợp lệ.')
  return value.toLowerCase()
}
export function assertTeacherCreateExpectedScope(headers: Headers, actual: TeacherCreateAuthority) {
  const expected = ['x-stuvin-expected-organization-id', 'x-stuvin-expected-user-id', 'x-stuvin-expected-session-id'].map(name => headers.get(name))
  if (expected.some(value => !value)) throw new TeacherCreateError('TEACHER_CREATE_EXPECTED_SCOPE_REQUIRED', 400, 'Thiếu thông tin xác nhận studio và phiên làm việc.')
  if (expected[0] !== actual.organizationId || expected[1] !== actual.userId || expected[2] !== actual.sessionId)
    throw new TeacherCreateError('STUDIO_CONTEXT_CHANGED', 409, 'Studio hoặc phiên làm việc đã thay đổi. Vui lòng tải lại.')
}
export function teacherCreateCanonicalJson(input: TeacherCreateInput): string {
  const value = parseTeacherCreateInput(input)
  return JSON.stringify({ version: 1, operation: 'TEACHER_CREATE', ...value })
}
export function readTeacherCreateResult(raw: unknown, organizationId: string): TeacherCreateResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TeacherCreateError('TEACHER_CREATE_RESULT_INVALID', 409, 'Kết quả tạo giáo viên cần được đối chiếu.')
  const value = raw as TeacherCreateResult
  if (typeof value.id !== 'string' || !value.id || value.organizationId !== organizationId || typeof value.staffProfileId !== 'string' || !value.staffProfileId
    || value.status !== 'ACTIVE' || value.defaultPayRate !== '-' || value.appointmentPriceLevel !== '-' || value.classCount !== 0 || value.appointmentCount !== 0
    || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt)) || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)))
    throw new TeacherCreateError('TEACHER_CREATE_RESULT_INVALID', 409, 'Kết quả tạo giáo viên cần được đối chiếu.')
  let fields: TeacherCreateInput
  try { fields = parseTeacherCreateInput({ fullName: value.fullName, email: value.email, phone: value.phone, specialties: value.specialties, notes: value.notes }) }
  catch { throw new TeacherCreateError('TEACHER_CREATE_RESULT_INVALID', 409, 'Kết quả tạo giáo viên cần được đối chiếu.') }
  if (value.bio !== fields.notes || JSON.stringify(fields) !== JSON.stringify({ fullName: value.fullName, email: value.email, phone: value.phone, specialties: value.specialties, notes: value.notes }))
    throw new TeacherCreateError('TEACHER_CREATE_RESULT_INVALID', 409, 'Kết quả tạo giáo viên cần được đối chiếu.')
  return value
}
export async function readTeacherCreateBody(request: Pick<Request, 'body' | 'headers'>): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers.get('content-type') ?? ''))
    throw new TeacherCreateError('TEACHER_CREATE_CONTENT_TYPE_REQUIRED', 415, 'Yêu cầu tạo giáo viên phải dùng JSON.')
  const reader = request.body?.getReader(), chunks: Uint8Array[] = []
  let size = 0
  if (reader) try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > TEACHER_CREATE_MAX_BODY_BYTES) { try { await reader.cancel() } catch {} throw new TeacherCreateError('TEACHER_CREATE_BODY_TOO_LARGE', 413, 'Yêu cầu tạo giáo viên vượt kích thước cho phép.') }
      chunks.push(part.value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown }
  catch { throw new TeacherCreateError('TEACHER_CREATE_JSON_INVALID', 400, 'Nội dung JSON chưa hợp lệ.') }
}
