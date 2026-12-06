import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createAutomationExecutionService } from '@/lib/service-factory'
import type { TenantContext } from '@stuvin/marketing'

async function buildCtx(organizationId: string): Promise<TenantContext> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    permissions,
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_automation_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createAutomationExecutionService(webCtx.organizationId)

    const url = new URL(req.url)
    const status = url.searchParams.get('status') || undefined
    const page = url.searchParams.get('page') ? Number(url.searchParams.get('page')) : 1
    const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 50

    const result = await service.getEnrollments(ctx, {
      journeyId: id,
      page,
      limit,
      ...(status ? { status } : {}),
    })
    return Response.json({
      success: true,
      data: result.items,
      meta: { total: result.total, page: result.page, totalPages: result.totalPages },
    })
  } catch (err) {
    return handleApiError(err)
  }
}
