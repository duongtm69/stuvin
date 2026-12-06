import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const createHourSchema = z.object({
  staffProfileId: z.string().min(1),
  date: z.string().min(1),
  clockIn: z.string().min(1),
  clockOut: z.string().min(1),
  notes: z.string().optional(),
  rateAmount: z.coerce.number().int().nonnegative().optional(),
})

const updateHourSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  notes: z.string().optional(),
})

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'payroll.read')

    const { searchParams } = new URL(req.url)
    const search = searchParams.get('q')?.trim()
    const rawStatus = searchParams.get('status')?.trim()
    const status = rawStatus && rawStatus !== 'ALL'
      ? z.enum(['PENDING', 'APPROVED', 'REJECTED']).parse(rawStatus)
      : undefined

    const { staffProfiles, hours } = await withTenantContext(organizationId, async (tx) => {
      const [profiles, tenantHours] = await Promise.all([
        tx.staffProfile.findMany({
          where: { organizationId, deletedAt: null },
        }),
        tx.staffHour.findMany({
          where: {
            organizationId,
            deletedAt: null,
            ...(status ? { status } : {}),
            ...(search
              ? {
                  OR: [
                    { staffProfile: { fullName: { contains: search, mode: 'insensitive' } } },
                    { notes: { contains: search, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          include: {
            staffProfile: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
              },
            },
          },
          orderBy: { startAt: 'desc' },
        }),
      ])
      return { staffProfiles: profiles, hours: tenantHours }
    })

    const data = hours.map((h) => {
      const diffMs = h.endAt.getTime() - h.startAt.getTime()
      const totalHours = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10
      const dateStr = h.startAt.toISOString().slice(0, 10)
      const clockInStr = h.startAt.toTimeString().slice(0, 5)
      const clockOutStr = h.endAt.toTimeString().slice(0, 5)

      return {
        id: h.id,
        staffId: h.staffProfileId,
        staffName: h.staffProfile.fullName,
        role: 'Huấn luyện viên / Nhân sự',
        date: dateStr,
        clockIn: clockInStr,
        clockOut: clockOutStr,
        totalHours,
        task: h.notes || 'Ca làm việc tiêu chuẩn',
        status: h.status,
        rateAmount: h.rateAmount,
        rateCurrency: h.rateCurrency || 'VND',
      }
    })

    const totalHoursSum = data.reduce((acc, curr) => acc + curr.totalHours, 0)

    return NextResponse.json({
      success: true,
      data,
      summary: {
        totalRecords: data.length,
        totalHours: Math.round(totalHoursSum * 10) / 10,
        staffCount: new Set(data.map((d) => d.staffId)).size,
      },
      staffProfiles: staffProfiles.map((s) => ({ id: s.id, fullName: s.fullName })),
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'payroll.process')

    const { staffProfileId, date, clockIn, clockOut, notes, rateAmount } = createHourSchema.parse(await req.json())

    const startAt = new Date(`${date}T${clockIn}:00`)
    const endAt = new Date(`${date}T${clockOut}:00`)

    if (isNaN(startAt.getTime()) || isNaN(endAt.getTime()) || endAt <= startAt) {
      return NextResponse.json({ error: 'Giờ ra ca phải sau giờ vào ca' }, { status: 400 })
    }

    const record = await withTenantContext(organizationId, async (tx) => {
      const staff = await tx.staffProfile.findFirst({
        where: { id: staffProfileId, organizationId, deletedAt: null },
        select: { id: true },
      })
      if (!staff) throw Object.assign(new Error('Staff member not found'), { statusCode: 404 })

      const created = await tx.staffHour.create({
        data: {
          organizationId,
          staffProfileId,
          startAt,
          endAt,
          notes: notes ? notes.trim() : null,
          rateAmount: rateAmount ?? 80000,
          rateCurrency: 'VND',
          status: 'APPROVED',
        },
        include: {
          staffProfile: { select: { fullName: true } },
        },
      })
      await tx.auditLogBusiness.create({
        data: {
          organizationId,
          entity: 'StaffHour',
          entityId: created.id,
          action: 'staff_hour_created',
          actorId: session.user.id,
          after: {
            staffProfileId,
            startAt: startAt.toISOString(),
            endAt: endAt.toISOString(),
            status: 'APPROVED',
          },
        },
      })
      return created
    })

    return NextResponse.json({
      success: true,
      message: 'Ghi nhận giờ làm thành công!',
      data: record,
    }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'payroll.process')

    const { id, status, notes } = updateHourSchema.parse(await req.json())
    const updated = await withTenantContext(organizationId, async (tx) => {
      const current = await tx.staffHour.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!current) throw Object.assign(new Error('Staff hour not found'), { statusCode: 404 })

      const next = await tx.staffHour.update({
        where: { id },
        data: {
          ...(status ? { status } : {}),
          ...(notes !== undefined ? { notes: notes.trim() } : {}),
        },
      })
      await tx.auditLogBusiness.create({
        data: {
          organizationId,
          entity: 'StaffHour',
          entityId: id,
          action: 'staff_hour_updated',
          actorId: session.user.id,
          before: { status: current.status, notes: current.notes },
          after: { status: next.status, notes: next.notes },
        },
      })
      return next
    })

    return NextResponse.json({
      success: true,
      message: 'Cập nhật giờ làm việc thành công!',
      data: updated,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'payroll.process')

    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')
    if (!id) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 })
    }

    const deleted = await withTenantContext(organizationId, async (tx) => {
      const current = await tx.staffHour.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!current) return false
      await tx.staffHour.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: session.user.id },
      })
      await tx.auditLogBusiness.create({
        data: {
          organizationId,
          entity: 'StaffHour',
          entityId: id,
          action: 'staff_hour_deleted',
          actorId: session.user.id,
          before: { status: current.status, staffProfileId: current.staffProfileId },
        },
      })
      return true
    })
    if (!deleted) return NextResponse.json({ error: 'Staff hour not found' }, { status: 404 })

    return NextResponse.json({
      success: true,
      message: 'Đã xóa bản ghi giờ làm thành công!',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
