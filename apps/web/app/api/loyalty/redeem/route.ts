import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, ForbiddenError } from '@stuvin/auth'
import { createLoyaltyService } from '@/lib/service-factory'
import { redeemPointsSchema } from '@stuvin/loyalty'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    if (!permissions.includes('pos.write') && !permissions.includes('customer.manage')) {
      throw new ForbiddenError('customer.manage')
    }

    const body = await req.json()
    const { credits, idempotencyKey, customerId } = body

    if (!customerId) {
      return Response.json({ error: 'customerId is required' }, { status: 400 })
    }

    const validated = redeemPointsSchema.parse({ credits, idempotencyKey })
    const service = createLoyaltyService()
    const result = await service.redeemPoints({
      organizationId: webCtx.organizationId,
      customerId,
      credits: validated.credits,
      idempotencyKey: validated.idempotencyKey,
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
