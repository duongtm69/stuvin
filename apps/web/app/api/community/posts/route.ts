export const dynamic = 'force-dynamic'

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createCommunityPostService } from '@/lib/service-factory'
import { CreateCommunityPostSchema } from '@stuvin/community'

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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_community_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'community.read')

    const status = req.nextUrl.searchParams.get('status')

    const service = createCommunityPostService()
    const posts = await service.listPosts(ctx, status ? { status } : undefined)
    const mapped = (posts || []).map((p: any) => {
      const rev = p.revisions?.[0]
      return {
        id: p.id,
        organizationId: p.organizationId,
        title: rev?.title || '',
        content: rev?.body || '',
        status: p.status,
        authorId: p.authorStaffProfileId,
        version: p.version,
        reactionsCount: p._count?.reactions || 0,
        commentsCount: p._count?.comments || 0,
        revisions: p.revisions ?? [],
        audiences: p.audiences ?? [],
        _count: p._count ?? { comments: 0, reactions: 0 },
        publishAt: p.publishAt || null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        publishedAt: p.publishedAt || null,
      }
    })
    return Response.json({ data: mapped }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_community_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'community.write')

    const body = await req.json()
    const payload = {
      title: body.title,
      body: body.body || body.content,
      bodyFormat: body.bodyFormat || 'TEXT',
      audiences: Array.isArray(body.audiences) && body.audiences.length > 0
        ? body.audiences
        : [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      timezone: body.timezone || 'Asia/Ho_Chi_Minh',
      publishAt: body.publishAt || null,
    }
    const dto = CreateCommunityPostSchema.parse(payload)

    const service = createCommunityPostService()
    let post = await service.createPostDraft(ctx, dto)
    if (!post) throw new Error('Failed to create post')

    if (body.publishImmediately) {
      post = await service.publishPost(ctx, post.id, post.version)
    }

    const rev = (post as any)?.revisions?.[0]
    const mapped = {
      id: post.id,
      organizationId: post.organizationId,
      title: rev?.title || payload.title,
      content: rev?.body || payload.body,
      status: post.status,
      version: post.version,
      reactionsCount: (post as any)?._count?.reactions || 0,
      commentsCount: (post as any)?._count?.comments || 0,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      publishedAt: post.publishedAt || null,
    }
    return Response.json({ data: mapped }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
