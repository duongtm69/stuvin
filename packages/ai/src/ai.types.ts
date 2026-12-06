export interface ReportInsightRequest {
  organizationId: string
  period: string
  currency: string
  totalRevenue: string
  totalAttendance: number
  newCustomers: number
  activeMemberships: number
  revenueGrowthPct: number | null
  attendanceGrowthPct: number | null
}

export interface RecommendationItem {
  title: string
  description: string
  priority: 'HIGH' | 'MEDIUM' | 'LOW'
}

export interface ReportInsightResult {
  summary: string
  highlights: string[]
  warnings: string[]
  recommendations: RecommendationItem[]
}

export interface MarketingCopyRequest {
  organizationId: string
  campaignName: string
  offeringName?: string | undefined
  discountPercent?: number | undefined
  targetAudience?: string | undefined
  tone?: 'FRIENDLY' | 'URGENT' | 'LUXURY' | 'PROFESSIONAL' | undefined
}

export interface MarketingCopyResult {
  sms: string
  emailSubject: string
  emailBody: string
  zalo: string
}

export type AiAgentTone = 'WARM_ENCOURAGING' | 'PROFESSIONAL' | 'YOUTHFUL'

export interface AiAgentFaq {
  id?: string
  question: string
  answer: string
  category?: 'GENERAL' | 'SCHEDULE' | 'PRICING' | 'POLICIES' | 'FACILITIES'
  enabled?: boolean
}

export interface AiInboxReplyRequest {
  organizationId: string
  studioName: string
  customerName?: string | undefined
  incomingMessage: string
  recentConversationHistory?: Array<{ sender: string; body: string }> | undefined
  tone?: AiAgentTone | undefined
  customFaqs?: AiAgentFaq[] | undefined
  customPromptInstructions?: string | undefined
  escalateOnRefund?: boolean | undefined
  escalateLowConfidence?: boolean | undefined
  confidenceThreshold?: number | undefined
  handoffMessage?: string | undefined
  studioContext?: {
    address?: string | undefined
    todaySchedule?: string[] | undefined
    pricingSummary?: string[] | undefined
    cancellationPolicy?: string | undefined
  } | undefined
}

export interface AiInboxReplyResult {
  suggestedReply: string
  needsHuman: boolean
  intent: 'SCHEDULE_INQUIRY' | 'PRICING_INQUIRY' | 'POLICY_INQUIRY' | 'BOOKING_REQUEST' | 'COMPLAINT_REFUND' | 'FAQ_MATCH' | 'GENERAL'
  confidence: number
  matchedFaq?: string | null | undefined
}
