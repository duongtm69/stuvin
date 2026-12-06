import { type NextRequest } from 'next/server'
import { networkPassEligibility, networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassC2RequireOrigin } from '@/lib/network-pass-eligibility-api'
import { readNetworkPassC2Body } from '@stuvin/organization/network-pass-eligibility-contract'
type Context = { params: Promise<{ id: string }> }
export async function POST(request: NextRequest, context: Context) {
  try {
    networkPassC2RequireOrigin(request)
    const authority = await networkPassC2Authority(request)
    return networkPassC2Json({ data: await networkPassEligibility.preview(authority, (await context.params).id, await readNetworkPassC2Body(request)) })
  } catch (error) { return networkPassC2ErrorResponse(error) }
}
