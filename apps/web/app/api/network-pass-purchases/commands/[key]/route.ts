import type { NextRequest } from 'next/server'
import { NetworkPassPurchaseError } from '@stuvin/organization/network-pass-purchase-contract'
import { networkPassPurchase, networkPurchaseAuthority, networkPurchaseJson, networkPurchaseErrorResponse } from '@/lib/network-pass-purchase-api'

export async function GET(request: NextRequest, context: { params: Promise<{ key: string }> }) {
  try {
    if (request.nextUrl.searchParams.size) throw new NetworkPassPurchaseError()
    const authority = await networkPurchaseAuthority(request)
    return networkPurchaseJson({ data: await networkPassPurchase.recover(authority, (await context.params).key) })
  } catch (error) { return networkPurchaseErrorResponse(error) }
}
