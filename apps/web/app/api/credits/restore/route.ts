import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createCreditService } from '@/lib/service-factory'
import { z } from 'zod'

const restoreSchema = z.object({
  customerId: z.string(),
  originalIdempotencyKeyPrefix: z.string(),
  reversalIdempotencyKey: z.string(),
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

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await buildCtx(webCtx.organizationId)

    const body = await req.json()
    const parsed = restoreSchema.parse(body)

    const service = createCreditService(webCtx.organizationId)
    const result = await service.reverseCredits(
      webCtx.organizationId,
      parsed.customerId,
      parsed.originalIdempotencyKeyPrefix,
      parsed.reversalIdempotencyKey,
      parsed.reason,
      parsed.payload
    )

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    console.error('API Error in POST /api/credits/restore:', err)
    return handleApiError(err)
  }
}
