import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const scores = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []))
const customer = vi.hoisted(() => vi.fn(async () => ({ id: 'customer_a' })))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_a' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_a' } } : null) } },
  checkPermission: vi.fn(async () => state.permitted),
}))
vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_id, callback) => callback({
    customerHealthScore: { findMany: scores },
    customerProfile: { findFirst: customer },
  })),
}))

import { withTenantContext } from '@stuvin/db'
import { GET as getInsights } from '../app/api/retention/insights/route'
import { POST as postAction } from '../app/api/retention/actions/route'

describe('Retention reads recorded scores and does not fabricate outreach', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.authenticated = true
    state.permitted = true
    scores.mockResolvedValue([])
    customer.mockResolvedValue({ id: 'customer_a' })
  })

  it('serves the current tenant without a query ID and leaves missing averages unknown', async () => {
    const response = await getInsights(new NextRequest('http://localhost/api/retention/insights'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      summary: { totalAssessed: 0, avgScore: null, churnRiskRate: null },
      atRiskCustomers: [],
    })
    expect(withTenantContext).toHaveBeenCalledWith('studio_a', expect.any(Function))
  })

  it('rejects forged studio IDs and callers without read permissions', async () => {
    expect((await getInsights(new NextRequest('http://localhost/api/retention/insights?organizationId=studio_b'))).status).toBe(403)
    state.permitted = false
    expect((await getInsights(new NextRequest('http://localhost/api/retention/insights'))).status).toBe(403)
    expect(scores).not.toHaveBeenCalled()
  })

  it('returns only assessed risk customers while counting all assessed segments', async () => {
    scores.mockResolvedValue([
      {
        id: 'score_a', customerId: 'customer_a', score: 35, segment: 'AT_RISK',
        attendanceFrequency: 1, daysSinceLastVisit: 12, calculatedAt: new Date(),
        customerProfile: { fullName: 'Khách A', email: null, phone: null }, insights: [],
      },
      {
        id: 'score_b', customerId: 'customer_b', score: 90, segment: 'CHAMPION',
        attendanceFrequency: 3, daysSinceLastVisit: 1, calculatedAt: new Date(),
        customerProfile: { fullName: 'Khách B', email: null, phone: null }, insights: [],
      },
    ])
    const response = await getInsights(new NextRequest('http://localhost/api/retention/insights'))
    const body = await response.json()
    expect(body.summary).toMatchObject({ totalAssessed: 2, avgScore: 63, atRisk: 1, champions: 1 })
    expect(body.atRiskCustomers).toHaveLength(1)
    expect(body.atRiskCustomers[0]).toMatchObject({ customerId: 'customer_a' })
  })

  it('does not mark an insight actioned or claim a voucher was delivered', async () => {
    const request = () => new NextRequest('http://localhost/api/retention/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerId: 'customer_a', actionType: 'SEND_VOUCHER' }),
    })
    const response = await postAction(request())
    expect(response.status).toBe(501)
    expect(await response.json()).toMatchObject({ code: 'RETENTION_ACTION_NOT_CONFIGURED' })
    state.permitted = false
    expect((await postAction(request())).status).toBe(403)
    customer.mockResolvedValueOnce(null as never)
    state.permitted = true
    expect((await postAction(request())).status).toBe(403)
  })

  it('rejects malformed action payloads without writing anything', async () => {
    const malformed = new NextRequest('http://localhost/api/retention/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    expect((await postAction(malformed)).status).toBe(400)
    expect(customer).not.toHaveBeenCalled()
  })
})
