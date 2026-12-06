import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const generateReply = vi.hoisted(() => vi.fn(async (...args: [string, Record<string, unknown>]) => {
  void args
  return {
    suggestedReply: 'Nhân viên studio sẽ xác nhận thông tin.',
    needsHuman: true,
    intent: 'GENERAL',
    confidence: 0.8,
  }
}))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_ai_test', timezone: 'Asia/Ho_Chi_Minh' })) }))
vi.mock('@stuvin/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'staff_ai_test' } })) } },
  checkPermission: vi.fn(async () => true),
}))
vi.mock('@stuvin/ai', () => ({
  AiService: class { generateInboxReply = generateReply },
  isAiProviderConfigured: vi.fn(() => true),
}))
vi.mock('@/lib/ai-agent-engine', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/ai-agent-engine')>(),
  getStudioAiAgentSettings: vi.fn(async () => ({
    enabled: false, operatingHours: 'ALWAYS', businessHours: null, tone: 'PROFESSIONAL',
    escalateOnRefund: true, escalateLowConfidence: true, confidenceThreshold: 0.75,
    handoffMessage: 'Nhân viên studio sẽ kiểm tra.', customPromptInstructions: '', faqs: [],
  })),
  getStudioLiveContext: vi.fn(async () => ({
    studioName: 'STUVIN Studio', todaySchedule: ['Yoga (16/10 10:00)'],
    pricingSummary: ['Gói 1 tháng: 1.000.000 VND'], cancellationPolicy: '',
  })),
}))

import { isAiProviderConfigured } from '@stuvin/ai'
import { POST } from '../app/api/ai/agent/test/route'

const request = (body: unknown) => new NextRequest('http://localhost/api/ai/agent/test', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('AI agent simulation input', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isAiProviderConfigured).mockReturnValue(true)
  })

  it('rejects malformed draft settings before invoking the provider', async () => {
    const response = await POST(request({ message: 'Giá?', settings: { faqs: 'parking is free' } }))
    expect(response.status).toBe(400)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('reports an unavailable provider without a canned answer', async () => {
    vi.mocked(isAiProviderConfigured).mockReturnValue(false)
    const response = await POST(request({ message: 'Giá gói tập?' }))
    expect(response.status).toBe(503)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('uses live studio context and never invents a test customer name', async () => {
    const response = await POST(request({ message: 'Giá gói tập?', settings: { tone: 'YOUTHFUL' } }))
    expect(response.status).toBe(200)
    expect(generateReply).toHaveBeenCalledWith('studio_ai_test', expect.objectContaining({
      studioName: 'STUVIN Studio', incomingMessage: 'Giá gói tập?', tone: 'YOUTHFUL',
      studioContext: expect.objectContaining({ pricingSummary: ['Gói 1 tháng: 1.000.000 VND'] }),
    }))
    expect(generateReply.mock.calls[0]?.[1]).not.toHaveProperty('customerName')
  })
})
