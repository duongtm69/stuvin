import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const getSummary = vi.hoisted(() => vi.fn(async () => ({
  organizationName: 'STUVIN Studio', salesOpportunities: [], atRiskCustomers: [],
})))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_a' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_a' } } : null) } },
  checkPermission: vi.fn(async () => state.permitted),
}))
vi.mock('@/lib/ai-customer-success', () => ({ getDailyAICustomerSuccessSummary: getSummary }))

import { checkPermission } from '@stuvin/auth'
import { GET } from '../app/api/ai/customer-success/daily-summary/route'

describe('Customer success summary tenant and permission boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.authenticated = true
    state.permitted = true
  })

  it('rejects anonymous and forged studio requests', async () => {
    state.authenticated = false
    expect((await GET(new NextRequest('http://localhost/api/ai/customer-success/daily-summary'))).status).toBe(401)
    state.authenticated = true
    expect((await GET(new NextRequest('http://localhost/api/ai/customer-success/daily-summary?organizationId=studio_b'))).status).toBe(403)
    expect((await GET(new NextRequest('http://localhost/api/ai/customer-success/daily-summary?organizationId=studio_a', {
      headers: { 'x-organization-id': 'studio_b' },
    }))).status).toBe(403)
    expect(getSummary).not.toHaveBeenCalled()
  })

  it('requires marketing, analytics and customer access before returning names', async () => {
    state.permitted = false
    expect((await GET(new NextRequest('http://localhost/api/ai/customer-success/daily-summary'))).status).toBe(403)
    expect(checkPermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'customer.read')
    expect(getSummary).not.toHaveBeenCalled()
  })

  it('uses the middleware tenant when all permissions are present', async () => {
    const response = await GET(new NextRequest('http://localhost/api/ai/customer-success/daily-summary'))
    expect(response.status).toBe(200)
    expect(getSummary).toHaveBeenCalledWith('studio_a')
    expect(await response.json()).toMatchObject({ organizationId: 'studio_a', organizationName: 'STUVIN Studio' })
  })
})
