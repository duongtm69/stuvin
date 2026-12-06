import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma } from '@stuvin/db'

const state = vi.hoisted(() => ({
  providerConfigured: true,
  activated: true,
  messages: [] as Array<{ direction: string; body: string }>,
  offerings: [] as Array<{ name: string; prices: Array<{ amount: { toFixed(): string }; currency: string }> }>,
}))
const generateReply = vi.hoisted(() => vi.fn(async (...args: [string, Record<string, unknown>]) => {
  void args
  return { suggestedReply: 'Thông tin đã xác minh.', needsHuman: false, intent: 'GENERAL', confidence: 0.9 }
}))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_ai_suggest', timezone: 'Asia/Ho_Chi_Minh' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'staff_ai_suggest' } })) } },
  checkPermission: vi.fn(async () => true),
}))
vi.mock('@stuvin/ai', () => ({
  isAiProviderConfigured: vi.fn(() => state.providerConfigured),
  AiService: class { generateInboxReply = generateReply },
}))
vi.mock('@stuvin/db', async original => ({
  Prisma: (await original<typeof import('@stuvin/db')>()).Prisma,
  withTenantContext: vi.fn(async (_id: string, callback: (tx: unknown) => Promise<unknown>) => callback({
    inboxConversation: { findFirst: vi.fn(async () => ({ id: 'conv_ai', messages: state.messages })) },
    organization: { findUnique: vi.fn(async () => ({ name: 'STUVIN Studio' })) },
    appActivation: { findFirst: vi.fn(async () => state.activated ? { id: 'app_ai' } : null) },
    classSession: { findMany: vi.fn(async () => []) },
    offering: { findMany: vi.fn(async () => state.offerings) },
    classSchedule: { findMany: vi.fn(async () => []) },
  })),
}))
vi.mock('@/lib/ai-agent-engine', () => ({
  getStudioAiAgentSettings: vi.fn(async () => ({
    enabled: false, operatingHours: 'ALWAYS', businessHours: null, tone: 'PROFESSIONAL',
    escalateOnRefund: true, escalateLowConfidence: true, confidenceThreshold: 0.75,
    handoffMessage: 'Nhân viên studio sẽ kiểm tra.', customPromptInstructions: '', faqs: [],
  })),
}))

import { POST } from '../app/api/inbox/conversations/[id]/ai-suggest/route'

const request = () => POST(new NextRequest('http://localhost/api/inbox/conversations/conv_ai/ai-suggest', {
  method: 'POST',
}), { params: Promise.resolve({ id: 'conv_ai' }) })

describe('Inbox AI suggestion requires verified context', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.providerConfigured = true
    state.activated = true
    state.messages = [{ direction: 'INBOUND', body: 'Giá gói tập?' }]
    state.offerings = []
  })

  it('does not invoke AI without a configured provider', async () => {
    state.providerConfigured = false
    expect((await request()).status).toBe(503)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('does not invoke AI for a studio without app activation', async () => {
    state.activated = false
    expect((await request()).status).toBe(403)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('does not invent a customer message for an empty conversation', async () => {
    state.messages = []
    expect((await request()).status).toBe(409)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('uses the actual inbound text when generating a draft', async () => {
    expect((await request()).status).toBe(200)
    expect(generateReply).toHaveBeenCalledWith('studio_ai_suggest', expect.objectContaining({
      studioName: 'STUVIN Studio', incomingMessage: 'Giá gói tập?',
    }))
  })

  it('preserves all stored price digits in the suggested-reply provider context', async () => {
    state.offerings = [{ name: 'STUVIN exact price fixture', prices: [{ amount: new Prisma.Decimal('999999999999999.9999'), currency: 'USD' }] }]
    expect((await request()).status).toBe(200)
    expect(generateReply).toHaveBeenCalledWith('studio_ai_suggest', expect.objectContaining({
      studioContext: expect.objectContaining({ pricingSummary: ['STUVIN exact price fixture: 999999999999999.9999 USD'] }),
    }))
  })
})
