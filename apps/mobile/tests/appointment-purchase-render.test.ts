/** Actual React screen, auth state and SDK; declared native hosts and HTTP protocol doubles only. */
import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import { Image } from 'expo-image'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CustomerAppointmentPurchaseView } from '@stuvin/api-client'
import { AppointmentPaymentScreen, type AppointmentPaymentScreenProps } from '../src/screens/AppointmentPaymentScreen'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { parseAppointmentPurchase, type AppointmentPurchaseScope } from '../src/services/appointment-purchase'
import { emitAppFocusForTest, emitAppStateForTest } from './mocks/react-native'
import { emitNetworkForTest } from './mocks/expo-network'

const snapshot = { session: { id: 'session-a' }, user: { id: 'buyer-a', email: 'buyer@example.invalid', name: 'STUVIN Member' },
  memberships: ['studio-a', 'studio-b'].map(id => ({ id, slug: id, name: 'STUVIN Studio', role: 'MEMBER', featureFlags: { feature_customer_portal_enabled: true } })) }
const unpaid: CustomerAppointmentPurchaseView = {
  organizationId: 'studio-a', viewerUserId: 'buyer-a', viewerSessionId: 'session-a', appointmentId: 'appointment-a', appointmentStatus: 'CONFIRMED',
  totalAmount: '999999999999999.9900', currency: 'USD', state: 'UNPAID', canStart: true, message: 'STUVIN server unpaid receipt', receipt: null, qrUrl: null, bankInfo: null,
}
const pending: CustomerAppointmentPurchaseView = { ...unpaid, state: 'PENDING', canStart: false, message: 'STUVIN server pending receipt',
  receipt: { checkoutSessionId: 'checkout-a', invoiceId: 'invoice-a', status: 'PENDING', invoiceStatus: 'PENDING', totalAmount: unpaid.totalAmount!, currency: 'USD',
    outstandingAmount: unpaid.totalAmount!, capturedAmount: '0.0000', refundedAmount: '0.0000', paymentCode: 'STVEXACT', canPay: true, requiresReview: false, fulfilled: false } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { promise, resolve } }
let tree: ReactTestRenderer | undefined, props: AppointmentPaymentScreenProps, scope: AppointmentPurchaseScope
const button = (label: string) => tree!.root.findAll(node => node.type === Pressable && text(node) === label)[0]!
async function mount() { await act(async () => { tree = create(createElement(AppointmentPaymentScreen, props)) }) }
function transport(read: (url: string, init: RequestInit) => Promise<Response>) {
  const send = vi.fn(async (url: string, init: RequestInit) => new URL(url).pathname === '/api/mobile/session' ? json(snapshot) : read(url, init))
  vi.stubGlobal('fetch', send); return send
}
beforeEach(async () => {
  emitAppStateForTest('active'); emitNetworkForTest({ isConnected: true, isInternetReachable: true })
  authService.incrementGeneration(); authService.setSessionForTest(null)
  await secureStorage.setAuthToken('better-auth.session_token=declared-native-session.signature')
  transport(async () => json({ data: unpaid }))
  expect(await authService.restoreSession()).toBe(true)
  scope = { organizationId: 'studio-a', viewerUserId: 'buyer-a', viewerSessionId: 'session-a', appointmentId: 'appointment-a', generation: authService.getActiveGeneration() }
  props = { ...scope, viewerGeneration: scope.generation, onClose: vi.fn() }
})
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined; authService.setSessionForTest(null) })
  await secureStorage.clearAuthSecrets(); vi.unstubAllGlobals(); vi.restoreAllMocks()
})

