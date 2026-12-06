import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { db, getSession } = vi.hoisted(() => ({
  getSession: vi.fn(),
  db: {
    customerProfile: { findMany: vi.fn(), findFirst: vi.fn() },
    customerPortalAccess: { findMany: vi.fn() },
    customerRelationship: { findMany: vi.fn() },
    session: { findFirst: vi.fn() },
    featureFlag: { findFirst: vi.fn() },
    organization: { findFirst: vi.fn(), findMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    inventoryItem: { findMany: vi.fn() },
    giftCard: { findFirst: vi.fn() },
    offering: { findMany: vi.fn(), findUnique: vi.fn() },
    entitlement: { findMany: vi.fn() },
    lead: { findMany: vi.fn() },
    enrollment: { findMany: vi.fn() },
    invoice: { findMany: vi.fn(), findFirst: vi.fn() },
    attendanceRecord: { findMany: vi.fn() },
    payment: { findMany: vi.fn() },
    instructorProfile: { findMany: vi.fn() },
    classSchedule: { findMany: vi.fn() },
    classSession: { findMany: vi.fn() },
    referralCode: { findFirst: vi.fn() },
    loyaltyProgram: { findUnique: vi.fn() },
    loyaltyTransaction: { findMany: vi.fn() },
    platformStudioReferral: { findMany: vi.fn() },
  },
}))

vi.mock('next/headers', () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession } },
  requirePermission: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@stuvin/db', async importOriginal => ({
  Prisma: (await importOriginal<typeof import('@stuvin/db')>()).Prisma,
  prisma: db,
  platformPrisma: db,
  withTenantContext: vi.fn(async (_organizationId: string, fn: (tx: typeof db) => unknown) => fn(db)),
}))
vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn().mockResolvedValue({ organizationId: 'studio-a', currency: 'VND' }),
  getTenantContext: vi.fn().mockResolvedValue({ organizationId: 'studio-a', currency: 'VND' }),
}))
vi.mock('@/lib/business-cash-report', () => ({ readBusinessCashReport: vi.fn(async () => ({
  totalRevenue: '0', currency: 'VND', cashReportReviewCount: 0, revenueBreakdown: [],
})) }))
vi.mock('@/lib/api-response', () => ({ handleApiError: (error: unknown) => { throw error } }))

import { GET as getProducts } from '../app/api/customer/products/route'
import { GET as getGiftCards } from '../app/api/customer/gift-cards/route'
import { GET as getFunnels } from '../app/api/analytics/funnels/route'
import { GET as getReports } from '../app/api/analytics/reports/route'
import { GET as getPaymentStatus } from '../app/api/customer/payments/[invoiceId]/route'
import { GET as getMemberships } from '../app/api/customer/memberships/route'
import { POST as buyMembership } from '../app/api/customer/memberships/buy/route'
import { GET as getReferral } from '../app/api/customer/referral/route'

const request = (path: string, organizationId = 'studio-a') =>
  new NextRequest(`http://localhost:3000${path}`, { headers: { 'x-tenant-id': organizationId } })

