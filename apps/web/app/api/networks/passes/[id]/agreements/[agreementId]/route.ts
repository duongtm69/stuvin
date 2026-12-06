import type { NextRequest } from 'next/server'
import { networkPassAgreements, networkPassAuthority, requireNetworkPassOrigin, handleNetworkPassError } from '@/lib/network-pass-commerce'
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; agreementId: string }> }) {
  try {
    requireNetworkPassOrigin(request)
    const { id, agreementId } = await params
    return Response.json({ data: await networkPassAgreements.decide(await networkPassAuthority(), id, agreementId, await request.json().catch(() => null)) })
  } catch (error) { return handleNetworkPassError(error) }
}
