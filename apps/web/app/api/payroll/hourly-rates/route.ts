import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { PayRateService } from '@stuvin/team'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

const rateSchema = z.object({
  instructorProfileId: z.string().min(1),
  hourlyRateVnd: z.coerce.number().int().positive(),
})

const updateSchema = z.object({
  id: z.string().min(1),
  hourlyRateVnd: z.coerce.number().int().positive(),
})

async function authorize(permission: 'payroll.read' | 'payroll.process') {
  const tenant = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  await requirePermission(session.user.id, tenant.organizationId, permission)
  return { organizationId: tenant.organizationId, userId: session.user.id }
}

export async function GET(): Promise<Response> {
  try {
    const ctx = await authorize('payroll.read')
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const now = new Date()
    const result = await withTenantContext(
      ctx.organizationId,
      async (tx) => {
        const [rates, instructors] = await Promise.all([
          tx.payRate.findMany({
            where: {
              organizationId: ctx.organizationId,
              deletedAt: null,
              type: 'HOURLY',
              effectiveFrom: { lte: now },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
            },
            include: { instructorProfile: { include: { staffProfile: true } } },
            orderBy: { effectiveFrom: 'desc' },
          }),
          tx.instructorProfile.findMany({
            where: {
              organizationId: ctx.organizationId,
              deletedAt: null,
              status: 'ACTIVE',
            },
            include: { staffProfile: true },
            orderBy: { fullName: 'asc' },
          }),
        ])

        return {
          data: rates.map((rate) => ({
            id: rate.id,
            instructorProfileId: rate.instructorProfileId,
            roleName: rate.instructorProfile.staffProfile?.fullName ?? rate.instructorProfile.fullName,
            hourlyRateVnd: rate.amount,
            effectiveFrom: rate.effectiveFrom,
          })),
          instructors: instructors.map((instructor) => ({
            id: instructor.id,
            fullName: instructor.staffProfile?.fullName ?? instructor.fullName,
          })),
        }
      },
      prisma,
    )

    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const ctx = await authorize('payroll.process')
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = rateSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Dữ liệu mức lương không hợp lệ',
          details: parsed.error.flatten(),
        },
        { status: 400 },
      )
    }

    const instructor = await withTenantContext(
      ctx.organizationId,
      (tx) =>
        tx.instructorProfile.findFirst({
          where: {
            id: parsed.data.instructorProfileId,
            organizationId: ctx.organizationId,
            deletedAt: null,
            status: 'ACTIVE',
          },
        }),
      prisma,
    )
    if (!instructor) {
      return NextResponse.json({ error: 'Hồ sơ nhân sự không tồn tại hoặc không hoạt động' }, { status: 404 })
    }

    const record = await PayRateService.setEffectiveRate(ctx.organizationId, instructor.id, {
      type: 'HOURLY',
      amount: parsed.data.hourlyRateVnd,
      actorId: ctx.userId,
    })
    return NextResponse.json({ success: true, data: record }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(req: NextRequest): Promise<Response> {
  try {
    const ctx = await authorize('payroll.process')
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const parsed = updateSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Dữ liệu mức lương không hợp lệ',
          details: parsed.error.flatten(),
        },
        { status: 400 },
      )
    }

    const current = await withTenantContext(
      ctx.organizationId,
      (tx) =>
        tx.payRate.findFirst({
          where: {
            id: parsed.data.id,
            organizationId: ctx.organizationId,
            type: 'HOURLY',
            effectiveTo: null,
            deletedAt: null,
          },
        }),
      prisma,
    )
    if (!current) return NextResponse.json({ error: 'Active hourly rate not found' }, { status: 404 })

    const record = await PayRateService.setEffectiveRate(ctx.organizationId, current.instructorProfileId, {
      type: 'HOURLY',
      amount: parsed.data.hourlyRateVnd,
      actorId: ctx.userId,
    })
    return NextResponse.json({ success: true, data: record })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(req: NextRequest): Promise<Response> {
  try {
    const ctx = await authorize('payroll.process')
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const id = new URL(req.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

    await PayRateService.retireEffectiveRate(ctx.organizationId, id, ctx.userId)
    return NextResponse.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
