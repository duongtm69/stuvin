import { type NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'
import { ZaloZnsAdapter } from '@stuvin/notification'
import { sendStuvinEmail, emailCommandKey } from '@/lib/email-delivery-service'

/**
 * GET/POST /api/jobs/class-reminder
 *
 * Automated cron job to send upcoming class reminders (via Zalo ZNS and Email)
 * for all bookings starting within the next 24 hours (window 23h - 25h).
 *
 * Security: protected by CRON_SECRET header in production.
 */
export async function GET(req: NextRequest) {
  return handleJob(req)
}

export async function POST(req: NextRequest) {
  return handleJob(req)
}

async function handleJob(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET
    const authHeader = req.headers.get('authorization')
    const headerSecret = req.headers.get('x-cron-secret')

    // If CRON_SECRET is set, enforce validation
    if (cronSecret && process.env.NODE_ENV === 'production') {
      const isAuthorized =
        headerSecret === cronSecret ||
        authHeader === `Bearer ${cronSecret}`
      if (!isAuthorized) {
        return NextResponse.json({ error: 'Unauthorized: invalid cron secret' }, { status: 401 })
      }
    }

    const now = new Date()
    // Window: classes starting between 23 hours and 25 hours from now
    const fromTime = new Date(now.getTime() + 23 * 60 * 60 * 1000)
    const toTime = new Date(now.getTime() + 25 * 60 * 60 * 1000)

    const upcomingSessions = await prisma.classSession.findMany({
      where: {
        startsAt: { gte: fromTime, lte: toTime },
        status: 'SCHEDULED',
        deletedAt: null,
      },
    })

    const zaloAdapter = new ZaloZnsAdapter()
    let remindersSent = 0
    const errors: Array<{ sessionId: string; customerProfileId: string; error: string }> = []

    for (const session of upcomingSessions) {
      const schedule = await prisma.classSchedule.findUnique({
        where: { id: session.classScheduleId },
        include: {
          location: { select: { name: true, address: true } },
          instructorProfile: { select: { fullName: true } },
        },
      })
      if (!schedule) continue

      const org = await prisma.organization.findUnique({
        where: { id: schedule.organizationId },
        select: { id: true, name: true, slug: true, timezone: true },
      })
      if (!org) continue

      const className = schedule.name
      const teacherName = schedule.instructorProfile?.fullName || 'Huấn luyện viên'
      const locationAddress = schedule.location?.address || schedule.location?.name || 'Studio'
      const formattedTime = new Intl.DateTimeFormat('vi-VN', {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: org.timezone,
      }).format(session.startsAt)

      const enrollments = await prisma.enrollment.findMany({
        where: {
          OR: [
            { classSessionId: session.id },
            { classScheduleId: session.classScheduleId, classSessionId: null },
          ],
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: {
          customerProfile: { select: { id: true, fullName: true, phone: true, email: true } },
        },
      })

      for (const enrollment of enrollments) {
        const customer = enrollment.customerProfile
        if (!customer) continue

        const customerName = customer.fullName || 'Học viên'
        const phone = customer.phone
        const email = customer.email
        const idempotencyKey = `class_reminder_${session.id}_${enrollment.id}`

        // 1. Send Zalo ZNS if phone exists
        if (phone) {
          try {
            await zaloAdapter.send({
              destination: phone,
              body: `Nhắc lịch: Lớp ${className} với ${teacherName} sẽ bắt đầu lúc ${formattedTime} tại ${locationAddress}.`,
              data: {
                customer_name: customerName,
                class_name: className,
                start_time: formattedTime,
                teacher_name: teacherName,
                location: locationAddress,
                studio_name: org.name,
              },
              ...({ idempotencyKey } as unknown as Record<string, unknown>),
            })
            remindersSent++
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            errors.push({ sessionId: session.id, customerProfileId: customer.id, error: `ZNS error: ${msg}` })
          }
        }

        // 2. Send Email Reminder if email exists
        if (email) {
          try {
            const emailResult = await sendStuvinEmail({
              authority: { kind: 'TENANT', organizationId: org.id },
              commandKey: emailCommandKey('class-reminder', session.id, enrollment.id, session.startsAt.toISOString()),
              templateKey: 'class_reminder_upcoming',
              to: email,
              locale: 'vi',
              variables: {
                customerName,
                className,
                classDateTime: formattedTime,
                studioName: org.name,
                locationAddress,
                teacherName,
                calendarUrl: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(className)}`,
                cancelUrl: `http://${org.slug}.localhost:4000/customer/bookings`,
                unsubscribeUrl: `http://${org.slug}.localhost:4000/settings`,
              },
            })
            if (emailResult.success) remindersSent++
            else errors.push({ sessionId: session.id, customerProfileId: customer.id, error: `Email: ${emailResult.status}` })
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            errors.push({ sessionId: session.id, customerProfileId: customer.id, error: `Email error: ${msg}` })
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      processedSessions: upcomingSessions.length,
      remindersSent,
      errorsCount: errors.length,
      errors: errors.slice(0, 10),
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
