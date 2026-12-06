/**
 * GET    /api/teachers/:id  — get instructor
 * PATCH  /api/teachers/:id  — update instructor
 * DELETE /api/teachers/:id  — delete (soft) instructor
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth, decrementUsage } from '@stuvin/auth'
import { withTenantContext, Prisma } from '@stuvin/db'
import { AppointmentBoardConfigurationService } from '@stuvin/location/appointment-board-configuration'
import { appointmentBoardErrorResponse } from '@/lib/appointment-board-api'
import { lockAppointmentSession } from '@stuvin/location/appointment-quote'
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract'

type Params = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: Params): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401,headers:{'Cache-Control':'private, no-store'} })
    const expected=[req.headers.get('x-stuvin-expected-organization-id'),req.headers.get('x-stuvin-expected-user-id'),req.headers.get('x-stuvin-expected-session-id')]
    if(expected.some(value=>value!==null)&&(expected[0]!==webCtx.organizationId||expected[1]!==session.user.id||expected[2]!==session.session.id))return Response.json({error:'Studio hoặc phiên làm việc đã thay đổi. Vui lòng tải lại.',code:'STUDIO_CONTEXT_CHANGED'},{status:409,headers:{'Cache-Control':'private, no-store'}})

    await requirePermission(session.user.id, webCtx.organizationId, 'team.read')

    return await withTenantContext(webCtx.organizationId, async (tx) => {
    const actor={organizationId:webCtx.organizationId,userId:session.user.id,sessionId:session.session.id,actorKind:'STAFF' as const}
    await lockAppointmentSession(tx,actor)
    const [organization]=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM public.organizations WHERE id=${webCtx.organizationId} AND "deletedAt" IS NULL FOR SHARE`
    if(!organization)throw new AppointmentCatalogError('APPOINTMENT_CATALOG_ORGANIZATION_UNAVAILABLE',403,'Studio không còn khả dụng.')
    const [membership]=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM public.memberships WHERE "organizationId"=${webCtx.organizationId} AND "userId"=${session.user.id} AND "deletedAt" IS NULL FOR SHARE`
    if(!membership)throw new AppointmentCatalogError('APPOINTMENT_CATALOG_MEMBERSHIP_UNAVAILABLE',403,'Quyền truy cập studio không còn hợp lệ.')
    await requirePermission(session.user.id,webCtx.organizationId,'team.read',tx)
    const instructor = await tx.instructorProfile.findFirst({
      where: { id, organizationId: webCtx.organizationId, deletedAt: null },
      include: {
        staffProfile: true,
        user: true,
        payRates: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      },
    })

    if (!instructor) {
      return Response.json({ error: 'Instructor not found' }, { status: 404,headers:{'Cache-Control':'private, no-store'} })
    }

    // Team-only staff can still view the teacher profile. Appointment data has its own live authority.
    let appointmentPanelReadable=false
    let assignedBoards:Array<{id:string;name:string;color:string;payRate:null}>=[]
    await tx.$executeRawUnsafe('SAVEPOINT teacher_appointment_panel')
    try{
      assignedBoards=await new AppointmentBoardConfigurationService().assignedWithinTransaction(tx,actor,instructor.id)
      appointmentPanelReadable=true
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT teacher_appointment_panel')
    }catch(error){
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT teacher_appointment_panel')
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT teacher_appointment_panel')
      const denial=appointmentBoardErrorResponse(error),body=await denial.json() as {code?:string}
      if(denial.status!==403||!['APPOINTMENT_CATALOG_PERMISSION_REQUIRED','APPOINTMENT_CATALOG_FEATURE_DISABLED','FEATURE_DISABLED'].includes(body.code??''))throw error
    }

    const defaultRate = instructor.payRates[0]?.amount ?? null
    const defaultRateType = instructor.payRates[0]?.type ?? null

    // Schedules where this instructor is host
    const schedules = await tx.classSchedule.findMany({
      where: { organizationId: webCtx.organizationId, instructorProfileId: instructor.id, deletedAt: null },
      include: { location: true },
      orderBy: { startAt: 'desc' },
    })

    // Class template default pay rates
    const classTemplatePayRates = schedules.map((s) => ({
      id: s.id,
      name: s.name,
      classType: s.classType,
      payRate: s.payRateAmount !== null
        ? `${Number(s.payRateAmount).toLocaleString('vi-VN')} ₫`
        : defaultRate !== null
          ? `${Number(defaultRate).toLocaleString('vi-VN')} ₫/${defaultRateType === 'PER_CLASS' ? 'class' : 'hour'}`
          : '—',
      maxCapacity: s.maxCapacity,
      locationName: s.location?.name ?? null,
    }))

    // Eligibility has no persisted rule yet. Do not claim every studio class is eligible.
    const substitutionEligibleClasses: [] = []

    // Class sessions
    const scheduleIds = schedules.map((s) => s.id)
    const now = new Date()
    const sessions = await tx.classSession.findMany({
      where: {
        organizationId: webCtx.organizationId,
        deletedAt: null,
        OR: [
          { classScheduleId: { in: scheduleIds } },
          { overrideInstructorProfileId: instructor.id },
        ],
      },
      include: {
        enrollments: { where: { status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED'] }, deletedAt: null } },
      },
      orderBy: { startsAt: 'asc' },
    })

    const sessionSchedules = await tx.classSchedule.findMany({
      where: {
        organizationId: webCtx.organizationId,
        deletedAt: null,
        id: { in: [...new Set(sessions.map((session) => session.classScheduleId))] },
      },
      include: { location: true },
    })
    const scheduleMap = new Map(sessionSchedules.map((schedule) => [schedule.id, schedule]))
    const upcomingSessions = []
    const pastSessions = []

    for (const s of sessions) {
      const parent = scheduleMap.get(s.classScheduleId)
      if (!parent) continue
      const item = {
        id: s.id,
        scheduleId: s.classScheduleId,
        name: parent.name,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        locationName: parent.location?.name ?? null,
        capacity: parent.maxCapacity,
        enrolledCount: s.enrollments.length,
        isRecurring: Boolean(parent.recurringRule),
        classType: parent.classType,
      }
      if (new Date(s.startsAt) >= now) {
        upcomingSessions.push(item)
      } else {
        pastSessions.push(item)
      }
    }

    // Appointments
    const appointments = appointmentPanelReadable ? await tx.appointment.findMany({
      where: { organizationId: webCtx.organizationId, instructorProfileId: instructor.id, deletedAt: null },
      include: {
        offering: true,
        location: true,
        customerProfile: true,
      },
      orderBy: { startAt: 'asc' },
    }) : []
    const quoteIds=appointments.flatMap(row=>row.catalogQuoteId?[row.catalogQuoteId]:[])
    const quoteBoards=appointmentPanelReadable&&quoteIds.length?await tx.appointmentCatalogQuote.findMany({where:{organizationId:webCtx.organizationId,id:{in:quoteIds}},select:{id:true,boardId:true}}):[]
    const boardIds=[...new Set(quoteBoards.flatMap(row=>row.boardId?[row.boardId]:[]))]
    const reservationBoards=appointmentPanelReadable&&boardIds.length?await tx.appointmentBoard.findMany({where:{organizationId:webCtx.organizationId,id:{in:boardIds}},select:{id:true,name:true,color:true}}):[]
    const quoteBoardMap=new Map(quoteBoards.map(row=>[row.id,row.boardId]))
    const reservationBoardMap=new Map(reservationBoards.map(row=>[row.id,row]))

    const upcomingAppointments = []
    const pastAppointments = []

    for (const a of appointments) {
      const matchingBoard=reservationBoardMap.get(quoteBoardMap.get(a.catalogQuoteId??'')??'')
      const item = {
        id: a.id,
        title: a.offering?.name ?? null,
        startAt: a.startAt.toISOString(),
        endAt: a.endAt.toISOString(),
        boardName: matchingBoard?.name ?? null,
        boardColor: matchingBoard?.color ?? '#64748B',
        venueName: a.location?.name ?? null,
        priceAmount: a.priceAmount === null ? null : Number(a.priceAmount),
        currency: a.currency,
        status: a.status,
        customerName: a.customerProfile?.fullName ?? null,
        customerCount: a.customerProfileId ? 1 : 0,
      }
      if (new Date(a.startAt) >= now) {
        upcomingAppointments.push(item)
      } else {
        pastAppointments.push(item)
      }
    }

    // Service/add-on lists describe the catalog inherited through this instructor's
    // configured Boards. Effective prices remain the quote authority's responsibility.
    const assignedServices = appointmentPanelReadable ? await tx.$queryRaw<Array<{
      id: string; offeringId: string; name: string; durationMinutes: number; boardIds: string[]
    }>>`SELECT p.id,p."offeringId",o.name,p."durationMinutes",
        array_agg(DISTINCT b.id ORDER BY b.id) AS "boardIds"
      FROM public.appointment_board_instructors i
      JOIN public.appointment_boards b ON b."organizationId"=i."organizationId" AND b.id=i."boardId" AND b."deletedAt" IS NULL
      JOIN public.appointment_board_configurations c ON c."organizationId"=b."organizationId" AND c."boardId"=b.id AND c."boardVersion"=b.version
      JOIN public.appointment_board_services bs ON bs."organizationId"=b."organizationId" AND bs."boardId"=b.id
      JOIN public.appointment_service_profiles p ON p."organizationId"=bs."organizationId" AND p."offeringId"=bs."offeringId" AND p.status='ACTIVE'
      JOIN public.offerings o ON o."organizationId"=p."organizationId" AND o.id=p."offeringId" AND o.type='SERVICE' AND o.status='ACTIVE' AND o."deletedAt" IS NULL
      WHERE i."organizationId"=${webCtx.organizationId} AND i."instructorId"=${instructor.id}
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.services) assignment WHERE assignment->>'id'=p."offeringId")
      GROUP BY p.id,p."offeringId",o.name,p."durationMinutes" ORDER BY o.name COLLATE "C",p.id COLLATE "C"` : []
    const assignedAddons = assignedServices.length ? await tx.$queryRaw<Array<{
      id: string; name: string; durationMinutes: number; serviceIds: string[]
    }>>(Prisma.sql`SELECT a.id,a.name,a."durationMinutes",array_agg(DISTINCT l."serviceId" ORDER BY l."serviceId") AS "serviceIds"
      FROM public.appointment_service_addons l
      JOIN public.appointment_catalog_addons a ON a."organizationId"=l."organizationId" AND a.id=l."addonId" AND a.status='ACTIVE'
      WHERE l."organizationId"=${webCtx.organizationId} AND l.enabled AND l."serviceId" IN (${Prisma.join(assignedServices.map(service=>service.id))})
      GROUP BY a.id,a.name,a."durationMinutes" ORDER BY a.name COLLATE "C",a.id COLLATE "C"`) : []

    // These are actual assignments for this instructor, never every Board in the studio.
    const appointmentAssignments = {
      access:appointmentPanelReadable?'AVAILABLE':'RESTRICTED',
      boards: assignedBoards,
      services: assignedServices,
      addons: assignedAddons,
    }

    // Statistics
    const completedSessions = sessions.filter((session) =>
      session.startsAt < now && session.status !== 'CANCELLED' && scheduleMap.has(session.classScheduleId),
    )
    const visibleSessions = sessions.filter((session) => scheduleMap.has(session.classScheduleId))
    const totalCustomers = visibleSessions.reduce((acc, session) => acc + session.enrollments.length, 0) +
      appointments.filter((appointment) => appointment.customerProfileId).length
    const uniqueCustomerSet = new Set<string>()
    visibleSessions.forEach((session) => session.enrollments.forEach((enrollment) => uniqueCustomerSet.add(enrollment.customerProfileId)))
    appointments.forEach((a) => { if (a.customerProfileId) uniqueCustomerSet.add(a.customerProfileId) })

    const completedEnrollments = completedSessions.reduce((acc, session) => acc + session.enrollments.length, 0)
    const avgCustomersPerClass = completedSessions.length > 0
      ? Math.round(completedEnrollments / completedSessions.length)
      : null
    const finiteCapacitySessions = completedSessions.filter((session) =>
      (scheduleMap.get(session.classScheduleId)?.maxCapacity ?? 0) > 0,
    )
    const capacityTotal = finiteCapacitySessions.reduce((acc, session) =>
      acc + (scheduleMap.get(session.classScheduleId)?.maxCapacity ?? 0), 0,
    )
    const avgCapacityFilled = capacityTotal > 0
      ? Math.round(finiteCapacitySessions.reduce((acc, session) => acc + session.enrollments.length, 0) * 100 / capacityTotal)
      : null

    await lockAppointmentSession(tx,actor)
    await requirePermission(session.user.id,webCtx.organizationId,'team.read',tx)
    if(appointmentPanelReadable)await tx.$queryRaw`SELECT public.stuvin_appointment_board_actor('appointment.read')`
    return Response.json({
      data: {
        instructor:{
        id: instructor.id,
        organizationId: webCtx.organizationId,
        fullName: instructor.staffProfile?.fullName ?? instructor.fullName ?? '',
        email: instructor.staffProfile?.email ?? instructor.user?.email ?? null,
        phone: instructor.staffProfile?.phone ?? null,
        status: instructor.status,
        bio: instructor.bio ?? instructor.staffProfile?.notes ?? null,
        specialties: instructor.specialties ?? [],
        notes: instructor.staffProfile?.notes ?? null,
        staffProfileId: instructor.staffProfileId,
        defaultPayRate: defaultRate !== null
          ? `${Number(defaultRate).toLocaleString('vi-VN')} ₫/${defaultRateType === 'PER_CLASS' ? 'class' : 'hour'}`
          : '—',
        payRates: instructor.payRates,
        createdAt: instructor.createdAt,
        updatedAt: instructor.updatedAt,
        },
        statistics: {
          totalProfit: null,
          totalRevenue: null,
          totalPayout: null,
          totalCustomers:appointmentPanelReadable?totalCustomers:null,
          uniqueCustomers: appointmentPanelReadable?uniqueCustomerSet.size:null,
          avgCustomersPerClass,
          avgCapacityFilled,
          reliability: null,
          classesCount: schedules.length,
          appointmentsCount: appointmentPanelReadable?appointments.length:null,
        },
        classTemplatePayRates,
        substitutionEligibleClasses,
        instructorClasses: {
          upcoming: upcomingSessions,
          past: pastSessions,
        },
        appointmentAssignments,
        appointmentReservations: {
          access:appointmentPanelReadable?'AVAILABLE':'RESTRICTED',
          upcoming: upcomingAppointments,
          past: pastAppointments,
        },
      },
    },{headers:{'Cache-Control':'private, no-store'}})
    }, undefined, { maxWait: 5000, timeout: 20000 })
  } catch (err) {
    return appointmentBoardErrorResponse(err)
  }
}

export async function PATCH(req: NextRequest, { params }: Params): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, webCtx.organizationId, 'team.write')

    const body = await req.json()
    const updated = await withTenantContext(webCtx.organizationId, async (tx) => {
      const existing = await tx.instructorProfile.findFirst({
        where: { id, organizationId: webCtx.organizationId, deletedAt: null },
        include: { staffProfile: true },
      })
      if (!existing) {
        throw new Error(`Instructor not found: ${id}`)
      }

      const instUpdate: Prisma.InstructorProfileUpdateInput = {}
      const staffUpdate: Prisma.StaffProfileUpdateInput = {}

      if (body.fullName !== undefined) {
        instUpdate.fullName = body.fullName.trim()
        staffUpdate.fullName = body.fullName.trim()
      }
      if (body.specialties !== undefined && Array.isArray(body.specialties)) {
        instUpdate.specialties = body.specialties
      }
      if (body.bio !== undefined) {
        instUpdate.bio = body.bio
      }
      if (body.notes !== undefined) {
        staffUpdate.notes = body.notes
      }
      if (body.email !== undefined) {
        staffUpdate.email = body.email ? body.email.trim() : null
      }
      if (body.phone !== undefined) {
        staffUpdate.phone = body.phone ? body.phone.trim() : null
      }
      if (body.status !== undefined) {
        instUpdate.status = body.status
        staffUpdate.status = body.status
      }

      if (body.payRateAmount !== undefined && Number(body.payRateAmount) >= 0) {
        await tx.payRate.create({
          data: {
            organizationId: webCtx.organizationId,
            instructorProfileId: id,
            amount: Math.round(Number(body.payRateAmount)),
            type: body.payRateType || 'PER_CLASS',
            effectiveFrom: new Date(),
          },
        })
      }

      if (existing.staffProfileId && Object.keys(staffUpdate).length > 0) {
        await tx.staffProfile.update({
          where: { id: existing.staffProfileId },
          data: staffUpdate,
        })
      }

      return tx.instructorProfile.update({
        where: { id },
        data: instUpdate,
        include: { staffProfile: true, payRates: true },
      })
    })

    return Response.json({
      data: {
        id: updated.id,
        organizationId: webCtx.organizationId,
        fullName: updated.staffProfile?.fullName ?? updated.fullName,
        email: updated.staffProfile?.email ?? null,
        phone: updated.staffProfile?.phone ?? null,
        status: updated.status,
        bio: updated.bio ?? null,
        specialties: updated.specialties ?? [],
        notes: updated.staffProfile?.notes ?? null,
        staffProfileId: updated.staffProfileId,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(_req: NextRequest, { params }: Params): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, webCtx.organizationId, 'team.write')

    await withTenantContext(webCtx.organizationId, async (tx) => {
      const existing = await tx.instructorProfile.findFirst({
        where: { id, organizationId: webCtx.organizationId, deletedAt: null },
      })
      if (!existing) {
        throw new Error(`Instructor not found: ${id}`)
      }

      await tx.instructorProfile.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: session.user.id },
      })

      if (existing.staffProfileId) {
        await tx.staffProfile.update({
          where: { id: existing.staffProfileId },
          data: { deletedAt: new Date(), deletedBy: session.user.id },
        })
      }
    })

    await decrementUsage(webCtx.organizationId, 'instructors')
    await decrementUsage(webCtx.organizationId, 'staff_accounts')

    return Response.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
