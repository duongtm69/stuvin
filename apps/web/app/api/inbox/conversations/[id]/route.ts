import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInboxConversationService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { InboxPermissionDeniedError } from '@stuvin/inbox'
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

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.read')) {
      throw new InboxPermissionDeniedError('inbox.read')
    }

    const service = createInboxConversationService()
    const conversation = await service.getConversationById(ctx, id)

    // Lookup subject name and email
    let subjectName = conversation.subjectId
    let subjectEmail: string | null = null
    let subjectPhone: string | null = null
    let assignedStaffName: string | null = null

    await withTenantContext(webCtx.organizationId, async (tx) => {
      if (conversation.subjectType === 'CUSTOMER') {
        const cust = await tx.customerProfile.findFirst({
          where: {
            organizationId: webCtx.organizationId,
            OR: [
              { id: conversation.subjectId },
              { userId: conversation.subjectId },
            ],
          },
          select: { fullName: true, email: true, phone: true },
        })
        if (cust) {
          subjectName = cust.fullName
          subjectEmail = cust.email
          subjectPhone = cust.phone
        }
      } else if (conversation.subjectType === 'LEAD') {
        const lead = await tx.lead.findFirst({
          where: { id: conversation.subjectId, organizationId: webCtx.organizationId },
          select: { displayName: true, email: true, phone: true },
        })
        if (lead) {
          subjectName = lead.displayName
          subjectEmail = lead.email
          subjectPhone = lead.phone
        }
      } else if (conversation.subjectType === 'TEACHER' || conversation.subjectType === 'INSTRUCTOR' || conversation.subjectType === 'STAFF') {
        const staff = await tx.staffProfile.findFirst({
          where: {
            organizationId: webCtx.organizationId,
            OR: [
              { id: conversation.subjectId },
              { instructorProfile: { id: conversation.subjectId } },
            ],
          },
          select: { fullName: true, email: true, phone: true },
        })
        if (staff) {
          subjectName = staff.fullName
          subjectEmail = staff.email
          subjectPhone = staff.phone
        }
      }

      if (conversation.assignedStaffProfileId) {
        const staff = await tx.staffProfile.findFirst({
          where: { id: conversation.assignedStaffProfileId, organizationId: webCtx.organizationId },
          select: { fullName: true },
        })
        if (staff) {
          assignedStaffName = staff.fullName
        }
      }
    })

    return Response.json({
      ...conversation,
      subjectName,
      subjectEmail,
      subjectPhone,
      assignedStaffName,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
