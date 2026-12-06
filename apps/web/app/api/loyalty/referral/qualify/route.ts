import { type NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { createReferralService } from '@/lib/service-factory'
import { qualifyReferralSchema } from '@stuvin/loyalty'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const body = await req.json()
    const validated = qualifyReferralSchema.parse(body)

    const service = createReferralService()
    const result = await service.qualifyReferral({
      organizationId: webCtx.organizationId,
      referralCode: validated.referralCode,
      newCustomerId: validated.newCustomerId,
      idempotencyKey: validated.idempotencyKey,
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
