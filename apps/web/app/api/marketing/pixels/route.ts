import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const updatePixelsSchema = z.object({
  metaPixelId: z.string().optional().default(''),
  tiktokPixelId: z.string().optional().default(''),
})

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const org = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { settings: true },
    })

    const settings = (org?.settings as Record<string, any>) || {}
    const pixels = settings.pixels || {
      metaPixelId: '',
      tiktokPixelId: '',
    }

    return NextResponse.json({ data: pixels })
  } catch (error) {
    console.error('[GET /api/marketing/pixels] error:', error)
    return NextResponse.json({ error: 'Failed to fetch pixel settings' }, { status: 500 })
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
    const parsed = updatePixelsSchema.parse(body)

    const org = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { id: true, settings: true },
    })

    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })

    const currentSettings = (org.settings as Record<string, any>) || {}
    const updatedSettings = {
      ...currentSettings,
      pixels: {
        metaPixelId: parsed.metaPixelId.trim(),
        tiktokPixelId: parsed.tiktokPixelId.trim(),
        updatedAt: new Date().toISOString(),
      },
    }

    await withTenantContext(webCtx.organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: org.id },
        data: { settings: updatedSettings },
      })
    })

    return NextResponse.json({ success: true, message: 'Đã lưu cấu hình Pixel thành công' })
  } catch (error: any) {
    console.error('[POST /api/marketing/pixels] error:', error)
    return NextResponse.json({ error: error.message || 'Failed to save pixel settings' }, { status: 500 })
  }
}
