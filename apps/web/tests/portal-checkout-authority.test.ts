import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/portal/checkout/[id]/confirm/route.ts'

let mockSessionUser: { id: string; role?: string } = {
  id: 'usr_member_1',
  role: 'MEMBER',
}
let mockPermissions: string[] = ['customer_portal.access']

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn().mockResolvedValue({
    organizationId: 'org_checkout_test',
    slug: 'checkout-studio',
  }),
}))

vi.mock('@/lib/feature-flags', () => ({
  requireFeatureFlag: vi.fn().mockResolvedValue(true),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({ user: mockSessionUser, session: { id: 'sess_checkout_test_1' } })),
    },
  },
  getUserPermissions: vi.fn(async () => mockPermissions),
}))

const mockConfirmCheckoutSession = vi.fn()

vi.mock('@/lib/service-factory', () => ({
  createPortalCheckoutService: vi.fn(() => ({
    confirmCheckoutSession: mockConfirmCheckoutSession,
  })),
}))

describe('Client Payment Authority Elimination: POST /api/portal/checkout/[id]/confirm (R0-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSessionUser = { id: 'usr_member_1', role: 'MEMBER' }
    mockPermissions = ['customer_portal.access']
  })

  it('passes member context with role: MEMBER to checkout service', async () => {
    mockConfirmCheckoutSession.mockResolvedValueOnce({
      id: 'chk_session_123',
      status: 'PENDING',
    })

    const req = new NextRequest('http://localhost:4000/api/portal/checkout/chk_session_123/confirm', {
      method: 'POST',
      headers: { origin: 'http://localhost:4000' },
      body: JSON.stringify({
        paymentProvider: 'SEPAY',
        providerReference: 'MY-UNVERIFIED-TRANSFER',
      }),
    })

    const res = await POST(req, { params: Promise.resolve({ id: 'chk_session_123' }) })
    expect(res.status).toBe(200)
    const json = await res.json()

    expect(mockConfirmCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_checkout_test',
        userId: 'usr_member_1',
        role: 'MEMBER',
        permissions: ['customer_portal.access'],
      }),
      expect.objectContaining({
        sessionId: 'chk_session_123',
        paymentProvider: 'SEPAY',
        providerReference: 'MY-UNVERIFIED-TRANSFER',
      }),
    )

    // The returned session remains PENDING
    expect(json.data.status).toBe('PENDING')
  })

  it('passes staff context with finance.write when an authorized staff member confirms', async () => {
    mockSessionUser = { id: 'usr_staff_1', role: 'STAFF' }
    mockPermissions = ['customer_portal.access', 'finance.write', 'finance.manual_confirm']

    mockConfirmCheckoutSession.mockResolvedValueOnce({
      id: 'chk_session_123',
      status: 'COMPLETED',
      entitlementId: 'ent_456',
    })

    const req = new NextRequest('http://localhost:4000/api/portal/checkout/chk_session_123/confirm', {
      method: 'POST',
      headers: { origin: 'http://localhost:4000' },
      body: JSON.stringify({
        paymentProvider: 'SEPAY',
        providerReference: 'STV-VERIFIED-REF',
      }),
    })

    const res = await POST(req, { params: Promise.resolve({ id: 'chk_session_123' }) })
    expect(res.status).toBe(200)
    const json = await res.json()

    expect(mockConfirmCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_checkout_test',
        userId: 'usr_staff_1',
        role: 'STAFF',
        permissions: expect.arrayContaining(['finance.write']),
      }),
      expect.objectContaining({
        sessionId: 'chk_session_123',
      }),
    )

    expect(json.data.status).toBe('COMPLETED')
  })
})
