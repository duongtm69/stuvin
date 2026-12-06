import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const entitlementFind = vi.hoisted(() => vi.fn())
const subscriptionFind = vi.hoisted(() => vi.fn())
const subscriptionList = vi.hoisted(() => vi.fn())
const processRenewal = vi.hoisted(() => vi.fn())
const write = vi.hoisted(() => vi.fn())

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
  withTenantContext: vi.fn(async (_orgId, callback) => callback({
    entitlement: { findFirst: entitlementFind, update: write },
    memberSubscription: { findFirst: subscriptionFind, findMany: subscriptionList, create: write },
    invoice: { create: write }, notification: { create: write },
  })),
}))
vi.mock('@stuvin/finance', () => ({
  MemberSubscriptionService: class { processManualRenewal = processRenewal },
  MemberSubscriptionDomainError: class extends Error {},
}))

import { withTenantContext } from '@stuvin/db'
import { POST as renew } from '../app/api/billing/subscriptions/renew/route'
import { POST as retry } from '../app/api/billing/subscriptions/retry/route'

const request = (body: unknown) => new NextRequest('http://localhost/api/billing/subscriptions/renew', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('Tenant billing renewal and retry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    entitlementFind.mockReset()
    subscriptionFind.mockReset()
    subscriptionList.mockReset()
    processRenewal.mockReset()
    state.authenticated = true
    state.permitted = true
    subscriptionList.mockResolvedValue([])
    processRenewal.mockResolvedValue({ outcome: 'CREATED', period: { id: 'period_a' }, invoice: { id: 'invoice_a', status: 'PENDING', paymentCode: 'PAY-A' } })
  })

  it('requires login and finance.write before accessing renewal data', async () => {
    state.authenticated = false
    expect((await renew(request({ memberSubscriptionId: 'sub_a' }))).status).toBe(401)
    state.authenticated = true
    state.permitted = false
    expect((await renew(request({ memberSubscriptionId: 'sub_a' }))).status).toBe(403)
    expect(subscriptionFind).not.toHaveBeenCalled()
  })

  it('rejects foreign entitlement and subscription IDs inside tenant context', async () => {
    entitlementFind.mockResolvedValueOnce(null)
    expect((await renew(request({ entitlementId: 'ent_b' }))).status).toBe(404)
    expect(entitlementFind).toHaveBeenCalledWith({
      where: { id: 'ent_b', organizationId: 'org_a', deletedAt: null }, select: { id: true, memberSubscriptionId: true },
    })
    subscriptionFind.mockResolvedValueOnce(null)
    expect((await renew(request({ memberSubscriptionId: 'sub_b' }))).status).toBe(404)
    expect(processRenewal).not.toHaveBeenCalled()
    expect(withTenantContext).toHaveBeenCalledWith('org_a', expect.any(Function))
  })

  it('does not invent a contract or price for an unlinked legacy entitlement', async () => {
    entitlementFind.mockResolvedValueOnce({ id: 'ent_a', memberSubscriptionId: null })
    const response = await renew(request({ entitlementId: 'ent_a' }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'SUBSCRIPTION_MIGRATION_REQUIRED' })
    expect(write).not.toHaveBeenCalled()
    expect(processRenewal).not.toHaveBeenCalled()
  })

  it('delegates a linked entitlement to the canonical renewal service', async () => {
    entitlementFind.mockResolvedValueOnce({ id: 'ent_a', memberSubscriptionId: 'sub_a' })
    const response = await renew(request({ entitlementId: 'ent_a' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ count: 1, renewals: [{ memberSubscriptionId: 'sub_a', invoiceId: 'invoice_a', status: 'PENDING' }] })
    expect(processRenewal).toHaveBeenCalledWith({ organizationId: 'org_a', memberSubscriptionId: 'sub_a', asOf: expect.any(Date) })
    expect(write).not.toHaveBeenCalled()
  })

  it('selects bulk renewals only from manual subscriptions belonging to this tenant', async () => {
    subscriptionList.mockResolvedValueOnce([{ id: 'sub_a' }])
    expect((await renew(request({}))).status).toBe(200)
    expect(subscriptionList).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      organizationId: 'org_a', billingExecutionMode: 'MANUAL', nextBillingAt: { lte: expect.any(Date) },
      collectionMode: { in: ['BANK_TRANSFER', 'MANUAL_INVOICE'] },
    }) }))
    expect(processRenewal).toHaveBeenCalledTimes(1)
  })

  it('rejects injected tenant IDs and ambiguous renewal targets', async () => {
    expect((await renew(request({ memberSubscriptionId: 'sub_a', organizationId: 'org_b' }))).status).toBe(400)
    expect((await renew(request({ memberSubscriptionId: 'sub_a', entitlementId: 'ent_a' }))).status).toBe(400)
    expect(withTenantContext).not.toHaveBeenCalled()
  })

  it('rejects payment failure simulation without changing entitlements or sending notifications', async () => {
    expect((await retry(request({ entitlementId: 'ent_a', simulateFailure: true }))).status).toBe(400)
    expect(entitlementFind).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('requires an owned entitlement and an actual provider for payment retry', async () => {
    entitlementFind.mockResolvedValueOnce(null)
    expect((await retry(request({ entitlementId: 'ent_b' }))).status).toBe(404)
    entitlementFind.mockResolvedValueOnce({ id: 'ent_a', invoiceId: 'invoice_a' })
    const response = await retry(request({ entitlementId: 'ent_a' }))
    expect(response.status).toBe(501)
    expect(await response.json()).toMatchObject({ code: 'RETRY_PROVIDER_UNAVAILABLE', invoiceId: 'invoice_a' })
    expect(write).not.toHaveBeenCalled()
  })
})
