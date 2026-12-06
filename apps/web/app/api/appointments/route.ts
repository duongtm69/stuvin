import {appointmentCatalogErrorResponse} from '@/lib/appointment-catalog-error'
import { setAppointmentCatalogActor, readAppointmentQuoteForBooking } from '@stuvin/location/appointment-quote'
import { type NextRequest } from 'next/server'
import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { z } from 'zod'
import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { stripUndefined } from '@/lib/api-response'
import { auth, ForbiddenError, getUserPermissions } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { AppointmentService, type AppointmentStatus } from '@stuvin/location'
import { STUDIO_SCOPE_HEADERS } from '@/lib/studio-scope-contract'
import { hasSameRequestOrigin } from '@/lib/request-origin'
import { appointmentLocalTime, appointmentStartAt, appointmentTimeIntent } from '@/lib/appointment-time'

const requestAppointmentSchema = z.object({
  catalogQuoteId: z.string().min(1).optional(),
  catalogQuoteHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  offeringId: z.string().min(1),
  teacherId: z.string().min(1),
  locationId: z.string().optional(),
  roomId: z.string().optional(),
  resourceIds: z.array(z.string()).optional(),
  customerId: z.string().min(1).optional(),
  customerProfileId: z.string().min(1).optional(),
  studentId: z.string().min(1).optional(),
  customerName: z.string().trim().min(1).max(200).optional(),
  customerPhone: z.string().trim().max(100).optional(),
  startAt: z.string().min(1),
  durationMinutes: z.number().int().positive().optional(),
  notes: z.string().max(1000).optional(),
  autoConfirm: z.boolean().optional(),
  idempotencyKey: z.string().min(1).max(255).optional(),
})

