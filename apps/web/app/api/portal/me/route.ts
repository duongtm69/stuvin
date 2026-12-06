import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPortalAccessService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { CustomerProfileService, CustomerNoteService } from '@stuvin/customer'
import { withTenantContext } from '@stuvin/db'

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

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_customer_portal_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createPortalAccessService(webCtx.organizationId)

    const portalProfile = await service.getMyPortalProfile(ctx)

    // Enrich with full real production customer profile details, notes, waiver and stats
    const extra = await withTenantContext(webCtx.organizationId, async (tx) => {
      const [fullProfile, emergencyNote, healthNote, signedWaiver, membershipsCount, attendanceCount] = await Promise.all([
        tx.customerProfile.findUnique({
          where: { id: portalProfile.customerProfileId },
          select: {
            preferredName: true,
            gender: true,
            dateOfBirth: true,
            avatarUrl: true,
            code: true,
            status: true,
            createdAt: true,
            version: true,
          },
        }),
        tx.customerNote.findFirst({
          where: {
            organizationId: webCtx.organizationId,
            customerId: portalProfile.customerProfileId,
            body: { startsWith: 'Liên hệ khẩn cấp: ' },
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
          select: { body: true },
        }),
        tx.customerNote.findFirst({
          where: {
            organizationId: webCtx.organizationId,
            customerId: portalProfile.customerProfileId,
            body: { startsWith: 'Ghi chú sức khỏe & chấn thương: ' },
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
          select: { body: true },
        }),
        tx.signedWaiver.findFirst({
          where: {
            organizationId: webCtx.organizationId,
            participantCustomerProfileId: portalProfile.customerProfileId,
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, waiverTitle: true, createdAt: true },
        }),
        tx.entitlement.count({
          where: {
            organizationId: webCtx.organizationId,
            customerId: portalProfile.customerProfileId,
            deletedAt: null,
          },
        }),
        tx.enrollment.count({
          where: {
            customerProfileId: portalProfile.customerProfileId,
            deletedAt: null,
          },
        }),
      ])

      const emergencyContact = emergencyNote?.body ? emergencyNote.body.replace(/^Liên hệ khẩn cấp:\s*/, '') : ''
      const healthNotes = healthNote?.body ? healthNote.body.replace(/^Ghi chú sức khỏe & chấn thương:\s*/, '') : ''

      return {
        preferredName: fullProfile?.preferredName ?? null,
        gender: fullProfile?.gender ?? null,
        dateOfBirth: fullProfile?.dateOfBirth ? fullProfile.dateOfBirth.toISOString().split('T')[0] : null,
        avatarUrl: fullProfile?.avatarUrl ?? null,
        code: fullProfile?.code ?? null,
        status: fullProfile?.status ?? 'ACTIVE',
        createdAt: fullProfile?.createdAt ? fullProfile.createdAt.toISOString() : null,
        version: fullProfile?.version ?? portalProfile.version,
        emergencyContact,
        healthNotes,
        waiver: signedWaiver
          ? { isSigned: true, title: signedWaiver.waiverTitle, signedAt: signedWaiver.createdAt.toISOString() }
          : { isSigned: false, title: null, signedAt: null },
        stats: {
          totalMemberships: membershipsCount,
          totalAttendances: attendanceCount,
        },
      }
    })

    return Response.json({
      data: {
        ...portalProfile,
        ...extra,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

const updatePortalProfileSchema = z.object({
  fullName: z.string().min(1, 'Họ và tên không được để trống').optional(),
  preferredName: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  version: z.number({ required_error: 'version is required for optimistic concurrency control' }),
  emergencyContact: z.string().optional(),
  healthNotes: z.string().optional(),
})

export async function PUT(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_customer_portal_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const json = await req.json()
    const body = updatePortalProfileSchema.parse(json)

    // Resolve caller's customer profile under tenant RLS context
    const customer = await withTenantContext(ctx.organizationId, async (tx) => {
      const portalAccess = await tx.customerPortalAccess.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: { customerProfile: true },
      })
      if (portalAccess?.customerProfile && !portalAccess.customerProfile.deletedAt) {
        return portalAccess.customerProfile
      }
      return tx.customerProfile.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          deletedAt: null,
        },
      })
    })

    if (!customer) {
      return Response.json({ error: 'Không tìm thấy hồ sơ hội viên cho tài khoản này' }, { status: 404 })
    }

    // Atomic update with OCC
    const updated = await CustomerProfileService.updateProfile({
      organizationId: ctx.organizationId,
      id: customer.id,
      expectedVersion: body.version,
      ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
      ...(body.preferredName !== undefined ? { preferredName: body.preferredName } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.gender !== undefined ? { gender: body.gender } : {}),
      ...(body.dateOfBirth !== undefined
        ? { dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : null }
        : {}),
      ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
    })

    // If emergencyContact or healthNotes are submitted, persist them to customer notes
    if (body.emergencyContact?.trim()) {
      await CustomerNoteService.createNote({
        organizationId: ctx.organizationId,
        customerId: customer.id,
        body: `Liên hệ khẩn cấp: ${body.emergencyContact.trim()}`,
        authorName: 'Khách hàng (Tự phục vụ)',
      }).catch(() => {})
    }

    if (body.healthNotes?.trim()) {
      await CustomerNoteService.createNote({
        organizationId: ctx.organizationId,
        customerId: customer.id,
        body: `Ghi chú sức khỏe & chấn thương: ${body.healthNotes.trim()}`,
        authorName: 'Khách hàng (Tự phục vụ)',
      }).catch(() => {})
    }

    return Response.json({ success: true, data: updated })
  } catch (err: any) {
    if (err?.message?.includes('CONCURRENCY_CONFLICT')) {
      return Response.json(
        { error: 'Hồ sơ đã được chỉnh sửa bởi phiên khác. Vui lòng tải lại trang.', code: 'CONCURRENCY_CONFLICT' },
        { status: 409 },
      )
    }
    return handleApiError(err)
  }
}
