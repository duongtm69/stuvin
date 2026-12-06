import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createCommunityTierService } from '@/lib/service-factory'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    isStaff: true,
    permissions,
  }
}

export async function DELETE(
  _req: NextRequest,
  props: { params: Promise<{ id: string; grantId: string }> },
): Promise<Response> {
  try {
    const { grantId } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_community_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'community_access_tier.manage')

    const service = createCommunityTierService()
    const grant = await service.revokeGrant(ctx, grantId)
    return Response.json({ data: grant }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
