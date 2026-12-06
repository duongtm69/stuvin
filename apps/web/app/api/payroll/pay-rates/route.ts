import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext, type PayRateType } from '@stuvin/db'
import { PayRateService } from '@stuvin/team'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const upsertRateSchema = z
  .object({
    teacherId: z.string().min(1).optional(),
    instructorProfileId: z.string().min(1).optional(),
    baseRatePerSession: z.coerce.number().int().nonnegative(),
    headcountBonusPerStudent: z.coerce.number().int().nonnegative().optional(),
  })
  .refine((value) => value.instructorProfileId || value.teacherId, {
    message: 'Vui lòng chọn giáo viên',
  })

const patchRateSchema = z.object({
  id: z.string().min(1),
  baseRatePerSession: z.coerce.number().int().nonnegative(),
})

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'payroll.read')

    const { instructors, payRates } = await withTenantContext(organizationId, async (tx) => {
      const [tenantInstructors, tenantPayRates] = await Promise.all([
        tx.instructorProfile.findMany({
          where: { organizationId, deletedAt: null },
          include: { staffProfile: true },
          orderBy: { createdAt: 'desc' },
        }),
        tx.payRate.findMany({
          where: { organizationId, deletedAt: null, effectiveTo: null },
          orderBy: { effectiveFrom: 'desc' },
        }),
      ])
      return { instructors: tenantInstructors, payRates: tenantPayRates }
    })

    const teachers = instructors.map((i) => ({
      id: i.id,
      fullName: i.staffProfile?.fullName ?? (i as any).fullName ?? 'Huấn luyện viên',
      phone: i.staffProfile?.phone ?? null,
    }))

    const instructorRateMap = new Map<string, { perClass?: (typeof payRates)[0]; perHead?: (typeof payRates)[0] }>()
    for (const r of payRates) {
      const existing = instructorRateMap.get(r.instructorProfileId) || {}
      if (r.type === 'PER_CLASS' && !existing.perClass) {
        existing.perClass = r
      } else if (r.type === 'PER_HEAD' && !existing.perHead) {
        existing.perHead = r
      }
      instructorRateMap.set(r.instructorProfileId, existing)
    }

    const teacherMap = new Map(teachers.map((t) => [t.id, t.fullName]))

    const data = Array.from(instructorRateMap.entries()).map(([instructorId, rates]) => {
      const teacherName = teacherMap.get(instructorId) || 'Huấn luyện viên'
      const baseRatePerSession = rates.perClass?.amount ?? 200000
      const headcountBonusPerStudent = rates.perHead?.amount ?? 0
      const primaryRateId = rates.perClass?.id || rates.perHead?.id || instructorId
      return {
        id: primaryRateId,
        instructorProfileId: instructorId,
        teacherId: instructorId,
        teacherName,
        rateType: (headcountBonusPerStudent > 0 ? 'TIERED' : 'PER_SESSION') as 'TIERED' | 'PER_SESSION' | 'PERCENTAGE',
        baseRatePerSession,
        headcountBonusPerStudent,
        privateOneOnOnePercent: 60,
        minGuaranteeMonthly: 10000000,
        note: '',
        effectiveFrom:
          rates.perClass?.effectiveFrom.toISOString().slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      }
    })

    return NextResponse.json({
      success: true,
      data,
      teachers: teachers.map((t) => ({ id: t.id, fullName: t.fullName })),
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

    const parsed = upsertRateSchema.parse(await req.json())
    const { teacherId, instructorProfileId, baseRatePerSession, headcountBonusPerStudent } = parsed
    const targetInstructorId = instructorProfileId || teacherId
    if (!targetInstructorId) throw new Error('Vui lòng chọn giáo viên')

    const instructorExists = await withTenantContext(organizationId, (tx) =>
      tx.instructorProfile.findFirst({
        where: { id: targetInstructorId, organizationId, deletedAt: null },
        select: { id: true },
      }),
    )
    if (!instructorExists) {
      return NextResponse.json({ error: 'Không tìm thấy giáo viên trong studio' }, { status: 404 })
    }

    const effectiveFrom = new Date()
    const rates: Array<{
      type: PayRateType
      amount: number
      effectiveFrom: Date
    }> = [
      { type: 'PER_CLASS', amount: baseRatePerSession, effectiveFrom },
      ...(headcountBonusPerStudent !== undefined
        ? [
            {
              type: 'PER_HEAD' as const,
              amount: headcountBonusPerStudent,
              effectiveFrom,
            },
          ]
        : []),
    ]
    const [createdRate] = await PayRateService.setEffectiveRates(
      organizationId,
      targetInstructorId,
      rates,
      session.user.id,
    )

    return NextResponse.json(
      {
        success: true,
        message: 'Cập nhật cấu hình thù lao thành công!',
        data: createdRate,
      },
      { status: 201 },
    )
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

    const { id, baseRatePerSession } = patchRateSchema.parse(await req.json())
    const existing = await withTenantContext(organizationId, (tx) =>
      tx.payRate.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: {
          id: true,
          instructorProfileId: true,
          type: true,
          effectiveFrom: true,
        },
      }),
    )
    if (!existing) {
      return NextResponse.json({ error: 'Không tìm thấy cấu hình thù lao' }, { status: 404 })
    }

    const effectiveFrom = new Date(Math.max(Date.now(), existing.effectiveFrom.getTime() + 1))
    const updated = await PayRateService.setEffectiveRate(organizationId, existing.instructorProfileId, {
      type: existing.type,
      amount: baseRatePerSession,
      effectiveFrom,
      actorId: session.user.id,
    })

    return NextResponse.json({
      success: true,
      message: 'Cập nhật cấu hình thù lao thành công!',
      data: updated,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
