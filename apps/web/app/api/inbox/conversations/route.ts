import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInboxConversationService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { withTenantContext } from '@stuvin/db'
import {
  CreateConversationSchema,
  InboxPermissionDeniedError,
  type InboxConversationStatus,
  type InboxSubjectType,
} from '@stuvin/inbox'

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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.read')) {
      throw new InboxPermissionDeniedError('inbox.read')
    }

    const service = createInboxConversationService()
    const url = new URL(req.url)
    const rawStatus = url.searchParams.get('status')
    const status = rawStatus === 'OPEN' || rawStatus === 'PENDING' || rawStatus === 'CLOSED' || rawStatus === 'ARCHIVED'
      ? (rawStatus as InboxConversationStatus)
      : undefined
    const assignedStaffProfileId = url.searchParams.get('assignedStaffProfileId') || undefined
    const rawSubjectType = url.searchParams.get('subjectType')
    const subjectType = rawSubjectType === 'CUSTOMER' || rawSubjectType === 'LEAD' || rawSubjectType === 'TEACHER'
      ? (rawSubjectType as InboxSubjectType)
      : undefined
    const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 50
    const cursor = url.searchParams.get('cursor') || undefined

    const result = await service.listConversations(ctx, {
      status,
      assignedStaffProfileId,
      subjectType,
      limit,
      cursor,
    })

    const customerIds = result.items.filter((i) => i.subjectType === 'CUSTOMER').map((i) => i.subjectId)
    const leadIds = result.items.filter((i) => i.subjectType === 'LEAD').map((i) => i.subjectId)
    const staffIds = result.items
      .map((i) => i.assignedStaffProfileId)
      .filter((id): id is string => Boolean(id))

    const [customers, leads, instructors, staffList, ownerMembership] = await withTenantContext(
      webCtx.organizationId,
      async (tx) => {
        return Promise.all([
          customerIds.length > 0
            ? tx.customerProfile.findMany({
                where: {
                  organizationId: webCtx.organizationId,
                  OR: [
                    { id: { in: customerIds } },
                    { userId: { in: customerIds } },
                  ],
                },
                select: { id: true, userId: true, fullName: true, email: true, phone: true },
              })
            : [],
          leadIds.length > 0
            ? tx.lead.findMany({
                where: { id: { in: leadIds }, organizationId: webCtx.organizationId },
                select: { id: true, displayName: true, email: true, phone: true },
              })
            : [],
          tx.instructorProfile.findMany({
            where: { organizationId: webCtx.organizationId, deletedAt: null },
            include: { staffProfile: true },
          }),
          staffIds.length > 0
            ? tx.staffProfile.findMany({
                where: { id: { in: staffIds }, organizationId: webCtx.organizationId },
                select: { id: true, fullName: true },
              })
            : [],
          tx.membership.findFirst({
            where: { organizationId: webCtx.organizationId, role: 'ADMIN' },
            include: { user: { select: { email: true } } },
          }),
        ])
      }
    )

    const customerMap = new Map<string, { id: string; fullName: string; email: string | null; phone: string | null }>()
    for (const c of customers) {
      customerMap.set(c.id, c)
      if (c.userId) {
        customerMap.set(c.userId, c)
      }
    }
    const leadMap = new Map(leads.map((l) => [l.id, l]))
    const teacherMap = new Map<string, { id: string; fullName: string; email: string | null; phone: string | null }>()
    for (const i of instructors) {
      const entry = {
        id: i.id,
        fullName: i.staffProfile?.fullName || 'Huấn luyện viên',
        email: i.staffProfile?.email || null,
        phone: i.staffProfile?.phone || null,
      }
      teacherMap.set(i.id, entry)
      if (i.staffProfileId) {
        teacherMap.set(i.staffProfileId, entry)
      }
    }
    const staffMap = new Map(staffList.map((s) => [s.id, s]))

    const enrichedItems = result.items.map((item) => {
      const cust = customerMap.get(item.subjectId)
      const lead = leadMap.get(item.subjectId)
      const teacher = teacherMap.get(item.subjectId)
      const staff = item.assignedStaffProfileId ? staffMap.get(item.assignedStaffProfileId) : null
      const subjectName = cust?.fullName || lead?.displayName || teacher?.fullName || item.subjectId
      const subjectEmail = cust?.email || lead?.email || teacher?.email || null
      const subjectPhone = cust?.phone || lead?.phone || teacher?.phone || null
      const assignedStaffName = staff?.fullName || null
      return {
        ...item,
        subjectName,
        subjectEmail,
        subjectPhone,
        assignedStaffName,
      }
    })

    const ownerEmail = ownerMembership?.user?.email || null

    return Response.json({
      items: enrichedItems,
      nextCursor: result.nextCursor,
      ownerEmail,
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_inbox_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    if (!ctx.permissions.includes('inbox.manage') && !ctx.permissions.includes('inbox.reply')) {
      throw new InboxPermissionDeniedError('inbox.reply')
    }

    const body = await req.json()
    const dto = CreateConversationSchema.parse(body)
    const service = createInboxConversationService()
    const conversation = await service.createConversation(ctx, dto)

    return Response.json(conversation, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
