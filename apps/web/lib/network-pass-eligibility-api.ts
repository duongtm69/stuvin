import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import { NetworkPassEligibilityService } from '@stuvin/organization/network-pass-eligibility'
import { networkPassLinkVaultFromEnvironment } from '@stuvin/organization/network-pass-link-vault'
import { NetworkPassC2Error, assertNetworkPassC2ExpectedScope, readNetworkPassC2Body,
  type NetworkPassC2Authority, type NetworkPassC2Operation } from '@stuvin/organization/network-pass-eligibility-contract'
import { networkPassC2DefinitiveRejectionCode } from '@stuvin/organization/network-pass-eligibility-disposition'
import { readNetworkPassC2ExpectedHeaders } from '@stuvin/organization/network-pass-eligibility-http'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

// Keyring parsing is lazy: workspace/catalog reads do not require token-delivery keys.
export const networkPassEligibility = new NetworkPassEligibilityService(prisma, () => networkPassLinkVaultFromEnvironment(process.env))

export function networkPassC2Json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } })
}
export function networkPassC2ErrorResponse(error: unknown) {
  if (error instanceof NetworkPassC2Error) return networkPassC2Json({ error: error.message, code: error.code,
    definitiveRejection: networkPassC2DefinitiveRejectionCode(error.status, error.code) }, error.status)
  // No message/stack: either can contain SQL or a capability URL.
  console.error('[NetworkPassC2] Request failed', { name: error instanceof Error ? error.name : 'unknown' })
  return networkPassC2Json({ error: 'Chưa hoàn tất thao tác. Vui lòng kiểm tra yêu cầu đã lưu.', code: 'NETWORK_PASS_C2_UNAVAILABLE', definitiveRejection: false }, 503)
}
export async function networkPassC2Authority(request: NextRequest): Promise<NetworkPassC2Authority> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) throw new NetworkPassC2Error('NETWORK_PASS_C2_SESSION_UNAVAILABLE', 401, 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
  const tenant = await requireTenant()
  const authority = { organizationId: tenant.organizationId, actorId: session.user.id, sessionId: session.session.id }
  assertNetworkPassC2ExpectedScope(authority, readNetworkPassC2ExpectedHeaders(request.headers))
  return authority
}
export function networkPassC2Query(request: NextRequest): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [key, value] of request.nextUrl.searchParams) {
    if (Object.hasOwn(values, key)) throw new NetworkPassC2Error()
    values[key] = value
  }
  return values
}
export async function networkPassC2Mutation(request: NextRequest, passId: string, operation: NetworkPassC2Operation) {
  if (!hasSameRequestOrigin(request)) throw new NetworkPassC2Error('NETWORK_PASS_C2_ORIGIN_REQUIRED', 403, 'Yêu cầu phải xuất phát từ cùng studio.')
  const authority = await networkPassC2Authority(request)
  const raw = await readNetworkPassC2Body(request)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !('operation' in raw) || raw.operation !== operation) throw new NetworkPassC2Error()
  return networkPassEligibility.execute(authority, passId, raw)
}
export function networkPassC2RequireOrigin(request: NextRequest) {
  if (!hasSameRequestOrigin(request)) throw new NetworkPassC2Error('NETWORK_PASS_C2_ORIGIN_REQUIRED', 403, 'Yêu cầu phải xuất phát từ cùng studio.')
}
