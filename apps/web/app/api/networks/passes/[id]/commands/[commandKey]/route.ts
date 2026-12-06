import { type NextRequest } from 'next/server'
import { networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassEligibility } from '@/lib/network-pass-eligibility-api'
type Context = { params: Promise<{ id: string; commandKey: string }> }
export async function GET(request: NextRequest, context: Context) {
  try { const { id, commandKey } = await context.params; return networkPassC2Json({ data: await networkPassEligibility.commandStatus(await networkPassC2Authority(request), id, commandKey) }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
