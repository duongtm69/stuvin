import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import { NetworkPassPurchasePolicyService } from '@stuvin/organization/network-pass-purchase-policy'
import { NetworkPassPurchasePolicyError } from '@stuvin/organization/network-pass-purchase-policy-contract'
import { assertNetworkPurchaseScope, readNetworkPurchaseExpectedHeaders, type NetworkPurchaseScope } from '@stuvin/organization/network-pass-purchase-contract'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const networkPassPurchasePolicy = new NetworkPassPurchasePolicyService(prisma)
export function networkPurchasePolicyJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } })
}
export function networkPurchasePolicyErrorResponse(error: unknown) {
  const controlled = error instanceof NetworkPassPurchasePolicyError
  const status = controlled ? error.status : 503
  return networkPurchasePolicyJson({ code: controlled ? error.code : 'NETWORK_PURCHASE_POLICY_UNAVAILABLE',
    error: status >= 500 ? 'Chưa xác nhận được thay đổi chính sách STUVIN. Vui lòng kiểm tra yêu cầu gốc đã lưu.' : 'Không thể thực hiện yêu cầu chính sách STUVIN trong phạm vi hoặc trạng thái hiện tại.' }, status)
}
export async function networkPurchasePolicyAuthority(request: NextRequest): Promise<NetworkPurchaseScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_SESSION_UNAVAILABLE', 401)
  const tenant = await requireTenant()
  const authority = { issuerOrganizationId: tenant.organizationId, actorId: session.user.id, sessionId: session.session.id }
  try { assertNetworkPurchaseScope(authority, readNetworkPurchaseExpectedHeaders(request.headers)) }
  catch { throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_CONTEXT_CHANGED', 409) }
  return authority
}
export function networkPurchasePolicyRequest(request: NextRequest, mutation = false) {
  if (new URL(request.url).search) throw new NetworkPassPurchasePolicyError()
  if (mutation && !hasSameRequestOrigin(request)) throw new NetworkPassPurchasePolicyError('NETWORK_PURCHASE_POLICY_ORIGIN_REQUIRED', 403)
}