beforeEach(() => {
  vi.clearAllMocks()
  getSession.mockResolvedValue({ user: { id: 'user-a' } })
  db.customerProfile.findMany.mockResolvedValue([{ id: 'cp-a', organizationId: 'studio-a' }])
  db.customerProfile.findFirst.mockResolvedValue(null)
  db.customerPortalAccess.findMany.mockResolvedValue([{ customerProfileId: 'cp-a' }])
  db.session.findFirst.mockResolvedValue({ id: 'sess-a' })
  db.featureFlag.findFirst.mockResolvedValue(null)
  db.organization.findFirst.mockResolvedValue({ id: 'studio-a', name: 'Studio A' })
  db.organization.findUniqueOrThrow.mockResolvedValue({ currency: 'VND' })
  db.organization.findMany.mockResolvedValue([{ id: 'studio-a', name: 'Studio A', slug: 'studio-a', logo: null }])
  db.customerRelationship.findMany.mockResolvedValue([])
  db.inventoryItem.findMany.mockResolvedValue([])
  db.giftCard.findFirst.mockResolvedValue(null)
  db.offering.findMany.mockResolvedValue([])
  db.offering.findUnique.mockResolvedValue(null)
  db.entitlement.findMany.mockResolvedValue([])
  db.lead.findMany.mockResolvedValue([])
  db.enrollment.findMany.mockResolvedValue([])
  db.invoice.findMany.mockResolvedValue([])
  db.invoice.findFirst.mockResolvedValue(null)
  db.attendanceRecord.findMany.mockResolvedValue([])
  db.payment.findMany.mockResolvedValue([])
  db.instructorProfile.findMany.mockResolvedValue([])
  db.classSchedule.findMany.mockResolvedValue([])
  db.classSession.findMany.mockResolvedValue([])
  db.referralCode.findFirst.mockResolvedValue(null)
  db.loyaltyProgram.findUnique.mockResolvedValue(null)
  db.loyaltyTransaction.findMany.mockResolvedValue([])
  db.platformStudioReferral.findMany.mockResolvedValue([])
})

