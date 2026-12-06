import type { NextRequest } from 'next/server'
import { readNetworkPurchaseBody } from '@stuvin/organization/network-pass-purchase-contract'
import { networkPassPurchase, networkPurchaseAuthority, networkPurchaseJson, networkPurchaseErrorResponse, requireNetworkPurchaseOrigin } from '@/lib/network-pass-purchase-api'

export async function POST(request: NextRequest) {
  try {
    requireNetworkPurchaseOrigin(request)
    const authority = await networkPurchaseAuthority(request)
    const body = await readNetworkPurchaseBody(request)
    return networkPurchaseJson({ data: await networkPassPurchase.quote(authority, body) }, 201)
  } catch (error) { return networkPurchaseErrorResponse(error) }
}
