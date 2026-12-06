import { type NextRequest } from 'next/server'
import { networkPassEligibility, networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassC2Query } from '@/lib/network-pass-eligibility-api'
type Context = { params: Promise<{ id: string }> }
export async function GET(request: NextRequest, context: Context) {
  try { return networkPassC2Json({ data: await networkPassEligibility.catalogPage(await networkPassC2Authority(request), (await context.params).id, networkPassC2Query(request)) }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
