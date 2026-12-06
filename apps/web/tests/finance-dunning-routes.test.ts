import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const findMany = vi.hoisted(() => vi.fn())
const findFirst = vi.hoisted(() => vi.fn())
const count = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'org_a' })) }))
vi.mock('@stuvin/auth', () => {
  class ForbiddenError extends Error {}
  return {
    ForbiddenError,
    auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_a' } } : null) } },
    requirePermission: vi.fn(async () => {
      if (!state.permitted) throw new ForbiddenError('Forbidden')
    }),
  }
})
vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_orgId, callback) => callback({ invoice: { findMany, findFirst, count, update } })),
}))

import { requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { GET, POST } from '../app/api/finance/dunning/route'

const request = (path: string, body?: unknown) => new NextRequest(`http://localhost${path}`, body === undefined ? undefined : {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('Finance dunning queue', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findMany.mockReset()
    findFirst.mockReset()
    count.mockReset()
    state.authenticated = true
    state.permitted = true
    findMany.mockResolvedValue([])
    findFirst.mockResolvedValue({ id: 'invoice_a' })
    count.mockResolvedValueOnce(5).mockResolvedValueOnce(1).mockResolvedValueOnce(2)
  })

  it('reads pending invoices and actual failed attempts under tenant context', async () => {
    findMany.mockResolvedValueOnce([{
      id: 'invoice_a', paymentCode: 'PAY-A', customerProfileId: 'customer_a',
      customerProfile: { id: 'customer_a', organizationId: 'org_a', fullName: 'Customer A', phone: null, email: null },
      amount: 125000, currency: 'VND', createdAt: new Date('2026-10-01T00:00:00Z'), dueAt: null,
      paymentAttempts: [{ errorCode: 'CARD_DECLINED', errorMessage: 'Issuer declined' }],
    }])
    const response = await GET(request('/api/finance/dunning?status=FAILED'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: {
      items: [{ id: 'invoice_a', status: 'FAILED', failureReason: 'Issuer declined' }],
      total: 1, summary: { failedCount: 1, overdueCount: 2, pendingCount: 2 },
    } })
    expect(withTenantContext).toHaveBeenCalledWith('org_a', expect.any(Function))
    expect(requirePermission).toHaveBeenCalledWith('staff_a', 'org_a', 'finance.read')
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ organizationId: 'org_a', status: 'PENDING', paymentAttempts: expect.any(Object) }),
    }))
  })

  it('rejects unsupported filters before reading invoice data', async () => {
    expect((await GET(request('/api/finance/dunning?status=PAID'))).status).toBe(400)
    expect(findMany).not.toHaveBeenCalled()
  })

  it('does not expose a customer from another tenant through a legacy invoice relationship', async () => {
    findMany.mockResolvedValueOnce([{
      id: 'invoice_a', paymentCode: 'PAY-A', customerProfileId: 'customer_b',
      customerProfile: { id: 'customer_b', organizationId: 'org_b', fullName: 'Private B', phone: '123', email: 'b@example.com' },
      amount: 125000, currency: 'VND', createdAt: new Date('2026-10-01T00:00:00Z'), dueAt: null,
      paymentAttempts: [],
    }])
    const response = await GET(request('/api/finance/dunning'))
    const json = await response.json()
    expect(json.data.items[0]).toMatchObject({ customerId: null, customerName: null, customerPhone: null, customerEmail: null, status: 'PENDING', failureReason: null })
    expect(JSON.stringify(json)).not.toContain('Private B')
    expect(json.data.items[0]).not.toHaveProperty('retryCount')
    expect(json.data.items[0]).not.toHaveProperty('membershipImpact')
  })

  it('does not claim to retry or settle money without a real workflow', async () => {
    for (const [action, status] of [
      ['RETRY_PAYMENT', 501], ['MARK_RESOLVED', 409],
    ] as const) {
      const response = await POST(request('/api/finance/dunning', { invoiceId: 'invoice_a', action }))
      expect(response.status).toBe(status)
      expect((await response.json()).code).toBe(action === 'MARK_RESOLVED' ? 'PAYMENT_CONFIRMATION_REQUIRED' : 'ACTION_NOT_AVAILABLE')
    }
    expect(update).not.toHaveBeenCalled()
    expect(requirePermission).toHaveBeenCalledWith('staff_a', 'org_a', 'finance.write')
  })

  it('rejects cross-tenant invoice IDs and missing permission', async () => {
    findFirst.mockResolvedValueOnce(null)
    expect((await POST(request('/api/finance/dunning', { invoiceId: 'invoice_b', action: 'MARK_RESOLVED' }))).status).toBe(404)
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 'invoice_b', organizationId: 'org_a', status: 'PENDING' }, select: { id: true } })
    state.permitted = false
    expect((await POST(request('/api/finance/dunning', { invoiceId: 'invoice_a', action: 'MARK_RESOLVED' }))).status).toBe(403)
    expect(update).not.toHaveBeenCalled()
  })
})
