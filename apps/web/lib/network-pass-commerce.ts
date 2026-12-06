import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'
import { getCurrencyDecimals } from '@stuvin/finance/money'
import { NetworkPassAgreementService } from '@stuvin/organization/network-pass-agreements'
import { NetworkPassError, type NetworkPassAuthority } from '@stuvin/organization/network-pass-contract'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { hasSameRequestOrigin } from '@/lib/request-origin'
import type { NextRequest } from 'next/server'

export const networkPassAgreements = new NetworkPassAgreementService(prisma, getCurrencyDecimals)

/** Signed server session, not request body/user/issuer fields, supplies authority. */
export async function networkPassAuthority(): Promise<NetworkPassAuthority> {
  const tenant = await requireTenant()
  const requestHeaders = await headers()
  const session = await auth.api.getSession({ headers: requestHeaders })
  if (!session?.user.id || !session.session.id) throw new NetworkPassError('UNAUTHORIZED', 401, 'Unauthorized')
  const expectedOrganization = requestHeaders.get('x-network-pass-workspace')
  const expectedActor = requestHeaders.get('x-network-pass-actor')
  if ((expectedOrganization !== null && expectedOrganization !== tenant.organizationId)
    || (expectedActor !== null && expectedActor !== session.user.id))
    throw new NetworkPassError('NETWORK_PASS_CONTEXT_CHANGED', 409, 'Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại trước khi thao tác.')
  return { organizationId: tenant.organizationId, actorId: session.user.id, sessionId: session.session.id }
}
export function requireNetworkPassOrigin(request: NextRequest) {
  if (!hasSameRequestOrigin(request)) throw new NetworkPassError('NETWORK_PASS_ORIGIN_REQUIRED', 403, 'Yêu cầu phải xuất phát từ cùng studio.')
}
export function handleNetworkPassError(error: unknown) {
  if (error instanceof NetworkPassError) return Response.json({ error: error.message, code: error.code }, { status: error.status })
  return handleApiError(error)
}

/** Called only with a recorded issuer. Legacy ownerOrgId and member ACTIVE are never issuer/consent proof. */
export function networkPassSalePolicy(issuerOrganizationId: string) {
  return { sellerOrganizationId: issuerOrganizationId, revenueRecipientOrganizationId: issuerOrganizationId,
    revenueModel: 'ISSUER_RECEIVES_ALL' as const, partnerSettlement: 'EXTERNAL_BETWEEN_STUDIOS' as const,
    checkoutAvailable: false as const, unavailableReason: 'NETWORK_PASS_CHECKOUT_UNAVAILABLE' as const }
}
export const networkPassPurchaseSchema = z.object({ customerId: z.string().min(1).max(200).optional() }).strict()
