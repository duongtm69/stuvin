import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { communityError, communityResponse, requireCommunityMutationOrigin, toggleCustomerCommunityReaction } from '@/lib/customer-community'

export const dynamic = 'force-dynamic'
export async function POST(request: NextRequest, props: { params: Promise<{ postId: string }> }): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return communityResponse({ error: 'Unauthorized' }, 401)
    requireCommunityMutationOrigin(request)
    const { postId } = await props.params
    return communityResponse({ success: true, ...await toggleCustomerCommunityReaction(session.user.id, postId, request) })
  } catch (error) { return communityError(error) }
}
