import { portalCommunityContext, portalCommunityResponse, portalCommunityError, visiblePortalAttachments } from '@/lib/portal-community'
import { type NextRequest } from 'next/server'
import { createCommunityFeedService } from '@/lib/service-factory'


export async function GET(
  req: NextRequest,
  props: { params: Promise<{ postId: string }> },
): Promise<Response> {
  try {
    const { postId } = await props.params
    const ctx = await portalCommunityContext(req, false, postId)

    const service = createCommunityFeedService()
    const post = await service.getPostDetail(ctx, postId)
    if (!post) return portalCommunityResponse({ error: 'Resource not found' }, 404)
    post.attachments = await visiblePortalAttachments(ctx, postId, post.attachments)
    return portalCommunityResponse({ data: post }, 200)
  } catch (err) {
    return portalCommunityError(err)
  }
}
