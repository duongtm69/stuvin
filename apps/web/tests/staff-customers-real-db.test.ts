import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname
  } catch {
    return false
  }
})()

let currentOrganizationId = ''

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'staff_customer_test_user' } })) } },
  requirePermission: vi.fn(async () => undefined),
}))

import { GET } from '../app/api/staff/customers/route'

describe.skipIf(!isolatedDatabase)('Staff customer lookup with real PostgreSQL', () => {
  const db = new PrismaClient()
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `staff_customers_a_${nonce}`
  const orgB = `staff_customers_b_${nonce}`
  let customerAId = ''
  let customerBId = ''
  let offeringId = ''

  beforeAll(async () => {
    await db.organization.createMany({
      data: [
        { id: orgA, slug: orgA, name: 'Staff Customers A' },
        { id: orgB, slug: orgB, name: 'Staff Customers B' },
      ],
    })
    const offering = await db.offering.create({
      data: { organizationId: orgA, name: 'Gói Reformer thật', type: 'CLASS' },
    })
    offeringId = offering.id
    const customerA = await db.customerProfile.create({
      data: { organizationId: orgA, fullName: 'Khách A', phone: '0912345678' },
    })
    const customerB = await db.customerProfile.create({
      data: { organizationId: orgB, fullName: 'Khách B', phone: '0987654321' },
    })
    customerAId = customerA.id
    customerBId = customerB.id
    await db.entitlement.create({
      data: {
        organizationId: orgA,
        customerId: customerAId,
        offeringId,
        status: 'ACTIVE',
        validFrom: new Date(Date.now() - 86_400_000),
        validUntil: new Date(Date.now() + 86_400_000),
        remainingCredits: 7,
      },
    })
  })

  afterAll(async () => {
    await db.entitlement.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.customerProfile.deleteMany({ where: { id: { in: [customerAId, customerBId].filter(Boolean) } } })
    if (offeringId) await db.offering.deleteMany({ where: { id: offeringId } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.$disconnect()
  })

  async function lookup(organizationId: string, search = '') {
    currentOrganizationId = organizationId
    const url = new URL('http://localhost/api/staff/customers')
    if (search) url.searchParams.set('search', search)
    const response = await GET(new NextRequest(url))
    expect(response.status).toBe(200)
    return response.json() as Promise<{
      items: Array<{ id: string; passName: string | null; passStatus: string | null; remainingCredits: number | null }>
      total: number
    }>
  }

  it('returns the active pass and remaining credits for the owning studio', async () => {
    const result = await lookup(orgA, '0912345678')
    expect(result.total).toBe(1)
    expect(result.items).toEqual([
      expect.objectContaining({ id: customerAId, passName: 'Gói Reformer thật', passStatus: 'ACTIVE', remainingCredits: 7 }),
    ])
  })

  it('does not reveal another studio customer or pass', async () => {
    const result = await lookup(orgB)
    expect(result.items.map((customer) => customer.id)).toEqual([customerBId])
    expect(result.items[0]?.passName).toBeNull()
    expect((await lookup(orgB, '0912345678')).items).toEqual([])
  })
})
