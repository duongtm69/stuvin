import { createHash } from 'node:crypto'
import { getUserPermissions, requirePermission } from '@stuvin/auth'
import { withTenantContext, type TenantPrismaClient, Prisma, type OnlineCheckoutSession, type ClassSchedule } from '@stuvin/db'
import {
  type TenantContext,
  type CreateCheckoutSessionDTO,
  type ConfirmCheckoutSessionDTO,
  PortalNotFoundError,
  PortalAccessDeniedError,
  PortalDomainError,
  HoldExpiredError,
  IdempotencyConflictError,
} from './types.ts'
import { Money } from '@stuvin/finance/money'
import { MembershipActivationService } from '@stuvin/finance/membership-activation'
import { packagePurchaseSchema } from '@stuvin/finance/package-checkout-contract'
import { assertCanAccessPortal, assertCanCreateBooking } from './policies.ts'
import { PortalAccessService } from './portal-access.service.ts'
import { lockCurrentPortalSession } from './portal-session-authority.ts'
import {
  acquireSessionLock,
  getOccurrenceOccupancyAndCapacity,
  checkDuplicateBooking,
} from '@stuvin/class'

export class PortalCheckoutService {
  private portalAccessService: PortalAccessService

  constructor(_tenantDb?: TenantPrismaClient, portalAccessService?: PortalAccessService) {
    this.portalAccessService = portalAccessService || new PortalAccessService(_tenantDb)
  }

