import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission, getUserPermissions, ForbiddenError } from '@stuvin/auth'
import { createLoyaltyService } from '@/lib/service-factory'
import { updateProgramSchema } from '@stuvin/loyalty'

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    if (!permissions.includes('org.settings.read') && !permissions.includes('customer.read')) {
      throw new ForbiddenError('org.settings.read')
    }

    const service = createLoyaltyService()
    const program = await service.getOrCreateProgram(webCtx.organizationId)
    return Response.json({ data: program }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PUT(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'org.settings.write')

    const body = await req.json()
    const input = updateProgramSchema.parse(body)

    const service = createLoyaltyService()
    const updated = await service.updateProgram(webCtx.organizationId, input)
    return Response.json({ data: updated }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
