import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { IntakeFormService } from '@stuvin/customer'

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer.read')
    if (!hasRead) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const forms = await IntakeFormService.listForms(webCtx.organizationId)
    return NextResponse.json({ data: forms })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to fetch intake forms' },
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
    if (!hasWrite && !hasManage) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const body = await request.json()
    if (!body.title || typeof body.title !== 'string' || !body.title.trim()) {
      return NextResponse.json({ error: 'Tên biểu mẫu là bắt buộc' }, { status: 400 })
    }

    const form = await IntakeFormService.createForm({
      organizationId: webCtx.organizationId,
      title: body.title.trim(),
      description: body.description?.trim(),
      fields: Array.isArray(body.fields) ? body.fields : [],
      isPublished: body.isPublished !== undefined ? Boolean(body.isPublished) : true,
      isRequired: Boolean(body.isRequired),
      serviceIds: Array.isArray(body.serviceIds) ? body.serviceIds : [],
    })

    return NextResponse.json({ success: true, data: form }, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to create intake form' },
      { status: err.status || 500 }
    )
  }
}
