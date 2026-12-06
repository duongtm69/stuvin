import { type NextRequest } from 'next/server'
import { networkPassC2Authority, networkPassC2Json, networkPassC2ErrorResponse, networkPassC2RequireOrigin, networkPassEligibility } from '@/lib/network-pass-eligibility-api'
import { NetworkPassC2Error, readNetworkPassC2Body, parseNetworkPassC2Command } from '@stuvin/organization/network-pass-eligibility-contract'
type Context = { params: Promise<{ id: string; linkId: string }> }
export async function POST(request: NextRequest, context: Context) {
  try {
    networkPassC2RequireOrigin(request)
    const authority = await networkPassC2Authority(request), { id, linkId } = await context.params
    const command = parseNetworkPassC2Command(await readNetworkPassC2Body(request))
    if (command.operation !== 'REVOKE_LINK' || command.linkId !== linkId) throw new NetworkPassC2Error()
    return networkPassC2Json({ data: await networkPassEligibility.execute(authority, id, command) })
  } catch (error) { return networkPassC2ErrorResponse(error) }
}
