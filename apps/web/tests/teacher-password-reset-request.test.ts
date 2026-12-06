import { describe, expect, it } from 'vitest'
import { TeacherPasswordResetRequests, teacherResetAcknowledged, teacherResetUncertain } from '../lib/teacher-password-reset-request'

// Declared HTTP scheduling doubles; no auth, network, PostgreSQL, React DOM or email-delivery proof.
const scope = { organizationId: 'org-a', viewerUserId: 'admin-a', viewerSessionId: 'session-a' }
const held = () => { let resolve!: (value: Response) => void; const response = new Promise<Response>(ready => { resolve = ready }); return { response, resolve } }
function fixture() {
  const gate = held(), calls: Array<{ input: Parameters<typeof fetch>[0]; init: Parameters<typeof fetch>[1] }> = []
  const requests = new TeacherPasswordResetRequests(async (input, init) => { calls.push({ input, init }); return gate.response })
  const receipts: Array<{ message: string; success: boolean }> = []
  requests.received = (message, success) => { receipts.push({ message, success }) }
  requests.updateScope(scope, true)
  return { requests, calls, gate, receipts }
}

describe('Teacher reset page request coordinator', () => {
  it('preserves an immediate in-flight guard independently of menu view lifetime', async () => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    expect(f.requests.pending('teacher-a', 'org-a')).toBe(true)
    f.requests.updateActiveTeacher(null) // Menu closes while its page stays mounted.
    f.requests.updateActiveTeacher('teacher-a') // Reopen the same teacher.
    await f.requests.request('teacher-a', 'org-a')
    expect(f.calls).toHaveLength(1)
    f.gate.resolve(Response.json({ success: true }))
    await pending
    expect(f.requests.pending('teacher-a', 'org-a')).toBe(false)
    expect(f.receipts).toEqual([{ message: teacherResetAcknowledged, success: true }])
    expect(f.calls[0]!.init?.headers).toMatchObject({ 'x-stuvin-expected-organization-id': 'org-a', 'x-stuvin-expected-user-id': 'admin-a', 'x-stuvin-expected-session-id': 'session-a' })
  })
  it('suppresses an old receipt even if the account changes away and then back before it arrives', async () => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    f.requests.updateScope({ ...scope, viewerSessionId: 'session-b' }, true)
    f.requests.updateScope(scope, true)
    f.gate.resolve(Response.json({ success: true }))
    await pending
    expect(f.receipts).toEqual([])
  })
  it('keeps structured rejection feedback after the menu disappears', async () => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    f.gate.resolve(Response.json({ error: 'Không đủ quyền.' }, { status: 403 }))
    await pending
    expect(f.requests.failure('teacher-a', 'org-a')).toBe('Không đủ quyền.')
    expect(f.receipts).toEqual([{ message: 'Không đủ quyền.', success: false }])
    expect(f.calls).toHaveLength(1)
  })
  it.each([Response.json({}), new Response('invalid acknowledgement', { status: 200 })])('does not claim success or resend after an invalid acknowledgement', async response => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    f.gate.resolve(response)
    await pending
    expect(f.receipts).toEqual([{ message: teacherResetUncertain, success: false }])
    expect(f.calls).toHaveLength(1)
  })
  it.each([false, true])('suppresses delayed A feedback after selecting B, including a return to A: %s', async returnToA => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    f.requests.updateActiveTeacher('teacher-b')
    if (returnToA) f.requests.updateActiveTeacher('teacher-a')
    f.gate.resolve(Response.json({ success: true }))
    await pending
    expect(f.receipts).toEqual([])
    expect(f.requests.pending('teacher-a', 'org-a')).toBe(false)
  })
  it('does not send for a foreign row, missing scope or missing permission', async () => {
    const f = fixture()
    await f.requests.request('teacher-a', 'org-b')
    f.requests.updateScope(scope, false)
    await f.requests.request('teacher-a', 'org-a')
    f.requests.updateScope(null, true)
    await f.requests.request('teacher-a', 'org-a')
    expect(f.calls).toHaveLength(0)
  })
  it('does not deliver a receipt or start a request after its page unmounts', async () => {
    const f = fixture(), pending = f.requests.request('teacher-a', 'org-a')
    f.requests.deactivate()
    f.gate.resolve(Response.json({ success: true }))
    await pending
    await f.requests.request('teacher-b', 'org-a')
    expect(f.receipts).toEqual([])
    expect(f.calls).toHaveLength(1)
  })
})
