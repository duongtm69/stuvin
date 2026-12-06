import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let allowed = true
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })) }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...original,
    auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'ai_settings_user' } })) } },
    checkPermission: vi.fn(async () => allowed),
  }
})

import { GET, PATCH } from '../app/api/ai/agent/route'

describe.skipIf(!isolatedDatabase)('AI agent settings on tenant PostgreSQL', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const organizationId = `ai_settings_${process.pid}_${Date.now()}`
  const read = () => GET()
  const update = (body: unknown) => PATCH(new NextRequest('http://localhost/api/ai/agent', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }))

  beforeAll(async () => {
    currentOrganizationId = organizationId
    vi.stubEnv('GEMINI_API_KEY', 'ai-settings-test-key')
    await db.organization.create({ data: {
      id: organizationId, slug: organizationId, name: 'AI Settings Studio', settings: { branding: { color: '#123456' } },
    } })
  }, 30_000)

  afterAll(async () => {
    await db.appActivation.deleteMany({ where: { organizationId } })
    await db.organization.deleteMany({ where: { id: organizationId } })
    await db.$disconnect()
    vi.unstubAllEnvs()
  }, 30_000)

  it('returns disabled state and no invented knowledge by default', async () => {
    const response = await read()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: {
      enabled: false, faqs: [], isAppActivated: false, providerConfigured: true, autoReplyReady: false,
      stats: { totalAiReplies: 0, totalEscalations: 0 },
    } })
  })

  it('stores only validated studio settings while preserving other organization settings', async () => {
    expect((await update({ enabled: true })).status).toBe(400)
    await db.appActivation.create({ data: {
      organizationId, appId: 'app-ai-support', activatedBy: 'ai_settings_user',
    } })
    vi.stubEnv('GEMINI_API_KEY', '')
    vi.stubEnv('GOOGLE_AI_API_KEY', '')
    expect((await update({ enabled: true })).status).toBe(400)
    vi.stubEnv('GEMINI_API_KEY', 'ai-settings-test-key')
    const response = await update({ enabled: true, faqs: [{
      id: 'verified_parking', question: 'Có chỗ đỗ xe?', answer: 'Vui lòng liên hệ quầy lễ tân để xác nhận.',
      category: 'FACILITIES', enabled: true,
    }] })
    expect(response.status).toBe(200)
    const saved = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } })
    expect(saved.settings).toMatchObject({ branding: { color: '#123456' }, aiAgent: { enabled: true, faqs: [{ id: 'verified_parking' }] } })
    expect((await update({ confidenceThreshold: 2 })).status).toBe(400)
    expect((await update({ operatingHours: 'OUTSIDE_HOURS' })).status).toBe(400)
    expect((await update({ operatingHours: 'OUTSIDE_HOURS', businessHours: {
      start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5],
    } })).status).toBe(200)
    expect((await update({ faqs: [{ id: 'forged', question: 'x', answer: 'y', category: 'GENERAL', enabled: 'yes' }] })).status).toBe(400)
    const unchanged = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } })
    expect(unchanged.settings).toMatchObject({ aiAgent: { operatingHours: 'OUTSIDE_HOURS', businessHours: {
      start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5],
    } } })
  })

  it('requires settings permission before reading or writing', async () => {
    allowed = false
    expect((await read()).status).toBe(403)
    expect((await update({ enabled: false })).status).toBe(403)
    allowed = true
  })
})
