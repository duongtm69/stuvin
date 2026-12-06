import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { z } from 'zod'
import { getWebchatSettings } from '@/lib/webchat-settings'
import { hasWebchatLeadStage } from '@/lib/webchat-pipeline'

const updateWebchatSchema = z.object({
  widgetColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  greetingText: z.string().trim().min(1).max(500),
  isEnabled: z.boolean(),
})

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const org = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { id: true, slug: true, settings: true },
    })

    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })

    const webchat = getWebchatSettings(org.settings)
    const hasLeadPipeline = await hasWebchatLeadStage(webCtx.organizationId)

    return NextResponse.json({
      data: {
        ...webchat,
        studioSlug: org.slug,
        hasLeadPipeline,
      },
    })
  } catch (error) {
    console.error('[GET /api/marketing/webchat] error:', error)
    return NextResponse.json({ error: 'Failed to get webchat settings' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'marketing.write')
    if (!hasWrite) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await req.json()
    const parsed = updateWebchatSchema.parse(body)

    if (parsed.isEnabled && !(await hasWebchatLeadStage(webCtx.organizationId))) {
      return NextResponse.json({ error: 'Hãy tạo phễu lead với ít nhất một giai đoạn trước khi bật widget' }, { status: 409 })
    }

    const org = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { id: true, settings: true },
    })

    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })

    const currentSettings = typeof org.settings === 'object' && org.settings !== null && !Array.isArray(org.settings)
      ? org.settings as Record<string, unknown>
      : {}
    const currentWebchat = typeof currentSettings.webchat === 'object' && currentSettings.webchat !== null && !Array.isArray(currentSettings.webchat)
      ? currentSettings.webchat as Record<string, unknown>
      : {}
    const updatedSettings = {
      ...currentSettings,
      webchat: {
        ...currentWebchat,
        widgetColor: parsed.widgetColor,
        greetingText: parsed.greetingText,
        isEnabled: parsed.isEnabled,
        updatedAt: new Date().toISOString(),
      },
    }

    await withTenantContext(webCtx.organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: org.id },
        data: { settings: updatedSettings },
      })
    })

    return NextResponse.json({ success: true, message: 'Đã lưu cấu hình Webchat thành công' })
  } catch (error) {
    console.error('[POST /api/marketing/webchat] error:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid webchat settings' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to save webchat settings' }, { status: 500 })
  }
}
