/** App activation changes require current tenant authority and an atomic audit. */
import { type NextRequest } from 'next/server'
import { auth, ForbiddenError, requirePermission, requireSubscriptionPermission, resolvePlatformPermissions } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { resolveApplicationVisibility } from '@/lib/config/application-visibility'
import { APPLICATION_PLAN_RANK, getApplicationMetadata } from '@/lib/config/application-catalog'
import { STUDIO_SCOPE_HEADERS } from '@/lib/studio-scope-contract'
import { hasSameRequestOrigin } from '@/lib/request-origin'

export const dynamic = 'force-dynamic'
const privateHeaders = { 'Cache-Control': 'private, no-store' }
type Params = { params: Promise<{ appId: string }> }

class AppActivationError extends Error {
  constructor(readonly status: number, message: string, readonly details: Record<string, string> = {}) {
    super(message)
  }
}

export async function PATCH(req: NextRequest, { params }: Params): Promise<Response> {
  try {
    if (!hasSameRequestOrigin(req)) {
      throw new AppActivationError(403, 'Yêu cầu thay đổi ứng dụng không hợp lệ.')
    }
    const { appId } = await params
    const action = req.nextUrl.searchParams.get('action') ?? 'activate'
    if (!appId || typeof appId !== 'string' || appId.length > 100) {
      throw new AppActivationError(400, 'Mã ứng dụng không hợp lệ.')
    }
    if (action !== 'activate' && action !== 'deactivate') {
      throw new AppActivationError(400, 'Thao tác ứng dụng không hợp lệ.')
    }
    const session = await auth.api.getSession({ headers: req.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: privateHeaders })
    const tenant = await getTenantContext()
    if (!tenant) throw new AppActivationError(404, 'Studio không tồn tại.')
    const app = getApplicationMetadata(appId)
    if (!app) throw new AppActivationError(404, 'Ứng dụng không tồn tại trong danh mục STUVIN.')
    const organizationId = tenant.organizationId
    const actorId = session.user.id
    if (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !== organizationId || req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== actorId) {
      throw new AppActivationError(409, 'Studio hoặc phiên đăng nhập đã thay đổi. Vui lòng tải lại để đối chiếu.', { code: 'STUDIO_CONTEXT_CHANGED' })
    }
    const active = action === 'activate'

    const result = await withTenantContext(organizationId, async tx => {
      // Configuration commands hold this parent in SHARE mode, so an activation
      // change and its authorization take one order with those commands.
      await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR UPDATE`
      const actors = await tx.$queryRaw<{ id: string; disabledAt: Date | null }[]>`SELECT id,"disabledAt" FROM users WHERE id=${actorId} FOR SHARE`
      if (!actors[0] || actors[0].disabledAt) throw new ForbiddenError('org.settings.write')
      await tx.$queryRaw`SELECT id FROM memberships WHERE "organizationId"=${organizationId} AND "userId"=${actorId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM staff_profiles WHERE "organizationId"=${organizationId} AND "userId"=${actorId} FOR SHARE`
      const platformAuthority = await resolvePlatformPermissions(actorId, tx)
      if (platformAuthority?.permissions.includes('*')) {
        await requireSubscriptionPermission(organizationId, 'org.settings.write', tx)
      } else {
        await requirePermission(actorId, organizationId, 'org.settings.write', tx)
      }
      const organization = await tx.organization.findFirst({
        where: { id: organizationId, deletedAt: null },
        select: { planTier: true },
      })
      if (!organization) throw new AppActivationError(404, 'Studio không tồn tại.')
      if (active && app.comingSoon) {
        throw new AppActivationError(400, `Ứng dụng ${app.name} đang trong lộ trình phát triển.`)
      }
      if (active && APPLICATION_PLAN_RANK[organization.planTier] < APPLICATION_PLAN_RANK[app.requiredPlan]) {
        throw new AppActivationError(402, `Ứng dụng yêu cầu gói ${app.requiredPlan}.`, {
          requiredPlan: app.requiredPlan, currentPlan: organization.planTier,
        })
      }
      const existing = await tx.appActivation.findUnique({
        where: { organizationId_appId: { organizationId, appId } },
      })
      const previousActive = resolveApplicationVisibility(existing ? [existing] : [])[appId] ?? false
      if (existing && previousActive === active) {
        return { success: true, organizationId, viewerUserId: actorId, appId, status: active ? 'ACTIVE' : 'INACTIVE', changed: false }
      }
      const now = new Date()
      const activation = await tx.appActivation.upsert({
        where: { organizationId_appId: { organizationId, appId } },
        create: {
          organizationId, appId, activatedBy: actorId,
          ...(active ? {} : { deactivatedAt: now, deactivatedBy: actorId }),
        },
        update: active
          ? { deactivatedAt: null, deactivatedBy: null, activatedAt: now, activatedBy: actorId }
          : { deactivatedAt: now, deactivatedBy: actorId },
      })
      await tx.auditLogBusiness.create({
        data: {
          organizationId, actorId, entity: 'AppActivation', entityId: activation.id,
          action: active ? 'APP_ACTIVATED' : 'APP_DEACTIVATED',
          metadata: { appId, previousActive, active, explicitRecordCreated: !existing },
        },
      })
      return { success: true, organizationId, viewerUserId: actorId, appId, status: active ? 'ACTIVE' : 'INACTIVE', changed: previousActive !== active }
    })
    return Response.json(result, { headers: privateHeaders })
  } catch (error) {
    if (error instanceof AppActivationError) {
      return Response.json({ error: error.message, ...error.details }, { status: error.status, headers: privateHeaders })
    }
    const response = handleApiError(error)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
}
