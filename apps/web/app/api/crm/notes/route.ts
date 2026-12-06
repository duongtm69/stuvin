import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerNoteService, CustomerTimelineService } from '@stuvin/customer'

export async function GET(request: NextRequest) {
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

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')?.trim() || undefined
    const noteType = searchParams.get('noteType')?.trim() || undefined
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '50', 10)))
    const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10))

    const { items, total } = await CustomerNoteService.listOrganizationNotes(webCtx.organizationId, {
      ...(search ? { search } : {}),
      ...(noteType ? { noteType } : {}),
      includeSensitive: true,
      limit,
      offset,
    })

    return NextResponse.json({ data: items, total })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to fetch notes' },
      { status: err.status || 500 }
    )
  }
}

export async function POST(request: NextRequest) {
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

    const body = await request.json()

    if (!body.customerId || typeof body.customerId !== 'string') {
      return NextResponse.json({ error: 'customerId is required' }, { status: 400 })
    }
    const isSoap = body.noteType === 'SOAP'
    if (!isSoap && (!body.body || typeof body.body !== 'string' || !body.body.trim())) {
      return NextResponse.json({ error: 'Nội dung ghi chú không được để trống' }, { status: 400 })
    }

    const authorName = session.user.name || 'Quản lý'

    const note = await CustomerNoteService.createNote({
      organizationId: webCtx.organizationId,
      customerId: body.customerId,
      body: body.body ? body.body.trim() : '',
      isSensitive: Boolean(body.isSensitive),
      authorUserId: session.user.id,
      authorName,
      noteType: isSoap ? 'SOAP' : 'GENERAL',
      ...(body.subjective ? { subjective: String(body.subjective).trim() } : {}),
      ...(body.objective ? { objective: String(body.objective).trim() } : {}),
      ...(body.assessment ? { assessment: String(body.assessment).trim() } : {}),
      ...(body.plan ? { plan: String(body.plan).trim() } : {}),
      ...(body.appointmentId ? { appointmentId: String(body.appointmentId).trim() } : {}),
      ...(body.classSessionId ? { classSessionId: String(body.classSessionId).trim() } : {}),
    })

    // Append to timeline
    try {
      await CustomerTimelineService.appendTimelineEvent({
        organizationId: webCtx.organizationId,
        customerId: body.customerId,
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
