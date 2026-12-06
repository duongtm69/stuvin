import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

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
let canManageDiscounts = true
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })) }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', () => {
  class ForbiddenError extends Error {}
  return {
    auth: { api: { getSession: vi.fn(async () => authenticated ? { user: { id: 'discount_actor' } } : null) } },
    ForbiddenError,
    requirePermission: vi.fn(async () => {
      if (!permitted) throw new ForbiddenError('Forbidden')
    }),
    checkPermission: vi.fn(async () => canManageDiscounts),
  }
})

import { POST } from '../app/api/discounts/apply/route'
import { GET as listDiscounts, POST as createDiscount } from '../app/api/discounts/route'

describe.skipIf(!isolatedDatabase)('Apply discount to a real pending invoice', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = `${process.pid}_${Date.now()}`
  const orgId = `discount_apply_${suffix}`
  const otherOrgId = `discount_apply_other_${suffix}`
  let customerId = ''

  beforeAll(async () => {
    currentOrganizationId = orgId
    await admin.organization.createMany({ data: [
      { id: orgId, slug: orgId, name: 'Discount Apply Studio' },
      { id: otherOrgId, slug: otherOrgId, name: 'Other Discount Studio' },
    ] })
    const customer = await admin.customerProfile.create({ data: {
      organizationId: orgId,
      fullName: 'Discount Buyer',
      email: `discount_buyer_${suffix}@example.com`,
    } })
    customerId = customer.id
  })

  afterAll(async () => {
    await admin.onlineCheckoutSession.deleteMany({ where: { organizationId: orgId } })
    await admin.invoice.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.discount.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } })
    await admin.customerProfile.deleteMany({ where: { organizationId: orgId } })
    await admin.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } })
    await admin.$disconnect()
  })

  function request(invoiceId: string, code: string) {
    return POST(new NextRequest('http://localhost/api/discounts/apply', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId, code, subtotal: 1, customerId: 'forged' }),
    }))
  }

  async function invoice(label: string, organizationId = orgId, sourceType: 'MANUAL' | 'ENROLLMENT' = 'MANUAL') {
    return admin.invoice.create({ data: {
      organizationId,
      ...(organizationId === orgId ? { customerProfileId: customerId } : {}),
      sourceType,
      sourceId: `manual_${label}_${suffix}`,
      sourceKey: `manual:${label}:${suffix}`,
      amount: 1000,
      currency: 'VND',
      description: `Manual invoice ${label}`,
      pricingSourceType: 'MANUAL',
      pricingSourceId: `manual_${label}_${suffix}`,
      paymentCode: `DA${label}${suffix}`.slice(0, 32),
      status: 'PENDING',
    } })
  }

  it('requires authentication, finance permission, and an invoice ID', async () => {
    authenticated = false
    expect((await request('missing', 'SAVE20')).status).toBe(401)
    authenticated = true
    permitted = false
    expect((await request('missing', 'SAVE20')).status).toBe(403)
    permitted = true
    const invalid = await POST(new NextRequest('http://localhost/api/discounts/apply', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'SAVE20' }),
    }))
    expect(invalid.status).toBe(400)
  })

  it('creates and lists discounts only for authorized studio users', async () => {
    const createRequest = new NextRequest('http://localhost/api/discounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: `new_${suffix}`, type: 'PERCENTAGE', value: 15 }),
    })
    canManageDiscounts = false
    expect((await createDiscount(createRequest)).status).toBe(403)
    expect((await listDiscounts()).status).toBe(403)
    canManageDiscounts = true
    const created = await createDiscount(new NextRequest('http://localhost/api/discounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: `new_${suffix}`, type: 'PERCENTAGE', value: 15 }),
    }))
    expect(created.status).toBe(201)
    const discountId = (await created.json()).data.id as string
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discountId } })).code).toBe(`NEW_${suffix}`)
    const otherDiscount = await admin.discount.create({ data: {
      organizationId: otherOrgId, code: `OTHER_${suffix}`, type: 'PERCENTAGE', value: 15,
    } })
    const listed = await listDiscounts()
    expect(listed.status).toBe(200)
    const listedIds = ((await listed.json()).data as Array<{ id: string }>).map((discount) => discount.id)
    expect(listedIds).toContain(discountId)
    expect(listedIds).not.toContain(otherDiscount.id)
  })

  it('applies once to the invoice from database amount and rejects cross-tenant access', async () => {
    const target = await invoice('valid')
    const other = await invoice('other', otherOrgId)
    const discount = await admin.discount.create({ data: {
      organizationId: orgId, code: `SAVE20_${suffix}`, type: 'PERCENTAGE', value: 20,
      maxUses: 1, eligibleCustomerIds: [customerId],
    } })

    expect((await request(other.id, discount.code)).status).toBe(404)
    const applied = await request(target.id, discount.code)
    expect(applied.status).toBe(200)
    const data = (await applied.json()).data
    expect(data.discountAmount).toBe('200')
    expect(data.finalTotal).toBe('800')
    expect(data.applied).toBe(true)
    const saved = await admin.invoice.findUniqueOrThrow({ where: { id: target.id } })
    expect(saved.amount.toNumber()).toBe(800)
    expect(saved.discountId).toBe(discount.id)
    expect(saved.discountAmount?.toNumber()).toBe(200)
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discount.id } })).uses).toBe(1)

    const replay = await request(target.id, discount.code)
    expect(replay.status).toBe(200)
    expect((await replay.json()).data.applied).toBe(false)
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discount.id } })).uses).toBe(1)
  })

  it('rejects restricted discounts and leaves the invoice and usage unchanged', async () => {
    const target = await invoice('restricted')
    const discount = await admin.discount.create({ data: {
      organizationId: orgId, code: `OFFER_ONLY_${suffix}`, type: 'PERCENTAGE', value: 10,
      eligibleOfferingIds: ['other-offering'],
    } })
    expect((await request(target.id, discount.code)).status).toBe(400)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: target.id } })).amount.toNumber()).toBe(1000)
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discount.id } })).uses).toBe(0)
  })

  it('does not change an invoice already bound to an active checkout session', async () => {
    const target = await invoice('checkout')
    await admin.onlineCheckoutSession.create({ data: {
      organizationId: orgId,
      userId: 'checkout-user',
      customerProfileId: customerId,
      sessionType: 'CLASS_ENROLLMENT',
      status: 'HELD',
      invoiceId: target.id,
      totalAmount: 1000,
      currency: 'VND',
      holdExpiresAt: new Date(Date.now() + 900000),
      itemSnapshot: { totalAmount: 1000 },
    } })
    const discount = await admin.discount.create({ data: {
      organizationId: orgId, code: `CHECKOUT_${suffix}`, type: 'PERCENTAGE', value: 10,
    } })
    expect((await request(target.id, discount.code)).status).toBe(409)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: target.id } })).amount.toNumber()).toBe(1000)
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discount.id } })).uses).toBe(0)
  })

  it('keeps booking invoice totals under their own checkout flow', async () => {
    const target = await invoice('booking', orgId, 'ENROLLMENT')
    const discount = await admin.discount.create({ data: {
      organizationId: orgId, code: `BOOKING_${suffix}`, type: 'PERCENTAGE', value: 10,
    } })
    expect((await request(target.id, discount.code)).status).toBe(409)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: target.id } })).amount.toNumber()).toBe(1000)
    expect((await admin.discount.findUniqueOrThrow({ where: { id: discount.id } })).uses).toBe(0)
  })
})
