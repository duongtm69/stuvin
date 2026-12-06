import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createEntitlementService } from '@/lib/service-factory'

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

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; freezeId: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await buildCtx(webCtx.organizationId)

    const { freezeId } = await params
    const service = createEntitlementService(webCtx.organizationId)
    const result = await service.unfreezeMembership(webCtx.organizationId, freezeId)

    return Response.json(result, { status: 200 })
  } catch (err) {
    console.error('API Error in DELETE /api/entitlements/[id]/freeze/[freezeId]:', err)
    return handleApiError(err)
  }
}
