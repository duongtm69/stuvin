import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createCampaignExecutionService } from '@/lib/service-factory'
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

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createCampaignExecutionService(webCtx.organizationId)

    const url = new URL(req.url)
    const batchSize = url.searchParams.get('batchSize') ? Number(url.searchParams.get('batchSize')) : 100

    const result = await service.executeCampaignDispatch(ctx, id, batchSize)
    return Response.json({ success: true, data: result })
  } catch (err) {
    return handleApiError(err)
  }
}
