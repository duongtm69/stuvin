import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import { NetworkPassPurchaseService } from '@stuvin/organization/network-pass-purchase'
import { NetworkPassPurchaseError, assertNetworkPurchaseScope, readNetworkPurchaseExpectedHeaders, type NetworkPurchaseScope } from '@stuvin/organization/network-pass-purchase-contract'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const networkPassPurchase = new NetworkPassPurchaseService(prisma)
export function networkPurchaseJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } })
}
export function networkPurchaseErrorResponse(error: unknown) {
  if (error instanceof NetworkPassPurchaseError) return networkPurchaseJson({
    error: error.status >= 500 ? 'Chưa xác nhận được yêu cầu mua thẻ. Vui lòng kiểm tra yêu cầu đã lưu tại STUVIN.' : error.message,
    code: error.code,
  }, error.status)
  // An opaque response preserves recovery uncertainty without printing credentials, SQL or capability URLs.
  return networkPurchaseJson({ error: 'Chưa xác nhận được yêu cầu mua thẻ. Vui lòng kiểm tra lại yêu cầu đã lưu tại STUVIN.', code: 'NETWORK_PURCHASE_UNAVAILABLE' }, 503)
}
export async function networkPurchaseAuthority(request: NextRequest): Promise<NetworkPurchaseScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_SESSION_UNAVAILABLE', 401)
  const tenant = await requireTenant()
  const authority = { issuerOrganizationId: tenant.organizationId, actorId: session.user.id, sessionId: session.session.id }
  assertNetworkPurchaseScope(authority, readNetworkPurchaseExpectedHeaders(request.headers))
  return authority
}
export function requireNetworkPurchaseOrigin(request: NextRequest) {
  if (!hasSameRequestOrigin(request)) throw new NetworkPassPurchaseError('NETWORK_PURCHASE_ORIGIN_REQUIRED', 403)
}
