/**
 * apps/web/app/api/customer/review/route.ts
 *
 * STUVIN P1.5 — Stage 9: Customer Class Review & Rating Submission
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { classScheduleId, rating, comment } = body

    if (!classScheduleId || !rating || rating < 1 || rating > 5) {
      return Response.json({ error: 'Invalid rating (must be 1-5) or missing classScheduleId' }, { status: 400 })
    }

    const schedule = await prisma.classSchedule.findUnique({
      where: { id: classScheduleId },
    })

    if (!schedule) {
      return Response.json({ error: 'Class schedule not found' }, { status: 404 })
    }

    const customer = await prisma.customerProfile.findFirst({
      where: {
        organizationId: schedule.organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customer) {
      return Response.json({ error: 'Hồ sơ học viên không tìm thấy tại studio này' }, { status: 404 })
    }

    // Verify enrollment: customer must have enrolled in this class to review it
    const hasEnrolled = await prisma.enrollment.findFirst({
      where: {
        classScheduleId,
        customerProfileId: customer.id,
        status: { in: ['BOOKED', 'ATTENDED', 'COMPLETED'] },
        deletedAt: null,
      },
    })

    if (!hasEnrolled) {
      return Response.json(
        { error: 'Bạn chỉ có thể đánh giá ca lớp mà bạn đã đăng ký tham gia', code: 'UNAUTHORIZED_ACCESS' },
        { status: 403 },
      )
    }

    const review = await prisma.classReview.upsert({
      where: {
        classScheduleId_customerProfileId: {
          classScheduleId,
          customerProfileId: customer.id,
        },
      },
      create: {
        organizationId: schedule.organizationId,
        classScheduleId,
        customerProfileId: customer.id,
        rating: Math.round(rating),
        comment: comment || null,
      },
      update: {
        rating: Math.round(rating),
        comment: comment || null,
      },
    })

    return Response.json({
      success: true,
      message: 'Cảm ơn bạn đã đánh giá lớp học!',
      reviewId: review.id,
      rating: review.rating,
    })
  } catch (err) {
    console.error('[API /api/customer/review] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
