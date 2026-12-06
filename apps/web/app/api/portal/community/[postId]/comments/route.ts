import { portalCommunityContext, portalCommunityResponse, portalCommunityError } from '@/lib/portal-community'
import { type NextRequest } from 'next/server'
import { createCommunityCommentService } from '@/lib/service-factory'
import { CreateCommentSchema } from '@stuvin/community'


export async function GET(
  req: NextRequest,
  props: { params: Promise<{ postId: string }> },
): Promise<Response> {
  try {
    const { postId } = await props.params
    const ctx = await portalCommunityContext(req, false, postId)

    const service = createCommunityCommentService()
    const comments = await service.listComments(ctx, postId)
    return portalCommunityResponse({ data: comments }, 200)
  } catch (err) {
    return portalCommunityError(err)
  }
}

export async function POST(
  req: NextRequest,
  props: { params: Promise<{ postId: string }> },
): Promise<Response> {
  try {
    const { postId } = await props.params
    const ctx = await portalCommunityContext(req, true, postId)

    const body = await req.json()
    const dto = CreateCommentSchema.strict().parse({ ...body, ...(req.headers.get('idempotency-key') ? { idempotencyKey: req.headers.get('idempotency-key') } : {}) })

    const service = createCommunityCommentService()
    const comment = await service.createComment(ctx, postId, dto)
    return portalCommunityResponse({ data: comment }, 201)
  } catch (err) {
    return portalCommunityError(err)
  }
}
