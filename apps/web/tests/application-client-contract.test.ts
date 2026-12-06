import { afterEach, describe, expect, it, vi } from 'vitest'
import { applicationQueryKey, changeApplication, readApplicationAcknowledgement, readApplicationState } from '../lib/application-client'
import { studioScopeHeaders } from '../lib/studio-scope-contract'

const scope = { organizationId: 'studio-contract-a', viewerUserId: 'viewer-contract-a' }
const state = { ...scope, success: true, activeApps: { 'app-classes': true, 'app-tuitions': false }, planTier: 'FREE', totalActive: 1 }
const acknowledgement = { ...scope, success: true, appId: 'app-tuitions', status: 'ACTIVE', changed: true }

afterEach(() => vi.restoreAllMocks())
describe('application HTTP scope and acknowledgement contracts', () => {
  it('accepts only application state for the requested studio and viewer with real boolean statuses and a coherent count', () => {
    expect(readApplicationState(state, scope)).toEqual(state)
    for (const malformed of [
      { ...state, organizationId: 'other-studio' },
      { ...state, viewerUserId: 'other-viewer' },
      { ...state, activeApps: { 'app-tuitions': 'true' } },
      { ...state, activeApps: null },
      { ...state, totalActive: 2 },
      { ...state, planTier: 'UNKNOWN' },
    ]) expect(() => readApplicationState(malformed, scope)).toThrow('đối chiếu')
  })

  it('accepts the exact operation acknowledgement and rejects unrelated or inconclusive success bodies', () => {
    expect(readApplicationAcknowledgement(acknowledgement, scope, 'app-tuitions', true)).toEqual(acknowledgement)
    for (const malformed of [
      null, {}, { ...acknowledgement, success: false },
      { ...acknowledgement, organizationId: 'other-studio' },
      { ...acknowledgement, viewerUserId: 'other-viewer' },
      { ...acknowledgement, appId: 'app-pos' },
      { ...acknowledgement, status: 'INACTIVE' },
      { ...acknowledgement, changed: undefined },
    ]) expect(() => readApplicationAcknowledgement(malformed, scope, 'app-tuitions', true)).toThrow('đối chiếu')
  })

  it('keeps cached app state separate for each studio and signed-in viewer', () => {
    expect(applicationQueryKey(scope)).not.toEqual(applicationQueryKey({ ...scope, organizationId: 'other-studio' }))
    expect(applicationQueryKey(scope)).not.toEqual(applicationQueryKey({ ...scope, viewerUserId: 'other-viewer' }))
  })

  it('binds the request target before sending and accepts only the matching acknowledgement', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(acknowledgement))
    expect(await changeApplication(scope, 'app-tuitions', true)).toEqual(acknowledgement)
    expect(send).toHaveBeenCalledWith('/api/apps/app-tuitions?action=activate', { method: 'PATCH', headers: studioScopeHeaders(scope) })
  })

  it('does not claim success after a malformed response or a network failure', async () => {
    const send = vi.spyOn(globalThis, 'fetch')
    send.mockResolvedValueOnce(new Response('invalid JSON', { status: 200 }))
    await expect(changeApplication(scope, 'app-tuitions', true)).rejects.toThrow('đối chiếu')
    send.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(changeApplication(scope, 'app-tuitions', true)).rejects.toThrow('đối chiếu')
  })

  it('rejects a stale request context even if a failed HTTP response contains success-looking fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ ...acknowledgement, error: 'Studio context changed' }, { status: 409 }))
    await expect(changeApplication(scope, 'app-tuitions', true)).rejects.toThrow('Studio context changed')
  })
})
