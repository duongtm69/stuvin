import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerNoteService } from '@stuvin/customer'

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
    const hasNoteManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer_note.manage')
    if (!hasWrite && !hasManage && !hasNoteManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.write" required' }, { status: 403 })
    }

    const { id } = await context.params
    const body = await request.json().catch(() => ({}))
    const userName = session.user.name || 'Quản lý'

    const cloned = await CustomerNoteService.cloneNote(
      webCtx.organizationId,
      id,
      body.targetCustomerId,
      session.user.id,
      userName
    )

    return NextResponse.json({ success: true, note: cloned }, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to clone note' },
      { status: err.status || 500 }
    )
  }
}
