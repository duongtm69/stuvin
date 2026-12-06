import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AiService, isAiProviderConfigured } from '../src/index'

function mockProvider(result: unknown) {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] }),
  }))
  return new AiService()
}

describe('AI Intelligence Layer Domain Tests', () => {
  const orgId = 'test_org_ai_service'
  let aiService: AiService

  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', '')
    vi.stubEnv('GOOGLE_AI_API_KEY', '')
    aiService = new AiService()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('1. Generates structured studio report insights with highlights and actionable recommendations', async () => {
    aiService = mockProvider({
      summary: 'Doanh thu 45.000.000 VNĐ trong 30 ngày qua.',
      highlights: ['15 học viên mới'],
      warnings: ['Lượt điểm danh giảm 5%.'],
      recommendations: [{ title: 'Kiểm tra tỷ lệ điểm danh', description: 'Xem báo cáo theo lớp.', priority: 'MEDIUM' }],
    })
    const result = await aiService.generateReportInsights(orgId, {
      period: '30 ngày qua',
      currency: 'VND',
      totalRevenue: '45000000',
      totalAttendance: 120,
      newCustomers: 15,
      activeMemberships: 80,
      revenueGrowthPct: 12,
      attendanceGrowthPct: -5,
    })

    expect(result).toBeDefined()
    expect(result.summary).toBeDefined()
    expect(result.summary.length).toBeGreaterThan(10)
    expect(Array.isArray(result.highlights)).toBe(true)
    expect(result.highlights.length).toBeGreaterThan(0)
    expect(Array.isArray(result.warnings)).toBe(true)
    expect(Array.isArray(result.recommendations)).toBe(true)
    expect(result.recommendations.length).toBeGreaterThan(0)
    expect(result.recommendations[0]?.title).toBeDefined()
    expect(result.recommendations[0]?.priority).toBeDefined()
  })

  it('2. Generates multi-channel marketing copy across SMS, Email, and Zalo', async () => {
    aiService = mockProvider({
      sms: 'Ưu đãi 20% cho thẻ hội viên.',
      emailSubject: 'Ưu đãi 20%',
      emailBody: 'Ưu đãi 20% cho thẻ hội viên VIP.',
      zalo: 'Ưu đãi 20% cho hội viên.',
    })
    const result = await aiService.generateMarketingCopy(orgId, {
      campaignName: 'Ưu đãi Mừng Đại Lễ Khai Trương',
      offeringName: 'Thẻ Hội Viên VIP Unlimited 12 Tháng',
      discountPercent: 20,
      targetAudience: 'Học viên thân thiết',
      tone: 'FRIENDLY',
    })

    expect(result).toBeDefined()
    expect(result.sms).toContain('20%')
    expect(result.emailSubject).toBeDefined()
    expect(result.emailBody).toBeDefined()
    expect(result.zalo).toBeDefined()
  })

  it('3. Generates contextual customer inbox reply for schedule & pricing inquiries', async () => {
    aiService = mockProvider({
      suggestedReply: 'Gói 1 tháng: 1.200.000 VND',
      needsHuman: false,
      intent: 'PRICING_INQUIRY',
      confidence: 0.92,
    })
    const result = await aiService.generateInboxReply(orgId, {
      studioName: 'STUVIN Yoga Flow',
      customerName: 'Hoàng Yến',
      incomingMessage: 'Shop ơi cho mình hỏi giá các gói tập với ạ',
      studioContext: {
        pricingSummary: ['Gói 1 tháng: 1.200.000 VND', 'Gói 3 tháng: 3.200.000 VND'],
      },
    })

    expect(result).toBeDefined()
    expect(result.intent).toBe('PRICING_INQUIRY')
    expect(result.suggestedReply).toContain('1.200.000')
    expect(result.needsHuman).toBe(false)
  })

  it('4. Correctly matches Studio Knowledge Base custom FAQs', async () => {
    aiService = mockProvider({
      suggestedReply: 'Studio có bãi đỗ xe máy miễn phí trước sảnh.',
      needsHuman: false,
      intent: 'FAQ_MATCH',
      confidence: 0.94,
      matchedFaq: 'Chỗ để xe máy ô tô tại studio',
    })
    const result = await aiService.generateInboxReply(orgId, {
      studioName: 'STUVIN Yoga Flow',
      customerName: 'Học viên A',
      incomingMessage: 'Studio có chỗ để xe máy ô tô không ạ?',
      customFaqs: [
        {
          id: 'faq_parking',
          question: 'Chỗ để xe máy ô tô tại studio',
          answer: 'Studio có bãi đỗ xe máy miễn phí trước sảnh và bãi đỗ ô tô cách 50m tại tầng hầm tòa nhà.',
          enabled: true,
        },
      ],
    })

    expect(result).toBeDefined()
    expect(result.intent).toBe('FAQ_MATCH')
    expect(result.suggestedReply).toContain('bãi đỗ xe máy miễn phí')
    expect(result.needsHuman).toBe(false)
  })

  it('5. Escalates to human on complaint/refund with custom handoff message', async () => {
    const customHandoff = 'Dạ yêu cầu khiếu nại đã chuyển tới Giám đốc Studio để xử lý trực tiếp ạ!'
    aiService = mockProvider({
      suggestedReply: customHandoff,
      needsHuman: true,
      intent: 'COMPLAINT_REFUND',
      confidence: 0.95,
    })
    const result = await aiService.generateInboxReply(orgId, {
      studioName: 'STUVIN Yoga Flow',
      customerName: 'Khách hàng bức xúc',
      incomingMessage: 'Tôi muốn khiếu nại và hoàn tiền gấp cho gói tập của tôi',
      escalateOnRefund: true,
      handoffMessage: customHandoff,
    })

    expect(result).toBeDefined()
    expect(result.intent).toBe('COMPLAINT_REFUND')
    expect(result.needsHuman).toBe(true)
    expect(result.suggestedReply).toBe(customHandoff)
  })

  it('6. Does not manufacture an inbox reply when the provider is unavailable', async () => {
    const request = {
      studioName: 'STUVIN Yoga Flow',
      incomingMessage: 'Giá gói tập là bao nhiêu?',
    }
    await expect(aiService.generateInboxReply(orgId, request)).rejects.toThrow('not configured')

    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    aiService = new AiService()
    await expect(aiService.generateInboxReply(orgId, request)).rejects.toThrow('HTTP 503')
  })

  it('7. Rejects incomplete provider replies before they reach the Inbox', async () => {
    aiService = mockProvider({ suggestedReply: 'Giá là 0 đồng', needsHuman: false, intent: 'PRICING_INQUIRY' })
    await expect(aiService.generateInboxReply(orgId, {
      studioName: 'STUVIN Yoga Flow',
      incomingMessage: 'Giá gói tập là bao nhiêu?',
    })).rejects.toThrow()
  })

  it('8. Does not invent report or marketing content when the provider is absent', async () => {
    await expect(aiService.generateReportInsights(orgId, {
      period: '30 ngày', currency: 'VND', totalRevenue: '0', totalAttendance: 0, newCustomers: 0,
      activeMemberships: 0, revenueGrowthPct: 0, attendanceGrowthPct: 0,
    })).rejects.toThrow('not configured')
    await expect(aiService.generateMarketingCopy(orgId, { campaignName: 'Chiến dịch thật' })).rejects.toThrow('not configured')
  })

  it('9. Accepts a configured secondary provider key when the primary value is blank', () => {
    expect(isAiProviderConfigured()).toBe(false)
    vi.stubEnv('GEMINI_API_KEY', '   ')
    vi.stubEnv('GOOGLE_AI_API_KEY', 'secondary-test-key')
    expect(isAiProviderConfigured()).toBe(true)
  })
})
