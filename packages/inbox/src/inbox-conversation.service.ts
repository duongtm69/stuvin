import { platformPrisma as prisma, type Prisma } from '@stuvin/db'
import {
  type TenantContext,
  type CreateConversationDTO,
  type AssignStaffDTO,
  type UpdateStatusDTO,
  type InboxConversationStatus,
  type InboxSubjectType,
  ConversationNotFoundError,
  ConversationArchivedError,
  CrossTenantAssigneeError,
  CrossTenantSubjectError,
  ConcurrencyConflictError,
} from './types'

export class InboxConversationService {
  async createConversation(ctx: TenantContext, dto: CreateConversationDTO) {
    const { organizationId } = ctx

    // 1. Verify subject belongs to tenant
    if (dto.subjectType === 'CUSTOMER') {
      const customer = await prisma.customerProfile.findFirst({
        where: { id: dto.subjectId, organizationId, deletedAt: null },
      })
      if (!customer) {
        throw new CrossTenantSubjectError('Customer not found in this organization')
      }
    } else if (dto.subjectType === 'LEAD') {
      const lead = await prisma.lead.findFirst({
        where: { id: dto.subjectId, organizationId, deletedAt: null },
      })
      if (!lead) {
        throw new CrossTenantSubjectError('Lead not found in this organization')
      }
    } else if (dto.subjectType === 'TEACHER') {
      const instructor = await prisma.instructorProfile.findFirst({
        where: { id: dto.subjectId, organizationId, deletedAt: null },
      })
      if (!instructor) {
        throw new CrossTenantSubjectError('Instructor/Teacher not found in this organization')
      }
    }

    // 2. Verify assignee if provided
    if (dto.assignedStaffProfileId) {
      const staff = await prisma.staffProfile.findFirst({
        where: { id: dto.assignedStaffProfileId, organizationId, deletedAt: null },
      })
      if (!staff) {
        throw new CrossTenantAssigneeError()
      }
    }

    return prisma.$transaction(async (tx) => {
      // 3. Create conversation
      const conversation = await tx.inboxConversation.create({
        data: {
          organizationId,
          subjectType: dto.subjectType,
          subjectId: dto.subjectId,
          channel: dto.channel,
          status: 'OPEN',
          assignedStaffProfileId: dto.assignedStaffProfileId ?? null,
          version: 1,
        },
      })

      // 4. Create primary subject participant
      await tx.inboxParticipant.create({
        data: {
          organizationId,
          conversationId: conversation.id,
          participantType: dto.subjectType === 'CUSTOMER' ? 'CUSTOMER' : dto.subjectType === 'LEAD' ? 'LEAD' : 'TEACHER',
          participantId: dto.subjectId,
          role: 'CUSTOMER_PARTICIPANT',
          status: 'ACTIVE',
        },
      })

      // 5. Create staff assignee participant if provided
      if (dto.assignedStaffProfileId) {
        await tx.inboxParticipant.create({
          data: {
            organizationId,
            conversationId: conversation.id,
            participantType: 'STAFF',
            participantId: dto.assignedStaffProfileId,
            role: 'STAFF_ASSIGNEE',
            status: 'ACTIVE',
          },
        })
      }

      // 6. Record CREATED event
      await tx.inboxConversationEvent.create({
        data: {
          organizationId,
          conversationId: conversation.id,
          type: 'CREATED',
          actorId: ctx.userId,
          payload: {
            subjectType: dto.subjectType,
            subjectId: dto.subjectId,
            channel: dto.channel,
            assignedStaffProfileId: dto.assignedStaffProfileId ?? null,
          },
        },
      })

      return conversation
    })
  }

  async getConversationById(ctx: TenantContext, conversationId: string) {
    const { organizationId } = ctx

    const conversation = await prisma.inboxConversation.findFirst({
      where: {
        id: conversationId,
        organizationId,
        deletedAt: null,
      },
      include: {
        participants: {
          where: { status: 'ACTIVE' },
        },
        messages: {
          orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
          include: {
            delivery: true,
          },
        },
        readCursors: true,
        events: {
          orderBy: { occurredAt: 'desc' },
          take: 20,
        },
      },
    })

    if (!conversation) {
      throw new ConversationNotFoundError()
    }

    return conversation
  }

  async listConversations(
    ctx: TenantContext,
    filters: {
      status?: InboxConversationStatus | undefined
      assignedStaffProfileId?: string | undefined
      subjectType?: InboxSubjectType | undefined
      limit?: number | undefined
      cursor?: string | undefined
    } = {},
  ) {
    const { organizationId } = ctx
    const take = filters.limit ?? 50

    const where: Prisma.InboxConversationWhereInput = {
      organizationId,
      deletedAt: null,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.assignedStaffProfileId
        ? { assignedStaffProfileId: filters.assignedStaffProfileId }
        : {}),
      ...(filters.subjectType ? { subjectType: filters.subjectType } : {}),
    }

