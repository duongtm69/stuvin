import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ allowed: true, activated: true, provider: true }))
const saveSettings = vi.hoisted(() => vi.fn(async (organizationId: string, patch: Record<string, unknown>) => {
  void organizationId
  return { enabled: patch.enabled ?? false, tone: patch.tone ?? 'PROFESSIONAL' }
}))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_inbox_settings', timezone: 'Asia/Ho_Chi_Minh' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'staff_inbox_settings' } })) } },
  checkPermission: vi.fn(async () => state.allowed),
}))
vi.mock('@stuvin/ai', () => ({ isAiProviderConfigured: vi.fn(() => state.provider) }))
vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_id: string, callback: (tx: unknown) => Promise<unknown>) => callback({
    appActivation: { findFirst: vi.fn(async () => state.activated ? { id: 'activation' } : null) },
  })),
}))
vi.mock('@/lib/ai-agent-engine', () => ({
  getStudioAiAgentSettings: vi.fn(async () => ({ enabled: true, operatingHours: 'ALWAYS', tone: 'PROFESSIONAL', businessHours: null })),
  isAiAgentOperatingNow: vi.fn(() => true),
}))
vi.mock('@/lib/ai-agent-settings-store', () => ({
  InvalidAiAgentSettingsError: class InvalidAiAgentSettingsError extends Error {},
  saveStudioAiAgentSettings: saveSettings,
}))

import { GET, POST } from '../app/api/inbox/settings/route'

const update = (body: unknown) => POST(new NextRequest('http://localhost/api/inbox/settings', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}))

describe('Legacy Inbox AI settings use canonical configuration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.allowed = true
    state.activated = true
    state.provider = true
  })

  it('reads actual AI activation and operating state', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: {
      aiAutoReply: true, aiTone: 'PROFESSIONAL', aiSuggestionAvailable: true,
      autoReplyReady: true, currentlyOperating: true,
    } })
  })

  it('reports AI suggestion unavailable when activation or provider is missing', async () => {
    state.activated = false
    expect(await (await GET()).json()).toMatchObject({ data: {
      aiSuggestionAvailable: false, autoReplyReady: false, currentlyOperating: false,
    } })
    state.activated = true
    state.provider = false
    expect(await (await GET()).json()).toMatchObject({ data: {
      aiSuggestionAvailable: false, autoReplyReady: false, currentlyOperating: false,
    } })
  })

  it('maps legacy fields into the live AI settings store', async () => {
    const response = await update({ aiAutoReply: false, aiTone: 'FRIENDLY' })
    expect(response.status).toBe(200)
    expect(saveSettings).toHaveBeenCalledWith('studio_inbox_settings', {
      enabled: false, tone: 'WARM_ENCOURAGING',
    })
  })

  it('rejects malformed or unauthorized updates without writing', async () => {
    expect((await update({ aiAutoReply: 'yes' })).status).toBe(400)
    expect(saveSettings).not.toHaveBeenCalled()
    state.allowed = false
    expect((await update({ aiAutoReply: true })).status).toBe(403)
    expect(saveSettings).not.toHaveBeenCalled()
  })
})
