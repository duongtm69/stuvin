import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createMobilePushService } from '@/lib/service-factory'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user?.id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await params
    const service = createMobilePushService()
    await service.revokeInstallation(session.user.id, id)

    return Response.json({ success: true })
  } catch (error) {
    return handleApiError(error)
  }
}