describe('Appointment payment Native screen', () => {
  it('only reads on open, binds the real session header and keeps the large Decimal exact', async () => {
    const send = transport(async () => json({ data: unpaid })); await mount()
    expect(text(tree!.root)).toContain('999.999.999.999.999,99')
    expect(text(tree!.root)).toContain('Đã xác nhận')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![1].method).toBe('GET')
    expect(send.mock.calls[0]![1].headers).toMatchObject({ 'x-stuvin-expected-session-id': 'session-a', 'x-stuvin-expected-user-id': 'buyer-a', 'x-stuvin-expected-organization-id': 'studio-a', Origin: 'stuvin://' })
  })
  it('recovers a committed create after a lost response and reopening, without another POST', async () => {
    let saved = false, posts = 0
    transport(async (_url, init) => {
      if (init.method === 'POST') { posts++; saved = true; throw new TypeError('STUVIN declared lost response after commit') }
      return json({ data: saved ? pending : unpaid })
    })
    await mount()
    await act(async () => { button('Tạo đơn và xem hướng dẫn').props.onPress() })
    expect(posts).toBe(1); expect(text(tree!.root)).not.toContain('invoice-a')
    await act(async () => { button('Kiểm tra thanh toán').props.onPress() })
    expect(text(tree!.root)).toContain('invoice-a'); expect(text(tree!.root)).not.toContain('Tạo đơn và xem hướng dẫn')
    await act(async () => { tree!.unmount() }); await mount()
    expect(text(tree!.root)).toContain('invoice-a'); expect(posts).toBe(1)
  })
  it('masks bank instructions on offline, rechecks after reconnect and never queues a payment', async () => {
    const data = { ...pending, currency: 'VND', totalAmount: '1000.0000', receipt: { ...pending.receipt!, currency: 'VND', totalAmount: '1000.0000', outstandingAmount: '600.0000', capturedAmount: '400.0000' }, bankInfo: { bankCode: 'MB', bankAccount: '123456789' }, qrUrl: 'https://img.vietqr.io/image/MB-123456789-compact2.png?amount=600&addInfo=STVEXACT' }
    const send = transport(async () => json({ data })); await mount()
    const image = tree!.root.findByType(Image)
    expect(image.props.source.uri).toBe(data.qrUrl); expect(image.props.cachePolicy).toBe('none')
    await act(async () => { emitNetworkForTest({ isConnected: false, isInternetReachable: false }) })
    expect(text(tree!.root)).not.toContain('123456789'); expect(tree!.root.findAllByType(Image)).toHaveLength(0)
    await act(async () => { emitNetworkForTest({ isConnected: true, isInternetReachable: true }) })
    expect(text(tree!.root)).toContain('123456789'); expect(send.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
    const lateImageError = tree!.root.findByType(Image).props.onError
    await act(async () => { lateImageError() }); expect(tree!.root.findAllByType(Image)).toHaveLength(0)
    await act(async () => { button('Kiểm tra thanh toán').props.onPress() }); expect(tree!.root.findAllByType(Image)).toHaveLength(1)
    await act(async () => { lateImageError() }); expect(tree!.root.findAllByType(Image)).toHaveLength(1)
  })
  it('does not revive a late bank response while backgrounded and reads again on return', async () => {
    const first = deferred<Response>(); let calls = 0
    transport(async () => ++calls === 1 ? first.promise : json({ data: pending }))
    await mount()
    await act(async () => { emitAppStateForTest('background'); first.resolve(json({ data: pending })); await first.promise })
    expect(text(tree!.root)).not.toContain('invoice-a')
    await act(async () => { emitAppStateForTest('active') })
    expect(text(tree!.root)).toContain('invoice-a'); expect(calls).toBe(2)
  })
  it('discards a pending response when the active studio changes', async () => {
    const old = deferred<Response>(); transport(async () => old.promise); await mount()
    await act(async () => { authService.setActiveTenantId('studio-b'); old.resolve(json({ data: pending })); await old.promise })
    expect(text(tree!.root)).not.toContain('invoice-a'); expect(text(tree!.root)).toContain('đã thay đổi')
  })
  it('masks instructions while an Android focus event leaves AppState active, and rereads on focus', async () => {
    const send = transport(async () => json({ data: pending })); await mount()
    expect(text(tree!.root)).toContain('invoice-a')
    await act(async () => { emitAppFocusForTest(false) }); expect(text(tree!.root)).not.toContain('invoice-a')
    await act(async () => { emitAppFocusForTest(true) }); expect(text(tree!.root)).toContain('invoice-a')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('rejects an old create callback synchronously when generation changes before React renders', async () => {
    const send = transport(async () => json({ data: unpaid })); await mount()
    const stale = button('Tạo đơn và xem hướng dẫn').props.onPress
    await act(async () => { authService.incrementGeneration(); stale() })
    expect(send.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
    expect(text(tree!.root)).not.toContain('999.999.999'); expect(text(tree!.root)).toContain('đã thay đổi')
  })
  it('does not equate a request, zero-price appointment or paid invoice waiting for Worker with fulfillment', async () => {
    for (const data of [
      { ...unpaid, appointmentStatus: 'REQUESTED', state: 'AWAITING_APPROVAL', canStart: false, message: 'STUVIN awaiting studio approval' },
      { ...unpaid, totalAmount: '0.0000', state: 'NO_PAYMENT_REQUIRED', canStart: false, message: 'STUVIN zero-price service' },
      { ...pending, state: 'PAID', message: 'STUVIN waiting for Worker', receipt: { ...pending.receipt!, invoiceStatus: 'PAID', canPay: false, outstandingAmount: '0.0000', capturedAmount: pending.totalAmount } },
    ]) {
      transport(async () => json({ data })); await mount()
      expect(text(tree!.root)).toContain(data.message)
      expect(text(tree!.root)).not.toContain('Tạo đơn và xem hướng dẫn')
      expect(tree!.root.findAllByType(Image)).toHaveLength(0)
      await act(async () => { tree!.unmount() })
    }
  })
})

describe('Native receipt and bank identity validation', () => {
  it.each(['account', 'session', 'appointment', 'qr-host', 'qr-amount', 'qr-reference', 'qr-duplicate-amount', 'qr-duplicate-reference', 'review-payable'])('rejects %s mismatch before rendering financial instructions', kind => {
    const data: CustomerAppointmentPurchaseView = { ...pending, currency: 'VND', totalAmount: '1000.0000', receipt: { ...pending.receipt!, currency: 'VND', totalAmount: '1000.0000', outstandingAmount: '600.0000', capturedAmount: '400.0000' }, bankInfo: { bankCode: 'MB', bankAccount: '123456789' }, qrUrl: 'https://img.vietqr.io/image/MB-123456789-compact2.png?amount=600&addInfo=STVEXACT' }
    if (kind === 'account') data.viewerUserId = 'another-buyer'
    if (kind === 'session') data.viewerSessionId = 'another-session'
    if (kind === 'appointment') data.appointmentId = 'another-appointment'
    if (kind === 'qr-host') data.qrUrl = data.qrUrl!.replace('img.vietqr.io', 'attacker.invalid')
    if (kind === 'qr-amount') data.qrUrl = data.qrUrl!.replace('amount=600', 'amount=1000')
    if (kind === 'qr-reference') data.qrUrl = data.qrUrl!.replace('STVEXACT', 'OTHER')
    if (kind === 'qr-duplicate-amount') data.qrUrl += '&amount=1000'
    if (kind === 'qr-duplicate-reference') data.qrUrl += '&addInfo=OTHER'
    if (kind === 'review-payable') data.receipt!.requiresReview = true
    expect(() => parseAppointmentPurchase(data, scope)).toThrow()
  })
})
