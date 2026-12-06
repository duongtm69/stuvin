import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { AiService, isAiProviderConfigured } from '@stuvin/ai'

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    void _request
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'inbox.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!isAiProviderConfigured()) return NextResponse.json({ error: 'Dịch vụ AI chưa được cấu hình.' }, { status: 503 })

    const { id } = await context.params

    // 1. Fetch conversation and recent messages
    const now = new Date()
    const endOfWindow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    const dataContext = await withTenantContext(webCtx.organizationId, async (tx) => {
      const conversation = await tx.inboxConversation.findFirst({
        where: { id, organizationId: webCtx.organizationId, deletedAt: null },
        include: {
          messages: {
            where: { redactedAt: null },
            orderBy: { sentAt: 'desc' },
            take: 6,
          },
        },
      })
      if (!conversation) return null
      const [org, activation, upcomingSessions, offerings] = await Promise.all([
        tx.organization.findUnique({
          where: { id: webCtx.organizationId },
          select: { name: true },
        }),
        tx.appActivation.findFirst({
          where: { organizationId: webCtx.organizationId, appId: 'app-ai-support', deactivatedAt: null },
          select: { id: true },
        }),
        tx.classSession.findMany({
          where: {
            organizationId: webCtx.organizationId,
            startsAt: { gte: now, lte: endOfWindow },
            status: { in: ['SCHEDULED', 'ONGOING'] },
            deletedAt: null,
          },
          take: 5,
          orderBy: { startsAt: 'asc' },
        }),
        tx.offering.findMany({
          where: { organizationId: webCtx.organizationId, status: 'ACTIVE', deletedAt: null },
          include: {
            prices: {
              where: {
                organizationId: webCtx.organizationId,
                status: 'ACTIVE',
                deletedAt: null,
                effectiveFrom: { lte: now },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
              },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
          },
          take: 4,
        }),
      ])
      const schedules = await tx.classSchedule.findMany({
        where: {
          id: { in: upcomingSessions.map((item) => item.classScheduleId) },
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
        select: { id: true, name: true, cancellationCutoffHours: true },
      })
      return { conversation, org, activation, upcomingSessions, offerings, schedules }
    }, undefined, { isolationLevel: 'RepeatableRead' })

    if (!dataContext) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
    }
    const { conversation, org, activation, upcomingSessions, offerings, schedules } = dataContext
    if (!activation) return NextResponse.json({ error: 'AI Support Agent chưa được kích hoạt cho studio.' }, { status: 403 })
    if (!org) return NextResponse.json({ error: 'Studio not found' }, { status: 404 })
    const scheduleMap = new Map(schedules.map((item) => [item.id, item]))
    const todaySchedule = upcomingSessions.flatMap((s) => {
      const sch = scheduleMap.get(s.classScheduleId)
      if (!sch) return []
      const timeStr = new Date(s.startsAt).toLocaleString('vi-VN', {
        timeZone: webCtx.timezone,
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
      })
      return [`${sch.name} (${timeStr})`]
    })
    const pricingSummary = offerings.flatMap((offering) => {
      const price = offering.prices[0]
      return price ? [`${offering.name}: ${price.amount.toFixed()} ${price.currency}`] : []
    })
    const cancellationPolicies = schedules.flatMap((schedule) =>
      schedule.cancellationCutoffHours === null
        ? []
        : [`${schedule.name}: hủy trước ${schedule.cancellationCutoffHours} giờ`],
    )

    // 5. Customer name & AI Agent settings
    const latestCustomerMsg = conversation.messages.find((m) => m.direction === 'INBOUND')
    if (!latestCustomerMsg?.body.trim()) {
      return NextResponse.json({ error: 'Hội thoại chưa có tin nhắn khách hàng để gợi ý trả lời.' }, { status: 409 })
    }
    const incomingText = latestCustomerMsg.body

    const { getStudioAiAgentSettings } = await import('@/lib/ai-agent-engine')
    const agentSettings = await getStudioAiAgentSettings(webCtx.organizationId)

    const ai = new AiService()
    const result = await ai.generateInboxReply(webCtx.organizationId, {
      studioName: org.name,
      incomingMessage: incomingText,
      tone: agentSettings.tone,
      customFaqs: agentSettings.faqs,
      customPromptInstructions: agentSettings.customPromptInstructions,
      escalateOnRefund: agentSettings.escalateOnRefund,
      escalateLowConfidence: agentSettings.escalateLowConfidence,
      confidenceThreshold: agentSettings.confidenceThreshold,
      handoffMessage: agentSettings.handoffMessage,
      studioContext: {
        todaySchedule,
        pricingSummary,
        ...(cancellationPolicies.length ? { cancellationPolicy: cancellationPolicies.join(' | ') } : {}),
      },
    })

    return NextResponse.json({ success: true, data: result })
  } catch (error: unknown) {
    console.error('[POST /api/inbox/conversations/[id]/ai-suggest] error:', error)
    return NextResponse.json(
      { error: (error as Error).message || 'Failed to generate AI suggestion' },
      { status: 500 }
    )
  }
}
