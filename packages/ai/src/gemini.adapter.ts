import type {
  ReportInsightRequest,
  ReportInsightResult,
  MarketingCopyRequest,
  MarketingCopyResult,
} from './ai.types'
import { z } from 'zod'

const inboxReplySchema = z.object({
  suggestedReply: z.string().trim().min(1),
  needsHuman: z.boolean(),
  intent: z.enum(['SCHEDULE_INQUIRY', 'PRICING_INQUIRY', 'POLICY_INQUIRY', 'BOOKING_REQUEST', 'COMPLAINT_REFUND', 'FAQ_MATCH', 'GENERAL']),
  confidence: z.number().finite().min(0).max(1),
  matchedFaq: z.string().nullable().optional(),
})

const reportInsightsSchema = z.object({
  summary: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)),
  warnings: z.array(z.string().trim().min(1)),
  recommendations: z.array(z.object({
    title: z.string().trim().min(1),
    description: z.string().trim().min(1),
    priority: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  })),
})

const marketingCopySchema = z.object({
  sms: z.string().trim().min(1),
  emailSubject: z.string().trim().min(1),
  emailBody: z.string().trim().min(1),
  zalo: z.string().trim().min(1),
})

// Money enters provider prompts as a bounded plain decimal string, preserving every digit.
const reportMoneySchema = z.string().max(1000).regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/)

function getAiProviderKey(): string | undefined {
  return [process.env.GEMINI_API_KEY, process.env.GOOGLE_AI_API_KEY]
    .map((value) => value?.trim())
    .find((value): value is string => Boolean(value))
}

export function isAiProviderConfigured(): boolean {
  return Boolean(getAiProviderKey())
}

export class GeminiAdapter {
  private apiKey: string | undefined

  constructor() {
    this.apiKey = getAiProviderKey()
  }

  async generateReportInsights(req: ReportInsightRequest): Promise<ReportInsightResult> {
    if (!this.apiKey) {
      throw new Error('AI report provider is not configured')
    }

    const totalRevenue = reportMoneySchema.parse(req.totalRevenue)

    try {
      const prompt = `
Bạn là Giám đốc Vận hành & Phân tích Dữ liệu AI chuyên nghiệp cho chuỗi Studio Yoga, Dance, Pilates và Fitness.
Hãy phân tích các chỉ số hoạt động sau đây của Studio trong kỳ "${req.period}":
- Doanh thu thực nhận: ${totalRevenue} ${req.currency} (Tăng trưởng: ${req.revenueGrowthPct === null ? 'Chưa đủ dữ liệu kỳ trước' : `${req.revenueGrowthPct}%`})
- Lượt học viên điểm danh: ${req.totalAttendance} lượt (Tăng trưởng: ${req.attendanceGrowthPct === null ? 'Chưa đủ dữ liệu kỳ trước' : `${req.attendanceGrowthPct}%`})
- Khách hàng mới: ${req.newCustomers} người
- Hội viên đang hoạt động: ${req.activeMemberships} người

Chỉ đưa ra kết luận hoặc khuyến nghị được hỗ trợ bởi những chỉ số này. Không tự suy đoán tên lớp, khung giờ, điểm thưởng hay ưu đãi.

Hãy trả về JSON theo schema sau:
{
  "summary": "Đoạn văn tóm tắt ngắn gọn đánh giá tổng quan",
  "highlights": ["Điểm sáng 1", "Điểm sáng 2"],
  "warnings": ["Cảnh báo/Rủi ro 1 nếu có", "Cảnh báo 2 nếu có"],
  "recommendations": [
    { "title": "Hành động đề xuất 1", "description": "Chi tiết triển khai", "priority": "HIGH" },
    { "title": "Hành động đề xuất 2", "description": "Chi tiết triển khai", "priority": "MEDIUM" }
  ]
}
`

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
        },
      )

      if (!res.ok) {
        throw new Error(`AI report provider returned HTTP ${res.status}`)
      }

