import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createEntitlementService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const baseActionSchema = z.object({
  expectedVersion: z.number().int(),
})

const revokeCancelSchema = baseActionSchema.extend({
  idempotencyKey: z.string(),
  reason: z.string(),
  payload: z.any().optional(),
})

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; action: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const ctx = await buildCtx(webCtx.organizationId) // Auth & Permissions
    await requirePermission(ctx.userId, webCtx.organizationId, 'membership.write')

    const { id, action } = await params
    const body = await req.json()

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createEntitlementService(webCtx.organizationId, tx)

      if (action === 'pause') {
        const parsed = baseActionSchema.parse(body)
        return await service.pauseEntitlement(webCtx.organizationId, id, parsed.expectedVersion)
      } else if (action === 'resume') {
        const parsed = baseActionSchema.parse(body)
        return await service.resumeEntitlement(webCtx.organizationId, id, parsed.expectedVersion)
      } else if (action === 'cancel') {
        const parsed = revokeCancelSchema.parse(body)
        return await service.cancelEntitlement(
          webCtx.organizationId, 
          id, 
          parsed.expectedVersion, 
          parsed.idempotencyKey, 
          parsed.reason, 
          parsed.payload
        )
      } else if (action === 'revoke') {
        const parsed = revokeCancelSchema.parse(body)
        return await service.revokeEntitlement(
          webCtx.organizationId, 
          id, 
          parsed.expectedVersion, 
          ctx.userId, 
          parsed.idempotencyKey, 
          parsed.reason, 
          parsed.payload
        )
      } else {
        throw Object.assign(new Error(`Invalid action: ${action}`), { statusCode: 400 })
      }
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    console.error(`API Error in POST /api/entitlements/[id]/[action]:`, err)
    return handleApiError(err)
  }
}
