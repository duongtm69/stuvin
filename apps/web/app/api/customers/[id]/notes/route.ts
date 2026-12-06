import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerNoteService, CustomerTimelineService } from '@stuvin/customer'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer.read')
    const hasNoteRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer_note.read')
    if (!hasRead && !hasNoteRead) {
      return NextResponse.json({ error: 'Permission denied: "customer.read" required' }, { status: 403 })
    }

    const { id } = await context.params
    const notes = await CustomerNoteService.listNotes(webCtx.organizationId, id, true)

    return NextResponse.json({ data: notes })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to fetch notes' },
      { status: err.status || 500 }
    )
  }
}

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

    const { id: customerId } = await context.params
    const body = await request.json()

    if (!body.body || typeof body.body !== 'string' || !body.body.trim()) {
      return NextResponse.json({ error: 'Nội dung ghi chú không được để trống' }, { status: 400 })
    }

    const authorName = session.user.name || 'Quản lý'

    const note = await CustomerNoteService.createNote({
      organizationId: webCtx.organizationId,
      customerId,
      body: body.body.trim(),
      isSensitive: Boolean(body.isSensitive),
      authorUserId: session.user.id,
      authorName,
    })

    // Append to timeline
    try {
      await CustomerTimelineService.appendTimelineEvent({
        organizationId: webCtx.organizationId,
        customerId,
        eventType: 'NOTE_CREATED',
        sourceDomain: 'crm',
        sourceEntityId: note.id,
        actorUserId: session.user.id,
        actorName: authorName,
        idempotencyKey: `note_create_${note.id}`,
        payload: {
          noteId: note.id,
          title: 'Thêm ghi chú mới',
          description: body.body.trim().slice(0, 100),
          isSensitive: Boolean(body.isSensitive),
        },
      })
    } catch {
      // Non-blocking timeline append
    }

    return NextResponse.json(note, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to create note' },
      { status: err.status || 500 }
    )
  }
}