      const json = await res.json()
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) throw new Error('AI report provider returned an empty response')

      return reportInsightsSchema.parse(JSON.parse(text))
    } catch (error) {
      throw error instanceof Error ? error : new Error('AI report provider failed')
    }
  }

  async generateMarketingCopy(req: MarketingCopyRequest): Promise<MarketingCopyResult> {
    if (!this.apiKey) {
      throw new Error('AI marketing provider is not configured')
    }

    try {
      const prompt = `
Bạn là chuyên gia Copywriting & Marketing Automation cho Studio. Hãy viết thông điệp tiếp thị đa kênh cho chiến dịch:
- Tên chiến dịch: ${req.campaignName}
- Tên gói/sản phẩm: ${req.offeringName || 'Chưa được cung cấp'}
- Mức giảm giá: ${req.discountPercent ? `${req.discountPercent}%` : 'Không có mức giảm giá được cung cấp'}
- Đối tượng: ${req.targetAudience || 'Chưa được cung cấp'}
- Giọng văn: ${req.tone || 'Thân thiện, truyền cảm hứng'}

Chỉ nhắc tới mức giảm giá, quà tặng, điểm thưởng hoặc quyền lợi khi chúng có trong dữ liệu đầu vào. Không tự tạo ưu đãi.

Hãy trả về JSON theo định dạng sau:
{
  "sms": "Tin nhắn SMS ngắn dưới 160 ký tự kèm CTA",
  "emailSubject": "Tiêu đề Email hấp dẫn, tỷ lệ mở cao",
  "emailBody": "Nội dung Email hoàn chỉnh có định dạng xuống dòng, lời kêu gọi hành động",
  "zalo": "Tin nhắn Zalo ZNS / Thông báo thân thiện, súc tích"
}
`

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.4,
            },
          }),
        },
      )

      if (!res.ok) {
        throw new Error(`AI marketing provider returned HTTP ${res.status}`)
      }

      const json = await res.json()
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) throw new Error('AI marketing provider returned an empty response')

      return marketingCopySchema.parse(JSON.parse(text))
    } catch (error) {
      throw error instanceof Error ? error : new Error('AI marketing provider failed')
    }
  }

  async generateInboxReply(req: import('./ai.types').AiInboxReplyRequest): Promise<import('./ai.types').AiInboxReplyResult> {
    if (!this.apiKey) {
      throw new Error('AI inbox provider is not configured')
    }

    try {
      const toneMap: Record<string, string> = {
        WARM_ENCOURAGING: 'Ấm áp, truyền cảm hứng, quan tâm tận tình, xưng hô thân mật.',
        PROFESSIONAL: 'Chuyên nghiệp, chuẩn mực, lịch thiệp, ngắn gọn, súc tích.',
        YOUTHFUL: 'Trẻ trung, tươi mới, năng động, dùng biểu tượng cảm xúc phù hợp.',
      }
      const toneInstruction = req.tone ? (toneMap[req.tone] || toneMap.WARM_ENCOURAGING) : 'Thân thiện, nhiệt tình và chu đáo.'

      const activeFaqs = req.customFaqs?.filter((f) => f.enabled !== false) || []
      const faqText = activeFaqs.length > 0
        ? activeFaqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`).join('\n---\n')
        : 'Chưa có FAQ tùy chỉnh'

      const prompt = `
Bạn là Trợ lý AI Thông minh (AI Support Agent) hỗ trợ khách hàng của Studio "${req.studioName}". Nền tảng được vận hành bởi STUVIN.
QUY TẮC QUAN TRỌNG:
- Tên thương hiệu STUVIN bắt buộc phải viết HOA TOÀN BỘ CHỮ: "STUVIN".
- Giọng văn phản hồi: ${toneInstruction}
- Trả lời học viên bằng tiếng Việt lịch sự, chính xác và trực tiếp.
- Ưu tiên sử dụng cơ sở tri thức (FAQ) và dữ liệu xác thực của Studio dưới đây.
- Nếu câu hỏi của khách hàng trùng hoặc liên quan đến một câu hỏi trong bộ FAQ, hãy dùng câu trả lời trong FAQ để phản hồi.
- Nếu thiếu giá, lịch hoặc chính sách, hãy nói cần nhân viên xác nhận; không tự bịa đặt thông tin.

${req.customPromptInstructions ? `HƯỚNG DẪN RIÊNG TỪ STUDIO:\n${req.customPromptInstructions}\n` : ''}

CƠ SỞ TRI THỨC VÀ DỮ LIỆU STUDIO:
1. Bộ câu hỏi thường gặp (Studio FAQs):
${faqText}

2. Lịch tập trong 24 giờ tới:
${req.studioContext?.todaySchedule?.join(' | ') || 'Chưa có dữ liệu lịch xác thực'}

3. Bảng giá & Gói tập:
${req.studioContext?.pricingSummary?.join(' | ') || 'Chưa có dữ liệu giá xác thực'}

4. Chính sách hủy ca:
${req.studioContext?.cancellationPolicy || 'Chưa có dữ liệu chính sách xác thực'}

Tin nhắn từ học viên (${req.customerName || 'Khách hàng'}):
"${req.incomingMessage}"

Hãy phân tích ý định và trả về JSON chuẩn theo schema sau:
{
  "suggestedReply": "Nội dung câu trả lời hoàn chỉnh để gửi cho khách",
  "needsHuman": false,
  "intent": "SCHEDULE_INQUIRY | PRICING_INQUIRY | POLICY_INQUIRY | BOOKING_REQUEST | COMPLAINT_REFUND | FAQ_MATCH | GENERAL",
  "confidence": 0.95,
  "matchedFaq": "Tên câu hỏi FAQ khớp nếu có, hoặc null"
}
(Lưu ý: Nếu khách yêu cầu hoàn tiền, khiếu nại gay gắt hoặc yêu cầu gặp người thật, đặt "needsHuman": true${req.handoffMessage ? ` và câu trả lời gợi ý phải lồng ghép thông điệp chuyển tiếp: "${req.handoffMessage}"` : ''}).
`

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.3,
            },
          }),
        },
      )

      if (!res.ok) {
        throw new Error(`AI inbox provider returned HTTP ${res.status}`)
      }

      const json = await res.json()
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) throw new Error('AI inbox provider returned an empty response')

      const parsed = inboxReplySchema.parse(JSON.parse(text))
      const threshold = req.confidenceThreshold ?? 0.75
      if (req.escalateLowConfidence && parsed.confidence < threshold) {
        parsed.needsHuman = true
      }
      return parsed
    } catch (error) {
      throw error instanceof Error ? error : new Error('AI inbox provider failed')
    }
  }

}
