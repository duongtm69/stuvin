import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { SpotfillerService } from '@stuvin/marketing'

export async function POST(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'marketing.write')
    if (!hasWrite) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    void req
    const org = await withTenantContext(webCtx.organizationId, (tx) => tx.organization.findUnique({
      where: { id: webCtx.organizationId }, select: { settings: true },
    }))
    const settings = org?.settings as { spotfiller?: {
      threshold?: number
      hoursBefore?: number
      discountPercent?: number
      discountCode?: string
    } } | null
    const rule = settings?.spotfiller
    if (!rule?.discountCode || !rule.threshold || !rule.hoursBefore || !rule.discountPercent) {
      return NextResponse.json({ error: 'Vui lòng lưu mã giảm giá hợp lệ trước khi quét' }, { status: 400 })
    }

    const scanResult = await SpotfillerService.scanAndEvaluateUpcomingSessions(
      webCtx.organizationId,
      {
        occupancyThresholdPercent: rule.threshold,
        minHoursBefore: 0.5,
        maxHoursBefore: rule.hoursBefore,
        discountPercent: rule.discountPercent,
        discountCode: rule.discountCode,
      },
      session.user.id,
    )

    return NextResponse.json({
      success: true,
      data: scanResult,
    })
  } catch (error: unknown) {
    console.error('[POST /api/marketing/spotfiller/scan] error:', error)
    return NextResponse.json(
      { error: (error as Error).message || 'Failed to execute spotfiller scan' },
      { status: 500 }
    )
  }
}
