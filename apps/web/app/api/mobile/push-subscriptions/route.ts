import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { createMobilePushService } from '@/lib/service-factory'
import { z } from 'zod'

const registerPushSchema = z.object({
  installationId: z.string().min(1),
  providerToken: z.string().min(1),
  provider: z.literal('EXPO_PUSH').optional(),
})

export async function POST(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const input = registerPushSchema.parse(body)

    const service = createMobilePushService()
    const subscription = await service.registerPushSubscription({
      userId: session.user.id,
      installationId: input.installationId,
      organizationId: webCtx.organizationId,
      providerToken: input.providerToken,
      provider: input.provider,
    })

    return Response.json({
      subscription: {
        id: subscription.id,
        status: subscription.status,
        provider: subscription.provider,
        lastValidatedAt: subscription.lastValidatedAt,
      },
    })
  } catch (error) {
    return handleApiError(error)
  }
}
