import { platformPrisma as prisma } from '@stuvin/db'
import {
  type TenantContext,
  type SendMessageDTO,
  type RedactMessageDTO,
  ConversationNotFoundError,
  ConversationClosedError,
  ConversationArchivedError,
  IdempotencyConflictError,
  MessageNotFoundError,
} from './types'
import {
  computePayloadHash,
  generateBodyPreview,
  validateCommunicationPurpose,
  type DistributedRateLimiter,
  defaultDistributedRateLimiter,
} from './policies'
import {
  InboxDeliveryService,
  defaultInboxDeliveryService,
} from './inbox-delivery.service'

export class InboxMessageService {
  constructor(
    private readonly deliveryService: InboxDeliveryService = defaultInboxDeliveryService,
    private readonly rateLimiter: DistributedRateLimiter = defaultDistributedRateLimiter,
  ) {}

  async sendMessage(
    ctx: TenantContext,
    conversationId: string,
    dto: SendMessageDTO,
  ) {
    const { organizationId, userId } = ctx

    // 1. Validate communication purpose
    validateCommunicationPurpose(dto.purpose)

    // 2. Payload hash calculation
    const payloadHash = computePayloadHash({
      conversationId,
      body: dto.body,
      purpose: dto.purpose,
      direction: dto.direction,
      channel: dto.channel,
    })

    // 3. Idempotency check prior to rate limiting (idempotent replay does not consume quota)
    const existing = await prisma.inboxMessage.findFirst({
      where: {
        organizationId,
        idempotencyKey: dto.idempotencyKey,
      },
      include: {
        delivery: true,
      },
    })

    if (existing) {
      if (existing.payloadHash === payloadHash) {
        return existing
      }
      throw new IdempotencyConflictError()
    }

    // 4. Distributed Rate limiting check
    await this.rateLimiter.checkRateLimit({
      organizationId,
      actorId: userId,
      subjectId: conversationId,
      category: 'SEND_MESSAGE',
      maxLimit: 50,
      windowMs: 10 * 60 * 1000,
      failClosed: true,
    })

    // 5. Verify conversation status
    const conversation = await prisma.inboxConversation.findFirst({
      where: {
        id: conversationId,
        organizationId,
        deletedAt: null,
      },
    })

    if (!conversation) {
      throw new ConversationNotFoundError()
    }

    if (conversation.status === 'CLOSED') {
      throw new ConversationClosedError()
    }

    if (conversation.status === 'ARCHIVED') {
      throw new ConversationArchivedError()
    }

    const now = new Date()
    const bodyPreview = generateBodyPreview(dto.body)

    let lockKey = 0
    for (let i = 0; i < dto.idempotencyKey.length; i++) {
      lockKey = (lockKey * 31 + dto.idempotencyKey.charCodeAt(i)) | 0
    }

    // 6. Atomic Transaction with Advisory Lock: Message + Delivery (if OUTBOUND) + Event
    const { createdMessage, deliveryRecord } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`

        const existingTx = await tx.inboxMessage.findFirst({
          where: {
            organizationId,
            idempotencyKey: dto.idempotencyKey,
          },
          include: {
            delivery: true,
          },
        })

        if (existingTx) {
          if (existingTx.payloadHash === payloadHash) {
            return { createdMessage: existingTx, deliveryRecord: null }
          }
          throw new IdempotencyConflictError()
        }

        // Create message
        const createdMessage = await tx.inboxMessage.create({
          data: {
            organizationId,
            conversationId,
            senderType: 'STAFF',
            senderId: userId,
            direction: dto.direction,
            channel: dto.channel,
            purpose: dto.purpose,
            body: dto.body,
            bodyPreview,
            idempotencyKey: dto.idempotencyKey,
            payloadHash,
            sentAt: now,
            receivedAt: now,
          },
        })

        // Update conversation latestMessageAt
        await tx.inboxConversation.update({
          where: { id: conversationId },
          data: {
            latestMessageAt: now,
          },
        })

        // Outbox delivery record for outbound messages
        let deliveryRecord = null
        if (dto.direction === 'OUTBOUND') {
          const isInApp = dto.channel === 'IN_APP'
          deliveryRecord = await tx.inboxMessageDelivery.create({
            data: {
              organizationId,
              messageId: createdMessage.id,
              state: isInApp ? 'SENT' : 'PENDING',
              stableDeliveryId: `inbox_del_${createdMessage.id}`,
              provider: isInApp ? 'in_app' : 'inbox-provider',
              attemptCount: 0,
            },
          })
        }

        // Record MESSAGE_SENT event
        await tx.inboxConversationEvent.create({
          data: {
            organizationId,
            conversationId,
            type: 'MESSAGE_SENT',
            actorId: userId,
            payload: {
              messageId: createdMessage.id,
              direction: dto.direction,
              purpose: dto.purpose,
              channel: dto.channel,
            },
          },
        })

        return { createdMessage, deliveryRecord }
      },
    )

    // 7. Post-Commit Asynchronous Dispatch for OUTBOUND (skip for IN_APP so no external email notifications are sent)
    if (deliveryRecord && dto.channel !== 'IN_APP') {
      // Proactively trigger delivery
      await this.deliveryService.dispatchDelivery(ctx, deliveryRecord.id)
    }

    return prisma.inboxMessage.findUniqueOrThrow({
      where: { id: createdMessage.id },
      include: {
        delivery: true,
      },
    })
  }

  async redactMessage(
    ctx: TenantContext,
    messageId: string,
    dto: RedactMessageDTO,
  ) {
    const { organizationId, userId } = ctx

    const message = await prisma.inboxMessage.findFirst({
      where: { id: messageId, organizationId },
    })

    if (!message) {
      throw new MessageNotFoundError()
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.inboxMessage.update({
        where: { id: messageId },
        data: {
          body: '[REDACTED]',
          bodyPreview: '[REDACTED]',
          redactedAt: new Date(),
          redactedBy: userId,
          redactionReason: dto.reason,
        },
      })

      await tx.inboxConversationEvent.create({
        data: {
          organizationId,
          conversationId: message.conversationId,
          type: 'MESSAGE_REDACTED',
          actorId: userId,
          payload: {
            messageId,
            reason: dto.reason,
          },
        },
      })

      return updated
    })
  }
}

export const defaultInboxMessageService = new InboxMessageService()
