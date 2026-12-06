import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createMobilePushService } from '@/lib/service-factory'
import { z } from 'zod'

const registerInstallationSchema = z.object({
  platform: z.enum(['IOS', 'ANDROID', 'WEB']),
  installationId: z.string().min(1).optional(),
  appVersion: z.string().min(1).max(50),
  deviceModel: z.string().max(100).optional(),
  osVersion: z.string().max(50).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const input = registerInstallationSchema.parse(body)

    const service = createMobilePushService()
    const installation = await service.registerInstallation({
      userId: session.user.id,
      installationId: input.installationId,
      platform: input.platform,
      appVersion: input.appVersion,
      deviceModel: input.deviceModel,
      osVersion: input.osVersion,
    })

    return Response.json({
      installation: {
        id: installation.id,
        platform: installation.platform,
        appVersion: installation.appVersion,
        status: installation.status,
        lastSeenAt: installation.lastSeenAt,
      },
    })
  } catch (error) {
    return handleApiError(error)
  }
}
