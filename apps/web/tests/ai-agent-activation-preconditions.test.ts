import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const configured = vi.hoisted(() => vi.fn(() => false))
const activationFind = vi.hoisted(() => vi.fn(async () => null as { id: string } | null))
const organizationUpdate = vi.hoisted(() => vi.fn(async () => ({ id: 'studio_ai' })))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_ai' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'owner_ai' } })) } },
  checkPermission: vi.fn(async () => true),
}))
vi.mock('@stuvin/ai', () => ({ isAiProviderConfigured: configured }))
vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_id: string, callback: (tx: unknown) => Promise<unknown>) => callback({
    $queryRaw: vi.fn(async () => []),
    organization: {
      findUnique: vi.fn(async () => ({ settings: {} })),
      update: organizationUpdate,
    },
    appActivation: { findFirst: activationFind },
    inboxMessage: { count: vi.fn(async () => 0) },
  })),
}))

import { GET, PATCH } from '../app/api/ai/agent/route'

const update = (body: unknown) => PATCH(new NextRequest('http://localhost/api/ai/agent', {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}))

describe('AI agent activation preconditions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    configured.mockReturnValue(false)
    activationFind.mockResolvedValue(null)
  })

  it('does not persist enabled state when the provider is missing', async () => {
    expect((await update({ enabled: true })).status).toBe(400)
    expect(organizationUpdate).not.toHaveBeenCalled()
    const response = await GET()
    expect(await response.json()).toMatchObject({ data: { providerConfigured: false, autoReplyReady: false } })
  })

  it('requires the AI app to be activated before enabling', async () => {
    configured.mockReturnValue(true)
    expect((await update({ enabled: true })).status).toBe(400)
    expect(organizationUpdate).not.toHaveBeenCalled()
  })

  it('persists configuration when both prerequisites are present', async () => {
    configured.mockReturnValue(true)
    activationFind.mockResolvedValue({ id: 'activation_ai' })
    const response = await update({ enabled: true })
    expect(response.status).toBe(200)
    expect(organizationUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { settings: expect.objectContaining({ aiAgent: expect.objectContaining({ enabled: true }) }) },
    }))
  })
})
