import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerNoteService } from '@stuvin/customer'

export async function PATCH(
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
    const body = await request.json()

    const updated = await CustomerNoteService.updateNote(
      webCtx.organizationId,
      id,
      {
        ...(body.body !== undefined ? { body: String(body.body).trim() } : {}),
        ...(body.subjective !== undefined ? { subjective: String(body.subjective).trim() } : {}),
        ...(body.objective !== undefined ? { objective: String(body.objective).trim() } : {}),
        ...(body.assessment !== undefined ? { assessment: String(body.assessment).trim() } : {}),
        ...(body.plan !== undefined ? { plan: String(body.plan).trim() } : {}),
      }
    )

    return NextResponse.json(updated)
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to update note' },
      { status: err.status || 500 }
    )
  }
}

export async function DELETE(
  _request: NextRequest,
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
    const archived = await CustomerNoteService.archiveNote(
      webCtx.organizationId,
      id,
      session.user.id
    )

    return NextResponse.json(archived)
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to delete note' },
      { status: err.status || 500 }
    )
  }
}
