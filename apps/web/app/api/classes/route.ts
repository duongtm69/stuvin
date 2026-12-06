/**
 * GET  /api/classes  — list class schedules
 * POST /api/classes  — create a class schedule
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, paginated, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth, getUserPermissions, requireQuota, incrementUsage } from '@stuvin/auth'
import { revalidateTag } from 'next/cache'
import { createClassService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { createClassScheduleSchema, listClassSchedulesSchema } from '@stuvin/class'
import type { ListClassSchedulesInput, CreateClassScheduleInput } from '@stuvin/class'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: userPermissions,
    }
    await requirePermission(ctx.userId, ctx.organizationId, 'class.read')
    const parsed = listClassSchedulesSchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const input = stripUndefined(parsed) as ListClassSchedulesInput
    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.listClassSchedules(ctx, input)
    })
    return paginated(result.items, result.total, input.page ?? 1, input.pageSize ?? 20)
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: userPermissions,
    }
    await requirePermission(ctx.userId, ctx.organizationId, 'class.write')

    // Quota Enforcement: classes_per_month
    await requireQuota(ctx.organizationId, 'classes_per_month')

    const body = await req.json() as unknown
    const parsed = createClassScheduleSchema.parse(body)
    const input = stripUndefined(parsed) as CreateClassScheduleInput

    const classSchedule = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.createClassSchedule(ctx, input)
    }, undefined, { maxWait: 5000, timeout: 60000 })

    // Dispatch STUVIN-parity teacher assignment email
    const targetInstructorId = input.instructorProfileId || input.teacherId
    if (targetInstructorId) {
      try {
        const { instructor, org } = await withTenantContext(ctx.organizationId, async tx => {
          const [instructor, org] = await Promise.all([
            tx.instructorProfile.findFirst({
              where: { id: targetInstructorId, organizationId: ctx.organizationId, deletedAt: null },
              include: { staffProfile: { select: { fullName: true, email: true } } },
            }),
            tx.organization.findFirst({ where: { id: ctx.organizationId, deletedAt: null }, select: { name: true, slug: true, timezone: true } }),
          ])
          return { instructor, org }
        })
        const instructorEmail = instructor?.staffProfile?.email
        const instructorName = instructor?.staffProfile?.fullName || 'Huấn luyện viên'
        if (instructorEmail && org) {
          const { sendStuvinEmail, emailCommandKey } = await import('@/lib/email-delivery-service')
          const orgName = org.name
          const studioSlug = org.slug
          const formattedDate = new Date(input.startAt).toLocaleString('vi-VN', {
            dateStyle: 'full',
            timeStyle: 'short',
            timeZone: org.timezone,
          })
          await sendStuvinEmail({
            authority: { kind: 'TENANT', organizationId: ctx.organizationId },
            commandKey: emailCommandKey('class-assignment', classSchedule.id),
            templateKey: 'teacher_assigned_to_class',
            to: instructorEmail,
            locale: 'vi',
            variables: {
              teacherName: instructorName,
              studioName: orgName,
              className: classSchedule.name,
              classDateTime: formattedDate,
              classLink: `http://${studioSlug}.localhost:4000/classes/${classSchedule.id}`,
              dashboardUrl: `http://${studioSlug}.localhost:4000/dashboard`,
              unsubscribeUrl: `http://${studioSlug}.localhost:4000/settings`,
            },
          }).catch((err) => console.warn('[POST /api/classes] Teacher email warning:', err))
        }
      } catch (err) {
        console.warn('[POST /api/classes] Teacher notify error:', err)
      }
    }

    try {
      revalidateTag('public-schedule', { expire: 0 })
    } catch {
      // Ignored in non-edge/test runtimes
    }

    await incrementUsage(ctx.organizationId, 'classes_per_month')

    return Response.json({ data: classSchedule }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
