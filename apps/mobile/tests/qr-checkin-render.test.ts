/** Actual React screen, auth and SDK; native event hosts and HTTP fixtures are declared, no scan/device claim. */
import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import * as Network from 'expo-network'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signMemberCheckInQrToken } from '@stuvin/crypto'
import { QrCheckInModal } from '../src/screens/QrCheckInModal'
import { QrCodeView } from '../src/components/QrCodeView'
import { qrCheckInService } from '../src/services/qr-checkin'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { emitAppFocusForTest, emitAppStateForTest } from './mocks/react-native'
import { emitNetworkForTest } from './mocks/expo-network'

const snapshot = { session: { id: 'qr-session' }, user: { id: 'qr-viewer', email: 'qr@example.invalid', name: 'STUVIN Viewer' }, memberships: ['qr-studio-a', 'qr-studio-b'].map(id => ({ id, slug: id, name: `STUVIN ${id}`, role: 'MEMBER', featureFlags: { feature_customer_portal_enabled: true, feature_mobile_qr_attendance_enabled: true } })) }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
function token(org = 'qr-studio-a') {
  const signed = signMemberCheckInQrToken({ organizationId: org, customerId: 'qr-profile' }, 'declared-test-signing-secret-32-bytes')
  return { success: true, organizationId: org, viewerUserId: snapshot.user.id, viewerSessionId: authService.getCurrentSessionId() ?? snapshot.session.id, customerProfileId: 'qr-profile', token: signed.token, expiresAt: signed.expiresAt.toISOString(), issuedAt: new Date(signed.payload.issuedAt).toISOString(), ttlSeconds: 90, customerName: 'STUVIN QR Member', organizationName: `STUVIN ${org}` }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { promise, resolve } }
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
let tree: ReactTestRenderer | undefined
function transport(read: (init: RequestInit) => Promise<Response>) {
  const send = vi.fn(async (url: string, init: RequestInit) => new URL(url).pathname === '/api/mobile/session' ? json(snapshot) : read(init))
  vi.stubGlobal('fetch', send); return send
}
async function mount() { await act(async () => { tree = create(createElement(QrCheckInModal, { onClose: vi.fn() })) }) }
const qr = () => tree!.root.findAllByType(QrCodeView)
const refresh = () => tree!.root.findAll(node => node.type === Pressable && (node.props.accessibilityLabel === 'Làm mới mã QR' || text(node).toLowerCase().includes('làm mới mã qr')))[0]!
beforeEach(async () => {
  emitAppStateForTest('active'); emitNetworkForTest({ isConnected: true, isInternetReachable: true })
  authService.incrementGeneration(); authService.setSessionForTest(null); qrCheckInService.clear()
  await secureStorage.setAuthToken('better-auth.session_token=declared-qr-view-session.signature')
  transport(async () => json(token())); expect(await authService.restoreSession()).toBe(true)
})
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined })
  qrCheckInService.clear(); authService.incrementGeneration(); authService.setSessionForTest(null)
  await secureStorage.clearAuthSecrets(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers()
})

