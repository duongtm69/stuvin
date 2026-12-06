/**
 * apps/web/app/api/public/session/[sessionId]/route.ts
 *
 * Public Single Class Session API for checkout page.
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  try {
    const { sessionId } = await params

    const session = await prisma.classSession.findUnique({
      where: { id: sessionId, deletedAt: null },
    })

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    const [schedule, org] = await Promise.all([
      prisma.classSchedule.findUnique({
        where: { id: session.classScheduleId, deletedAt: null },
        include: {
          location: true,
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            select: { id: true },
          },
        },
      }),
      prisma.organization.findUnique({
        where: { id: session.organizationId },
        select: {
          id: true,
          name: true,
          slug: true,
          logo: true,
          timezone: true,
          currency: true,
          settings: true,
        },
      }),
    ])

    if (!schedule || !org) {
      return NextResponse.json({ error: 'Class or Organization not found' }, { status: 404 })
    }

    const instructorId = session.overrideInstructorProfileId || schedule.instructorProfileId || (session as any).overrideTeacherId || (schedule as any).teacherId
    const instructor = instructorId
      ? await prisma.instructorProfile.findUnique({
          where: { id: instructorId },
          include: { staffProfile: true },
        })
      : null
    const teacher = instructor
      ? {
          id: instructor.id,
          fullName: instructor.staffProfile?.fullName ?? 'Đội ngũ Huấn luyện viên',
          avatarUrl: instructor.staffProfile?.avatarUrl ?? null,
          bio: instructor.bio ?? null,
        }
      : null

    const orgSettings = (typeof org.settings === 'object' && org.settings !== null ? org.settings : {}) as Record<string, unknown>
    const businessInfo = (typeof orgSettings.business === 'object' && orgSettings.business !== null ? orgSettings.business : {}) as Record<string, unknown>
    const brandInfo = (typeof orgSettings.brand === 'object' && orgSettings.brand !== null ? orgSettings.brand : {}) as Record<string, unknown>

    const maxCap = schedule.maxCapacity ?? 15
    const enrolledCount = schedule.enrollments?.length ?? 0
    const spotsLeft = Math.max(0, maxCap - enrolledCount)

    const startMs = new Date(session.startsAt).getTime()
    const endMs = new Date(session.endsAt).getTime()
    const durationMinutes = Math.max(15, Math.round((endMs - startMs) / 60000))

    const priceAmount = schedule.enrollmentFeeAmount
      ? Number(schedule.enrollmentFeeAmount)
      : 150000

    return NextResponse.json({
      session: {
        id: session.id,
        classScheduleId: schedule.id,
        name: schedule.name,
        description: schedule.description || 'Buổi học chuyên sâu với giáo viên hướng dẫn tận tình, phù hợp mọi trình độ học viên.',
        startsAt: session.startsAt.toISOString(),
        endsAt: session.endsAt.toISOString(),
        durationMinutes,
        priceAmount,
        currency: schedule.enrollmentFeeCurrency || org.currency || 'VND',
        maxCapacity: maxCap,
        enrolledCount,
        spotsLeft,
        status: session.status,
      },
      teacher: {
        id: teacher?.id || instructorId,
        fullName: teacher?.fullName || 'Đội ngũ Huấn luyện viên',
        avatarUrl: teacher?.avatarUrl || null,
        bio: teacher?.bio || null,
      },
      location: {
        id: schedule.location?.id || 'loc_main',
        name: schedule.location?.name || 'Studio chính',
        address: schedule.location?.address || businessInfo.address || 'Hà Nội, Việt Nam',
      },
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        logo: org.logo || brandInfo.logoUrl || null,
        timezone: org.timezone || 'Asia/Ho_Chi_Minh',
        currency: org.currency || 'VND',
      },
    })
  } catch (error) {
    console.error('[Public Session API Error]:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
