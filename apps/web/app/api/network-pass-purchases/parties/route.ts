import type { NextRequest } from 'next/server'
import { networkPassPurchaseParties, networkPurchasePartiesAuthority, networkPurchasePartiesQuery, networkPurchasePartiesJson, networkPurchasePartiesErrorResponse } from '@/lib/network-pass-purchase-parties-api'
export async function GET(request: NextRequest) {
  try {
    const query = networkPurchasePartiesQuery(request), scope = await networkPurchasePartiesAuthority(request)
    return networkPurchasePartiesJson({ data: await networkPassPurchaseParties.buyers(scope, query) })
  } catch (error) { return networkPurchasePartiesErrorResponse(error) }
}
