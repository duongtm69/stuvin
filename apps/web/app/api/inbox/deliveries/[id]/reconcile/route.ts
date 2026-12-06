import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInboxDeliveryService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import {
  ReconcileDeliverySchema,
  InboxPermissionDeniedError,
} from '@stuvin/inbox'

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
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.reconcile') && !ctx.permissions.includes('inbox.manage')) {
      throw new InboxPermissionDeniedError('inbox.reconcile')
    }

    const body = await req.json()
    const dto = ReconcileDeliverySchema.parse(body)
    const service = createInboxDeliveryService()
    const reconciled = await service.reconcileDelivery(ctx, id, dto.resolution, dto.note)

    return Response.json(reconciled)
  } catch (err) {
    return handleApiError(err)
  }
}
