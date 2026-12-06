import { networkPassEligibility, networkPassC2Json, networkPassC2ErrorResponse } from '@/lib/network-pass-eligibility-api'
type Context = { params: Promise<{ token: string }> }
export async function GET(_request: Request, context: Context) {
  try { return networkPassC2Json({ data: await networkPassEligibility.resolvePublicLink((await context.params).token) }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
