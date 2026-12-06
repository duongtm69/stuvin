import type { NextRequest } from 'next/server'
import { networkPassPurchasePolicy, networkPurchasePolicyAuthority, networkPurchasePolicyRequest, networkPurchasePolicyJson, networkPurchasePolicyErrorResponse } from '@/lib/network-pass-purchase-policy-api'
type Context = { params: Promise<{ id: string; commandKey: string }> }
export async function GET(request: NextRequest, context: Context) {
  try {
    networkPurchasePolicyRequest(request)
    const authority = await networkPurchasePolicyAuthority(request), { id, commandKey } = await context.params
    return networkPurchasePolicyJson({ data: await networkPassPurchasePolicy.recover(authority, id, commandKey) })
  } catch (error) { return networkPurchasePolicyErrorResponse(error) }
}
