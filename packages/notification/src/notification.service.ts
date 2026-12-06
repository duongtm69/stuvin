/**
 * notification.service.ts — Core Business Logic for Notification Domain
 *
 * Mandated Rules:
 * 1. Recipient XOR: logical recipient must be recipientUserId XOR recipientStudentId
 * 2. Template Fallback: DB tenant override -> System Default in source code (defaults.ts)
 * 3. Preference Enforcement: user preferences checked before enqueueing delivery
 * 4. Destination Unresolvable: creates SKIPPED delivery with lastError without failing domain event
 * 5. Idempotency: idempotencyKey @@unique([organizationId, idempotencyKey])
 */

import { Prisma } from '@stuvin/db'
import type {
  TenantContext,
  Notification,
  NotificationDelivery,
  CreateNotificationInput,
  RecipientResolver,
  NotificationChannel,
} from './notification.types.ts'
import { RecipientXorError } from './notification.types.ts'
import type { NotificationRepository } from './notification.repository.ts'
import { getSystemDefaultTemplate } from './templates/defaults.ts'
import { renderTemplate } from './templates/renderer.ts'
import { RecipientXorSchema, validateTemplateVariables } from './notification.validator.ts'

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly recipientResolver: RecipientResolver,
  ) {}

  /**
   * createNotification — processes domain notification request, resolves recipient destinations,
   * checks user preferences, renders templates, and stores Notification + Delivery records.
   */
  async createNotification(
    ctx: TenantContext,
    input: CreateNotificationInput,
  ): Promise<{ notification: Notification; deliveries: NotificationDelivery[] }> {
    // 1. Validate Recipient XOR
    const xorValidation = RecipientXorSchema.safeParse({
      recipientUserId: input.recipientUserId,
      recipientStudentId: input.recipientStudentId,
      recipientCustomerProfileId: input.recipientCustomerProfileId,
    })
    if (!xorValidation.success) {
      throw new RecipientXorError()
    }

    // 2. Validate template variables against Zod schema for notificationType
    const templateKey = input.templateKey ?? input.type.toLowerCase()
    const validatedVariables = input.templateVariables
      ? validateTemplateVariables(templateKey, input.templateVariables)
      : {}

    // 3. Resolve template (DB tenant override -> fallback system default in code)
    const locale = input.locale ?? 'vi'
    const templateTitle = input.title ?? 'Thông báo STUVIN'

    // 4. Resolve recipient destinations via RecipientResolver port
    const targetRecipient: { userId?: string; studentId?: string } = {}
    if (input.recipientUserId) targetRecipient.userId = input.recipientUserId
    if (input.recipientCustomerProfileId) targetRecipient.studentId = input.recipientCustomerProfileId
    if (input.recipientStudentId) targetRecipient.studentId = input.recipientStudentId

    const resolvedRecipient = await this.recipientResolver.resolveRecipient(
      ctx.organizationId,
      targetRecipient,
    )

    // Determine target channels
    const channels: NotificationChannel[] = []
    if (resolvedRecipient.inAppEligible && (resolvedRecipient.userId || resolvedRecipient.studentId)) {
      channels.push('IN_APP')
    }
    if (resolvedRecipient.emailEligible && resolvedRecipient.email) {
      channels.push('EMAIL')
    }

    // If destination completely unresolvable (e.g. student without user and without email)
    if (channels.length === 0) {
      console.warn(
        `[notification] Unresolvable recipient destination for studentId=${input.recipientCustomerProfileId ?? input.recipientStudentId} userId=${input.recipientUserId}. Creating SKIPPED delivery record.`,
      )
    }

    // 5. Create main Notification record
    // Render body using template (if template available) or raw body
    let renderedBody = input.body ?? ''

    const sampleChannel: NotificationChannel = channels.includes('EMAIL') ? 'EMAIL' : 'IN_APP'
    const dbTemplate = await this.repo.findTenantTemplate(ctx.organizationId, templateKey, sampleChannel, locale)
    const systemTemplate = getSystemDefaultTemplate(templateKey, sampleChannel, locale)
    const templateText = dbTemplate?.templateBody ?? systemTemplate?.templateBody

    if (templateText) {
      renderedBody = renderTemplate(templateText, validatedVariables, templateKey, false)
    }

    const createInput: Parameters<typeof this.repo.createNotification>[0] = {
      organizationId: ctx.organizationId,
      type: input.type,
      title: templateTitle,
      body: renderedBody,
    }
    const finalUserId = input.recipientUserId ?? resolvedRecipient.userId
    const finalStudentId = input.recipientCustomerProfileId ?? input.recipientStudentId ?? resolvedRecipient.studentId
    if (finalUserId) createInput.recipientUserId = finalUserId
    if (finalStudentId) {
      createInput.recipientStudentId = finalStudentId
      createInput.recipientCustomerProfileId = finalStudentId
    }
    if (input.data) createInput.data = input.data
    if (input.sourceEventId) createInput.sourceEventId = input.sourceEventId
    if (input.sourceEventType) createInput.sourceEventType = input.sourceEventType

    let notifIdempotencyKey: string | undefined
    if (input.sourceEventId) {
      notifIdempotencyKey = `notif:${ctx.organizationId}:${input.sourceEventId}:${input.type}:${finalUserId ?? finalStudentId ?? 'unknown'}`
      createInput.idempotencyKey = notifIdempotencyKey
    }

    let notification: Notification
    try {
      notification = await this.repo.createNotification(createInput)
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && notifIdempotencyKey) {
        const existing = await this.repo.findNotificationByIdempotencyKey(ctx.organizationId, notifIdempotencyKey)
        if (existing) {
          console.log(`[notification] Duplicate domain event ignored (notifIdempotencyKey: ${notifIdempotencyKey}). Returning existing notification.`)
          return { notification: existing, deliveries: [] }
        }
      }
      throw err
    }

    const deliveries: NotificationDelivery[] = []

    // 6. Create Delivery records per channel
    if (channels.length === 0) {
      // Unresolvable recipient -> create SKIPPED delivery
      const idempotencyKey = `unresolvable:${input.sourceEventId ?? notification.id}`
      const delivery = await this.repo.createDelivery({
        organizationId: ctx.organizationId,
        notificationId: notification.id,
        channel: 'IN_APP',
        destination: 'UNRESOLVABLE',
        status: 'SKIPPED',
        idempotencyKey,
        lastError: 'UNRESOLVABLE_DESTINATION: No email or userId found for recipient',
      })
      deliveries.push(delivery)
      return { notification, deliveries }
    }

    for (const channel of channels) {
      const destination = channel === 'IN_APP'
        ? (resolvedRecipient.userId ?? resolvedRecipient.studentId ?? 'unknown')
        : (resolvedRecipient.email ?? '')

      // Check User Preference (only if recipient is a User)
      let isEnabled = true
      if (resolvedRecipient.userId) {
        isEnabled = await this.repo.isChannelEnabledForUser(
          ctx.organizationId,
          resolvedRecipient.userId,
          input.type,
          channel,
        )
      }

      const idempotencyKey = `${notification.id}:${channel}:${destination}`

      try {
        const delivery = await this.repo.createDelivery({
          organizationId: ctx.organizationId,
          notificationId: notification.id,
          channel,
          destination,
          status: isEnabled ? 'PENDING' : 'SKIPPED',
          provider: channel === 'IN_APP' ? 'INTERNAL' : 'RESEND',
          idempotencyKey,
        })
        deliveries.push(delivery)
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          // Idempotent retry guard: if delivery already exists for this idempotencyKey, retrieve existing
          const existing = await this.repo.findDeliveryByIdempotencyKey(ctx.organizationId, idempotencyKey)
          if (existing) deliveries.push(existing)
        } else {
          throw err
        }
      }
    }

    // Process PUSH channel if recipient has registered active push tokens
    if (resolvedRecipient.userId && resolvedRecipient.pushTokens && resolvedRecipient.pushTokens.length > 0) {
      const isPushEnabled = await this.repo.isChannelEnabledForUser(
        ctx.organizationId,
        resolvedRecipient.userId,
        input.type,
        'PUSH',
      )

      for (const token of resolvedRecipient.pushTokens) {
        const idempotencyKey = `${notification.id}:PUSH:${token}`
        try {
          const delivery = await this.repo.createDelivery({
            organizationId: ctx.organizationId,
            notificationId: notification.id,
            channel: 'PUSH',
            destination: token,
            status: isPushEnabled ? 'PENDING' : 'SKIPPED',
            provider: 'EXPO_PUSH',
            idempotencyKey,
          })
          deliveries.push(delivery)
        } catch (err: unknown) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            const existing = await this.repo.findDeliveryByIdempotencyKey(ctx.organizationId, idempotencyKey)
            if (existing) deliveries.push(existing)
          } else {
            throw err
          }
        }
      }
    }

    return { notification, deliveries }
  }

  // ----------------------------------------------------------------
  // Self-Service Preferences API (ctx.userId MUST match userId)
  // ----------------------------------------------------------------

  async updateSelfPreference(
    ctx: TenantContext,
    input: { notificationType: string; channel: NotificationChannel; enabled: boolean },
  ) {
    // Mandated: ctx.userId MUST be the owner of preference
    return this.repo.setUserPreference(
      ctx.organizationId,
      ctx.userId,
      input.notificationType,
      input.channel,
      input.enabled,
    )
  }

  async getSelfPreferences(ctx: TenantContext) {
    return this.repo.findUserPreferences(ctx.organizationId, ctx.userId)
  }

  // ----------------------------------------------------------------
  // In-App Notification Query & Mark Read
  // ----------------------------------------------------------------

  async getMyNotifications(ctx: TenantContext, unreadOnly = false) {
    return this.repo.findUserNotifications(ctx, ctx.userId, { unreadOnly })
  }

  async markAsRead(ctx: TenantContext, id: string) {
    return this.repo.markNotificationAsRead(ctx, id)
  }

  /**
   * sendWaitlistPromotionNotification — Gửi thông báo khi học viên được đôn từ Waitlist lên chính thức
   * Hỗ trợ Zalo ZNS / Push Notification / In-App
   */
  async sendWaitlistPromotionNotification(payload: {
    organizationId: string
    studentId: string
    studentName?: string | undefined
    className?: string | undefined
    classTime?: string | Date | undefined
    enrollmentId?: string | undefined
    channel?: 'ZALO' | 'PUSH' | 'IN_APP' | 'EMAIL' | undefined
  }): Promise<{ notification: Notification; deliveries: NotificationDelivery[] }> {
    const timeStr = payload.classTime
      ? typeof payload.classTime === 'string'
        ? payload.classTime
        : payload.classTime.toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })
      : 'sắp tới'
    const className = payload.className ?? 'Lớp học'

    const body = `Chúc mừng! Bạn đã có suất chính thức trong lớp ${className} lúc ${timeStr}. Hệ thống đã tự động xác nhận đặt chỗ của bạn.`

    const ctx: TenantContext = {
      organizationId: payload.organizationId,
      userId: payload.studentId,
      role: 'STUDENT',
      permissions: [],
    }

    return this.createNotification(ctx, {
      organizationId: payload.organizationId,
      recipientStudentId: payload.studentId,
      type: 'waitlist_promoted',
      title: 'Chúc mừng có chỗ chính thức',
      body,
      templateVariables: {
        className,
        classTime: timeStr,
        studentName: payload.studentName ?? 'Học viên',
      },
      ...(payload.enrollmentId ? { sourceEventId: payload.enrollmentId, sourceEventType: 'class.waitlist_promoted' } : {}),
    })
  }
}
