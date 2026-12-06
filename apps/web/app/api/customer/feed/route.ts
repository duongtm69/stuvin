import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { communityError, communityResponse, discoverCommunityOrganizations, listCustomerCommunity } from '@/lib/customer-community'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return communityResponse({ error: 'Unauthorized', posts: [] }, 401)
    const ids = await discoverCommunityOrganizations(session.user.id, request)
    return communityResponse({ success: true, posts: await listCustomerCommunity(session.user.id, ids) })
  } catch (error) { return communityError(error) }
}
