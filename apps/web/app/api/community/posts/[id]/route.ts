export const dynamic = 'force-dynamic'

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createCommunityPostService } from '@/lib/service-factory'
import { CreatePostRevisionSchema } from '@stuvin/community'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    staffProfileId: session.user.id,
    isStaff: true,
    permissions,
  }
}

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_community_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'community.read')

    const service = createCommunityPostService()
    const post = await service.getPostById(ctx, id)
    return Response.json({ data: post }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(
  req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_community_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'community.write')

    const body = await req.json()
    const dto = CreatePostRevisionSchema.parse(body)

    const service = createCommunityPostService()
    const post = await service.createRevision(ctx, id, dto)
    return Response.json({ data: post }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