describe('Member QR screen identity and lifecycle', () => {
  it('shows only server names and removes invented VIP, studio and screenshot guarantees', async () => {
    const pending = deferred<Response>(); transport(async () => pending.promise)
    try {
      await mount()
      expect(text(tree!.root)).not.toContain('Học viên VIP'); expect(text(tree!.root)).not.toContain('Pilot Studio')
      await act(async () => { pending.resolve(json(token())); await pending.promise })
      expect(text(tree!.root)).toContain('STUVIN QR Member')
      expect(text(tree!.root)).not.toContain('Chống chụp màn hình')
    } finally { pending.resolve(json(token())) }
  })
  it('hides the old token immediately on studio switch until the new server response', async () => {
    const old = token(), next = deferred<Response>(); let calls = 0
    const send = transport(async () => ++calls === 1 ? json(old) : next.promise)
    try {
      await mount(); expect(qr()[0]?.props.value).toBe(old.token)
      await act(async () => { authService.setActiveTenantId('qr-studio-b') })
      expect(qr()).toHaveLength(0)
      const value = token('qr-studio-b')
      await act(async () => { next.resolve(json(value)); await next.promise })
      expect(qr()[0]?.props.value).toBe(value.token); expect(send).toHaveBeenCalledTimes(2)
    } finally { next.resolve(json(token('qr-studio-b'))) }
  })
  it('masks on generation abort before any auth subscription notification', async () => {
    await mount(); expect(qr()).toHaveLength(1)
    const callback = refresh().props.onPress
    await act(async () => { authService.incrementGeneration() })
    expect(qr()).toHaveLength(0); expect(text(tree!.root)).not.toContain('STUVIN QR Member')
    const send = transport(async () => json(token()))
    await act(async () => { callback() }); expect(send).not.toHaveBeenCalled()
  })
  it('hides a revoked QR feature even when the same session keeps the same generation', async () => {
    await mount(); expect(qr()).toHaveLength(1)
    const generation = authService.getActiveGeneration()
    const send = vi.fn(async () => json({ ...snapshot, memberships: snapshot.memberships.map(row => ({ ...row, featureFlags: { ...row.featureFlags, feature_mobile_qr_attendance_enabled: false } })) }))
    vi.stubGlobal('fetch', send)
    await act(async () => { await authService.refreshSession() })
    expect(authService.getActiveGeneration()).toBe(generation)
    expect(qr()).toHaveLength(0); expect(send).toHaveBeenCalledTimes(1)
  })
  it('does not display a response delivered after backgrounding, and checks again on return', async () => {
    const pending = deferred<Response>(); let calls = 0
    const send = transport(async () => ++calls === 1 ? pending.promise : json(token()))
    try {
      await mount()
      await act(async () => { emitAppStateForTest('background'); pending.resolve(json(token())); await pending.promise })
      expect(qr()).toHaveLength(0)
      await act(async () => { emitAppStateForTest('active') })
      expect(qr()).toHaveLength(1); expect(send).toHaveBeenCalledTimes(2)
    } finally { pending.resolve(json(token())) }
  })
  it('masks while offline or Android-blurred and never refreshes while hidden', async () => {
    const send = transport(async () => json(token())); await mount(); expect(qr()).toHaveLength(1)
    await act(async () => { emitNetworkForTest({ isConnected: false, isInternetReachable: false }) })
    expect(qr()).toHaveLength(0)
    await act(async () => { emitAppFocusForTest(false); emitNetworkForTest({ isConnected: true, isInternetReachable: true }) })
    expect(qr()).toHaveLength(0); expect(send).toHaveBeenCalledTimes(1)
    await act(async () => { emitAppFocusForTest(true) })
    expect(qr()).toHaveLength(1); expect(send).toHaveBeenCalledTimes(2)
  })
  it('does not let an old connectivity probe override a newer offline event', async () => {
    const pending = deferred<Network.NetworkState>()
    vi.spyOn(Network, 'getNetworkStateAsync').mockImplementationOnce(() => pending.promise)
    const send = transport(async () => json(token()))
    try {
      await mount()
      await act(async () => { emitNetworkForTest({ isConnected: false, isInternetReachable: false }) })
      await act(async () => { pending.resolve({ isConnected: true, isInternetReachable: true }); await pending.promise })
      expect(send).not.toHaveBeenCalled(); expect(qr()).toHaveLength(0)
    } finally { pending.resolve({ isConnected: false, isInternetReachable: false }) }
  })
  it('hides the previous code during a forced refresh and after access rejection', async () => {
    const pending = deferred<Response>(); let calls = 0
    transport(async () => ++calls === 1 ? json(token()) : pending.promise)
    try {
      await mount(); expect(qr()).toHaveLength(1)
      await act(async () => { refresh().props.onPress() }); expect(qr()).toHaveLength(0)
      await act(async () => { pending.resolve(json({ error: 'Access revoked' }, 403)); await pending.promise })
      expect(qr()).toHaveLength(0); expect(text(tree!.root)).not.toContain('STUVIN QR Member')
    } finally { pending.resolve(json({ error: 'Access revoked' }, 403)) }
  })
  it('hides a nearly expired code before refresh and single-flights repeated refresh taps', async () => {
    vi.useFakeTimers(); const pending = deferred<Response>(); let calls = 0
    const send = transport(async () => ++calls === 1 ? json(token()) : pending.promise)
    try {
      await mount(); expect(qr()).toHaveLength(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(85000) })
      expect(qr()).toHaveLength(0); expect(send).toHaveBeenCalledTimes(2)
      await act(async () => { refresh().props.onPress(); refresh().props.onPress() })
      expect(send).toHaveBeenCalledTimes(2)
      await act(async () => { pending.resolve(json(token())); await pending.promise })
      expect(qr()).toHaveLength(1)
    } finally { pending.resolve(json(token())) }
  })
})
