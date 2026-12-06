import type { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import {
  NetworkPassLifecycleProtocolError,
  networkPassLifecycleService,
  type NetworkPassC4Channel,
  type NetworkPassC6TargetServiceDescriptor,
  type NetworkPassC7RefundPolicyMode,
  type NetworkPassLifecycleScope,
} from '@stuvin/organization'
import { requireTenant } from '@/lib/tenant'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export function networkPassLifecycleJson(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

export function networkPassLifecycleErrorResponse(error: unknown) {
  if (error instanceof NetworkPassLifecycleProtocolError) {
    return networkPassLifecycleJson(
      {
        code: error.code,
        error: error.message,
      },
      error.status,
    )
  }
  const message = error instanceof Error ? error.message : ''
  if (message.includes('Forbidden') || message.includes('permission')) {
    return networkPassLifecycleJson(
      {
        code: 'NETWORK_LIFECYCLE_FORBIDDEN',
        error: 'Tài khoản không có quyền thực hiện thao tác vòng đời thẻ liên studio tại STUVIN.',
      },
      403,
    )
  }
  return networkPassLifecycleJson(
    {
      code: 'NETWORK_LIFECYCLE_UNAVAILABLE',
      error: 'Không thể xử lý yêu cầu vòng đời thẻ liên studio tại STUVIN.',
    },
    503,
  )
}

export async function networkPassLifecycleAuthority(
  request: NextRequest,
  permission: 'org.settings.read' | 'org.settings.write' = 'org.settings.write',
): Promise<NetworkPassLifecycleScope> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_LIFECYCLE_SESSION_UNAVAILABLE', 401)
  }
  const tenant = await requireTenant()
  await requirePermission(session.user.id, tenant.organizationId, permission)
  const expectedOrg = request.headers.get('x-stuvin-expected-organization-id')
  const expectedUser =
    request.headers.get('x-stuvin-expected-user-id') ??
    request.headers.get('x-stuvin-expected-actor-id')
  const expectedSession = request.headers.get('x-stuvin-expected-session-id')

  if (
    (expectedOrg && expectedOrg !== tenant.organizationId) ||
    (expectedUser && expectedUser !== session.user.id) ||
    (expectedSession && expectedSession !== session.session.id)
  ) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_LIFECYCLE_CONTEXT_CHANGED', 409)
  }

  return {
    organizationId: tenant.organizationId,
    actorId: session.user.id,
    sessionId: session.session.id,
  }
}

export async function handleGetNetworkPassLifecycleReport(request: NextRequest) {
  try {
    const scope = await networkPassLifecycleAuthority(request, 'org.settings.read')
    const report = await networkPassLifecycleService.getReconciliationReport(scope)
    return networkPassLifecycleJson({ data: report })
  } catch (error) {
    return networkPassLifecycleErrorResponse(error)
  }
}

export async function handlePostNetworkPassLifecycleCommand(request: NextRequest) {
  try {
    if (!hasSameRequestOrigin(request)) {
      throw new NetworkPassLifecycleProtocolError('NETWORK_LIFECYCLE_ORIGIN_REQUIRED', 403)
    }
    const scope = await networkPassLifecycleAuthority(request, 'org.settings.write')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || body.confirmed !== true || typeof body.commandKey !== 'string') {
      throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_INPUT_INVALID', 400)
    }

    const operation = String(body.operation ?? '')
    const commandKey = body.commandKey.trim()
    const purchaseCommandId = String(body.purchaseCommandId ?? '').trim()
    if (!commandKey || !purchaseCommandId) {
      throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_INPUT_INVALID', 400)
    }

    if (operation === 'SETTLE_PAYMENT') {
      const result = await networkPassLifecycleService.settlePayment({
        commandKey,
        confirmed: true,
        expectedScope: scope,
        purchaseCommandId,
        channel: String(body.channel ?? 'ISSUER_MANUAL_ATTESTATION_V1') as NetworkPassC4Channel,
        providerEventId: String(body.providerEventId ?? commandKey),
        receivedAmount: String(body.receivedAmount ?? '0.0000'),
        currency: String(body.currency ?? 'USD'),
        signatureVerified: body.signatureVerified !== false,
        providerCertified: Boolean(body.providerCertified),
        manualMethod:
          body.manualMethod === 'CASH' || body.manualMethod === 'BANK_TRANSFER_MANUAL'
            ? body.manualMethod
            : null,
      })
      return networkPassLifecycleJson({ data: result })
    }

    if (operation === 'ACTIVATE_HOLDER') {
      const result = await networkPassLifecycleService.activateHolder({
        commandKey,
        confirmed: true,
        expectedScope: scope,
        purchaseCommandId,
      })
      return networkPassLifecycleJson({ data: result })
    }

    if (operation === 'REDEEM_CREDIT') {
      const service = body.service as NetworkPassC6TargetServiceDescriptor | undefined
      if (!service || typeof service !== 'object') {
        throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_INPUT_INVALID', 400)
      }
      const result = await networkPassLifecycleService.redeemCredit({
        commandKey,
        confirmed: true,
        expectedScope: scope,
        issuerOrganizationId: String(body.issuerOrganizationId ?? scope.organizationId),
        purchaseCommandId,
        service,
        currentEnrolledCount: Number(body.currentEnrolledCount ?? 0),
        bookingRequestedAt:
          typeof body.bookingRequestedAt === 'string' ? body.bookingRequestedAt : undefined,
      })
      return networkPassLifecycleJson({ data: result })
    }

    if (operation === 'RESTORE_CREDIT') {
      const result = await networkPassLifecycleService.restoreCredit({
        commandKey,
        confirmed: true,
        expectedScope: scope,
        issuerOrganizationId: String(body.issuerOrganizationId ?? scope.organizationId),
        purchaseCommandId,
        redemptionCommandKey: String(body.redemptionCommandKey ?? ''),
        cancelledAt: typeof body.cancelledAt === 'string' ? body.cancelledAt : undefined,
        cancelledByStudio: Boolean(body.cancelledByStudio),
      })
      return networkPassLifecycleJson({ data: result })
    }

    if (operation === 'REFUND_PASS') {
      const result = await networkPassLifecycleService.refundPass({
        commandKey,
        confirmed: true,
        expectedScope: scope,
        purchaseCommandId,
        policyMode: String(body.policyMode ?? 'PRORATED_REMAINING_CREDITS') as NetworkPassC7RefundPolicyMode,
        reason: String(body.reason ?? 'Hoàn tiền thẻ liên studio tại STUVIN'),
      })
      return networkPassLifecycleJson({ data: result })
    }

    throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_OPERATION_UNKNOWN', 400)
  } catch (error) {
    return networkPassLifecycleErrorResponse(error)
  }
}
