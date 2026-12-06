import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerRelationshipService, CustomerTimelineService } from '@stuvin/customer'
import { prisma } from '@stuvin/db'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    if (!hasWrite && !hasManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.write" required' }, { status: 403 })
    }

    const { id: customerId } = await context.params
    const body = await request.json()

    const targetId = body.relatedCustomerId || body.studentId
    if (!targetId || typeof targetId !== 'string') {
      return NextResponse.json({ error: 'Vui lòng chọn khách hàng/học viên cần liên kết' }, { status: 400 })
    }

    let resolvedProfileId = targetId
    // Check if targetId is in customerProfile
    const profile = await prisma.customerProfile.findFirst({
      where: { id: targetId, organizationId: webCtx.organizationId, deletedAt: null },
    })
    if (profile) {
      resolvedProfileId = profile.id
    }

    const relationship = await CustomerRelationshipService.createRelationship({
      organizationId: webCtx.organizationId,
      customerId,
      relatedCustomerId: resolvedProfileId,
      relationshipType: body.relationshipType || 'PARENT',
      isPrimaryContact: Boolean(body.isPrimaryContact),
      isFinancialContact: Boolean(body.isFinancialContact),
      isEmergencyContact: Boolean(body.isEmergencyContact),
      actorUserId: session.user.id,
    })

    // Fetch participant name for timeline
    const relatedName = profile?.fullName || 'Khách hàng'

    // Append to timeline
    try {
      await CustomerTimelineService.appendTimelineEvent({
        organizationId: webCtx.organizationId,
        customerId,
        eventType: 'STUDENT_LINKED',
        sourceDomain: 'crm',
        sourceEntityId: relationship.id,
        actorUserId: session.user.id,
        actorName: session.user.name || 'Quản lý',
        idempotencyKey: `rel_link_${relationship.id}`,
        payload: {
          studentId: targetId,
          studentName: relatedName,
          relationshipType: body.relationshipType || 'PARENT',
          title: `Đã liên kết ${relatedName}`,
          description: `Vai trò: ${body.relationshipType || 'PARENT'}`,
        },
      })
    } catch {
      // Non-blocking timeline append
    }

    return NextResponse.json(relationship, { status: 201 })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Không thể liên kết học viên' },
      { status: err.status || 500 }
    )
  }
}
