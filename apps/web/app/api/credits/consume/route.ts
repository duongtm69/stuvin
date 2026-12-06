import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createCreditService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const consumeSchema = z.object({
  customerId: z.string(),
  amountToConsume: z.number().int().positive(),
  sourceType: z.string(),
  sourceId: z.string(),
  idempotencyKey: z.string(),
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

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'membership.write')

    const body = await req.json()
    const parsed = consumeSchema.parse(body)

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createCreditService(webCtx.organizationId, tx)
      return await service.consumeCredits(
        webCtx.organizationId,
        parsed.customerId,
        parsed.amountToConsume,
        {
          sourceType: parsed.sourceType,
          sourceId: parsed.sourceId,
          idempotencyKey: parsed.idempotencyKey,
          payload: parsed.payload,
        }
      )
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    console.error('API Error in POST /api/credits/consume:', err)
    return handleApiError(err)
  }
}
