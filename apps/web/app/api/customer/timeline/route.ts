/**
 * apps/web/app/api/customer/timeline/route.ts
 *
 * STUVIN P1.5 — Unified Customer Profile Timeline Engine
 * Merges CRM, Memberships, Attendance, Payments, and Communications into a chronological stream.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', timeline: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const reqHeaders = await headers()
    const targetOrgId = searchParams.get('organizationId') || reqHeaders.get('x-organization-id') || undefined
    const targetCustomerId =
      searchParams.get('customerId') ||
      searchParams.get('customerProfileId') ||
      searchParams.get('studentId')

    // 1. Resolve caller's customer profiles & enrolled studios (strictly non-deleted CustomerProfile)
    const allUserProfiles = await prisma.customerProfile.findMany({
      where: {
        userId: session.user.id,
        deletedAt: null,
      },
    })
    const enrolledOrgIds = Array.from(new Set(allUserProfiles.map((p) => p.organizationId)))

    if (targetOrgId && !enrolledOrgIds.includes(targetOrgId)) {
      return Response.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED', timeline: [] },
        { status: 403 },
      )
    }

    const callerProfiles = targetOrgId
      ? allUserProfiles.filter((p) => p.organizationId === targetOrgId)
      : allUserProfiles
    const callerProfileIds = callerProfiles.map((p) => p.id)

    // 2. Resolve allowed customer profile IDs (caller + active dependents with PARENT or GUARDIAN relationship)
    const activeRelationships = await prisma.customerRelationship.findMany({
      where: {
        customerId: { in: callerProfileIds },
        ...(targetOrgId ? { organizationId: targetOrgId } : {}),
        relationshipType: { in: ['PARENT', 'GUARDIAN'] },
        status: 'ACTIVE',
        deletedAt: null,
      },
      select: { relatedCustomerId: true },
    })
    const allowedCustomerIds = new Set([
      ...callerProfileIds,
      ...activeRelationships.map((r) => r.relatedCustomerId),
    ])

    let customerProfile = null
    if (targetCustomerId) {
      if (!allowedCustomerIds.has(targetCustomerId)) {
        return Response.json(
          { error: 'Bạn không có quyền xem hồ sơ này', code: 'UNAUTHORIZED_ACCESS', timeline: [] },
          { status: 403 },
        )
      }
      customerProfile = await prisma.customerProfile.findFirst({
        where: { id: targetCustomerId, deletedAt: null },
      })
    } else {
      customerProfile = callerProfiles[0] || null
    }

    if (!customerProfile) {
      return Response.json({ success: true, timeline: [] })
    }

    const customerProfileId = customerProfile.id
    const orgId = customerProfile.organizationId

    // 1. Fetch Entitlements (Memberships & Passes)
    const entitlements = await prisma.entitlement.findMany({
      where: {
        customerId: customerProfileId,
        organizationId: orgId,
        deletedAt: null,
      },
      include: { offering: { select: { name: true, type: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    // 2. Fetch Enrollments & Attendance
    const enrollments = await prisma.enrollment.findMany({
      where: {
        customerProfileId: customerProfile.id,
        classSchedule: { organizationId: orgId },
        deletedAt: null,
      },
      include: {
        classSchedule: {
          select: { name: true, startAt: true, endAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    // 3. Fetch Invoices & Payments
    const invoices = await prisma.invoice.findMany({
      where: {
        customerProfileId: customerProfile.id,
        organizationId: orgId,
      },
      include: { payments: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    // 4. Fetch Notifications / Communications
    const notifications = await prisma.notification.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { recipientCustomerProfileId: customerProfile.id },
          { recipientUserId: session.user.id },
        ],
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    // Build Chronological Unified Stream
    const events: Array<{
      id: string
      category: 'MEMBERSHIP' | 'ATTENDANCE' | 'PAYMENT' | 'COMMUNICATION'
      title: string
      description: string
      status?: string
      timestamp: Date
      metadata?: Record<string, unknown>
    }> = []

    for (const ent of entitlements) {
      events.push({
        id: `ent_${ent.id}`,
        category: 'MEMBERSHIP',
        title: `Kích hoạt gói tập: ${ent.offering.name}`,
        description: `Trạng thái: ${ent.status} ${ent.remainingCredits !== null ? `(Còn ${ent.remainingCredits} lượt)` : '(Không giới hạn)'}`,
        status: ent.status,
        timestamp: ent.createdAt,
      })
    }

    for (const enr of enrollments) {
      events.push({
        id: `enr_${enr.id}`,
        category: 'ATTENDANCE',
        title: `Lớp học: ${enr.classSchedule.name}`,
        description: `Trạng thái ca tập: ${enr.status} (${new Date(enr.classSchedule.startAt).toLocaleString('vi-VN')})`,
        status: enr.status,
        timestamp: enr.createdAt,
      })
    }

    for (const inv of invoices) {
      events.push({
        id: `inv_${inv.id}`,
        category: 'PAYMENT',
        title: `Hóa đơn: ${inv.description || 'Thanh toán dịch vụ'}`,
        description: `Số tiền: ${Number(inv.amount).toLocaleString('vi-VN')} ${inv.currency} &bull; Trạng thái: ${inv.status}`,
        status: inv.status,
        timestamp: inv.createdAt,
      })
    }

    for (const notif of notifications) {
      events.push({
        id: `notif_${notif.id}`,
        category: 'COMMUNICATION',
        title: notif.title,
        description: notif.body,
        status: notif.readAt ? 'READ' : 'UNREAD',
        timestamp: notif.createdAt,
      })
    }

    // Sort descending by timestamp
    events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

    return Response.json({
      success: true,
      student: {
        id: customerProfile.id,
        name: customerProfile.fullName,
        email: customerProfile.email,
        phone: customerProfile.phone,
      },
      customer: {
        id: customerProfile.id,
        name: customerProfile.fullName,
        email: customerProfile.email,
        phone: customerProfile.phone,
      },
      timeline: events,
    })
  } catch (err) {
    console.error('[API /api/customer/timeline] Error:', err)
    return Response.json({ error: 'Internal server error', timeline: [] }, { status: 500 })
  }
}
