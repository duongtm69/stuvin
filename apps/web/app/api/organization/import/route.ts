import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { TenantImportService, type ImportEntityType } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.update')

    const { searchParams } = new URL(request.url)
    const entity = (searchParams.get('entity') || 'students') as ImportEntityType

    let csvContent = ''
    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData()
      const file = formData.get('file') as File | null
      if (!file) {
        return NextResponse.json({ error: 'File CSV là bắt buộc' }, { status: 400 })
      }
      csvContent = await file.text()
    } else if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
      csvContent = await request.text()
    } else {
      const body = await request.json().catch(() => ({}))
      csvContent = body.csvContent || ''
    }

    if (!csvContent || csvContent.trim().length === 0) {
      return NextResponse.json({ error: 'Nội dung file CSV trống' }, { status: 400 })
    }

    const result = await TenantImportService.importData(
      tenantCtx.organizationId,
      entity,
      csvContent,
    )

    return NextResponse.json({ success: true, data: result })
  } catch (err) {
    return handleApiError(err)
  }
}
