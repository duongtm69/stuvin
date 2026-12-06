import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const getRevenue = vi.hoisted(() => vi.fn(async () => ({ currency: 'VND', mrr: 0, topCustomers: [] })))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_a', name: 'STUVIN Studio' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_a' } } : null) } },
  checkPermission: vi.fn(async () => state.permitted),
}))
vi.mock('@/lib/revenue-intelligence', () => ({ getStudioRevenueIntelligence: getRevenue }))

import { checkPermission } from '@stuvin/auth'
import { GET } from '../app/api/revenue/intelligence/route'

describe('Revenue intelligence tenant and permission boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.authenticated = true
    state.permitted = true
  })

  it('rejects anonymous and forged studio requests', async () => {
    state.authenticated = false
    expect((await GET(new NextRequest('http://localhost/api/revenue/intelligence'))).status).toBe(401)
    state.authenticated = true
    expect((await GET(new NextRequest('http://localhost/api/revenue/intelligence?organizationId=studio_b'))).status).toBe(403)
    expect((await GET(new NextRequest('http://localhost/api/revenue/intelligence?organizationId=studio_a', {
      headers: { 'x-organization-id': 'studio_b' },
    }))).status).toBe(403)
    expect(getRevenue).not.toHaveBeenCalled()
  })

  it('requires analytics and customer access before returning personal metrics', async () => {
    state.permitted = false
    expect((await GET(new NextRequest('http://localhost/api/revenue/intelligence'))).status).toBe(403)
    expect(checkPermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'analytics.read')
    expect(checkPermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'customer.read')
    expect(getRevenue).not.toHaveBeenCalled()
  })

  it('uses the middleware tenant when permissions are present', async () => {
    const response = await GET(new NextRequest('http://localhost/api/revenue/intelligence'))
    expect(response.status).toBe(200)
    expect(getRevenue).toHaveBeenCalledWith('studio_a')
    expect(await response.json()).toMatchObject({ organizationId: 'studio_a', organizationName: 'STUVIN Studio' })
  })
})
