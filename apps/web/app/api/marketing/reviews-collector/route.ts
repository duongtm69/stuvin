import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const updateReviewsSchema = z.object({
  googlePlaceUrl: z.string().url().or(z.string().length(0)),
  minClassesForReview: z.number().int().min(1).max(50),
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
    const reviews = settings.reviewCollector || {
      googlePlaceUrl: 'https://g.page/r/stuvin-pilot/review',
      minClassesForReview: 3,
    }

    return NextResponse.json({ data: reviews })
  } catch (error) {
    console.error('[GET /api/marketing/reviews-collector] error:', error)
    return NextResponse.json({ error: 'Failed to fetch review collector settings' }, { status: 500 })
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
    const parsed = updateReviewsSchema.parse(body)

    const org = await prisma.organization.findUnique({
      where: { id: webCtx.organizationId },
      select: { id: true, settings: true },
    })

    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })

    const currentSettings = (org.settings as Record<string, any>) || {}
    const updatedSettings = {
      ...currentSettings,
      reviewCollector: {
        googlePlaceUrl: parsed.googlePlaceUrl.trim(),
        minClassesForReview: parsed.minClassesForReview,
      },
    }

    await withTenantContext(webCtx.organizationId, async (tx) => {
      await tx.organization.update({
        where: { id: webCtx.organizationId },
        data: { settings: updatedSettings },
      })
    })

    return NextResponse.json({ success: true, data: updatedSettings.reviewCollector })
  } catch (error) {
    console.error('[POST /api/marketing/reviews-collector] error:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input payload' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to save review collector settings' }, { status: 500 })
  }
}
