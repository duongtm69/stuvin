import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma, platformPrisma } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let authenticated = true
let permitted = true
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })) }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', () => {
  class ForbiddenError extends Error {}
  return {
    auth: { api: { getSession: vi.fn(async () => authenticated ? { user: { id: 'pos_cashier' } } : null) } },
    requirePermission: vi.fn(async () => { if (!permitted) throw new ForbiddenError('Forbidden') }),
    ForbiddenError,
  }
})

import { GET } from '../app/api/pos/vietqr/route'

describe.skipIf(!isolatedDatabase)('POS VietQR from real invoice and bank account', () => {
  const admin = platformPrisma
  const suffix = `${process.pid}_${Date.now()}`
  const organizationId = `pos_qr_${suffix}`
  const otherOrganizationId = `pos_qr_other_${suffix}`
  let invoiceId = ''
  let bankAccount = ''

  beforeAll(async () => {
    currentOrganizationId = organizationId
    await admin.organization.createMany({ data: [
      { id: organizationId, slug: organizationId, name: 'QR Studio', settings: { finance: { bankCode: 'VCB', bankAccount: 'FAKE_ACCOUNT' } } },
      { id: otherOrganizationId, slug: otherOrganizationId, name: 'Other QR Studio' },
    ] })
    const order = await admin.posOrder.create({ data: {
      organizationId, orderNumber: `POS-QR-${suffix}`, status: 'OPEN',
      subtotalAmount: 300000, totalAmount: 300000, paidAmount: 0,
    } })
    const invoice = await admin.invoice.create({ data: {
      organizationId, sourceType: 'POS_CHECKOUT', sourceId: order.id,
      sourceKey: `pos:${order.id}`, amount: 300000, currency: 'VND',
      description: 'POS QR test order', pricingSourceType: 'POS_CHECKOUT', pricingSourceId: order.id,
      status: 'PENDING', paymentCode: `STVQR${suffix}`.slice(0, 32),
    } })
    invoiceId = invoice.id
    bankAccount = `993${process.pid}${Date.now()}`
    await admin.paymentProviderAccount.create({ data: {
      organizationId, provider: 'SEPAY', bankCode: 'MB', bankAccount,
      encryptedSecret: 'integration-fixture', isActive: true,
    } })
  })

  afterAll(async () => {
    await admin.invoice.deleteMany({ where: { organizationId } })
    await admin.posOrder.deleteMany({ where: { organizationId } })
    await admin.paymentProviderAccount.deleteMany({ where: { organizationId } })
    await admin.organization.deleteMany({ where: { id: { in: [organizationId, otherOrganizationId] } } })
  })

  function request(id = invoiceId) {
    return GET(new NextRequest(`http://localhost/api/pos/vietqr?invoiceId=${encodeURIComponent(id)}&amount=1&bankAccount=ATTACKER`))
  }

  it('requires a session and POS permission', async () => {
    authenticated = false
    expect((await request()).status).toBe(401)
    authenticated = true
    permitted = false
    expect((await request()).status).toBe(403)
    permitted = true
  })

  it('uses the invoice amount, payment code and verified bank account from PostgreSQL', async () => {
    const response = await request()
    expect(response.status).toBe(200)
    const data = await response.json()
    expect(data.amount).toBe(300000)
    expect(data.orderStatus).toBe('OPEN')
    expect(data.invoiceStatus).toBe('PENDING')
    expect(data.qrUrl).toContain(`MB-${bankAccount}-compact2.png`)
    expect(data.qrUrl).toContain('amount=300000')
    expect(data.qrUrl).toContain(`addInfo=${data.paymentCode}`)
    expect(data.qrUrl).not.toContain('ATTACKER')
    expect(data.qrUrl).not.toContain('FAKE_ACCOUNT')
  })

  it('does not show a bank transfer QR for a pay-later invoice', async () => {
    const invoice = await admin.invoice.findUniqueOrThrow({ where: { id: invoiceId } })
    const dueAt = new Date(Date.now() + 24 * 60 * 60_000)
    await admin.posOrder.update({ where: { id: invoice.sourceId }, data: { receiptSnapshot: { paymentMethod: 'PAY_LATER' } } })
    await admin.invoice.update({ where: { id: invoiceId }, data: { dueAt } })
    try {
      const response = await request()
      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data.paymentMethod).toBe('PAY_LATER')
      expect(data.dueAt).toBe(dueAt.toISOString())
      expect(data.qrUrl).toBeNull()
    } finally {
      await admin.posOrder.update({ where: { id: invoice.sourceId }, data: { receiptSnapshot: Prisma.DbNull } })
    }
  })

  it('does not show a bank transfer QR after the invoice due date', async () => {
    await admin.invoice.update({ where: { id: invoiceId }, data: { dueAt: new Date(Date.now() - 60_000) } })
    const response = await request()
    expect(response.status).toBe(200)
    expect((await response.json()).qrUrl).toBeNull()
  })

  it('does not reveal another studio’s invoice or display a QR after settlement', async () => {
    currentOrganizationId = otherOrganizationId
    expect((await request()).status).toBe(404)
    currentOrganizationId = organizationId
    await admin.invoice.update({ where: { id: invoiceId }, data: { status: 'PAID', paidAt: new Date() } })
    const response = await request()
    expect(response.status).toBe(200)
    expect((await response.json()).qrUrl).toBeNull()
  })
})
