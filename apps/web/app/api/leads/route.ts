import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createLeadService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { CreateLeadSchema } from '@stuvin/marketing'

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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadService(webCtx.organizationId)

    const url = new URL(req.url)
    const pipelineId = url.searchParams.get('pipelineId') || undefined
    const stageId = url.searchParams.get('stageId') || undefined
    const rawStatus = url.searchParams.get('lifecycleStatus')
    const lifecycleStatus = rawStatus === 'OPEN' || rawStatus === 'CONVERTED' || rawStatus === 'LOST' || rawStatus === 'ARCHIVED' ? rawStatus : undefined
    const assigneeStaffProfileId = url.searchParams.get('assigneeStaffProfileId') || undefined
    const search = url.searchParams.get('search') || undefined
    const page = url.searchParams.get('page') ? Number(url.searchParams.get('page')) : 1
    const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 50

    const result = await service.getLeads(ctx, {
      pipelineId,
      stageId,
      lifecycleStatus,
      assigneeStaffProfileId,
      search,
      page,
      limit,
    })

    return Response.json(result)
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadService(webCtx.organizationId)

    const body = await req.json()
    const parsed = CreateLeadSchema.parse(body)

    const lead = await service.createLead(ctx, parsed)
    return Response.json({ data: lead }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
