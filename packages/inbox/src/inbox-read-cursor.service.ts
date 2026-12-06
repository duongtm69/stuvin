import { platformPrisma as prisma, type Prisma } from '@stuvin/db'
import {
  type TenantContext,
  type AdvanceReadCursorDTO,
  ConversationNotFoundError,
  MessageNotFoundError,
  InvalidCursorProgressionError,
} from './types'

export class InboxReadCursorService {
  async advanceReadCursor(
    ctx: TenantContext,
    conversationId: string,
    dto: AdvanceReadCursorDTO,
  ) {
    const { organizationId, userId } = ctx

    // 1. Verify conversation
    const conversation = await prisma.inboxConversation.findFirst({
      where: { id: conversationId, organizationId, deletedAt: null },
    })
    if (!conversation) {
      throw new ConversationNotFoundError()
    }

    // 2. Verify targeted message belongs to conversation
    const targetMessage = await prisma.inboxMessage.findFirst({
      where: {
        id: dto.messageId,
        conversationId,
        organizationId,
      },
    })
    if (!targetMessage) {
      throw new MessageNotFoundError('Target message not found in this conversation')
    }

    // 3. Monotonic progression check using stable tuple (receivedAt, id)
    const existingCursor = await prisma.inboxReadCursor.findUnique({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId,
          conversationId,
          actorUserId: userId,
        },
      },
    })

    if (existingCursor) {
      if (existingCursor.lastReadMessageId === dto.messageId) {
        return existingCursor // Idempotent duplicate update
      }

      const currentReadMessage = await prisma.inboxMessage.findFirst({
        where: { id: existingCursor.lastReadMessageId },
      })

      if (currentReadMessage) {
        const isOlder =
          targetMessage.receivedAt < currentReadMessage.receivedAt ||
          (targetMessage.receivedAt.getTime() === currentReadMessage.receivedAt.getTime() &&
            targetMessage.id < currentReadMessage.id)

        if (isOlder) {
          throw new InvalidCursorProgressionError()
        }
      }
    }

    // 4. Upsert read cursor
    return prisma.inboxReadCursor.upsert({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId,
          conversationId,
          actorUserId: userId,
        },
      },
      create: {
        organizationId,
        conversationId,
        actorUserId: userId,
        lastReadMessageId: dto.messageId,
        lastReadAt: targetMessage.receivedAt,
      },
      update: {
        lastReadMessageId: dto.messageId,
        lastReadAt: targetMessage.receivedAt,
      },
    })
  }

  async getUnreadCount(
    ctx: TenantContext,
    conversationId: string,
    isStaff = true,
  ): Promise<number> {
    const { organizationId, userId } = ctx

    const cursor = await prisma.inboxReadCursor.findUnique({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId,
          conversationId,
          actorUserId: userId,
        },
      },
    })

    const whereClause: Prisma.InboxMessageWhereInput = {
      organizationId,
      conversationId,
      ...(isStaff ? {} : { direction: { not: 'INTERNAL' } }),
      ...(cursor
        ? {
            OR: [
              { receivedAt: { gt: cursor.lastReadAt } },
              {
                receivedAt: cursor.lastReadAt,
                id: { gt: cursor.lastReadMessageId },
              },
            ],
          }
        : {}),
    }

    return prisma.inboxMessage.count({
      where: whereClause,
    })
  }

  async markAsUnread(ctx: TenantContext, conversationId: string) {
    const { organizationId, userId } = ctx
    await prisma.inboxReadCursor.deleteMany({
      where: {
        organizationId,
        conversationId,
        actorUserId: userId,
      },
    })
    return { success: true }
  }

  async markConversationAsRead(ctx: TenantContext, conversationId: string) {
    const { organizationId, userId } = ctx
    const latestMessage = await prisma.inboxMessage.findFirst({
      where: { organizationId, conversationId },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    })
    if (!latestMessage) {
      return { success: true }
    }
    return prisma.inboxReadCursor.upsert({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId,
          conversationId,
          actorUserId: userId,
        },
      },
      create: {
        organizationId,
        conversationId,
        actorUserId: userId,
        lastReadMessageId: latestMessage.id,
        lastReadAt: latestMessage.receivedAt,
      },
      update: {
        lastReadMessageId: latestMessage.id,
        lastReadAt: latestMessage.receivedAt,
      },
    })
  }
}

export const defaultInboxReadCursorService = new InboxReadCursorService()

