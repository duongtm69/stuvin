import { platformPrisma as prisma } from '@stuvin/db'
import type { InboxDeliveryPort } from './delivery/inbox-delivery.port'
import { routeAndSendSms } from './router/smart-omnichannel.router'
import { defaultFakeInboxDeliveryProvider } from './delivery/fake-inbox-delivery.provider'
import { type TenantContext, DeliveryNotFoundError } from './types'

export class InboxDeliveryService {
  constructor(private readonly deliveryPort: InboxDeliveryPort = defaultFakeInboxDeliveryProvider) {}

  async dispatchDelivery(
    ctx: TenantContext,
    deliveryRecordId: string,
    workerId = `worker-${Date.now()}`,
    leaseDurationMs = 30000,
  ) {
    const { organizationId } = ctx
    const now = new Date()
    const lockExpiry = new Date(now.getTime() + leaseDurationMs)

    // Phase 1: Claim lease
    const claimedDelivery = await prisma.$transaction(async (tx) => {
      const existing = await tx.inboxMessageDelivery.findFirst({
        where: {
          id: deliveryRecordId,
          organizationId,
        },
        include: {
          message: {
            include: {
              conversation: true,
            },
          },
        },
      })

      if (!existing) {
        return null
      }

      // Check if claimable
      const isClaimable =
        existing.state === 'PENDING' ||
        (existing.state === 'PROCESSING' && existing.lockedUntil && existing.lockedUntil < now)

      if (!isClaimable) {
        return null
      }

      await tx.inboxMessageDelivery.update({
        where: { id: deliveryRecordId },
        data: {
          state: 'PROCESSING',
          lockedUntil: lockExpiry,
          lockedBy: workerId,
          attemptCount: { increment: 1 },
        },
      })

      return existing
    })

    if (!claimedDelivery) {
      return null
    }

    const { message } = claimedDelivery

    // Resolve recipient destination (email + phone)
    let recipientEmail = 'customer@example.local'
    let recipientPhone: string | undefined = undefined
    let recipientName: string | undefined = undefined

    if (message.conversation.subjectType === 'CUSTOMER') {
      const customer = await prisma.customerProfile.findFirst({
        where: { id: message.conversation.subjectId, organizationId },
      })
      if (customer?.email) recipientEmail = customer.email
      if (customer?.phone) recipientPhone = customer.phone
      recipientName = customer?.fullName ?? undefined
    } else if (message.conversation.subjectType === 'LEAD') {
      const lead = await prisma.lead.findFirst({
        where: { id: message.conversation.subjectId, organizationId },
      })
      if (lead?.email) recipientEmail = lead.email
      if (lead?.phone) recipientPhone = lead.phone ?? undefined
      recipientName = lead?.fullName ?? lead?.displayName ?? undefined
    } else if (message.conversation.subjectType === 'TEACHER') {
      const instructor = await prisma.instructorProfile.findFirst({
        where: { id: message.conversation.subjectId, organizationId },
        include: { staffProfile: true },
      })
      if (instructor?.staffProfile?.email) recipientEmail = instructor.staffProfile.email
      if (instructor?.staffProfile?.phone) recipientPhone = instructor.staffProfile.phone ?? undefined
      recipientName = instructor?.staffProfile?.fullName ?? instructor?.fullName ?? undefined
    }

    // Phase 2: Post-Commit External Provider Call
    // Route theo channel của message: EMAIL → email provider, SMS/ZALO/ANDROID_GW → router
    let deliveryResult
    const channel = message.channel
    try {
      if (channel === 'IN_APP') {
        // IN_APP: Delivered directly within app portals (Studio Inbox & Customer Inbox).
        // Never send external email notifications for new in-app messages.
        deliveryResult = {
          success: true,
          provider: 'in_app',
          providerMessageId: `in_app_${claimedDelivery.stableDeliveryId}`,
          deliveryState: 'SENT' as const,
          metadata: { deliveredInApp: true, sentAt: new Date().toISOString() },
        }
      } else if (channel === 'EMAIL') {
        // Email: dùng deliveryPort như cũ
        if (!this.deliveryPort.sendEmail) {
          throw new Error('Email delivery port does not support sendEmail')
        }
        // Extract subject from message body if it starts with <strong>...</strong>
        // (inbox-client prepends subject as: <strong>subject</strong><br/><br/>body)
        let emailSubject = `Message from ${message.conversation.subjectType === 'CUSTOMER' ? recipientName || 'Support' : 'Support Team'}`
        const strongMatch = message.body.match(/^<strong>(.*?)<\/strong>/i)
        if (strongMatch?.[1]) {
          emailSubject = strongMatch[1].replace(/<[^>]+>/g, '').trim()
        }

        deliveryResult = await this.deliveryPort.sendEmail({
          deliveryId: claimedDelivery.stableDeliveryId,
          idempotencyKey: claimedDelivery.stableDeliveryId,
          recipientId: message.conversation.subjectId,
          recipientEmail,
          recipientName,
          subject: emailSubject,
          content: message.body,
          format: 'HTML',
          organizationId,
          conversationId: message.conversationId,
          messageId: message.id,
        })
      } else if (channel === 'SMS' || channel === 'ANDROID_GW' || channel === 'ZALO') {
        // SMS/OTT: dùng SmartOmnichannelRouter
        if (!recipientPhone) {
          deliveryResult = {
            success: false,
            provider: 'smart_router',
            errorCode: 'NO_PHONE_NUMBER',
            errorCategory: 'PERMANENT' as const,
            deliveryState: 'FAILED' as const,
            metadata: { reason: 'Recipient has no phone number on file' },
          }
        } else {
          const messagingConfig = await prisma.orgMessagingConfig.findUnique({
            where: { organizationId },
          })
          if (!messagingConfig) {
            deliveryResult = {
              success: false,
              provider: 'smart_router',
              errorCode: 'MESSAGING_NOT_CONFIGURED',
              errorCategory: 'PERMANENT' as const,
              deliveryState: 'FAILED' as const,
              metadata: { reason: 'No messaging provider configured for this organization' },
            }
          } else {
            const forcedChannel =
              channel === 'ZALO' ? ('ZALO' as const) : channel === 'ANDROID_GW' ? ('ANDROID_GW' as const) : undefined
            deliveryResult = await routeAndSendSms({
              smsInput: {
                deliveryId: claimedDelivery.stableDeliveryId,
                idempotencyKey: claimedDelivery.stableDeliveryId,
                recipientId: message.conversation.subjectId,
                recipientPhone,
                recipientName: recipientName ?? undefined,
                body: message.body,
                organizationId,
                conversationId: message.conversationId,
                messageId: message.id,
              },
              config: messagingConfig,
              ...(forcedChannel ? { forceChannel: forcedChannel } : {}),
            })
          }
        }
      } else {
        // Unknown channel fallback
        deliveryResult = {
          success: false,
          provider: 'smart_router',
          errorCode: `UNSUPPORTED_CHANNEL:${channel}`,
          errorCategory: 'PERMANENT' as const,
          deliveryState: 'FAILED' as const,
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      deliveryResult = {
        success: false,
        provider: 'inbox-provider',
        errorCode: errorMsg,
        errorCategory: 'UNCERTAIN' as const,
        deliveryState: 'UNKNOWN_RECONCILIATION_REQUIRED' as const,
      }
    }

    // Phase 3: Settle Delivery State and Append Attempt
    return prisma.$transaction(async (tx) => {
      const attemptNumber = claimedDelivery.attemptCount + 1

      if (deliveryResult.success) {
        await tx.inboxMessageDelivery.update({
          where: { id: deliveryRecordId },
          data: {
            state: 'SENT',
            lockedUntil: null,
            lockedBy: null,
            providerMessageId: deliveryResult.providerMessageId ?? null,
            lastError: null,
            lastErrorCategory: null,
          },
        })

        await tx.inboxDeliveryAttempt.create({
          data: {
            organizationId,
            deliveryId: deliveryRecordId,
            attemptNumber,
            status: 'SUCCESS',
            providerResponse: (deliveryResult.metadata as PrismaJson) ?? null,
          },
        })
      } else if (deliveryResult.errorCategory === 'UNCERTAIN') {
        await tx.inboxMessageDelivery.update({
          where: { id: deliveryRecordId },
          data: {
            state: 'UNKNOWN_RECONCILIATION_REQUIRED',
            lockedUntil: null,
            lockedBy: null,
            lastError: deliveryResult.errorCode ?? 'Uncertain outcome',
            lastErrorCategory: 'UNCERTAIN',
          },
        })

        await tx.inboxDeliveryAttempt.create({
          data: {
            organizationId,
            deliveryId: deliveryRecordId,
            attemptNumber,
            status: 'FAILURE',
            errorCode: deliveryResult.errorCode ?? null,
            errorCategory: 'UNCERTAIN',
            providerResponse: (deliveryResult.metadata as PrismaJson) ?? null,
          },
        })
      } else {
        const isExhausted = attemptNumber >= 3
        await tx.inboxMessageDelivery.update({
          where: { id: deliveryRecordId },
          data: {
            state: isExhausted ? 'FAILED' : 'PENDING',
            lockedUntil: null,
            lockedBy: null,
            lastError: deliveryResult.errorCode ?? 'Delivery failed',
            lastErrorCategory: deliveryResult.errorCategory ?? 'PERMANENT',
          },
        })

        await tx.inboxDeliveryAttempt.create({
          data: {
            organizationId,
            deliveryId: deliveryRecordId,
            attemptNumber,
            status: isExhausted ? 'RETRY_EXHAUSTED' : 'FAILURE',
            errorCode: deliveryResult.errorCode ?? null,
            errorCategory: deliveryResult.errorCategory ?? 'PERMANENT',
            providerResponse: (deliveryResult.metadata as PrismaJson) ?? null,
          },
        })
      }

      return tx.inboxMessageDelivery.findUniqueOrThrow({
        where: { id: deliveryRecordId },
      })
    })
  }

  async processPendingDeliveries(ctx: TenantContext, workerId = `worker-scan-${Date.now()}`) {
    const { organizationId } = ctx
    const now = new Date()

    const pendingDeliveries = await prisma.inboxMessageDelivery.findMany({
      where: {
        organizationId,
        OR: [{ state: 'PENDING' }, { state: 'PROCESSING', lockedUntil: { lt: now } }],
      },
      take: 20,
    })

    const results = []
    for (const delivery of pendingDeliveries) {
      const result = await this.dispatchDelivery(ctx, delivery.id, workerId)
      if (result) {
        results.push(result)
      }
    }
    return results
  }

  async reconcileDelivery(
    ctx: TenantContext,
    deliveryId: string,
    resolution: 'MARK_SENT' | 'FORCE_RETRY' | 'MARK_FAILED',
    note?: string,
  ) {
    const { organizationId } = ctx

    const delivery = await prisma.inboxMessageDelivery.findFirst({
      where: { id: deliveryId, organizationId },
    })

    if (!delivery) {
      throw new DeliveryNotFoundError()
    }

    const stateMap = {
      MARK_SENT: 'SENT' as const,
      FORCE_RETRY: 'PENDING' as const,
      MARK_FAILED: 'FAILED' as const,
    }

    return prisma.inboxMessageDelivery.update({
      where: { id: deliveryId },
      data: {
        state: stateMap[resolution],
        lockedUntil: null,
        lockedBy: null,
        reconciliationNote: note ? `[${resolution}] ${note}` : `[${resolution}] Operational reconciliation`,
      },
    })
  }
}

// Helper type
type PrismaJson = string | number | boolean | { [key: string]: PrismaJson } | PrismaJson[]

export const defaultInboxDeliveryService = new InboxDeliveryService()
