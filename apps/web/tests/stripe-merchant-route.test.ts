import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

let mockSession: { user: { id: string } } | null = null
let mockTenant: { organizationId: string; slug: string } = { organizationId: 'org-1', slug: 'studio-a' }
let mockOrgSettings: Record<string, unknown> = { brand: { color: '#4F46E5' } }
let mockConflictOrg: { id: string } | null = null
const mockStripeAccount: Record<string, unknown> = {
  id: 'acct_1StudioRealTest01',
  charges_enabled: true,
  payouts_enabled: true,
  default_currency: 'usd',
  business_profile: { name: 'Zen Yoga Studio' },
  requirements: { disabled_reason: null },
}

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => mockTenant),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => mockSession),
    },
  },
  requirePermission: vi.fn(async () => undefined),
}))

vi.mock('@stuvin/redis', () => ({
  invalidateTenantCache: vi.fn(async () => undefined),
}))

vi.mock('@stuvin/db', async () => {
  const actual = await vi.importActual<typeof import('@stuvin/db')>('@stuvin/db')
  return {
    ...actual,
    platformPrisma: {
      organization: {
        findFirst: vi.fn(async () => mockConflictOrg),
      },
    },
    withTenantContext: vi.fn(async (_orgId: string, fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        organization: {
          findUnique: vi.fn(async () => ({
            settings: mockOrgSettings,
            currency: 'VND',
          })),
          update: vi.fn(async ({ data }: { data: { settings: Record<string, unknown> } }) => {
            mockOrgSettings = data.settings
            return { settings: mockOrgSettings }
          }),
        },
      }),
    ),
  }
})

vi.mock('@stuvin/finance', async () => {
  const actual = await vi.importActual<typeof import('@stuvin/finance')>('@stuvin/finance')
  return {
    ...actual,
    getStripeClient: vi.fn(() => ({
      accounts: {
        retrieve: vi.fn(async () => mockStripeAccount),
      },
    })),
  }
})

import { GET, POST, DELETE } from '../app/api/finance/stripe-merchant/route'

describe('/api/finance/stripe-merchant', () => {
  beforeEach(() => {
    mockSession = { user: { id: 'user-admin' } }
    mockTenant = { organizationId: 'org-1', slug: 'studio-a' }
    mockOrgSettings = { brand: { color: '#4F46E5' } }
    mockConflictOrg = null
    process.env.STRIPE_SECRET_KEY = 'sk_test_51ExampleKeyForUnitTestOnly12345'
  })

  it('returns 401 when unauthenticated', async () => {
    mockSession = null
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('rejects invalid Stripe account ID format with 400', async () => {
    const req = new NextRequest('http://studio-a.localhost:4000/api/finance/stripe-merchant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stripeConnectedAccountId: 'invalid_123' }),
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe('INVALID_STRIPE_ACCOUNT_ID')
  })

  it('rejects STUVIN Domain B platform Stripe account ID (boundary enforcement)', async () => {
    const req = new NextRequest('http://studio-a.localhost:4000/api/finance/stripe-merchant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stripeConnectedAccountId: 'acct_1UEofCL4yEZUbQRF' }),
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe('MERCHANT_BOUNDARY_VIOLATION')
  })

  it('rejects Stripe account already linked to another studio with 409', async () => {
    mockConflictOrg = { id: 'org-other' }
    const req = new NextRequest('http://studio-a.localhost:4000/api/finance/stripe-merchant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stripeConnectedAccountId: 'acct_1StudioRealTest01' }),
    })
    const res = await POST(req)
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.code).toBe('STRIPE_ACCOUNT_ALREADY_LINKED')
  })

  it('verifies connected account via Stripe API, preserves existing org settings, and disconnects cleanly', async () => {
    const postReq = new NextRequest('http://studio-a.localhost:4000/api/finance/stripe-merchant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stripeConnectedAccountId: 'acct_1StudioRealTest01' }),
    })
    const postRes = await POST(postReq)
    expect(postRes.status).toBe(200)
    const postJson = await postRes.json()
    expect(postJson.data.connected).toBe(true)
    expect(postJson.data.stripeConnectedAccountId).toBe('acct_1StudioRealTest01')
    expect(postJson.data.stripeAccountStatus).toBe('active')
    expect(postJson.data.chargesEnabled).toBe(true)
    expect(postJson.data.payoutsEnabled).toBe(true)
    expect(mockOrgSettings.brand).toEqual({ color: '#4F46E5' })

    const getRes = await GET()
    expect(getRes.status).toBe(200)
    const getJson = await getRes.json()
    expect(getJson.data.connected).toBe(true)
    expect(getJson.data.displayName).toBe('Zen Yoga Studio')

    const delRes = await DELETE()
    expect(delRes.status).toBe(200)
    const delJson = await delRes.json()
    expect(delJson.data.connected).toBe(false)
    expect(mockOrgSettings.brand).toEqual({ color: '#4F46E5' })
  })
})
