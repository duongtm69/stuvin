import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { SpotfillerService } from '@stuvin/marketing'

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'marketing.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const sessions = await SpotfillerService.getUpcomingSessionsStatus(webCtx.organizationId, 72)
    return NextResponse.json({ data: sessions })
  } catch (error: unknown) {
    console.error('[GET /api/marketing/spotfiller/sessions] error:', error)
    return NextResponse.json(
      { error: (error as Error).message || 'Failed to fetch upcoming sessions' },
      { status: 500 }
    )
  }
}
