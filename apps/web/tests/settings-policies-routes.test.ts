import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const getPolicies = vi.hoisted(() => vi.fn(async () => ({ freezePolicy: null, cancellationPolicy: null, waivers: null, taxAndTipping: null })))
const updatePolicies = vi.hoisted(() => vi.fn(async () => ({ freezePolicy: { enabled: true } })))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'org_1' })) }))
vi.mock('@stuvin/auth', () => {
  class ForbiddenError extends Error {}
  return {
    ForbiddenError,
    auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_1' } } : null) } },
    requirePermission: vi.fn(async () => {
      if (!state.permitted) throw new ForbiddenError('Forbidden')
    }),
  }
})
vi.mock('@/lib/service-factory', () => ({ createOrganizationService: () => ({ getPolicies, updatePolicies }) }))

import { requirePermission } from '@stuvin/auth'
import { GET, PUT } from '../app/api/organization/policies/route'

function put(body: unknown) {
  return new NextRequest('http://localhost/api/organization/policies', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('Organization policy API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.authenticated = true
    state.permitted = true
  })

  it('reads only saved sections with tenant permission', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ freezePolicy: null, cancellationPolicy: null, waivers: null, taxAndTipping: null })
    expect(requirePermission).toHaveBeenCalledWith('staff_1', 'org_1', 'org.settings.read')
    expect(getPolicies).toHaveBeenCalledWith('org_1')
  })

  it('rejects unauthenticated and unauthorized writes', async () => {
    state.authenticated = false
    expect((await PUT(put({ freezePolicy: { enabled: true } }))).status).toBe(401)
    state.authenticated = true
    state.permitted = false
    expect((await PUT(put({ freezePolicy: { enabled: true } }))).status).toBe(403)
    expect(updatePolicies).not.toHaveBeenCalled()
  })

  it('rejects forged tenant IDs, unknown fields and invalid fees', async () => {
    for (const body of [
      { organizationId: 'org_2', freezePolicy: { enabled: true } },
      { freezePolicy: { enabled: true, organizationId: 'org_2' } },
      { cancellationPolicy: { noShowFee: -1 } },
      { taxAndTipping: { defaultTaxRatePercent: 101 } },
      {},
    ]) {
      expect((await PUT(put(body))).status).toBe(400)
    }
    expect(updatePolicies).not.toHaveBeenCalled()
  })

  it('writes a validated partial section under the current tenant', async () => {
    const response = await PUT(put({ freezePolicy: { enabled: true, maxPauseMonths: 3 } }))
    expect(response.status).toBe(200)
    expect(requirePermission).toHaveBeenCalledWith('staff_1', 'org_1', 'org.settings.write')
    expect(updatePolicies).toHaveBeenCalledWith('org_1', { freezePolicy: { enabled: true, maxPauseMonths: 3 } })
  })
})
