import { type NextRequest } from 'next/server'
import { networkPassEligibility, networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassC2Mutation, networkPassC2Query } from '@/lib/network-pass-eligibility-api'
import { NetworkPassC2Error } from '@stuvin/organization/network-pass-eligibility-contract'
type Context = { params: Promise<{ id: string }> }
export async function GET(request: NextRequest, context: Context) {
  try {
    const { id } = await context.params, authority = await networkPassC2Authority(request), query = networkPassC2Query(request)
    if (Object.keys(query).some(key => key !== 'linksBeforeVersion')) throw new NetworkPassC2Error()
    const raw = query.linksBeforeVersion
    if (raw !== undefined && !/^[1-9]\d{0,9}$/.test(raw)) throw new NetworkPassC2Error()
    return networkPassC2Json({ data: await networkPassEligibility.workspace(authority, id, raw === undefined ? undefined : Number(raw)) })
  } catch (error) { return networkPassC2ErrorResponse(error) }
}
export async function POST(request: NextRequest, context: Context) {
  try { return networkPassC2Json({ data: await networkPassC2Mutation(request, (await context.params).id, 'SAVE_CONFIG') }) }
  catch (error) { return networkPassC2ErrorResponse(error) }
}
