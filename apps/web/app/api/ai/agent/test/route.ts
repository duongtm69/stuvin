/**
 * apps/web/app/api/ai/agent/test/route.ts
 *
 * Interactive Test Sandbox for Studio AI Support Agent:
 * Allows studio owners to test any incoming question against their
 * live schedule, pricing, cancellation policies, and custom FAQs.
 */

import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, checkPermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { AiService, isAiProviderConfigured } from '@stuvin/ai'
import { studioAiAgentSettingsPatchSchema } from '@/lib/ai-agent-settings-validation'
import {
  getStudioAiAgentSettings,
  getStudioLiveContext,
  resolveStudioAiAgentSettings,
} from '@/lib/ai-agent-engine'

export const dynamic = 'force-dynamic'

const TestRequest = z.object({
  message: z.string().trim().min(1).max(2000),
  settings: studioAiAgentSettingsPatchSchema.optional(),
}).strict()

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'org.settings.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { message: messageText, settings: overrideSettings } = TestRequest.parse(await req.json().catch(() => null))
    if (!isAiProviderConfigured()) {
      return NextResponse.json({ error: 'Dịch vụ AI chưa được cấu hình.' }, { status: 503 })
    }

    // 1. Load active settings or preview overrides from draft
    const baseSettings = await getStudioAiAgentSettings(webCtx.organizationId)
    const activeSettings = resolveStudioAiAgentSettings({
      ...baseSettings,
      ...overrideSettings,
    })

    // 2. Load live studio context
    const liveContext = await getStudioLiveContext(webCtx.organizationId, webCtx.timezone)

    // 3. Generate response using AiService
    const aiService = new AiService()
    const result = await aiService.generateInboxReply(webCtx.organizationId, {
      studioName: liveContext.studioName,
      incomingMessage: messageText,
      tone: activeSettings.tone,
      customFaqs: activeSettings.faqs,
      customPromptInstructions: activeSettings.customPromptInstructions,
      escalateOnRefund: activeSettings.escalateOnRefund,
      escalateLowConfidence: activeSettings.escalateLowConfidence,
      confidenceThreshold: activeSettings.confidenceThreshold,
      handoffMessage: activeSettings.handoffMessage,
      studioContext: {
        todaySchedule: liveContext.todaySchedule,
        pricingSummary: liveContext.pricingSummary,
        cancellationPolicy: liveContext.cancellationPolicy,
      },
    })

    return NextResponse.json({
      success: true,
      data: {
        query: messageText,
        result,
        contextSnapshot: {
          sessionsCount: liveContext.todaySchedule.length,
          offeringsCount: liveContext.pricingSummary.length,
          activeFaqsCount: activeSettings.faqs.filter((f) => f.enabled !== false).length,
        },
      },
    })
  } catch (error: unknown) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid AI test request', issues: error.issues }, { status: 400 })
    console.error('[POST /api/ai/agent/test Error]:', error)
    return NextResponse.json({ error: (error as Error).message || 'Simulation test failed' }, { status: 500 })
  }
}