function storedStaffRequestKey(organizationId: string, requestKey: string) {
  return `staff:${createHash('sha256').update(JSON.stringify([organizationId, requestKey])).digest('hex')}`
}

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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { searchParams } = new URL(req.url)
    const requestKey = searchParams.get('requestKey')
    if (requestKey !== null) {
      z.string().min(1).max(255).parse(requestKey)
      if (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !== webCtx.organizationId || req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== ctx.userId) {
        return Response.json({ error: 'Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại trước khi tiếp tục.', code: 'STUDIO_CONTEXT_CHANGED' }, { status: 409 })
      }
      if (!ctx.permissions.some(permission => ['*', 'org.admin', 'appointment.manage'].includes(permission))) throw new ForbiddenError('appointment.manage')
      const receipt = await withTenantContext(webCtx.organizationId, async tx => {
        const key = storedStaffRequestKey(webCtx.organizationId, requestKey), lock = `staff-appointment-request:${key}`
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`
        const rows = await tx.appointment.findMany({ where: { organizationId: webCtx.organizationId, idempotencyKey: { in: [key, requestKey] } }, take: 2 })
        if (!rows.length) return { state: 'NOT_RECORDED' as const }
        const existing = rows[0]!, snapshot = existing.serviceSnapshot
        const recorded = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.staffRequest : null
        if (rows.length !== 1 || !recorded || typeof recorded !== 'object' || Array.isArray(recorded) || recorded.actorUserId !== ctx.userId) {
          throw Object.assign(new Error('Yêu cầu cần được đối chiếu bởi người thực hiện ban đầu.'), { code: 'IDEMPOTENCY_CONFLICT', statusCode: 409 })
        }
        return { state: 'RECORDED' as const, appointmentId: existing.id, status: existing.status, version: existing.version, removed: existing.deletedAt !== null }
      })
      return Response.json({ data: receipt }, { headers: { 'Cache-Control': 'private, no-store' } })
    }
    const locationId = searchParams.get('locationId') ?? undefined
    const roomId = searchParams.get('roomId') ?? undefined
    const teacherId = searchParams.get('teacherId') ?? undefined
    const studentId = searchParams.get('studentId') ?? undefined
    const customerId = searchParams.get('customerId') ?? undefined
    const offeringId = searchParams.get('offeringId') ?? undefined
    const rawStatus = searchParams.get('status')
    const validStatuses: AppointmentStatus[] = [
      'REQUESTED',
      'HELD',
      'CONFIRMED',
      'COMPLETED',
      'CANCELLED',
      'DECLINED',
      'NO_SHOW',
      'EXPIRED',
    ]
    const status = (rawStatus && validStatuses.includes(rawStatus as AppointmentStatus) ? rawStatus : undefined) as AppointmentStatus | undefined
    const startDate = searchParams.get('startDate') ?? undefined
    const endDate = searchParams.get('endDate') ?? undefined

    const { appointments, timezone } = await withTenantContext(webCtx.organizationId, async (tx) => {
      const organization = await tx.organization.findUnique({ where: { id: webCtx.organizationId }, select: { timezone: true } })
      const service = new AppointmentService(tx as unknown as TenantPrismaClient)
      const appointments = await service.listAppointments(ctx, {
        locationId,
        roomId,
        teacherId,
        studentId,
        customerId,
        offeringId,
        status,
        startDate,
        endDate,
      })
      const quotes=await tx.appointmentCatalogQuote.findMany({where:{organizationId:webCtx.organizationId,id:{in:appointments.flatMap(row=>row.catalogQuoteId?[row.catalogQuoteId]:[])}},select:{id:true,boardId:true,boundAppointmentId:true}})
      return { appointments:appointments.map(appointment=>({...appointment,boardId:quotes.find(quote=>quote.id===appointment.catalogQuoteId&&quote.boundAppointmentId===appointment.id)?.boardId??null})), timezone: organization?.timezone ?? 'Asia/Ho_Chi_Minh' }
    })

    const formatted = appointments.map((apt) => {
      const start = new Date(apt.startAt)
      const end = new Date(apt.endAt)
      const localStart = appointmentLocalTime(start, timezone)
      const date = localStart.date, startTime = localStart.time, endTime = appointmentLocalTime(end, timezone).time
      const primaryResource = apt.resources?.[0]?.resource?.name

      return {
        ...apt,
        customerName: apt.customerProfile?.fullName || 'Khách hàng',
        customerPhone: apt.customerProfile?.phone || '',
        customerProfileId: apt.customerProfile?.id || apt.customerId || undefined,
        serviceName: apt.offering?.name || 'Dịch vụ lịch hẹn',
        teacherName: apt.instructorProfile?.fullName || apt.instructorProfile?.staffProfile?.fullName || 'Huấn luyện viên',
        roomName: apt.room?.name || apt.location?.name || 'Phòng tập',
        resourceName: primaryResource,
        date,
        startTime,
        endTime,
        price: apt.priceAmount?.toFixed(4) ?? null,
        currency: apt.currency,
      }
    })

    return Response.json({ data: formatted, timezone }, { status: 200 })
  } catch (error: unknown) {
    return appointmentCatalogErrorResponse(error)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const body = await req.json()
    const parsed = requestAppointmentSchema.parse(body)

    if (parsed.customerProfileId !== undefined && parsed.studentId !== undefined && parsed.customerProfileId !== parsed.studentId) {
      throw Object.assign(new Error('Appointment participant aliases do not match'), {
        code: 'APPOINTMENT_PARTICIPANT_CONFLICT', statusCode: 422,
      })
    }
    if (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !== webCtx.organizationId || req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== ctx.userId) {
      throw Object.assign(new Error('Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại trước khi tiếp tục.'), { code: 'STUDIO_CONTEXT_CHANGED', statusCode: 409 })
    }
    if (!hasSameRequestOrigin(req)) throw Object.assign(new Error('Yêu cầu không hợp lệ.'), { code: 'ORIGIN_FORBIDDEN', statusCode: 403 })
    if (!ctx.permissions.some(permission => ['*', 'org.admin', 'appointment.manage'].includes(permission))) throw new ForbiddenError('appointment.manage')

    const participantId = parsed.customerProfileId ?? parsed.studentId ?? parsed.customerId
    const buyerId = parsed.customerId ?? (parsed.customerProfileId === undefined ? parsed.studentId : undefined)
    const startIntent = appointmentTimeIntent(parsed.startAt)
    const durationMinutes = parsed.durationMinutes
    const resourceIds = [...new Set(parsed.resourceIds ?? [])].sort()
    const storedRequestKey = parsed.idempotencyKey ? storedStaffRequestKey(webCtx.organizationId, parsed.idempotencyKey) : undefined
    const intentHash = createHash('sha256').update(JSON.stringify({
      version: parsed.catalogQuoteId?2:1, organizationId: ctx.organizationId, actorUserId: ctx.userId,
      offeringId: parsed.offeringId, teacherId: parsed.teacherId, locationId: parsed.locationId || null,
      roomId: parsed.roomId || null, resourceIds, participantId: participantId ?? null, buyerId: buyerId ?? null,
      customerName: participantId === undefined ? parsed.customerName ?? null : null,
      customerPhone: participantId === undefined ? parsed.customerPhone || null : null,
      startAt: startIntent, ...(parsed.catalogQuoteId?{catalogQuoteId:parsed.catalogQuoteId,catalogQuoteHash:parsed.catalogQuoteHash,durationMinutes:parsed.durationMinutes??null}:{durationMinutes:parsed.durationMinutes??60}), notes: parsed.notes ?? null, autoConfirm: parsed.autoConfirm !== false,
    })).digest('hex')

    const finalAppointment = await withTenantContext(webCtx.organizationId, async (tx) => {
      await setAppointmentCatalogActor(tx,{...ctx,actorKind:'STAFF'},'appointment.manage')
      const service = new AppointmentService(tx as unknown as TenantPrismaClient)
      if (parsed.idempotencyKey && storedRequestKey) {
        const lock = `staff-appointment-request:${storedRequestKey}`
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`
        const matches = await tx.appointment.findMany({ where: { organizationId: webCtx.organizationId, idempotencyKey: { in: [storedRequestKey, parsed.idempotencyKey] } }, take: 2 })
        if (matches.length > 1) throw Object.assign(new Error('Yêu cầu cần được đối chiếu trước khi tiếp tục.'), { code: 'IDEMPOTENCY_CONFLICT', statusCode: 409 })
        const existing = matches[0]
        if (existing) {
          const snapshot = existing.serviceSnapshot
          const recorded = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.staffRequest : null
          if (existing.deletedAt || !recorded || typeof recorded !== 'object' || Array.isArray(recorded)
            || recorded.intentHash !== intentHash || recorded.actorUserId !== ctx.userId) {
            throw Object.assign(new Error('Mã yêu cầu đã được dùng cho một ý định hoặc người thực hiện khác.'), { code: 'IDEMPOTENCY_CONFLICT', statusCode: 409 })
          }
          // Replay precedes mutable customer/location lookup, so recovery cannot create an orphan profile.
          return service.getAppointment(ctx, existing.id)
        }
      }

      if(!parsed.catalogQuoteId||!parsed.catalogQuoteHash)throw Object.assign(new Error('Cần báo giá hiện hành trước khi tạo lịch hẹn mới.'),{code:'APPOINTMENT_QUOTE_REQUIRED',statusCode:409})
      let customerProfileId = participantId
      let customerId = buyerId
      if (customerProfileId === undefined && parsed.customerName) {
        const name = parsed.customerName, phone = parsed.customerPhone || null
        const identities = [`name:${name}`, ...(phone ? [`phone:${phone}`] : [])].sort()
        for (const identity of identities) {
          const lock = `staff-appointment-customer:${webCtx.organizationId}:${identity}`
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`
        }
        const candidates = await tx.customerProfile.findMany({
          where: { organizationId: webCtx.organizationId, deletedAt: null, OR: [{ fullName: name }, ...(phone ? [{ phone }] : [])] },
          select: { id: true, phone: true }, take: 2,
        })
        if (candidates.length > 1 || (phone && candidates[0]?.phone && candidates[0].phone !== phone)) {
          throw Object.assign(new Error('Có nhiều hồ sơ hoặc thông tin khách không khớp. Vui lòng chọn đúng khách hàng.'), { code: 'CUSTOMER_IDENTITY_AMBIGUOUS', statusCode: 409 })
        }
        customerProfileId = candidates[0]?.id ?? (await tx.customerProfile.create({
          data: { organizationId: webCtx.organizationId, fullName: name, phone, status: 'ACTIVE' },
        })).id
        customerId ??= customerProfileId
      }

      let locationId = parsed.locationId
      if (!locationId) {
        const location = await tx.location.findFirst({
          where: { organizationId: webCtx.organizationId, deletedAt: null, status: 'ACTIVE' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true },
        })
        if (!location) throw Object.assign(new Error('Studio chưa có địa điểm đang hoạt động.'), { code: 'APPOINTMENT_LOCATION_UNAVAILABLE', statusCode: 422 })
        locationId = location.id
      }
      const organization = await tx.organization.findUnique({ where: { id: webCtx.organizationId }, select: { timezone: true } })
      const startAt = appointmentStartAt(parsed.startAt, organization?.timezone ?? 'Asia/Ho_Chi_Minh')
      const quote=await readAppointmentQuoteForBooking(tx,{...ctx,actorKind:'STAFF'},parsed.catalogQuoteId,parsed.catalogQuoteHash,{offeringId:parsed.offeringId,instructorId:parsed.teacherId,locationId,roomId:parsed.roomId||null,resourceIds,startAt})
      if(durationMinutes!==undefined&&durationMinutes!==quote.durationMinutes)throw Object.assign(new Error('Thời lượng phải khớp báo giá.'),{code:'APPOINTMENT_QUOTE_SELECTION_CONFLICT',statusCode:409})
      const appointment = await service.requestAppointment(ctx, stripUndefined({
        offeringId: parsed.offeringId, teacherId: parsed.teacherId, locationId,
        roomId: parsed.roomId || undefined, resourceIds, customerId, customerProfileId, studentId: parsed.studentId,
        catalogQuoteId:quote.id,catalogQuoteHash:quote.hash,startAt, durationMinutes:quote.durationMinutes, notes: parsed.notes, idempotencyKey: storedRequestKey,
      }))
      if (parsed.idempotencyKey) {
        const snapshot = appointment.serviceSnapshot
        await tx.appointment.update({ where: { id: appointment.id, organizationId: ctx.organizationId }, data: {
          serviceSnapshot: { ...(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {}),
            staffRequest: { version: 1, intentHash, actorUserId: ctx.userId } },
        } })
      }
      if (parsed.autoConfirm !== false) return service.confirmAppointment(ctx, appointment.id, { roomId: parsed.roomId || null })
      return service.getAppointment(ctx, appointment.id)
    })

    return Response.json({ data: finalAppointment }, { status: 201 })
  } catch (error: unknown) {
    const requestStatuses: Record<string, number> = {
      CUSTOMER_IDENTITY_AMBIGUOUS: 409, STUDIO_CONTEXT_CHANGED: 409, ORIGIN_FORBIDDEN: 403,
    }
    if (error instanceof Error && 'code' in error && typeof error.code === 'string' && requestStatuses[error.code]) {
      return Response.json({ error: error.message, code: error.code }, { status: requestStatuses[error.code]!, headers: { 'Cache-Control': 'private, no-store' } })
    }
    return appointmentCatalogErrorResponse(error)
  }
}
