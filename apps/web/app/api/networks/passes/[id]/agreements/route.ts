import type { NextRequest } from 'next/server'
import { networkPassAgreements, networkPassAuthority, requireNetworkPassOrigin, handleNetworkPassError } from '@/lib/network-pass-commerce'
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return Response.json({ data: await networkPassAgreements.agreements(await networkPassAuthority(), (await params).id) }) }
  catch (error) { return handleNetworkPassError(error) }
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireNetworkPassOrigin(request)
    const result = await networkPassAgreements.invite(await networkPassAuthority(), (await params).id, await request.json().catch(() => null))
    return Response.json({ data: result }, { status: result.replayed ? 200 : 201 })
  } catch (error) { return handleNetworkPassError(error) }
}
