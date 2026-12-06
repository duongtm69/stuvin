/** Real UI/auth/SDK over actual loopback HTTP/PostgreSQL. Only native device hosts use Node adapters. */
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppointmentPaymentScreen, type AppointmentPaymentScreenProps } from '../src/screens/AppointmentPaymentScreen'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { mobileApiClient } from '../src/services/api'
import { emitAppStateForTest } from './mocks/react-native'
import { emitNetworkForTest } from './mocks/expo-network'

const configuration = process.env.STUVIN_NATIVE_PURCHASE_FIXTURE
let tree: ReactTestRenderer | undefined
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
const button = (label: string) => tree!.root.findAll(node => node.type === Pressable && text(node) === label)[0]!
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined; authService.setSessionForTest(null) })
  await secureStorage.clearAuthSecrets(); vi.unstubAllGlobals()
})
describe.skipIf(!configuration)('Native UI with an owned live Appointment HTTP fixture', () => {
  it('recovers one committed obligation, masks while offline/backgrounded and displays verified cash and actual Worker completion', async () => {
    const f = JSON.parse(configuration!) as { base: string; organizationId: string; viewerUserId: string; viewerSessionId: string; appointmentId: string; cookie: string; staffCookie: string; controlKey: string }
    const endpoint = new URL(f.base)
    assert.equal(endpoint.hostname, '127.0.0.1'); assert.equal(endpoint.protocol, 'http:'); assert.equal(endpoint.username, ''); assert.equal(endpoint.password, '')
    assert.match(f.organizationId, /^customer_appointment_purchase_[a-f0-9]{32}_\d+$/)
    for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']) assert.equal(new URL(process.env[key]!).pathname, '/stuvin_web_gate_appointment_catalog_20261102_21')
    emitAppStateForTest('active'); emitNetworkForTest({ isConnected: true, isInternetReachable: true })
    await secureStorage.setAuthToken(f.cookie)
    expect(await authService.restoreSession()).toBe(true)
    expect(authService.getCurrentUser()?.id).toBe(f.viewerUserId); expect(authService.getCurrentSessionId()).toBe(f.viewerSessionId)
    const scope = { organizationId: f.organizationId, appointmentId: f.appointmentId, viewerUserId: f.viewerUserId, viewerSessionId: f.viewerSessionId }
    const props: AppointmentPaymentScreenProps = { ...scope, viewerGeneration: authService.getActiveGeneration(), onClose() {} }
    const mount = async () => { await act(async () => { tree = create(createElement(AppointmentPaymentScreen, props)) }) }
    // Lose only the delivery after the real API commits201. All requests still reach the actual handler/database.
    const actualFetch = globalThis.fetch; let posts = 0
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const response = await actualFetch(url, init)
      if (new URL(url).pathname === '/api/customer/appointment-purchases' && init?.method === 'POST') {
        posts++; expect(response.status).toBe(201); await response.arrayBuffer(); throw new TypeError('STUVIN isolated lost reply after real commit')
      }
      return response
    })
    // Native event handlers intentionally return immediately; settle by waiting on actual SDK reads, never fake status.
    const waitFor = async (predicate: () => boolean) => {
      const until = Date.now() + 5000
      while (!predicate()) { assert.ok(Date.now() < until, 'Expected actual UI transition before5s'); await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) }) }
    }
    await mount(); await waitFor(() => text(tree!.root).includes('Tạo đơn và xem hướng dẫn'))
    const createOrder = button('Tạo đơn và xem hướng dẫn').props.onPress
    await act(async () => { createOrder(); createOrder() })
    await waitFor(() => text(tree!.root).includes('Chưa gửi yêu cầu thay thế'))
    expect(posts).toBe(1)
    await act(async () => { button('Kiểm tra thanh toán').props.onPress() })
    const existing = (await mobileApiClient.portal.appointmentPurchase(scope)).data
    assert.ok(existing.receipt); const invoiceId = existing.receipt.invoiceId
    await waitFor(() => text(tree!.root).includes(invoiceId))
    await act(async () => { tree!.unmount() }); await mount()
    await waitFor(() => text(tree!.root).includes(invoiceId)); expect(posts).toBe(1)
    await act(async () => { emitNetworkForTest({ isConnected: false, isInternetReachable: false }) })
    expect(text(tree!.root)).not.toContain(invoiceId)
    await act(async () => { emitNetworkForTest({ isConnected: true, isInternetReachable: true }) })
    await waitFor(() => text(tree!.root).includes(invoiceId))
    await act(async () => { emitAppStateForTest('background') }); expect(text(tree!.root)).not.toContain(invoiceId)
    await act(async () => { emitAppStateForTest('active') }); await waitFor(() => text(tree!.root).includes(invoiceId))
    const path = f.base + `/api/finance/invoices/${invoiceId}/confirm-payment`
    const headers = { Cookie: f.staffCookie, Origin: f.base, 'Content-Type': 'application/json', 'x-org-id': f.organizationId }
    const quoteResponse = await actualFetch(path, { headers }); expect(quoteResponse.status).toBe(200)
    const quote = await quoteResponse.json() as { quoteHash: string }, commandKey = crypto.randomUUID()
    const payment = await actualFetch(path, { method: 'POST', headers: { ...headers, 'idempotency-key': commandKey }, body: JSON.stringify({ amount: '125.25', currency: 'AUD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey, confirmed: true, note: 'STUVIN isolated Native live cash fixture' }) })
    expect(payment.status).toBe(200)
    await act(async () => { button('Kiểm tra thanh toán').props.onPress() })
    await waitFor(() => text(tree!.root).includes('Đã nhận đủ tiền. Studio đang hoàn tất cập nhật lịch.'))
    const worker = await actualFetch(f.base + '/_fixture/appointment-fulfill', { method: 'POST', headers: { 'x-stuvin-fixture-control': f.controlKey } })
    expect(worker.status).toBe(200); expect(await worker.json()).toEqual({ actualWorkerClaimRetryAck: true, appointmentVersionUnchanged: true })
    await act(async () => { button('Kiểm tra thanh toán').props.onPress() })
    await waitFor(() => text(tree!.root).includes('Đã nhận đủ tiền và hoàn tất đơn thanh toán.'))
    const final = (await mobileApiClient.portal.appointmentPurchase(scope)).data
    expect(final).toMatchObject({ viewerSessionId: f.viewerSessionId, state: 'PAID', receipt: { invoiceId, capturedAmount: '125.2500', outstandingAmount: '0.0000', currency: 'AUD', fulfilled: true } })
    expect(posts).toBe(1)
  }, 30_000)
})
