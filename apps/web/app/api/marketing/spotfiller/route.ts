import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const updateSpotfillerSchema = z.object({
  threshold: z.number().int().min(1).max(100),
  hoursBefore: z.number().int().min(1).max(72),
  discountPercent: z.number().int().min(1).max(90),
  discountCode: z.string().trim().min(1).max(50),
})

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'marketing.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const org = await withTenantContext(webCtx.organizationId, (tx) => tx.organization.findUnique({
      where: { id: webCtx.organizationId }, select: { settings: true },
    }))

    const settings = (org?.settings as { spotfiller?: Record<string, unknown> } | null) || {}
    const spotfiller = settings.spotfiller || {
      threshold: 40,
      hoursBefore: 3,
      discountPercent: 25,
      discountCode: '',
    }

    return NextResponse.json({ data: spotfiller })
  } catch (error) {
    console.error('[GET /api/marketing/spotfiller] error:', error)
    return NextResponse.json({ error: 'Failed to fetch spotfiller settings' }, { status: 500 })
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
    const parsed = updateSpotfillerSchema.parse(body)

    const updatedSpotfiller = await withTenantContext(webCtx.organizationId, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: webCtx.organizationId }, select: { id: true, settings: true },
      })
      if (!org) return null
      const now = new Date()
      const discount = await tx.discount.findFirst({ where: {
        organizationId: webCtx.organizationId,
        code: parsed.discountCode,
        type: 'PERCENTAGE',
        isActive: true,
        deletedAt: null,
        OR: [{ validFrom: null }, { validFrom: { lte: now } }],
        AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: now } }] }],
      } })
      if (!discount || !discount.value.eq(parsed.discountPercent)) {
        return { error: 'Mã giảm giá không tồn tại, không còn hiệu lực hoặc không khớp mức giảm' }
      }
      const currentSettings = (org.settings as Record<string, unknown>) || {}
      const spotfiller = {
        threshold: parsed.threshold,
        hoursBefore: parsed.hoursBefore,
        discountPercent: parsed.discountPercent,
        discountCode: discount.code,
      }
      await tx.organization.update({ where: { id: webCtx.organizationId }, data: {
        settings: { ...currentSettings, spotfiller },
      } })
      return { data: spotfiller }
    })

    if (!updatedSpotfiller) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })
    if ('error' in updatedSpotfiller) return NextResponse.json(updatedSpotfiller, { status: 400 })
    return NextResponse.json({ success: true, data: updatedSpotfiller.data })
  } catch (error) {
    console.error('[POST /api/marketing/spotfiller] error:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input payload' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to save spotfiller settings' }, { status: 500 })
  }
}