  /**
   * Helper: Advisory lock on tenant resource
   */
  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  }

  private async lockActor(tx: Prisma.TransactionClient, ctx: TenantContext) {
    const [actor] = await tx.$queryRaw<Array<{ disabledAt: Date | null }>>`SELECT "disabledAt" FROM users WHERE id=${ctx.userId} FOR SHARE`
    if (!actor || actor.disabledAt) throw new PortalAccessDeniedError('Tài khoản không còn quyền truy cập.')
  }

  private async appointmentSession(tx: Prisma.TransactionClient, ctx: TenantContext) {
    if (!ctx.sessionId) throw new PortalDomainError('Unauthorized', 'UNAUTHORIZED', 401)
    await lockCurrentPortalSession(tx, { userId: ctx.userId, sessionId: ctx.sessionId })
  }

  private async authorizeAppointmentCheckout(tx: Prisma.TransactionClient, ctx: TenantContext, dto: CreateCheckoutSessionDTO) {
    if (!dto.appointmentId || !dto.idempotencyKey?.trim()) {
      throw new PortalDomainError('Appointment and request key are required', 'INVALID_CHECKOUT_INTENT', 400)
    }
    await this.appointmentSession(tx, ctx)

    // Different commands for one appointment share the same commercial fence.
    await tx.$queryRaw`SELECT id FROM appointments WHERE id=${dto.appointmentId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
    const appointment = await tx.appointment.findFirst({ where: { id: dto.appointmentId, organizationId: ctx.organizationId, deletedAt: null } })
    if (!appointment) throw new PortalNotFoundError('Appointment not found')
    if (!appointment.customerId || !appointment.customerProfileId) {
      throw new PortalDomainError('Lịch hẹn cần được studio xác minh người mua và người tham gia.', 'APPOINTMENT_PARTY_REVIEW_REQUIRED', 409)
    }
    if (dto.customerProfileId !== appointment.customerId || (dto.studentId && dto.studentId !== appointment.customerProfileId)) {
      throw new PortalAccessDeniedError('Người mua hoặc người tham gia không khớp lịch hẹn.')
    }
    await this.portalAccessService.assertDependentAuthorized(ctx, appointment.customerId, appointment.customerProfileId, tx)
    const archived = await tx.customerProfile.findFirst({ where: { organizationId: ctx.organizationId,
      id: { in: [appointment.customerId, appointment.customerProfileId] }, archivedAt: { not: null } }, select: { id: true } })
    if (archived) throw new PortalAccessDeniedError('Hồ sơ người mua hoặc người tham gia đã lưu trữ.')
    const disabled = await tx.featureFlag.findFirst({ where: { organizationId: ctx.organizationId, key: 'feature_customer_portal_enabled', enabled: false }, select: { id: true } })
    if (disabled) throw new PortalAccessDeniedError('Studio đang tạm dừng thanh toán trực tuyến.')
    await this.appointmentSession(tx, ctx)
    return appointment
  }

  private async authorizeAppointmentCheckoutResult(tx: Prisma.TransactionClient, ctx: TenantContext, session: OnlineCheckoutSession, operation: 'OBSERVE' | 'CANCEL') {
    await this.appointmentSession(tx, ctx)
    const permission = operation === 'CANCEL' ? 'finance.write' : 'finance.read'
    const permissions = await getUserPermissions(ctx.userId, ctx.organizationId, tx)
    const staff = permissions.includes('*') || permissions.includes('org.admin') || permissions.includes(permission)
    if (staff) await requirePermission(ctx.userId, ctx.organizationId, permission, tx)
    else if (session.userId !== ctx.userId) throw new PortalAccessDeniedError('Đơn mua không thuộc tài khoản hiện tại.')

    // Settlement locks the invoice before calendar/appointment rows. Cancellation
    // follows that order, including retries of an already cancelled checkout.
    if (operation === 'CANCEL' && session.invoiceId) {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${session.invoiceId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
    }
    if (!staff) {
      if (!session.appointmentId || !session.idempotencyKey) throw new PortalDomainError('Đơn lịch hẹn cần được studio kiểm tra.', 'APPOINTMENT_PARTY_REVIEW_REQUIRED', 409)
      await this.authorizeAppointmentCheckout(tx, ctx, { sessionType: 'APPOINTMENT', customerProfileId: session.customerProfileId,
        appointmentId: session.appointmentId, idempotencyKey: session.idempotencyKey })
    }
    await this.appointmentSession(tx, ctx)
  }

  private computePayloadHash(dto: CreateCheckoutSessionDTO): string {
    const raw = JSON.stringify({
      customerProfileId: dto.customerProfileId,
      studentId: dto.studentId || null,
      sessionType: dto.sessionType,
      offeringId: dto.offeringId || null,
      offeringPriceId: dto.offeringPriceId || null,
      ...(dto.expectedOfferingType ? { expectedOfferingType: dto.expectedOfferingType } : {}),
      ...(dto.expectedOfferingVersion ? { expectedOfferingVersion: dto.expectedOfferingVersion } : {}),
      classScheduleId: dto.classScheduleId || null,
      classSessionId: dto.classSessionId || null,
      appointmentId: dto.appointmentId || null,
    })
    return createHash('sha256').update(raw).digest('hex')
  }

  /**
   * Create an Online Checkout Session with server-resolved commercial snapshot.
   */
  async createCheckoutSession(ctx: TenantContext, dto: CreateCheckoutSessionDTO, transaction?: Prisma.TransactionClient): Promise<OnlineCheckoutSession> {
    assertCanAccessPortal(ctx)
    assertCanCreateBooking(ctx)

    const payloadHash = this.computePayloadHash(dto)
    const commandKey = dto.idempotencyKey ? 'portal-checkout:' + createHash('sha256').update(JSON.stringify([ctx.organizationId, dto.idempotencyKey])).digest('hex') : null

    const run = async (tx: Prisma.TransactionClient) => {
      // Take identity before advisory/resource locks, including the direct Portal ingress.
      await this.lockActor(tx, ctx)
      if (dto.idempotencyKey) await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:checkout-create:${dto.idempotencyKey}`)
      const appointment = dto.sessionType === 'APPOINTMENT' ? await this.authorizeAppointmentCheckout(tx, ctx, dto) : null
      // Recheck the current buyer/participant authority before returning a retry.
      if (dto.sessionType !== 'APPOINTMENT' && (dto.sessionType === 'MEMBERSHIP_OR_PACK' || dto.studentId)) {
        await this.portalAccessService.assertDependentAuthorized(
          ctx,
          dto.customerProfileId,
          dto.studentId || dto.customerProfileId,
          tx,
        )
      }

      // 2. Check Idempotency on OnlineCheckoutSession
      const existingSession = commandKey ? await tx.onlineCheckoutSession.findFirst({
        where: {
          organizationId: ctx.organizationId,
          OR: [{ idempotencyKey: commandKey }, ...(dto.idempotencyKey ? [{ idempotencyKey: dto.idempotencyKey }] : [])],
        },
      }) : null

      if (existingSession) {
        if (existingSession.userId !== ctx.userId || existingSession.payloadHash !== payloadHash) {
          throw new IdempotencyConflictError('Idempotency conflict: same key used with different payload')
        }
        if (dto.sessionType === 'APPOINTMENT') await this.appointmentSession(tx, ctx)
        return existingSession
      }

      let totalAmount: Prisma.Decimal | number = 0
      let entitlementId: string | null = null
      let currency = 'VND'
      let itemSnapshot: Prisma.InputJsonObject = {}
      let holdExpiresAt: Date | null = null
      let invoiceId: string | null = null

      if (dto.sessionType === 'MEMBERSHIP_OR_PACK') {
        if (!dto.offeringId) {
          throw new PortalDomainError('offeringId is required for MEMBERSHIP_OR_PACK checkout', 'INVALID_CHECKOUT_INTENT', 400)
        }

        await tx.$queryRaw`SELECT id FROM offerings WHERE id=${dto.offeringId} AND "organizationId"=${ctx.organizationId} FOR SHARE`
        const offering = await tx.offering.findFirst({
          where: {
            id: dto.offeringId,
            organizationId: ctx.organizationId,
            deletedAt: null, status: 'ACTIVE',
          },
          include: {
            prices: {
              where: { organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null, pricingModel: 'FLAT_FEE', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
              orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
            },
          },
        })

        if (!offering) {
          throw new PortalNotFoundError('Offering not found')
        }
        if ((dto.expectedOfferingType && offering.type !== dto.expectedOfferingType)
          || (dto.expectedOfferingVersion && offering.version !== dto.expectedOfferingVersion)) {
          throw new PortalDomainError('Gói đã thay đổi. Vui lòng tải lại trước khi mua.', 'PURCHASE_CATALOG_CHANGED', 409)
        }

        const price = dto.offeringPriceId
          ? offering.prices.find((p) => p.id === dto.offeringPriceId)
          : offering.prices[0]

        if (!price) {
          throw new PortalDomainError('No active price found for this offering', 'PRICE_NOT_FOUND', 400)
        }

        totalAmount = price.amount
        currency = price.currency
        try { if (!totalAmount.isFinite() || totalAmount.lt(0)) throw new Error('Invalid price'); new Money(totalAmount, currency) } catch { throw new PortalDomainError('Invalid purchase amount or currency', 'INVALID_PURCHASE_PRICE', 409) }

        itemSnapshot = {
          offeringId: offering.id,
          offeringName: offering.name,
          offeringType: offering.type,
          priceId: price.id,
          unitPrice: totalAmount.toFixed(4),
          currency,
        }

        if (offering.isNetworkPass) throw new PortalDomainError('Network purchase requires an accepted commercial agreement', 'NETWORK_PURCHASE_NOT_READY', 503)
        let purchase: ReturnType<typeof packagePurchaseSchema.parse> | null = null
        if (offering.type === 'CREDIT_PACK') {
          const parsed = packagePurchaseSchema.safeParse({ kind: 'STUVIN_CREDIT_PACK_PURCHASE_V1', organizationId: ctx.organizationId,
            customerProfileId: dto.customerProfileId, offeringId: offering.id, priceId: price.id, amount: totalAmount.toFixed(4), currency,
            credits: offering.creditsPerPeriod, intervalUnit: offering.intervalUnit, intervalCount: offering.intervalCount })
          if (!parsed.success || (offering.entitlementType && offering.entitlementType !== 'CREDIT_BASED'))
            throw new PortalDomainError('The credit pack needs valid credits and expiry configuration', 'PLAN_CONFIGURATION_REQUIRED', 409)
          purchase = parsed.data
          itemSnapshot = { ...itemSnapshot, purchase }
        }

        // Create pending invoice in finance
        const paymentCode = `STV${Math.random().toString(36).substring(2, 12).toUpperCase()}`
        const invoice = await tx.invoice.create({
          data: {
            organizationId: ctx.organizationId,
            customerProfileId: dto.customerProfileId,
            sourceType: 'PACKAGE',
            sourceId: offering.id,
            sourceKey: dto.idempotencyKey
              ? `checkout:${commandKey}`
              : `checkout:${ctx.organizationId}:${Date.now()}:${Math.random().toString(36).substring(2, 8)}`,
            amount: totalAmount,
            currency,
            description: `Checkout ${offering.name}`,
            pricingSourceType: 'OFFERING_PRICE',
            pricingSourceId: price.id,
            status: 'PENDING',
            paymentCode,
            dueAt: new Date(Date.now() + 86400000),
          },
        })
        invoiceId = invoice.id
        if (purchase) {
          const entitlement = await tx.entitlement.create({ data: { organizationId: ctx.organizationId, customerId: dto.customerProfileId,
            offeringId: offering.id, invoiceId, status: 'PENDING', initialCredits: purchase.credits, remainingCredits: 0 } })
          entitlementId = entitlement.id
        }
      } else if (dto.sessionType === 'APPOINTMENT') {
        if (!appointment) throw new PortalNotFoundError('Appointment not found')

        if (appointment.status === 'HELD' && appointment.holdExpiresAt && appointment.holdExpiresAt < new Date()) {
          throw new HoldExpiredError('Appointment hold has expired')
        }

        if (appointment.status === 'CANCELLED') throw new PortalDomainError('Lịch hẹn đã hủy.', 'APPOINTMENT_CANCELLED', 409)
        // Existing documents, including legacy documents from another ingress,
        // require recovery or an explicit amendment, never a second primary debt.
        const primary = await tx.invoice.findFirst({ where: { organizationId: ctx.organizationId,
          OR: [{ pricingSourceType: 'APPOINTMENT', pricingSourceId: appointment.id }, { sourceType: 'PACKAGE', sourceId: appointment.id }] }, select: { id: true } })
        if (primary) throw new PortalDomainError('Lịch hẹn đã có chứng từ thanh toán. Vui lòng kiểm tra đơn hiện có với studio.', 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', 409)
        if (!appointment.priceAmount || !appointment.currency || !appointment.priceAmount.isFinite() || appointment.priceAmount.lt(0)) {
          throw new PortalDomainError('Giá lịch hẹn cần được studio kiểm tra.', 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', 409)
        }
        totalAmount = appointment.priceAmount
        currency = appointment.currency
        try { new Money(totalAmount, currency) } catch { throw new PortalDomainError('Tiền tệ hoặc độ chính xác giá lịch hẹn không hợp lệ.', 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', 409) }
        holdExpiresAt = appointment.status === 'COMPLETED' ? null : appointment.holdExpiresAt

        itemSnapshot = {
          appointmentId: appointment.id,
          catalogQuoteId: appointment.catalogQuoteId,
          offeringId: appointment.offeringId,
          startAt: appointment.startAt,
          endAt: appointment.endAt,
          totalAmount: totalAmount.toFixed(4),
          currency,
          serviceSnapshot: appointment.serviceSnapshot,
          purchase: {
            kind: 'STUVIN_APPOINTMENT_PURCHASE_V1', organizationId: ctx.organizationId, appointmentId: appointment.id,
            buyerId: appointment.customerId, participantId: appointment.customerProfileId, offeringId: appointment.offeringId,
            amount: totalAmount.toFixed(4), currency, startAt: appointment.startAt.toISOString(), endAt: appointment.endAt.toISOString(),
            durationMinutes: appointment.durationMinutes, locationId: appointment.locationId, instructorProfileId: appointment.instructorProfileId,
            roomId: appointment.roomId, resourceIds: (await tx.appointmentResource.findMany({ where: { organizationId: ctx.organizationId, appointmentId: appointment.id }, orderBy: { resourceId: 'asc' } })).map(row => row.resourceId),
          },
        }

        const paymentCode = `STV${Math.random().toString(36).substring(2, 12).toUpperCase()}`
        const invoice = await tx.invoice.create({
          data: {
            organizationId: ctx.organizationId,
            customerProfileId: dto.customerProfileId,
            sourceType: 'PACKAGE',
            sourceId: appointment.id,
            sourceKey: 'appointment-primary:' + createHash('sha256').update(JSON.stringify([ctx.organizationId, appointment.id])).digest('hex'),
            amount: totalAmount,
            currency,
            description: `Appointment Service Checkout`,
            pricingSourceType: 'APPOINTMENT',
            pricingSourceId: appointment.id,
            status: 'PENDING',
            paymentCode,
            dueAt: new Date(Date.now() + 86400000),
          },
        })
        invoiceId = invoice.id
      } else if (dto.sessionType === 'CLASS_ENROLLMENT') {
        if (!dto.classScheduleId) {
          throw new PortalDomainError('classScheduleId is required for CLASS_ENROLLMENT checkout', 'INVALID_CHECKOUT_INTENT', 400)
        }

        let targetSessionId = dto.classSessionId
        if (!targetSessionId) {
          const candidateSessions = await tx.classSession.findMany({
            where: {
              classScheduleId: dto.classScheduleId,
              organizationId: ctx.organizationId,
              deletedAt: null,
            },
          })
          if (candidateSessions.length === 1 && candidateSessions[0]) {
            targetSessionId = candidateSessions[0].id
          }
        }

        let schedule: ClassSchedule | null = null
        if (targetSessionId) {
          await acquireSessionLock(tx, ctx.organizationId, targetSessionId)
          const capInfo = await getOccurrenceOccupancyAndCapacity(
            tx,
            ctx.organizationId,
            targetSessionId,
            dto.classScheduleId,
          )
          schedule = capInfo.schedule
          if (capInfo.isCapacityFull) {
            throw new PortalDomainError('Class is already full', 'CLASS_FULL', 409)
          }
          const duplicate = await checkDuplicateBooking(
            tx,
            ctx.organizationId,
            targetSessionId,
            dto.studentId || dto.customerProfileId,
          )
          if (duplicate) {
            throw new PortalDomainError('Student is already enrolled in this class', 'ALREADY_ENROLLED', 400)
          }
        } else {
          await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:schedule:${dto.classScheduleId}`)
          schedule = await tx.classSchedule.findFirst({
            where: {
              id: dto.classScheduleId,
              organizationId: ctx.organizationId,
              deletedAt: null,
            },
          })

          if (!schedule) {
            throw new PortalNotFoundError('Class schedule not found')
          }

          const activeCount = await tx.enrollment.count({
            where: {
              organizationId: ctx.organizationId,
              classScheduleId: dto.classScheduleId,
              status: { in: ['ACTIVE', 'BOOKED'] },
              deletedAt: null,
            },
          })

          if (schedule.maxCapacity !== null && activeCount >= schedule.maxCapacity) {
            throw new PortalDomainError('Class is already full', 'CLASS_FULL', 409)
          }
        }

        if (schedule.enrollmentFeeAmount === null) {
          throw new PortalDomainError('Class checkout price is not configured', 'PRICE_NOT_CONFIGURED', 400)
        }
        if (schedule.enrollmentFeeAmount.lte(0)) {
          throw new PortalDomainError('Free classes must use the booking flow', 'USE_FREE_BOOKING_FLOW', 400)
        }

        // Set seat hold for 15 minutes
        holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000)

        totalAmount = Number(schedule.enrollmentFeeAmount)
        currency = schedule.enrollmentFeeCurrency || 'VND'

        itemSnapshot = {
          classScheduleId: schedule.id,
          classSessionId: targetSessionId || null,
          className: schedule.name,
          totalAmount,
          currency,
        }

        const paymentCode = `STV${Math.random().toString(36).substring(2, 12).toUpperCase()}`
        const invoice = await tx.invoice.create({
          data: {
            organizationId: ctx.organizationId,
            customerProfileId: dto.customerProfileId,
            sourceType: 'ENROLLMENT',
            sourceId: schedule.id,
            sourceKey: dto.idempotencyKey
              ? `checkout:${commandKey}`
              : `checkout:${ctx.organizationId}:${Date.now()}:${Math.random().toString(36).substring(2, 8)}`,
            amount: totalAmount,
            currency,
            description: `Class drop-in: ${schedule.name}`,
            pricingSourceType: 'CLASS_SCHEDULE',
            pricingSourceId: schedule.id,
            status: 'PENDING',
            paymentCode,
            dueAt: new Date(Date.now() + 86400000),
          },
        })
        invoiceId = invoice.id
      }

      const session = await tx.onlineCheckoutSession.create({
        data: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId: dto.customerProfileId,
          sessionType: dto.sessionType,
          status: holdExpiresAt ? 'HELD' : 'PENDING',
          offeringId: dto.offeringId || null,
          offeringPriceId: dto.offeringPriceId || (typeof itemSnapshot.priceId === 'string' ? itemSnapshot.priceId : null),
          entitlementId,
          classScheduleId: dto.classScheduleId || null,
          classSessionId: dto.classSessionId || (typeof itemSnapshot.classSessionId === 'string' ? itemSnapshot.classSessionId : null),
          appointmentId: dto.appointmentId || null,
          invoiceId,
          itemSnapshot,
          totalAmount,
          currency,
          holdExpiresAt,
          idempotencyKey: commandKey,
          payloadHash,
        },
      })

      if (entitlementId) await tx.outboxEvent.create({ data: { organizationId: ctx.organizationId, eventType: 'portal.package_purchase_created',
        aggregateType: 'CHECKOUT_SESSION', aggregateId: session.id, idempotencyKey: `package-purchase:${session.id}`,
        payload: { invoiceId, entitlementId, purchase: itemSnapshot.purchase! } } })
      if (dto.sessionType === 'APPOINTMENT') await tx.auditLogBusiness.create({ data: { organizationId: ctx.organizationId,
        actorId: ctx.userId, entity: 'OnlineCheckoutSession', entityId: session.id, action: 'APPOINTMENT_CHECKOUT_CREATED',
        metadata: { invoiceId, purchase: itemSnapshot.purchase! } } })
      if (entitlementId && new Prisma.Decimal(totalAmount).isZero() && invoiceId) {
        const invoice = await tx.invoice.update({ where: { id: invoiceId }, data: { status: 'PAID', paidAt: new Date() } })
        await MembershipActivationService.activateSettledPurchase(tx, { organizationId: ctx.organizationId, invoice, receivedAt: invoice.paidAt! })
        return tx.onlineCheckoutSession.findFirstOrThrow({ where: { id: session.id, organizationId: ctx.organizationId } })
      }
      if (dto.sessionType === 'APPOINTMENT') await this.appointmentSession(tx, ctx)
      return session
    }
    return transaction ? run(transaction) : withTenantContext(ctx.organizationId, run)
  }

  /**
   * Observe the current checkout result; settlement has its own Finance authority.
   */
  async confirmCheckoutSession(
    ctx: TenantContext,
    dto: ConfirmCheckoutSessionDTO,
  ): Promise<OnlineCheckoutSession> {
    assertCanAccessPortal(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.lockActor(tx, ctx)
      // 1. Lock Checkout Session
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:checkout:${dto.sessionId}`)

      const session = await tx.onlineCheckoutSession.findFirst({
        where: {
          id: dto.sessionId,
          organizationId: ctx.organizationId,
        },
      })

      if (!session) {
        throw new PortalNotFoundError('Checkout session not found')
      }

      if (session.sessionType === 'APPOINTMENT') {
        await this.authorizeAppointmentCheckoutResult(tx, ctx, session, 'OBSERVE')
      } else {
        if (session.userId !== ctx.userId) await requirePermission(ctx.userId, ctx.organizationId, 'finance.read', tx)
      }

      if (session.status === 'COMPLETED') {
        return session
      }

      if (session.status === 'CANCELLED' || session.status === 'FAILED') {
        throw new PortalDomainError(`Cannot confirm session in ${session.status} status`, 'INVALID_SESSION_STATUS', 400)
      }

      // Check hold expiry
      if (session.holdExpiresAt && session.holdExpiresAt < new Date()) {
        throw new HoldExpiredError('Booking hold has expired. Cannot confirm checkout.')
      }

      // Only canonical Finance collection/provider ingress may record money.
      // Domain settlement completes the checkout; a supplied reference is never payment evidence.
      return session
    })
  }

  /**
   * Cancel an incomplete or abandoned checkout session.
   */
  async cancelCheckoutSession(ctx: TenantContext, sessionId: string): Promise<OnlineCheckoutSession> {
    assertCanAccessPortal(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      await this.lockActor(tx, ctx)
      // Lock Checkout Session for serial execution
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:checkout:${sessionId}`)

      const session = await tx.onlineCheckoutSession.findFirst({
        where: {
          id: sessionId,
          organizationId: ctx.organizationId,
        },
      })

      if (!session) {
        throw new PortalNotFoundError('Checkout session not found')
      }

      if (session.sessionType === 'APPOINTMENT') {
        await this.authorizeAppointmentCheckoutResult(tx, ctx, session, 'CANCEL')
      } else {
        if (session.userId !== ctx.userId) await requirePermission(ctx.userId, ctx.organizationId, 'finance.write', tx)
      }

      if (session.status === 'CANCELLED') {
        return session
      }

      if (session.status === 'COMPLETED') {
        throw new PortalDomainError('Cannot cancel a COMPLETED checkout session', 'SESSION_ALREADY_COMPLETED', 400)
      }

      if (session.status === 'EXPIRED' || session.status === 'FAILED') {
        throw new PortalDomainError(`Cannot cancel a ${session.status} checkout session`, 'INVALID_SESSION_STATUS', 400)
      }

      if (session.invoiceId) {
        const invoice = await tx.invoice.findFirst({
          where: { id: session.invoiceId, organizationId: ctx.organizationId },
          select: { id: true, discountId: true },
        })
        if (!invoice) {
          throw new PortalDomainError('Checkout invoice not found', 'INVOICE_NOT_FOUND', 404)
        }
        const lockedInvoice = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "invoices"
          WHERE id = ${invoice.id} AND "organizationId" = ${ctx.organizationId} AND status = 'PENDING'
          FOR UPDATE
        `
        if (lockedInvoice.length !== 1) {
          throw new PortalDomainError('Cannot cancel a checkout after payment settlement', 'INVOICE_ALREADY_SETTLED', 409)
        }
        const recordedTransfers = await tx.paymentTransaction.count({
          where: { organizationId: ctx.organizationId, invoiceId: invoice.id },
        })
        const recordedPayments = await tx.payment.count({ where: { organizationId: ctx.organizationId, invoiceId: invoice.id } })
        if (recordedTransfers > 0 || recordedPayments > 0) {
          throw new PortalDomainError('Checkout has a recorded payment that requires reconciliation', 'PAYMENT_RECONCILIATION_REQUIRED', 409)
        }
        const cancelledInvoice = await tx.invoice.updateMany({
          where: { id: invoice.id, organizationId: ctx.organizationId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        })
        if (cancelledInvoice.count !== 1) {
          throw new PortalDomainError('Cannot cancel a checkout after payment settlement', 'INVOICE_ALREADY_SETTLED', 409)
        }
        if (invoice.discountId) {
          await tx.discount.updateMany({
            where: { id: invoice.discountId, organizationId: ctx.organizationId, uses: { gt: 0 } },
            data: { uses: { decrement: 1 }, version: { increment: 1 } },
          })
        }
      }

      await tx.entitlement.updateMany({ where: { organizationId: ctx.organizationId, invoiceId: session.invoiceId, id: session.entitlementId ?? '', status: 'PENDING' }, data: { status: 'CANCELLED' } })

      const updated = await tx.onlineCheckoutSession.update({
        where: { id: session.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
        },
      })

      // If there was a held appointment, cancel it
      if (session.appointmentId) {
        await tx.appointment.updateMany({
          where: { id: session.appointmentId, organizationId: ctx.organizationId, status: 'HELD' },
          data: {
            status: 'CANCELLED',
            cancellationReason: 'Checkout session cancelled',
            cancelledAt: new Date(),
            version: { increment: 1 },
          },
        })
      }

      if (session.sessionType === 'APPOINTMENT') await this.appointmentSession(tx, ctx)
      return updated
    })
  }
}
