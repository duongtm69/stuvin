/**
 * apps/web/app/api/customer/memberships/freeze/route.ts
 *
 * STUVIN P1.6 — Membership Freeze & Unfreeze Engine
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
    const { entitlementId, action = 'FREEZE', startDate, endDate, reason } = body

    if (!entitlementId) {
      return Response.json({ error: 'Missing entitlementId' }, { status: 400 })
    }

    const entitlement = await prisma.entitlement.findUnique({
      where: { id: entitlementId },
      include: {
        offering: true,
        freezes: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } },
      },
    })

    if (!entitlement) {
      return Response.json({ error: 'Entitlement not found' }, { status: 404 })
    }

    // Verify ownership: caller must own this entitlement or be the guardian of the customer
    const callerProfiles = await prisma.customerProfile.findMany({
      where: {
        userId: session.user.id,
        organizationId: entitlement.organizationId,
        deletedAt: null,
      },
      select: { id: true },
    })
    const callerProfileIds = callerProfiles.map((p) => p.id)

    const activeRelationships = await prisma.customerRelationship.findMany({
      where: {
        customerId: { in: callerProfileIds },
        organizationId: entitlement.organizationId,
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

    if (!allowedCustomerIds.has(entitlement.customerId)) {
      return Response.json(
        { error: 'Bạn không có quyền thao tác trên thẻ tập này', code: 'UNAUTHORIZED_ACCESS' },
        { status: 403 },
      )
    }

    // 1. FREEZE ACTION
    if (action === 'FREEZE') {
      if (entitlement.status === 'FROZEN') {
        return Response.json({ error: 'Thẻ tập hiện đang trong trạng thái bảo lưu' }, { status: 400 })
      }

      const freezeStart = startDate ? new Date(startDate) : new Date()
      const freezeEnd = endDate ? new Date(endDate) : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) // Default 14 days

      const freeze = await prisma.membershipFreeze.create({
        data: {
          organizationId: entitlement.organizationId,
          membershipId: entitlement.id,
          startDate: freezeStart,
          endDate: freezeEnd,
          reason: reason || 'Bảo lưu theo yêu cầu của hội viên',
          status: 'ACTIVE',
        },
      })

      await prisma.entitlement.update({
        where: { id: entitlement.id },
        data: {
          status: 'FROZEN',
        },
      })

      // Dispatch Notification
      await prisma.notification.create({
        data: {
          organizationId: entitlement.organizationId,
          recipientUserId: session.user.id,
          type: 'MEMBERSHIP_FROZEN',
          title: 'Bảo lưu thẻ tập thành công',
          body: `Gói "${entitlement.offering.name}" đã được bảo lưu từ ngày ${freezeStart.toLocaleDateString('vi-VN')}. Thời hạn gói sẽ tự động gia hạn tương ứng khi mở lại.`,
          sourceEventId: freeze.id,
          sourceEventType: 'freeze.created',
          idempotencyKey: `notif:${entitlement.organizationId}:${freeze.id}:frozen:${Date.now()}`,
        },
      })

      return Response.json({
        success: true,
        message: 'Đã bảo lưu thẻ tập thành công!',
        freezeId: freeze.id,
        status: 'FROZEN',
      })
    }

    // 2. UNFREEZE / RESUME ACTION
    if (action === 'UNFREEZE') {
      if (entitlement.status !== 'FROZEN') {
        return Response.json({ error: 'Thẻ tập không ở trạng thái bảo lưu' }, { status: 400 })
      }

      const activeFreeze = entitlement.freezes[0]
      let daysFrozen = 14
      if (activeFreeze) {
        const start = new Date(activeFreeze.startDate).getTime()
        const now = Date.now()
        daysFrozen = Math.max(1, Math.round((now - start) / (1000 * 60 * 60 * 24)))

        await prisma.membershipFreeze.update({
          where: { id: activeFreeze.id },
          data: {
            status: 'COMPLETED',
            resumedAt: new Date(),
          },
        })
      }

      // Extend validUntil by daysFrozen
      const currentValidUntil = entitlement.validUntil ? new Date(entitlement.validUntil) : new Date(Date.now() + 30 * 86400000)
      const extendedValidUntil = new Date(currentValidUntil.getTime() + daysFrozen * 24 * 60 * 60 * 1000)

      await prisma.entitlement.update({
        where: { id: entitlement.id },
        data: {
          status: 'ACTIVE',
          validUntil: extendedValidUntil,
        },
      })

      // Dispatch Notification
      await prisma.notification.create({
        data: {
          organizationId: entitlement.organizationId,
          recipientUserId: session.user.id,
          type: 'MEMBERSHIP_UNFROZEN',
          title: 'Mở lại thẻ tập thành công',
          body: `Gói "${entitlement.offering.name}" đã được kích hoạt lại. Hạn sử dụng mới là ngày ${extendedValidUntil.toLocaleDateString('vi-VN')}.`,
          sourceEventId: entitlement.id,
          sourceEventType: 'freeze.completed',
          idempotencyKey: `notif:${entitlement.organizationId}:${entitlement.id}:unfrozen:${Date.now()}`,
        },
      })

      return Response.json({
        success: true,
        message: 'Đã mở lại thẻ tập thành công!',
        status: 'ACTIVE',
        extendedValidUntil,
        daysFrozenAdded: daysFrozen,
      })
    }

    return Response.json({ error: 'Invalid action (must be FREEZE or UNFREEZE)' }, { status: 400 })
  } catch (err) {
    console.error('[API /api/customer/memberships/freeze] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
