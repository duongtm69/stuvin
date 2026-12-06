import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createAutomationTriggerService } from '@/lib/service-factory'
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

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_automation_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createAutomationTriggerService(webCtx.organizationId)

    const body = await req.json()
    const result = await service.ingestDomainEvent(ctx, body)
    return Response.json({ success: true, data: result }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
