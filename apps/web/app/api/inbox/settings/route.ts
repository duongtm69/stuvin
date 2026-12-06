import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, checkPermission } from '@stuvin/auth'
import { isAiProviderConfigured } from '@stuvin/ai'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { getStudioAiAgentSettings, isAiAgentOperatingNow } from '@/lib/ai-agent-engine'
import { InvalidAiAgentSettingsError, saveStudioAiAgentSettings } from '@/lib/ai-agent-settings-store'

const LegacyInboxSettingsPatch = z.object({
  aiAutoReply: z.boolean().optional(),
  aiTone: z.enum(['FRIENDLY', 'WARM_ENCOURAGING', 'PROFESSIONAL', 'YOUTHFUL']).optional(),
}).strict().refine((value) => value.aiAutoReply !== undefined || value.aiTone !== undefined)

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await checkPermission(session.user.id, webCtx.organizationId, 'inbox.read')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const providerConfigured = isAiProviderConfigured()
    const [settings, activated] = await Promise.all([
      getStudioAiAgentSettings(webCtx.organizationId),
      withTenantContext(webCtx.organizationId, async (tx) => Boolean(await tx.appActivation.findFirst({
        where: { organizationId: webCtx.organizationId, appId: 'app-ai-support', deactivatedAt: null },
        select: { id: true },
      }))),
    ])
    return NextResponse.json({ data: {
      aiAutoReply: settings.enabled,
      aiTone: settings.tone,
      aiSuggestionAvailable: activated && providerConfigured,
      autoReplyReady: settings.enabled && settings.operatingHours !== 'DISABLED'
        && activated && providerConfigured
        && (settings.operatingHours !== 'OUTSIDE_HOURS' || Boolean(settings.businessHours)),
      currentlyOperating: activated && providerConfigured
        && isAiAgentOperatingNow(settings, webCtx.timezone),
    } })
  } catch (error: unknown) {
    console.error('[GET /api/inbox/settings] error:', error)
    return NextResponse.json({ error: 'Failed to fetch inbox AI settings' }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!await checkPermission(session.user.id, webCtx.organizationId, 'inbox.manage')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const body = LegacyInboxSettingsPatch.parse(await req.json().catch(() => null))
    const patch = {
      ...(body.aiAutoReply !== undefined ? { enabled: body.aiAutoReply } : {}),
      ...(body.aiTone ? { tone: body.aiTone === 'FRIENDLY' ? 'WARM_ENCOURAGING' as const : body.aiTone } : {}),
    }
    const settings = await saveStudioAiAgentSettings(webCtx.organizationId, patch)
    return NextResponse.json({ success: true, data: { aiAutoReply: settings.enabled, aiTone: settings.tone } })
  } catch (error: unknown) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid inbox AI settings', issues: error.issues }, { status: 400 })
    if (error instanceof InvalidAiAgentSettingsError) return NextResponse.json({ error: error.message }, { status: 400 })
    console.error('[POST /api/inbox/settings] error:', error)
    return NextResponse.json({ error: 'Failed to save inbox AI settings' }, { status: 500 })
  }
}
