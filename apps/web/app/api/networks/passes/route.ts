import type { NextRequest } from 'next/server'
import { networkPassAgreements, networkPassAuthority, requireNetworkPassOrigin, handleNetworkPassError } from '@/lib/network-pass-commerce'

/** C1 administrative catalog. Membership ACTIVE does not grant pass access. */
export async function GET() {
  try {
    const authority = await networkPassAuthority()
    return Response.json({ data: await networkPassAgreements.list(authority), context: { organizationId: authority.organizationId, actorId: authority.actorId } })
  }
  catch (error) { return handleNetworkPassError(error) }
}
export async function POST(request: NextRequest) {
  try {
    requireNetworkPassOrigin(request)
    const result = await networkPassAgreements.create(await networkPassAuthority(), await request.json().catch(() => null))
    return Response.json({ data: result }, { status: result.replayed ? 200 : 201 })
  } catch (error) { return handleNetworkPassError(error) }
}
