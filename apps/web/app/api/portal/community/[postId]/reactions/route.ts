import { portalCommunityContext, portalCommunityResponse, portalCommunityError } from '@/lib/portal-community'
import { type NextRequest } from 'next/server'
import { createCommunityReactionService } from '@/lib/service-factory'
import { ToggleReactionSchema } from '@stuvin/community'


export async function GET(
  req: NextRequest,
  props: { params: Promise<{ postId: string }> },
): Promise<Response> {
  try {
    const { postId } = await props.params
    const ctx = await portalCommunityContext(req, false, postId)

    const service = createCommunityReactionService()
    const summary = await service.getReactionSummary(ctx, postId)
    return portalCommunityResponse({ data: summary }, 200)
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
    const dto = ToggleReactionSchema.parse(body)

    const service = createCommunityReactionService()
    const result = await service.toggleReaction(ctx, postId, dto)
    return portalCommunityResponse({ data: result }, 200)
  } catch (err) {
    return portalCommunityError(err)
  }
}
