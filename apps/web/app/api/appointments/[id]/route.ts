import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { appointmentCatalogErrorResponse } from '@/lib/appointment-catalog-error'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { AppointmentService } from '@stuvin/location'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  const role = (session.user as { role?: string }).role ?? 'MEMBER'
  return {
    organizationId,
    userId: session.user.id,
    sessionId: session.session.id,
    role,
    permissions,
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id } = await params
    const appointment = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = new AppointmentService(tx as unknown as TenantPrismaClient)
      return service.getAppointment(ctx, id)
    })

    return Response.json({ data: appointment }, { status: 200 })
  } catch (error: unknown) {
    return appointmentCatalogErrorResponse(error)
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id } = await params
    const body = await req.json()
    const { status, cancellationReason, roomId, expectedVersion } = body

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = new AppointmentService(tx as unknown as TenantPrismaClient)
      switch (status) {
        case 'COMPLETED':
          return service.completeAppointment(ctx, id, expectedVersion)
        case 'CANCELLED':
          return service.cancelAppointment(ctx, id, { cancellationReason, expectedVersion })
        case 'DECLINED':
          return service.declineAppointment(ctx, id, cancellationReason, expectedVersion)
        case 'CONFIRMED':
          return service.confirmAppointment(ctx, id, { roomId, expectedVersion })
        case 'HELD':
          return service.holdAppointment(ctx, id, { expectedVersion })
        default:
          throw new Error(`Unsupported status transition: ${status}`)
      }
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (error: unknown) {
    return appointmentCatalogErrorResponse(error)
  }
}
