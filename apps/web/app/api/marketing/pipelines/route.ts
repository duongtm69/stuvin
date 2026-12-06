import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createLeadPipelineService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { CreatePipelineSchema } from '@stuvin/marketing'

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

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadPipelineService(webCtx.organizationId)

    let pipelines = await service.getPipelines(ctx)
    if (pipelines.length === 0) {
      const defaultPipe = await service.getOrCreateDefaultPipeline(ctx)
      pipelines = [defaultPipe]
    }
    return Response.json({ data: pipelines })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadPipelineService(webCtx.organizationId)

    const body = await req.json()
    const parsed = CreatePipelineSchema.parse(body)

    const pipeline = await service.createPipeline(ctx, parsed)
    return Response.json({ data: pipeline }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
