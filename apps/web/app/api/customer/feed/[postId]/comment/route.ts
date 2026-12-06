import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { addCustomerCommunityComment, communityError, communityResponse, requireCommunityMutationOrigin } from '@/lib/customer-community'

export const dynamic = 'force-dynamic'
const input = z.object({ content: z.string().trim().min(1).max(5000) }).strict()
export async function POST(request: NextRequest, props: { params: Promise<{ postId: string }> }): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return communityResponse({ error: 'Unauthorized' }, 401)
    requireCommunityMutationOrigin(request)
    const parsed = input.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return communityResponse({ error: 'Nội dung bình luận không hợp lệ.' }, 400)
    const { postId } = await props.params
    return communityResponse({ success: true, ...await addCustomerCommunityComment(session.user.id, postId, parsed.data.content, request) })
  } catch (error) { return communityError(error) }
}
