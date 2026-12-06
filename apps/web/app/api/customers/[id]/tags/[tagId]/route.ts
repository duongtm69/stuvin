import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerTagService } from '@stuvin/customer'

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; tagId: string }> }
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

    const { id: customerId, tagId } = await context.params

    await CustomerTagService.removeTag(webCtx.organizationId, customerId, tagId)

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to remove tag' },
      { status: err.status || 500 }
    )
  }
}
