import type { NextRequest } from 'next/server'
import { readNetworkPurchasePolicyBody } from '@stuvin/organization/network-pass-purchase-policy-contract'
import { networkPassPurchasePolicy, networkPurchasePolicyAuthority, networkPurchasePolicyRequest, networkPurchasePolicyJson, networkPurchasePolicyErrorResponse } from '@/lib/network-pass-purchase-policy-api'
type Context = { params: Promise<{ id: string }> }
export async function GET(request: NextRequest, context: Context) {
  try { networkPurchasePolicyRequest(request); return networkPurchasePolicyJson({ data: await networkPassPurchasePolicy.current(await networkPurchasePolicyAuthority(request), (await context.params).id) }) }
  catch (error) { return networkPurchasePolicyErrorResponse(error) }
}
export async function POST(request: NextRequest, context: Context) {
  try {
    networkPurchasePolicyRequest(request, true)
    const authority = await networkPurchasePolicyAuthority(request), body = await readNetworkPurchasePolicyBody(request)
    return networkPurchasePolicyJson({ data: await networkPassPurchasePolicy.configure(authority, (await context.params).id, body) })
  } catch (error) { return networkPurchasePolicyErrorResponse(error) }
}
