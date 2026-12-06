import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createTenantExportService } from '@/lib/service-factory'
import type { ExportEntityType, ExportFormat } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.read')

    const { searchParams } = new URL(request.url)
    const entity = (searchParams.get('entity') || 'all') as ExportEntityType
    const format = (searchParams.get('format') || 'csv') as ExportFormat

    const exportService = createTenantExportService()
    const result = await exportService.exportData(tenantCtx.organizationId, entity, format)

    return new NextResponse(result.content, {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${result.filename}"`,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}
