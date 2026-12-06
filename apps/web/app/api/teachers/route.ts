/** Teacher collection: reconstructed v3 private list + durable CREATE. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, paginated } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { withTenantContext, Prisma } from '@stuvin/db'
import { lockAppointmentSession } from '@stuvin/location/appointment-quote'
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract'
import { appointmentBoardErrorResponse } from '@/lib/appointment-board-api'
import { hasSameRequestOrigin } from '@/lib/request-origin'
import { TeacherCreateError, assertTeacherCreateExpectedScope, parseTeacherCreateCommandKey, readTeacherCreateBody } from '@/lib/teacher-create-contract'
import { createTeacher } from '@/lib/teacher-create-service'
const privateResponse = (response: Response) => { response.headers.set('Cache-Control', 'private, no-store'); return response }

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user || !session.session.id) return privateResponse(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    const webCtx = await requireTenant()
    const expected = ['x-stuvin-expected-organization-id', 'x-stuvin-expected-user-id', 'x-stuvin-expected-session-id'].map(name => req.headers.get(name))
    if (expected.some(value => value !== null) && (expected[0] !== webCtx.organizationId || expected[1] !== session.user.id || expected[2] !== session.session.id))
      return privateResponse(Response.json({ error: 'Studio hoặc phiên làm việc đã thay đổi. Vui lòng tải lại.', code: 'STUDIO_CONTEXT_CHANGED' }, { status: 409 }))
    return await withTenantContext(webCtx.organizationId, async tx => {
      const [organization] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM public.organizations WHERE id=${webCtx.organizationId} AND "deletedAt" IS NULL FOR SHARE NOWAIT`
      if (!organization) throw new AppointmentCatalogError('TEACHER_LIST_ORGANIZATION_UNAVAILABLE', 403, 'Studio không còn khả dụng.')
      await tx.$queryRaw`SELECT id FROM public.platform_subscriptions WHERE "organizationId"=${webCtx.organizationId} FOR SHARE NOWAIT`
      const actor = { organizationId: webCtx.organizationId, userId: session.user.id, sessionId: session.session.id, actorKind: 'STAFF' as const }
      await lockAppointmentSession(tx, actor)
      const [membership] = await tx.$queryRaw<Array<{ role: string }>>`SELECT role::text AS role FROM public.memberships WHERE "organizationId"=${webCtx.organizationId} AND "userId"=${session.user.id} AND "deletedAt" IS NULL FOR SHARE NOWAIT`
      if (!membership) throw new AppointmentCatalogError('TEACHER_LIST_MEMBERSHIP_UNAVAILABLE', 403, 'Quyền truy cập studio không còn hợp lệ.')
      await tx.$queryRaw`SELECT id FROM public.role_permissions WHERE role::text=${membership.role} ORDER BY id FOR SHARE NOWAIT`
      await requirePermission(session.user.id, webCtx.organizationId, 'team.read', tx)
    const instructors = await tx.instructorProfile.findMany({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
        },
        include: {
          staffProfile: true,
          user: true,
          payRates: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          _count: {
            select: {
              classSchedules: true,
              appointments: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      })

    let items = instructors.map((i) => {
      const latestPayRate = i.payRates?.[0]
      const payRateFormatted = latestPayRate
        ? `${latestPayRate.amount.toLocaleString('vi-VN')} ₫/${latestPayRate.type === 'PER_CLASS' ? 'class' : 'hour'}`
        : '-'

      return {
        id: i.id,
        organizationId: webCtx.organizationId,
        fullName: i.staffProfile?.fullName ?? i.fullName ?? '',
        email: i.staffProfile?.email ?? i.user?.email ?? null,
        phone: i.staffProfile?.phone ?? null,
        status: i.status,
        bio: i.bio ?? null,
        specialties: i.specialties ?? [],
        notes: i.staffProfile?.notes ?? null,
        staffProfileId: i.staffProfileId,
        defaultPayRate: payRateFormatted,
        payRateAmount: latestPayRate?.amount ?? null,
        payRateType: latestPayRate?.type ?? null,
        appointmentPriceLevel: '-',
        classCount: i._count?.classSchedules ?? 0,
        appointmentCount: i._count?.appointments ?? 0,
        createdAt: i.createdAt,
        updatedAt: i.updatedAt,
      }
    })

    const search = req.nextUrl.searchParams.get('search')?.trim().toLowerCase()
    if (search) {
      items = items.filter(
        (i) =>
          i.fullName.toLowerCase().includes(search) ||
          (i.email && i.email.toLowerCase().includes(search)) ||
          (i.phone && i.phone.includes(search)) ||
          (Array.isArray(i.specialties) && i.specialties.some((s: string) => s.toLowerCase().includes(search))),
      )
    }

      await lockAppointmentSession(tx, actor)
      await requirePermission(session.user.id, webCtx.organizationId, 'team.read', tx)
      return privateResponse(paginated(items, items.length, 1, Math.max(items.length, 1)))
    }, undefined, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
  } catch (error) {
    const candidate = error as { code?: unknown; meta?: { code?: unknown } }
    if (candidate?.code === 'P2010' && candidate.meta?.code === '55P03')
      return privateResponse(Response.json({ error: 'Quyền truy cập studio đang thay đổi. Vui lòng thử lại.', code: 'TEACHER_LIST_CONTEXT_BUSY' }, { status: 503 }))
    return privateResponse(error instanceof AppointmentCatalogError ? appointmentBoardErrorResponse(error) : handleApiError(error))
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    if (!hasSameRequestOrigin(req)) throw new TeacherCreateError('TEACHER_CREATE_ORIGIN_REQUIRED', 403, 'Yêu cầu phải xuất phát từ cùng studio.')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user.id || !session.session.id) throw new TeacherCreateError('TEACHER_CREATE_SESSION_UNAVAILABLE', 401, 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')
    const tenant = await requireTenant()
    const actor = { organizationId: tenant.organizationId, userId: session.user.id, sessionId: session.session.id }
    assertTeacherCreateExpectedScope(req.headers, actor)
    const key = parseTeacherCreateCommandKey(req.headers.get('idempotency-key'))
    const result = await createTeacher(actor, key, await readTeacherCreateBody(req))
    return privateResponse(Response.json({ data: result.data }, { status: result.replayed ? 200 : 201, headers: { 'Idempotency-Replayed': String(result.replayed) } }))
  } catch (error) {
    if (error instanceof TeacherCreateError) return privateResponse(Response.json({ error: error.message, code: error.code, ...(error.quota ?? {}) }, { status: error.status }))
    // Error names/codes are enough for server triage; do not log contact payloads or SQL text.
    console.error('[TeacherCreate] Request failed', { name: error instanceof Error ? error.name : 'unknown' })
    return privateResponse(Response.json({ error: 'Chưa hoàn tất yêu cầu tạo giáo viên. Gửi lại đúng yêu cầu để kiểm tra kết quả.', code: 'TEACHER_CREATE_UNAVAILABLE' }, { status: 500 }))
  }
}
