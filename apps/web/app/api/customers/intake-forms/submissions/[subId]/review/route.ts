import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { IntakeFormService } from '@stuvin/customer'

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ subId: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    if (!hasWrite && !hasManage) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { subId } = await context.params
    const reviewerName = session.user.name || 'Quản lý'

    const reviewed = await IntakeFormService.markReviewed(
      webCtx.organizationId,
      subId,
      reviewerName
    )

    return NextResponse.json({ success: true, data: reviewed })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to review submission' },
      { status: err.status || 500 }
    )
  }
}
