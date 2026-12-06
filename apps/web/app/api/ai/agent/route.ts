/**
 * apps/web/app/api/ai/agent/route.ts
 *
 * Studio AI Support Agent Configuration API:
 * 1. GET: Returns the current AI Agent settings, active status, FAQs, and stats
 * 2. PATCH: Updates AI Agent settings, operating hours, tone, custom instructions, and FAQs
 */

import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, checkPermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { withTenantContext } from '@stuvin/db'
import { isAiProviderConfigured } from '@stuvin/ai'
import { studioAiAgentSettingsPatchSchema } from '@/lib/ai-agent-settings-validation'
import { InvalidAiAgentSettingsError, saveStudioAiAgentSettings } from '@/lib/ai-agent-settings-store'
import {
  getStudioAiAgentSettings,
} from '@/lib/ai-agent-engine'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'org.settings.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const [settings, { isAppActivated, totalAiReplies, totalEscalations }] = await Promise.all([
      getStudioAiAgentSettings(webCtx.organizationId),
      withTenantContext(webCtx.organizationId, async (tx) => {
        const [activation, replies, escalations] = await Promise.all([
          tx.appActivation.findFirst({ where: { organizationId: webCtx.organizationId, appId: 'app-ai-support', deactivatedAt: null }, select: { id: true } }),
          tx.inboxMessage.count({ where: { organizationId: webCtx.organizationId, direction: 'OUTBOUND', metadata: { path: ['isAiAgent'], equals: true } } }),
          tx.inboxMessage.count({ where: { organizationId: webCtx.organizationId, direction: 'OUTBOUND', AND: [
            { metadata: { path: ['isAiAgent'], equals: true } },
            { metadata: { path: ['needsHuman'], equals: true } },
          ] } }),
        ])
        return { isAppActivated: Boolean(activation), totalAiReplies: replies, totalEscalations: escalations }
      }),
    ])
    const providerConfigured = isAiProviderConfigured()

    return NextResponse.json({
      success: true,
      data: {
        ...settings,
        isAppActivated,
        providerConfigured,
        autoReplyReady: settings.enabled && settings.operatingHours !== 'DISABLED' && isAppActivated
          && providerConfigured && (settings.operatingHours !== 'OUTSIDE_HOURS' || Boolean(settings.businessHours)),
        stats: {
          totalAiReplies,
          totalEscalations,
        },
      },
    })
  } catch (error: unknown) {
    console.error('[GET /api/ai/agent Error]:', error)
    return NextResponse.json({ error: (error as Error).message || 'Failed to fetch AI agent settings' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'org.settings.write')
    if (!hasWrite) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = studioAiAgentSettingsPatchSchema.parse(await req.json().catch(() => null))

    const updated = await saveStudioAiAgentSettings(webCtx.organizationId, body)

    return NextResponse.json({
      success: true,
      message: 'Cập nhật cấu hình AI Support Agent thành công.',
      data: updated,
    })
  } catch (error: unknown) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid AI agent settings', issues: error.issues }, { status: 400 })
    if (error instanceof InvalidAiAgentSettingsError) return NextResponse.json({ error: error.message }, { status: 400 })
    console.error('[PATCH /api/ai/agent Error]:', error)
    return NextResponse.json({ error: (error as Error).message || 'Failed to save AI agent settings' }, { status: 500 })
  }
}