    const conversations = await prisma.inboxConversation.findMany({
      where,
      take: take + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
      orderBy: [{ latestMessageAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        participants: {
          where: { status: 'ACTIVE' },
        },
        readCursors: {
          where: { actorUserId: ctx.userId },
        },
        messages: {
          take: 1,
          orderBy: { receivedAt: 'desc' },
        },
      },
    })

    let nextCursor: string | undefined = undefined
    if (conversations.length > take) {
      const nextItem = conversations.pop()
      nextCursor = nextItem?.id
    }

    const mappedItems = conversations.map((conv) => {
      const cursor = conv.readCursors?.[0]
      const lastMsg = conv.messages?.[0]
      let unreadCount = 0
      if (!cursor) {
        // No cursor means unread (either never read or explicitly marked as unread)
        if (conv.messages.length > 0 || conv.latestMessageAt) {
          unreadCount = 1
        }
      } else if (conv.latestMessageAt && conv.latestMessageAt > cursor.lastReadAt) {
        // New message after lastReadAt: unread if inbound
        const isLastMsgInbound = lastMsg ? lastMsg.direction === 'INBOUND' : false
        if (isLastMsgInbound) {
          unreadCount = 1
        }
      }
      return {
        ...conv,
        unreadCount,
      }
    })

    return {
      items: mappedItems,
      nextCursor,
    }
  }

  async assignStaff(
    ctx: TenantContext,
    conversationId: string,
    dto: AssignStaffDTO,
  ) {
    const { organizationId } = ctx

    // 1. Verify staff if non-null
    if (dto.staffProfileId) {
      const staff = await prisma.staffProfile.findFirst({
        where: { id: dto.staffProfileId, organizationId, deletedAt: null },
      })
      if (!staff) {
        throw new CrossTenantAssigneeError()
      }
    }

    return prisma.$transaction(async (tx) => {
      // 2. Check conversation existence & state
      const conversation = await tx.inboxConversation.findFirst({
        where: { id: conversationId, organizationId, deletedAt: null },
      })
      if (!conversation) {
        throw new ConversationNotFoundError()
      }
      if (conversation.status === 'ARCHIVED') {
        throw new ConversationArchivedError()
      }

      // 3. Update with OCC check
      const updateResult = await tx.inboxConversation.updateMany({
        where: {
          id: conversationId,
          organizationId,
          version: dto.expectedVersion,
        },
        data: {
          assignedStaffProfileId: dto.staffProfileId,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        throw new ConcurrencyConflictError()
      }

      // 4. Update participant records
      if (dto.staffProfileId) {
        await tx.inboxParticipant.upsert({
          where: {
            organizationId_conversationId_participantType_participantId: {
              organizationId,
              conversationId,
              participantType: 'STAFF',
              participantId: dto.staffProfileId,
            },
          },
          create: {
            organizationId,
            conversationId,
            participantType: 'STAFF',
            participantId: dto.staffProfileId,
            role: 'STAFF_ASSIGNEE',
            status: 'ACTIVE',
          },
          update: {
            role: 'STAFF_ASSIGNEE',
            status: 'ACTIVE',
          },
        })
      }

      // 5. Append event
      await tx.inboxConversationEvent.create({
        data: {
          organizationId,
          conversationId,
          type: dto.staffProfileId ? 'ASSIGNED' : 'UNASSIGNED',
          actorId: ctx.userId,
          payload: {
            assignedStaffProfileId: dto.staffProfileId,
            previousStaffProfileId: conversation.assignedStaffProfileId,
          },
        },
      })

      return tx.inboxConversation.findUniqueOrThrow({
        where: { id: conversationId },
      })
    })
  }

  async updateStatus(
    ctx: TenantContext,
    conversationId: string,
    dto: UpdateStatusDTO,
  ) {
    const { organizationId } = ctx

    return prisma.$transaction(async (tx) => {
      const conversation = await tx.inboxConversation.findFirst({
        where: { id: conversationId, organizationId, deletedAt: null },
      })
      if (!conversation) {
        throw new ConversationNotFoundError()
      }

      if (conversation.status === 'ARCHIVED' && dto.status !== 'ARCHIVED') {
        throw new ConversationArchivedError()
      }

      const closedAt = dto.status === 'CLOSED' ? new Date() : (dto.status === 'OPEN' || dto.status === 'PENDING') ? null : conversation.closedAt

      const updateResult = await tx.inboxConversation.updateMany({
        where: {
          id: conversationId,
          organizationId,
          version: dto.expectedVersion,
        },
        data: {
          status: dto.status,
          closedAt,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        throw new ConcurrencyConflictError()
      }

      await tx.inboxConversationEvent.create({
        data: {
          organizationId,
          conversationId,
          type: 'STATUS_CHANGED',
          actorId: ctx.userId,
          payload: {
            previousStatus: conversation.status,
            newStatus: dto.status,
            reopenReason: dto.reopenReason ?? null,
          },
        },
      })

      return tx.inboxConversation.findUniqueOrThrow({
        where: { id: conversationId },
      })
    })
  }
}

export const defaultInboxConversationService = new InboxConversationService()
