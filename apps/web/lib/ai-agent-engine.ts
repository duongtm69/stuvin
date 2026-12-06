/**
 * apps/web/lib/ai-agent-engine.ts
 *
 * Centralized AI Support Agent Engine for STUVIN Studios.
 * Handles studio knowledge base (FAQs), contextual prompt assembly,
 * operating hour enforcement, automated multi-turn reply generation,
 * and seamless human staff handoff.
 */

import crypto from 'node:crypto'
import { withTenantContext } from '@stuvin/db'
import { AiService, type AiAgentTone } from '@stuvin/ai'

export interface StudioAiAgentFaqItem {
  id: string
  question: string
  answer: string
  category: 'GENERAL' | 'SCHEDULE' | 'PRICING' | 'POLICIES' | 'FACILITIES'
  enabled: boolean
}

export interface StudioAiAgentSettings {
  enabled: boolean
  operatingHours: 'ALWAYS' | 'OUTSIDE_HOURS' | 'DISABLED'
  businessHours: { start: string; end: string; days: number[] } | null
  tone: AiAgentTone
  escalateOnRefund: boolean
  escalateLowConfidence: boolean
  confidenceThreshold: number
  handoffMessage: string
  customPromptInstructions: string
  faqs: StudioAiAgentFaqItem[]
}

export const DEFAULT_STUDIO_FAQS: StudioAiAgentFaqItem[] = []

export const DEFAULT_AI_AGENT_SETTINGS: StudioAiAgentSettings = {
  enabled: false,
  operatingHours: 'ALWAYS',
  businessHours: null,
  tone: 'WARM_ENCOURAGING',
  escalateOnRefund: true,
  escalateLowConfidence: true,
  confidenceThreshold: 0.75,
  handoffMessage: 'Yêu cầu này cần nhân viên studio kiểm tra và phản hồi trực tiếp.',
  customPromptInstructions: '',
  faqs: DEFAULT_STUDIO_FAQS,
}

/**
 * Retrieve studio AI Agent configuration from organization settings
 */
export async function getStudioAiAgentSettings(organizationId: string): Promise<StudioAiAgentSettings> {
  const org = await withTenantContext(organizationId, (tx) => tx.organization.findUnique({
    where: { id: organizationId },
    select: { settings: true },
  }))

  if (!org) throw new Error('Studio not found')
  const settings = org.settings && typeof org.settings === 'object' && !Array.isArray(org.settings)
    ? (org.settings as Record<string, unknown>).aiAgent
    : null
  return resolveStudioAiAgentSettings(settings)
}

export function resolveStudioAiAgentSettings(settings: unknown): StudioAiAgentSettings {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return DEFAULT_AI_AGENT_SETTINGS
  const rawSettings = settings as Partial<StudioAiAgentSettings>
  const hours = rawSettings.businessHours
  const businessHours = hours
    && typeof hours.start === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(hours.start)
    && typeof hours.end === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(hours.end)
    && hours.start !== hours.end
    && Array.isArray(hours.days) && hours.days.length > 0
    && hours.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      ? hours
      : null
  return {
    enabled: typeof rawSettings.enabled === 'boolean' ? rawSettings.enabled : DEFAULT_AI_AGENT_SETTINGS.enabled,
    operatingHours: rawSettings.operatingHours || DEFAULT_AI_AGENT_SETTINGS.operatingHours,
    businessHours,
    tone: rawSettings.tone || DEFAULT_AI_AGENT_SETTINGS.tone,
    escalateOnRefund: typeof rawSettings.escalateOnRefund === 'boolean' ? rawSettings.escalateOnRefund : true,
    escalateLowConfidence: typeof rawSettings.escalateLowConfidence === 'boolean' ? rawSettings.escalateLowConfidence : true,
    confidenceThreshold: typeof rawSettings.confidenceThreshold === 'number' ? rawSettings.confidenceThreshold : 0.75,
    handoffMessage: rawSettings.handoffMessage || DEFAULT_AI_AGENT_SETTINGS.handoffMessage,
    customPromptInstructions: rawSettings.customPromptInstructions ?? DEFAULT_AI_AGENT_SETTINGS.customPromptInstructions,
    faqs: Array.isArray(rawSettings.faqs) ? rawSettings.faqs : DEFAULT_STUDIO_FAQS,
  }
}

