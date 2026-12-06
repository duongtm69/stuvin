import type { NextRequest } from 'next/server'
import { networkPassAgreements, networkPassAuthority, handleNetworkPassError } from '@/lib/network-pass-commerce'

export async function GET(request: NextRequest) {
  try {
    const authority = await networkPassAuthority()
    return Response.json({ data: await networkPassAgreements.partnerDirectory(authority, request.nextUrl.searchParams.get('q')) })
  } catch (error) { return handleNetworkPassError(error) }
}
