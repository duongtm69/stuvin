/** Actual encoder and React components; native Image/network hosts are declared. Independent pixel decoding is a separate gate. */
import { Buffer as NodeBuffer } from 'node:buffer'
import { createElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, PixelRatio } from 'react-native'
import { Image } from 'expo-image'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeQrImage } from '../src/services/qr-image'
import { QrCodeView } from '../src/components/QrCodeView'
import { PaymentCheckoutModal } from '../src/screens/PaymentCheckoutModal'
import { authService } from '../src/services/auth'
import { alertCallsForTest } from './mocks/react-native'

const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : text(child)).join('')
let tree: ReactTestRenderer | undefined
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined })
  authService.incrementGeneration(); authService.setSessionForTest(null); vi.unstubAllGlobals(); vi.restoreAllMocks()
  alertCallsForTest.length = 0
})

describe('Member QR encoder and image host', () => {
  it('encodes without TextEncoder, Buffer or btoa globals and transports exact SVG bytes as base64', () => {
    vi.stubGlobal('TextEncoder', undefined); vi.stubGlobal('Buffer', undefined); vi.stubGlobal('btoa', undefined)
    const result = encodeQrImage('STUVIN – Học viên 🧘')
    expect(result.quietZone).toBe(4); expect(result.modules).toBeGreaterThanOrEqual(21)
    expect(NodeBuffer.from(result.uri.split(',')[1]!, 'base64').toString('utf8')).toBe(result.svg)
    expect(result.svg).not.toContain('Học viên')
  })
  it('does not interpolate XML-sensitive payload into the SVG document', () => {
    const value = '<script>alert("STUVIN")</script>&payload'
    const result = encodeQrImage(value)
    expect(result.svg).not.toContain('<script>'); expect(result.svg).not.toContain('&payload')
    expect(result.svg).toContain('fill="#fff"'); expect(result.svg).toContain('fill="#000"')
  })
  it('renders the real encoded source with no cache and binds image errors to that payload', async () => {
    await act(async () => { tree = create(createElement(QrCodeView, { value: 'STUVIN-FIRST', isDarkMode: true })) })
    expect(tree!.root.findByType(Image).props.source.uri).toBe(encodeQrImage('STUVIN-FIRST').uri)
    expect(tree!.root.findByType(Image).props.cachePolicy).toBe('none')
    const oldError = tree!.root.findByType(Image).props.onError
    await act(async () => { oldError() }); expect(tree!.root.findAllByType(Image)).toHaveLength(0)
    await act(async () => { tree!.update(createElement(QrCodeView, { value: 'STUVIN-NEXT', isDarkMode: true })) })
    await act(async () => { oldError() })
    expect(tree!.root.findByType(Image).props.source.uri).toBe(encodeQrImage('STUVIN-NEXT').uri)
  })
  it.each([1, 1.25, 2, 2.75, 3])('renders whole physical modules with at least three pixels at ratio%s', async ratio => {
    vi.spyOn(PixelRatio, 'get').mockReturnValue(ratio)
    const value = 'S'.repeat(540), extent = encodeQrImage(value).modules + 8
    await act(async () => { tree = create(createElement(QrCodeView, { value, size: 220, maxSize: 294 })) })
    const image = tree!.root.findByType(Image), pixels = image.props.style.width * ratio
    expect(Math.round(pixels / extent)).toBeGreaterThanOrEqual(3)
    expect(pixels / extent).toBeCloseTo(Math.round(pixels / extent), 10)
    expect(image.props.style.width).toBeLessThanOrEqual(294)
  })
  it('does not display a dense pass when the available space cannot fit readable modules', async () => {
    vi.spyOn(PixelRatio, 'get').mockReturnValue(1)
    await act(async () => { tree = create(createElement(QrCodeView, { value: 'S'.repeat(540), size: 220, maxSize: 250 })) })
    expect(tree!.root.findAllByType(Image)).toHaveLength(0); expect(text(tree!.root)).toContain('Vui lòng xoay màn hình')
  })
  it.each(['', '\ud800', 'x'.repeat(9000)])('never draws a decorative substitute for an unencodable payload', async value => {
    await act(async () => { tree = create(createElement(QrCodeView, { value })) })
    expect(tree!.root.findAllByType(Image)).toHaveLength(0)
    expect(text(tree!.root)).toContain('Không thể tạo mã QR')
  })
})

describe('Legacy membership payment QR presentation, not full purchase qualification', () => {
  const url = 'https://img.vietqr.io/image/MB-123456789-compact2.png?amount=1000&addInfo=STVQR'
  async function mountPayment(change: Record<string, unknown> = {}) {
    const value = { success: true, status: 'PENDING', invoiceId: 'declared-qr-invoice', paymentCode: 'STVQR', qrUrl: url, totalAmount: 1000, currency: 'VND', bankInfo: { bankCode: 'MB', bankAccount: '123456789' }, ...change }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })))
    await act(async () => { tree = create(createElement(PaymentCheckoutModal, { offeringId: 'declared-membership', onClose: vi.fn(), onNavigate: vi.fn() })) })
    const button = tree!.root.findAll(node => node.type === Pressable && text(node) === 'Tạo hóa đơn thanh toán')[0]!
    await act(async () => { await button.props.onPress() })
  }
  it('shows the actual VietQR image URL instead of generating a QR that opens that image URL', async () => {
    await mountPayment()
    expect(tree!.root.findAllByType(QrCodeView)).toHaveLength(0)
    expect(tree!.root.findByType(Image).props.source.uri).toBe(url)
    expect(tree!.root.findByType(Image).props.cachePolicy).toBe('none')
  })
  it.each(['currency', 'host', 'account', 'amount', 'reference', 'duplicate', 'fractional', 'unsafe', 'paid'])('hides a %s-mismatched or inactive bank QR', async kind => {
    const change: Record<string, unknown> = {}
    if (kind === 'currency') change.currency = 'USD'
    if (kind === 'host') change.qrUrl = url.replace('img.vietqr.io', 'img.vietqr.io.attacker.invalid')
    if (kind === 'account') change.bankInfo = { bankCode: 'MB', bankAccount: '987654321' }
    if (kind === 'amount') change.qrUrl = url.replace('amount=1000', 'amount=2000')
    if (kind === 'reference') change.qrUrl = url.replace('STVQR', 'OTHER')
    if (kind === 'duplicate') change.qrUrl = url + '&amount=2000'
    if (kind === 'fractional') change.totalAmount = 1000.5
    if (kind === 'unsafe') change.totalAmount = 9007199254740992
    if (kind === 'paid') change.status = 'PAID'
    await mountPayment(change)
    expect(tree!.root.findAllByType(Image)).toHaveLength(0); expect(tree!.root.findAllByType(QrCodeView)).toHaveLength(0)
    if (kind === 'paid') expect(alertCallsForTest[0]?.[0]).toBe('Đơn hàng đã hoàn tất')
  })
})
