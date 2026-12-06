import type { NextRequest } from 'next/server'
import { networkPassPurchaseParties, networkPurchasePartiesAuthority, networkPurchasePartiesQuery, networkPurchasePartiesJson, networkPurchasePartiesErrorResponse } from '@/lib/network-pass-purchase-parties-api'
type Context = { params: Promise<{ buyerId: string }> }
export async function GET(request: NextRequest, context: Context) {
  try {
    const query = networkPurchasePartiesQuery(request), scope = await networkPurchasePartiesAuthority(request)
    return networkPurchasePartiesJson({ data: await networkPassPurchaseParties.beneficiaries(scope, (await context.params).buyerId, query) })
  } catch (error) { return networkPurchasePartiesErrorResponse(error) }
}