/**
 * Check if the AI Agent should respond right now according to operating hours
 */
export function isAiAgentOperatingNow(settings: StudioAiAgentSettings, timezone: string = 'Asia/Ho_Chi_Minh', now: Date = new Date()): boolean {
  if (!settings.enabled || settings.operatingHours === 'DISABLED') {
    return false
  }

  if (settings.operatingHours === 'ALWAYS') {
    return true
  }

  if (settings.operatingHours === 'OUTSIDE_HOURS') {
    if (!settings.businessHours) return false
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now)
      const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
      const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(values.weekday ?? '')
      const minute = Number(values.hour) * 60 + Number(values.minute)
      if (day < 0 || !Number.isFinite(minute)) return false
      const { start, end, days } = settings.businessHours
      const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3))
      const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3))
      const openToday = days.includes(day)
      const isOpen = startMinute < endMinute
        ? openToday && minute >= startMinute && minute < endMinute
        : (openToday && minute >= startMinute) || (days.includes((day + 6) % 7) && minute < endMinute)
      return !isOpen
    } catch {
      return false
    }
  }

  return false
}

/**
 * Fetch verified studio schedule, offerings, and cancellation policy context
 */
export async function getStudioLiveContext(organizationId: string, timezone: string = 'Asia/Ho_Chi_Minh') {
  return withTenantContext(organizationId, async (tx) => {
  const now = new Date()
  const endOfWindow = new Date(now.getTime() + 24 * 60 * 60 * 1000)

  const [org, upcomingSessions, offerings] = await Promise.all([
    tx.organization.findUnique({
      where: { id: organizationId },
      select: { name: true },
    }),
    tx.classSession.findMany({
      where: {
        organizationId,
        startsAt: { gte: now, lte: endOfWindow },
        status: { in: ['SCHEDULED', 'ONGOING'] },
        deletedAt: null,
      },
      take: 6,
      orderBy: { startsAt: 'asc' },
    }),
    tx.offering.findMany({
      where: { organizationId, status: 'ACTIVE', deletedAt: null },
      include: {
        prices: {
          where: {
            organizationId,
            status: 'ACTIVE',
            deletedAt: null,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
      take: 6,
    }),
  ])
  if (!org) throw new Error('Studio not found')

  const scheduleIds = upcomingSessions.map((s) => s.classScheduleId)
  const schedules = scheduleIds.length > 0
    ? await tx.classSchedule.findMany({
        where: { id: { in: scheduleIds }, organizationId, deletedAt: null },
        select: { id: true, name: true, cancellationCutoffHours: true },
      })
    : []

  const scheduleMap = new Map(schedules.map((s) => [s.id, s]))

  const todaySchedule = upcomingSessions.flatMap((s) => {
    const sch = scheduleMap.get(s.classScheduleId)
    if (!sch) return []
    const timeStr = new Date(s.startsAt).toLocaleString('vi-VN', {
      timeZone: timezone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    return [`${sch.name} (${timeStr})`]
  })

  const pricingSummary = offerings.flatMap((offering) => {
    const price = offering.prices[0]
    return price ? [`${offering.name}: ${price.amount.toFixed()} ${price.currency}`] : []
  })

  const cancellationPolicies = schedules.flatMap((sch) =>
    sch.cancellationCutoffHours !== null ? [`${sch.name}: hủy trước ${sch.cancellationCutoffHours} giờ`] : [],
  )

  return {
    studioName: org.name,
    todaySchedule,
    pricingSummary,
    cancellationPolicy: cancellationPolicies.join(' | '),
  }
  }, undefined, { isolationLevel: 'RepeatableRead' })
}

/**
 * Executes automatic AI reply for an incoming customer message.
 * Returns null if AI Agent is disabled or conditions not met.
 */
export async function executeAiAutoReply(
  organizationId: string,
  params: {
    conversationId: string
    incomingMessageId: string
    incomingMessageText: string
    customerName?: string | undefined
  },
) {
  const idempotencyKey = `ai_agent_reply_${params.incomingMessageId}`
  const timezone = await withTenantContext(organizationId, async (tx) => {
    const activation = await tx.appActivation.findFirst({
      where: { organizationId, appId: 'app-ai-support', deactivatedAt: null },
      select: { id: true },
    })
    if (!activation) return null
    const inbound = await tx.inboxMessage.findFirst({
      where: { id: params.incomingMessageId, organizationId, conversationId: params.conversationId, direction: 'INBOUND' },
      select: { id: true },
    })
    if (!inbound) return null
    const existing = await tx.inboxMessage.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
      select: { id: true },
    })
    if (existing) return null
    const conversation = await tx.inboxConversation.findFirst({
      where: { id: params.conversationId, organizationId, deletedAt: null, status: { in: ['OPEN', 'PENDING'] } },
      select: { id: true },
    })
    if (!conversation) return null
    const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } })
    return org?.timezone ?? null
  })
  if (!timezone) return null

  const settings = await getStudioAiAgentSettings(organizationId)

  if (!isAiAgentOperatingNow(settings, timezone)) {
    return null
  }

  // 2. Fetch live studio context
  const liveContext = await getStudioLiveContext(organizationId, timezone)

  // 3. Assemble and execute AI reply
  const aiService = new AiService()
  const replyResult = await aiService.generateInboxReply(organizationId, {
    studioName: liveContext.studioName,
    customerName: params.customerName,
    incomingMessage: params.incomingMessageText,
    tone: settings.tone,
    customFaqs: settings.faqs,
    customPromptInstructions: settings.customPromptInstructions,
    escalateOnRefund: settings.escalateOnRefund,
    escalateLowConfidence: settings.escalateLowConfidence,
    confidenceThreshold: settings.confidenceThreshold,
    handoffMessage: settings.handoffMessage,
    studioContext: {
      todaySchedule: liveContext.todaySchedule,
      pricingSummary: liveContext.pricingSummary,
      cancellationPolicy: liveContext.cancellationPolicy,
    },
  })

  if (!replyResult?.suggestedReply) {
    return null
  }

  // 4. Create outbound message in DB
  const now = new Date()
  const payloadHash = crypto
    .createHash('sha256')
    .update(`${params.conversationId}:${replyResult.suggestedReply}:${idempotencyKey}`)
    .digest('hex')

  return withTenantContext(organizationId, async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(${idempotencyKey}))::text AS locked`
    const existing = await tx.inboxMessage.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
    })
    if (existing) return { message: existing, aiResult: replyResult }
    const activation = await tx.appActivation.findFirst({
      where: { organizationId, appId: 'app-ai-support', deactivatedAt: null },
      select: { id: true },
    })
    const conversation = await tx.inboxConversation.findFirst({
      where: { id: params.conversationId, organizationId, deletedAt: null, status: { in: ['OPEN', 'PENDING'] } },
      select: { id: true },
    })
    const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { settings: true } })
    const rawSettings = organization?.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
      ? (organization.settings as Record<string, unknown>).aiAgent
      : null
    if (!activation || !conversation || !rawSettings || typeof rawSettings !== 'object' || (rawSettings as { enabled?: unknown }).enabled !== true) return null
    const aiMessage = await tx.inboxMessage.create({
      data: {
      organizationId,
      conversationId: params.conversationId,
      senderType: 'STAFF',
      direction: 'OUTBOUND',
      channel: 'IN_APP',
      purpose: 'SUPPORT',
      body: `[🤖 AI Trợ lý]: ${replyResult.suggestedReply}`,
      bodyPreview: `[🤖 AI Trợ lý]: ${replyResult.suggestedReply}`.slice(0, 500),
      idempotencyKey,
      payloadHash,
      sentAt: now,
      metadata: {
        isAiAgent: true,
        intent: replyResult.intent,
        confidence: replyResult.confidence,
        needsHuman: replyResult.needsHuman,
        matchedFaq: replyResult.matchedFaq ?? null,
      },
      },
    })

    await tx.inboxConversation.update({
      where: { id: params.conversationId },
      data: {
        latestMessageAt: now,
        status: replyResult.needsHuman ? 'PENDING' : 'OPEN',
        version: { increment: 1 },
      },
    })

    return { message: aiMessage, aiResult: replyResult }
  })
}
