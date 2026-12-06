import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { AppointmentService } from '@stuvin/location'

const holdSchema = z.object({
  holdDurationMinutes: z.number().int().positive().optional(),
  expectedVersion: z.number().int().min(1).optional(),
})

const confirmSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  customPriceAmount: z.number().positive().optional(),
  roomId: z.string().nullable().optional(),
  teacherId: z.string().optional(),
})

const rescheduleSchema = z.object({
  startAt: z.string().min(1),
  durationMinutes: z.number().int().positive().optional(),
  teacherId: z.string().optional(),
  roomId: z.string().nullable().optional(),
  resourceIds: z.array(z.string()).optional(),
  expectedVersion: z.number().int().min(1),
})

const cancelSchema = z.object({
  cancellationReason: z.string().max(255).optional(),
  expectedVersion: z.number().int().min(1).optional(),
})

const declineSchema = z.object({
  reason: z.string().max(255).optional(),
  expectedVersion: z.number().int().min(1).optional(),
})

const genericActionSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
})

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
  { params }: { params: Promise<{ id: string; action: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id, action } = await params

    if (action === 'available-rooms') {
      const result = await withTenantContext(webCtx.organizationId, async (tx) => {
        const service = new AppointmentService(tx as unknown as TenantPrismaClient)
        return service.getAvailableRoomsForAppointment(ctx, id)
      })
      return Response.json({ data: result }, { status: 200 })
    }

    return Response.json({ error: `Unknown GET action: ${action}`, code: 'BAD_REQUEST' }, { status: 400 })
  } catch (error: unknown) {
    return appointmentCatalogErrorResponse(error)
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; action: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id, action } = await params

    let body: unknown = {}
    try {
      body = await req.json()
    } catch {
      // Empty body allowed
    }

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = new AppointmentService(tx as unknown as TenantPrismaClient)
      switch (action) {
        case 'available-rooms': {
          return service.getAvailableRoomsForAppointment(ctx, id)
        }
        case 'hold': {
          const parsed = holdSchema.parse(body)
          return service.holdAppointment(ctx, id, stripUndefined(parsed))
        }
        case 'confirm': {
          const parsed = confirmSchema.parse(body)
          return service.confirmAppointment(ctx, id, stripUndefined(parsed))
        }
        case 'reschedule': {
          const parsed = rescheduleSchema.parse(body)
          return service.rescheduleAppointment(ctx, id, stripUndefined(parsed))
        }
        case 'complete': {
          const parsed = genericActionSchema.parse(body)
          return service.completeAppointment(ctx, id, parsed.expectedVersion)
        }
        case 'cancel': {
          const parsed = cancelSchema.parse(body)
          return service.cancelAppointment(ctx, id, stripUndefined(parsed))
        }
        case 'decline': {
          const parsed = declineSchema.parse(body)
          return service.declineAppointment(ctx, id, parsed.reason, parsed.expectedVersion)
        }
        case 'no-show': {
          const parsed = genericActionSchema.parse(body)
          return service.markNoShow(ctx, id, parsed.expectedVersion)
        }
        default:
          throw new Error(`Unknown action: ${action}`)
      }
    })

    return Response.json({ data: result }, { status: 200 })
  } catch (error: unknown) {
    return appointmentCatalogErrorResponse(error)
  }
}
