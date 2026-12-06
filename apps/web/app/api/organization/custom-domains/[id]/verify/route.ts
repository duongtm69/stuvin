import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createCustomDomainService } from '@/lib/service-factory'

export const dynamic = 'force-dynamic'

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const { id } = await params
    const customDomainService = createCustomDomainService()
    const result = await customDomainService.verifyDomain(tenantCtx.organizationId, id)
    return NextResponse.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
