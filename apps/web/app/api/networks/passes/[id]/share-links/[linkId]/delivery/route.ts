import { type NextRequest } from 'next/server'
import { networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassEligibility } from '@/lib/network-pass-eligibility-api'
type Context = { params: Promise<{ id: string; linkId: string }> }
export async function GET(request: NextRequest, context: Context) {
  try { const { id, linkId } = await context.params; return networkPassC2Json({ data: await networkPassEligibility.linkDelivery(await networkPassC2Authority(request), id, linkId) }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