describe('customer catalog and analytics data contracts (declared persistence doubles; no database certification)', () => {
  it('does not invent products, gift cards, funnel activity, or revenue for an empty studio', async () => {
    expect((await (await getProducts(request('/api/customer/products'))).json()).products).toEqual([])
    expect((await (await getGiftCards(request('/api/customer/gift-cards'))).json()).giftCardTiers).toEqual([])
    expect((await (await getMemberships(request('/api/customer/memberships'))).json()).catalog).toEqual([])
    const funnel = await (await getFunnels(request('/api/analytics/funnels'))).json()
    expect(funnel.data.stages.map((stage: { count: number }) => stage.count)).toEqual([0, 0, 0, 0, 0])
    expect(funnel.data.channels).toEqual([])
    const report = await (await getReports(request('/api/analytics/reports'))).json()
    expect(report.data.totalRevenue).toBe('0')
    expect(report.data.revenueBreakdown).toEqual([])
    expect(report.data.teacherPerformance).toEqual([])
    expect(report.data.classAttendance).toEqual([])
  })

  it('rejects cross-studio product and gift card access before reading catalog data', async () => {
    expect((await getProducts(request('/api/customer/products', 'studio-b'))).status).toBe(403)
    expect((await getGiftCards(request('/api/customer/gift-cards?code=ABC', 'studio-b'))).status).toBe(403)
    expect(db.inventoryItem.findMany).not.toHaveBeenCalled()
    expect(db.giftCard.findFirst).not.toHaveBeenCalled()
  })

  it('returns actual retail price and stock across locations', async () => {
    db.inventoryItem.findMany.mockResolvedValue([
      { currentStock: 2, allowBackorder: false, category: 'Socks', imageUrl: null,
        offering: { id: 'offer-1', name: 'Grip socks', description: null,
          prices: [{ amount: 125000, currency: 'VND' }] } },
      { currentStock: 3, allowBackorder: false, category: 'Socks', imageUrl: null,
        offering: { id: 'offer-1', name: 'Grip socks', description: null,
          prices: [{ amount: 125000, currency: 'VND' }] } },
    ])
    const result = await (await getProducts(request('/api/customer/products'))).json()
    expect(result.products).toEqual([{ id: 'offer-1', name: 'Grip socks', description: null,
      price: 125000, currency: 'VND', category: 'Socks', inStock: true,
      image: null, availableQuantity: 5 }])
    expect(db.inventoryItem.findMany.mock.calls[0]?.[0].where.organizationId).toBe('studio-a')
  })

  it('returns persisted gift card balance and rejects fabricated codes', async () => {
    expect((await getGiftCards(request('/api/customer/gift-cards?code=GC-PILOT-500K'))).status).toBe(404)
    db.giftCard.findFirst.mockResolvedValue({ code: 'REAL-123', currentBalance: 175000,
      currency: 'VND', status: 'ACTIVE', expiresAt: null })
    const result = await (await getGiftCards(request('/api/customer/gift-cards?code=REAL-123'))).json()
    expect(result.giftCard.balance).toBe(175000)
    expect(result.giftCard.expiresAt).toBeNull()
  })

  it('counts only linked lead cohort progression and paid invoices', async () => {
    db.lead.findMany.mockResolvedValue([
      { id: 'lead-1', source: 'REFERRAL', convertedCustomerProfileId: 'customer-1' },
      { id: 'lead-2', source: 'DIRECT', convertedCustomerProfileId: null },
    ])
    db.enrollment.findMany.mockResolvedValue([
      { id: 'trial-1', customerProfileId: 'customer-1', status: 'ATTENDED' },
    ])
    db.invoice.findMany.mockResolvedValue([{ id: 'invoice-1', customerProfileId: 'customer-1' }])
    const result = await (await getFunnels(request('/api/analytics/funnels'))).json()
    expect(result.data.stages.map((stage: { count: number }) => stage.count)).toEqual([2, 1, 1, 1, 0])
    expect(result.data.overallConversionRate).toBe(50)
    expect(result.data.channels).toContainEqual({ channel: 'DIRECT', count: 1, convPct: 0 })
  })

  it('reads payment status only through an owned customer profile and studio', async () => {
    const props = { params: Promise.resolve({ invoiceId: 'invoice-1' }) }
    expect((await getPaymentStatus(request('/api/customer/payments/invoice-1', 'studio-b'), props)).status).toBe(403)
    expect(db.invoice.findFirst).not.toHaveBeenCalled()

    db.customerProfile.findMany.mockResolvedValue([{ id: 'profile-1', organizationId: 'studio-a' }])
    db.customerProfile.findFirst.mockResolvedValue({ id: 'profile-1' })
    db.invoice.findFirst.mockResolvedValue({ id: 'invoice-1', status: 'PENDING',
      organizationId: 'studio-a', customerProfileId: 'profile-1', sourceType: 'MEMBER_SUBSCRIPTION',
      amount: 125000, currency: 'VND', paidAt: null })
    const response = await getPaymentStatus(request('/api/customer/payments/invoice-1'), props)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect((await response.json()).invoice.status).toBe('PENDING')
    expect(db.invoice.findFirst.mock.calls[0]?.[0].where.customerProfileId).toEqual({ in: ['profile-1'] })
    expect(db.customerProfile.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      id: 'profile-1', organizationId: 'studio-a', userId: 'user-a', status: 'ACTIVE', deletedAt: null,
    })
    db.customerProfile.findFirst.mockResolvedValue(null)
    expect((await getPaymentStatus(request('/api/customer/payments/invoice-1'), props)).status).toBe(404)
  })

  it('does not create a membership invoice with a fabricated price', async () => {
    db.offering.findUnique.mockResolvedValue({
      id: 'offering-1', organizationId: 'studio-a', type: 'MEMBERSHIP',
      status: 'ACTIVE', deletedAt: null, prices: [],
    })
    const response = await buyMembership(new NextRequest('http://localhost:3000/api/customer/memberships/buy', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant-id': 'studio-a' },
      body: JSON.stringify({ offeringId: 'offering-1' }),
    }))
    expect(response.status).toBe(400)
    expect(db.customerProfile.findMany).not.toHaveBeenCalled()
  })

  it('does not grant referral access to a studio merely because an email matches', async () => {
    db.customerProfile.findMany.mockResolvedValue([{ id: 'profile-a', organizationId: 'studio-a',
      fullName: 'Member A', organization: { id: 'studio-a', name: 'Studio A', slug: 'studio-a', logo: null } }])
    const response = await getReferral(request('/api/customer/referral?organizationId=studio-b'))
    expect(response.status).toBe(403)
    expect(db.customerProfile.findMany.mock.calls[0]?.[0].where).toEqual({
      userId: 'user-a', status: 'ACTIVE', deletedAt: null,
    })
    expect(db.referralCode.findFirst).not.toHaveBeenCalled()
  })
})
