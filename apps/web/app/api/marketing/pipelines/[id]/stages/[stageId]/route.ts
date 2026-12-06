import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createLeadPipelineService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { UpdateStageSchema } from '@stuvin/marketing'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; stageId: string }> },
): Promise<Response> {
  try {
    const { stageId } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadPipelineService(webCtx.organizationId)

    const body = await req.json()
    const parsed = UpdateStageSchema.parse(body)

    const stage = await service.updateStage(ctx, stageId, parsed)
    return Response.json({ data: stage })
  } catch (err) {
    return handleApiError(err)
  }
}
