import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerTagService } from '@stuvin/customer'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    const hasTagManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer_tag.manage')
    if (!hasWrite && !hasManage && !hasTagManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.write" required' }, { status: 403 })
    }

    const { id: customerId } = await context.params
    const body = await request.json()

    if (!body.tagId || typeof body.tagId !== 'string') {
      return NextResponse.json({ error: 'tagId is required' }, { status: 400 })
    }

    const assignment = await CustomerTagService.assignTag(
      webCtx.organizationId,
      customerId,
      body.tagId,
      session.user.id
    )

    return NextResponse.json(assignment, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to assign tag' },
      { status: err.status || 500 }
    )
  }
}
