import type { NextRequest } from 'next/server'
import { NetworkPassError } from '@stuvin/organization/network-pass-contract'
import { networkPassAgreements, networkPassAuthority, handleNetworkPassError } from '@/lib/network-pass-commerce'
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const partner = request.nextUrl.searchParams.get('partnerOrganizationId')
    if (!partner?.trim() || partner.length > 200) throw new NetworkPassError('NETWORK_PASS_PARTNER_INVALID', 400, 'Thiếu studio đối tác hợp lệ.')
    return Response.json({ data: await networkPassAgreements.previewTerms(await networkPassAuthority(), (await params).id, partner) })
  } catch (error) { return handleNetworkPassError(error) }
}
