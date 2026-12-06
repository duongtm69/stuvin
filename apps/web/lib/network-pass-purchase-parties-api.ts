import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import { NetworkPassPurchasePartyService } from '@stuvin/organization/network-pass-purchase-parties'
import { NetworkPassPurchasePartyError, parseNetworkPurchasePartyQuery } from '@stuvin/organization/network-pass-purchase-parties-contract'
import { assertNetworkPurchaseScope, readNetworkPurchaseExpectedHeaders, type NetworkPurchaseScope } from '@stuvin/organization/network-pass-purchase-contract'
import { requireTenant } from '@/lib/tenant'

export const networkPassPurchaseParties = new NetworkPassPurchasePartyService(prisma)
export function networkPurchasePartiesJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } })
}
export function networkPurchasePartiesErrorResponse(error: unknown) {
  const controlled = error instanceof NetworkPassPurchasePartyError
  return networkPurchasePartiesJson({ code: controlled ? error.code : 'NETWORK_PURCHASE_PARTY_UNAVAILABLE', error: 'Chưa thể xác nhận hồ sơ tại STUVIN. Vui lòng kiểm tra lại phạm vi hiện tại.' }, controlled ? error.status : 503)
}
export async function networkPurchasePartiesAuthority(request: NextRequest): Promise<NetworkPurchaseScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_SESSION_UNAVAILABLE', 401)
  const tenant = await requireTenant(), scope = { issuerOrganizationId: tenant.organizationId, actorId: session.user.id, sessionId: session.session.id }
  try { assertNetworkPurchaseScope(scope, readNetworkPurchaseExpectedHeaders(request.headers)) }
  catch { throw new NetworkPassPurchasePartyError('NETWORK_PURCHASE_PARTY_CONTEXT_CHANGED', 409) }
  return scope
}
export function networkPurchasePartiesQuery(request: NextRequest) { return parseNetworkPurchasePartyQuery(new URL(request.url).searchParams) }
