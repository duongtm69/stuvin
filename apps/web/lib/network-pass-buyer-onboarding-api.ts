import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import {
  NetworkPassBuyerOnboardingError,
  NetworkPassBuyerOnboardingService,
} from '@stuvin/organization'
import {
  assertNetworkPurchaseScope,
  readNetworkPurchaseExpectedHeaders,
  type NetworkPurchaseScope,
} from '@stuvin/organization/network-pass-purchase-contract'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const networkPassBuyerOnboarding = new NetworkPassBuyerOnboardingService(prisma)

export function networkBuyerOnboardingJson(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

export function networkBuyerOnboardingErrorResponse(error: unknown) {
  const controlled = error instanceof NetworkPassBuyerOnboardingError
  const status = controlled ? error.status : 503
  return networkBuyerOnboardingJson(
    {
      code: controlled ? error.code : 'NETWORK_BUYER_ONBOARDING_UNAVAILABLE',
      error:
        status >= 500
          ? 'Chưa xác nhận được kích hoạt hồ sơ mua thẻ STUVIN. Vui lòng kiểm tra lại yêu cầu đã lưu.'
          : controlled
            ? error.message
            : 'Chưa thể kích hoạt hồ sơ mua thẻ tại studio phát hành STUVIN.',
    },
    status,
  )
}

export async function networkBuyerOnboardingAuthority(request: NextRequest): Promise<NetworkPurchaseScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) {
    throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_SESSION_UNAVAILABLE', 401)
  }
  const tenant = await requireTenant()
  const scope: NetworkPurchaseScope = {
    issuerOrganizationId: tenant.organizationId,
    actorId: session.user.id,
    sessionId: session.session.id,
  }
  try {
    assertNetworkPurchaseScope(scope, readNetworkPurchaseExpectedHeaders(request.headers))
  } catch {
    throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_CONTEXT_CHANGED', 409)
  }
  return scope
}

export function networkBuyerOnboardingRequest(request: NextRequest, mutation = false) {
  if (new URL(request.url).search) throw new NetworkPassBuyerOnboardingError()
  if (mutation && !hasSameRequestOrigin(request)) {
    throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_ORIGIN_REQUIRED', 403)
  }
}
