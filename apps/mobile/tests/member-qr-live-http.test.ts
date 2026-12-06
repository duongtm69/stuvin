/** Actual native React screen/encoder/SDK over live HTTP/PostgreSQL; OS hosts are declared Node adapters. */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, PixelRatio } from 'react-native'
import { Image } from 'expo-image'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QrCheckInModal } from '../src/screens/QrCheckInModal'
import { authService } from '../src/services/auth'
import { secureStorage } from '../src/services/storage'
import { qrCheckInService } from '../src/services/qr-checkin'
import { env } from '../src/config/env'
import { emitAppStateForTest } from './mocks/react-native'
import { emitNetworkForTest } from './mocks/expo-network'

const configuration = process.env.STUVIN_NATIVE_QR_FIXTURE
let tree: ReactTestRenderer | undefined
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
const images = () => tree!.root.findAllByType(Image)
const refresh = () => tree!.root.findAll(node => node.type === Pressable && node.props.accessibilityLabel === 'Làm mới mã QR')[0]!
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined; authService.setSessionForTest(null) })
  qrCheckInService.clear(); await secureStorage.clearAuthSecrets(); vi.unstubAllGlobals()
})
describe.skipIf(!configuration)('Member QR UI with owned live HTTP/PostgreSQL fixture', () => {
  it('encodes the actual server token, masks on lifecycle changes and drops the pass after actual grant revocation', async () => {
    const f = JSON.parse(configuration!) as { base: string; organizationId: string; viewerUserId: string; viewerSessionId: string; customerProfileId: string; cookie: string; controlKey: string; artifactPath: string }
    const endpoint = new URL(f.base)
    assert.equal(endpoint.hostname, '127.0.0.1'); assert.equal(endpoint.protocol, 'http:'); assert.equal(endpoint.username, ''); assert.equal(endpoint.password, '')
    assert.match(f.organizationId, /^member_qr_[a-f0-9]{32}_\d+$/)
    assert.equal(dirname(f.artifactPath), resolve(__dirname, '../../../scratch/tuition-finance-20261020'))
    for (const key of ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL', 'QR_SIGNING_SECRET', 'BETTER_AUTH_SECRET']) assert.equal(process.env[key], undefined)
    env.API_BASE_URL = f.base
    emitAppStateForTest('active'); emitNetworkForTest({ isConnected: true, isInternetReachable: true })
    await secureStorage.setAuthToken(f.cookie)
    expect(await authService.restoreSession()).toBe(true)
    expect(authService.getCurrentUser()?.id).toBe(f.viewerUserId); expect(authService.getCurrentSessionId()).toBe(f.viewerSessionId)
    let requests = 0, actualToken = ''
    const actualFetch = globalThis.fetch
    // Observe the real response via clone; never replace its status, payload or network operation.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const response = await actualFetch(url, init)
      if (new URL(url).pathname === '/api/customer/qr/token') {
        requests++
        if (response.ok) actualToken = (await response.clone().json() as { token: string }).token
      }
      return response
    })
    const waitFor = async (predicate: () => boolean) => {
      const until = Date.now() + 5000
      while (!predicate()) { assert.ok(Date.now() < until, 'Expected actual QR UI transition before5s'); await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) }) }
    }
    await act(async () => { tree = create(createElement(QrCheckInModal, { onClose() {} })) })
    await waitFor(() => images().length === 1)
    const image = images()[0]!
    const uri = image.props.source.uri as string, cachePolicy = image.props.cachePolicy as string
    expect(image.props.cachePolicy).toBe('none'); expect(image.props.source.uri).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(text(tree!.root)).toContain('STUVIN Actual QR Member'); expect(requests).toBe(1)
    const geometry = () => {
      const rendered = images()[0]!, frame = Object.assign({}, ...rendered.parent!.props.style)
      assert.equal(typeof frame.width, 'number'); assert.equal(typeof rendered.props.style.width, 'number')
      return { pixelRatio: PixelRatio.get(), frameCssSize: frame.width as number, imageCssSize: rendered.props.style.width as number }
    }
    const variants = [geometry()], ratio = vi.spyOn(PixelRatio, 'get').mockReturnValue(1)
    await act(async () => { tree!.update(createElement(QrCheckInModal, { onClose() {} })) })
    variants.push(geometry()); expect(images()[0]!.props.source.uri).toBe(uri); expect(requests).toBe(1)
    ratio.mockRestore()
    writeFileSync(f.artifactPath, JSON.stringify({ organizationId: f.organizationId, viewerUserId: f.viewerUserId, viewerSessionId: f.viewerSessionId,
      customerProfileId: f.customerProfileId, token: actualToken, uri, variants, cachePolicy,
      actualHttp: true, nativeHostsAdapted: true, deviceCertified: false }, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    await act(async () => { emitNetworkForTest({ isConnected: false, isInternetReachable: false }) }); expect(images()).toHaveLength(0)
    await act(async () => { emitNetworkForTest({ isConnected: true, isInternetReachable: true }) }); await waitFor(() => images().length === 1)
    await act(async () => { emitAppStateForTest('background') }); expect(images()).toHaveLength(0)
    await act(async () => { emitAppStateForTest('active') }); await waitFor(() => images().length === 1)
    const count = requests
    await act(async () => { const callback = refresh().props.onPress; callback(); callback() })
    await waitFor(() => images().length === 1); expect(requests).toBe(count + 1)
    const revoked = await actualFetch(f.base + '/_fixture/member-qr-revoke', { method: 'POST', headers: { 'x-stuvin-fixture-control': f.controlKey } })
    expect(revoked.status).toBe(200)
    await act(async () => { refresh().props.onPress() })
    await waitFor(() => text(tree!.root).includes('Chưa lấy được mã hiện hành'))
    expect(images()).toHaveLength(0); expect(text(tree!.root)).not.toContain('STUVIN Actual QR Member')
    expect(qrCheckInService.getRemainingSeconds()).toBe(0)
  }, 30_000)
})
