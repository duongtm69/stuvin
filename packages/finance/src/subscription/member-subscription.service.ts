/**
 * packages/finance/src/subscription/member-subscription.service.ts
 *
 * Canonical Member Subscription Service for Domain A (Studio -> Member).
 * Orchestrates subscriptions, deterministic billing periods, price snapshots,
 * and entitlement activations.
 */

import {
  prisma,
  Prisma,
  withTenantContext,
  type MemberSubscription,
  type MemberSubscriptionStatus,
  type MemberSubscriptionPeriod,
  type Invoice,
  type Entitlement,
  type OfferingPrice,
} from '@stuvin/db'

import {
  type CreateInitialSubscriptionInput,
  type SettleSubscriptionPeriodInput,
  type ActivateZeroPriceSubscriptionInput,
  type RequestPlanChangeInput,
  type PauseSubscriptionInput,
  type ResumeSubscriptionInput,
  type CancelSubscriptionInput,
  type QueryDueManualSubscriptionsInput,
  type ProcessManualRenewalInput,
  type ProcessManualRenewalResult,
  type ActivateSettledPeriodInput,
  type ActivateSettledPeriodResult,
  type ActivateDueSettledPeriodsInput,
  type ActivateDueSettledPeriodsResult,
  SubscriptionNotFoundError,
  PlanChangeConflictError,
  MemberSubscriptionDomainError,
} from './member-subscription.types.ts'

import { settleVerifiedMemberPeriod } from './manual-period-settlement.ts'
import { grantSubscriptionPeriodEntitlement } from './member-period-entitlement.ts'
import { isManualPlanSnapshot, activateManualPlanPeriod, verifyManualPlanInvoice } from './manual-plan-snapshot.ts'
import { applyProviderPlanSnapshot } from './provider-plan-snapshot.ts'
import { readMemberInvoiceCashBalance } from '../member-invoice-cash.ts'
import { validateSubscriptionTransition } from './member-subscription-state-machine.ts'
import { calculatePeriodBounds } from './billing-interval.ts'
import {
  validateProviderCapability,
  assertDomainAMerchantBoundary,
} from './provider-capabilities.ts'

export class MemberSubscriptionService {
  constructor(private readonly db: typeof prisma = prisma, private readonly discoveryDb?: typeof prisma) {}

  private grantPeriodEntitlement(tx: Prisma.TransactionClient, subscription: MemberSubscription, start: Date, end: Date, invoiceId: string | null): Promise<Entitlement> {
    return grantSubscriptionPeriodEntitlement(tx, subscription, start, end, invoiceId)
  }

  private resolveRenewalPrice(organizationId: string, prices: OfferingPrice[], canonicalPriceId: string | null, asOf: Date): OfferingPrice {
    const price = canonicalPriceId
      ? prices.find((candidate) => candidate.id === canonicalPriceId)
      : prices
        .filter((candidate) => candidate.status === 'ACTIVE' && candidate.effectiveFrom <= asOf && (!candidate.effectiveTo || candidate.effectiveTo > asOf))
        .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0]
    if (!price || price.organizationId !== organizationId) {
      throw new MemberSubscriptionDomainError('A verified subscription price is required for renewal', 'PRICE_NOT_FOUND', 409)
    }
    if (!Number.isFinite(Number(price.amount)) || Number(price.amount) < 0 || !/^[A-Z]{3}$/.test(price.currency)) {
      throw new MemberSubscriptionDomainError('Subscription price or currency is invalid', 'INVALID_SUBSCRIPTION_PRICE', 409)
    }
    return price
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  }

  private assertUnbilledDraftPeriod(period: MemberSubscriptionPeriod | null, organizationId: string): void {
    if (period && (
      period.organizationId !== organizationId || period.status !== 'PENDING'
      || period.invoiceId !== null || period.settledAt !== null
      || period.activatedAt !== null || period.commercialSnapshot !== null
    )) {
      throw new MemberSubscriptionDomainError(
        'The existing period needs financial reconciliation before invoicing',
        'PERIOD_RECONCILIATION_REQUIRED', 409,
      )
    }
  }

  private assertPeriodInvoiceOwner(period: (MemberSubscriptionPeriod & { invoice: Invoice | null }) | null, subscription: MemberSubscription): void {
    if (period && (period.organizationId !== subscription.organizationId || (period.invoice && (
      period.invoice.organizationId !== subscription.organizationId
      || period.invoice.customerProfileId !== subscription.customerProfileId
      || period.invoice.sourceType !== 'MEMBER_SUBSCRIPTION' || period.invoice.sourceId !== subscription.id
    )))) {
      throw new MemberSubscriptionDomainError(
        'The period invoice does not match its subscription',
        'PERIOD_RECONCILIATION_REQUIRED', 409,
      )
    }
  }

  private async persistInvoicedPeriod(
    tx: Prisma.TransactionClient,
    existing: MemberSubscriptionPeriod | null,
    data: {
      organizationId: string
      memberSubscriptionId: string
      periodStart: Date
      periodEnd: Date
      invoiceId: string
      status: string
      settledAt: Date | null
      activatedAt: Date | null
    },
  ): Promise<MemberSubscriptionPeriod> {
    if (!existing) return tx.memberSubscriptionPeriod.create({ data })
    this.assertUnbilledDraftPeriod(existing, data.organizationId)
    const updated = await tx.memberSubscriptionPeriod.updateMany({
      where: {
        id: existing.id, organizationId: data.organizationId, memberSubscriptionId: data.memberSubscriptionId,
        periodStart: data.periodStart, periodEnd: data.periodEnd, status: 'PENDING',
        invoiceId: null, settledAt: null, activatedAt: null, commercialSnapshot: { equals: Prisma.DbNull },
      },
      data: { invoiceId: data.invoiceId, status: data.status, settledAt: data.settledAt, activatedAt: data.activatedAt },
    })
    if (updated.count !== 1) {
      throw new MemberSubscriptionDomainError(
        'The billing period changed during reconciliation', 'PERIOD_RECONCILIATION_REQUIRED', 409,
      )
    }
    await tx.auditLogBusiness.create({
      data: {
        organizationId: data.organizationId, entity: 'MemberSubscriptionPeriod', entityId: existing.id,
        action: 'member_unbilled_draft_period_invoiced', actorId: 'system:member-billing',
        metadata: { invoiceId: data.invoiceId, subscriptionId: data.memberSubscriptionId },
      },
    })
    return tx.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: existing.id } })
  }

  private async emitOutboxEvent(
    tx: Prisma.TransactionClient,
    event: {
      organizationId: string
      eventType: string
      aggregateType?: string
      aggregateId?: string
      payload: Prisma.InputJsonValue
      idempotencyKey: string
    },
  ): Promise<void> {
    await tx.outboxEvent.upsert({
      where: { idempotencyKey: event.idempotencyKey },
      create: { ...event, aggregateType: event.aggregateType ?? null, aggregateId: event.aggregateId ?? null, status: 'PENDING' },
      update: {},
    })
  }

  /**
   * Helper to generate a pre-filled VietQR payment code.
   */
  private generatePaymentCode(): string {
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
    let code = 'STV'
    for (let i = 0; i < 10; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    return code
  }

  /**
   * Creates a new MemberSubscription in PENDING status with its initial billing period,
   * pending invoice, and pending entitlement (R4A-1, R4A-4, R4A-9).
   */
  async createInitialSubscription(input: CreateInitialSubscriptionInput): Promise<{
    subscription: MemberSubscription
    period: MemberSubscriptionPeriod
    invoice: Invoice
    entitlement: Entitlement
  }> {
    // 1. Merchant boundary & capability verification
    assertDomainAMerchantBoundary({
      providerAccountId: input.paymentMethodRef,
    })

    const collectionMode = input.collectionMode ?? 'MANUAL_INVOICE'
    const billingExecutionMode = input.billingExecutionMode ?? 'MANUAL'
    const billingProvider = input.billingProvider ?? 'SEPAY'

    validateProviderCapability(billingProvider, billingExecutionMode, collectionMode)

    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      // Concurrency Guard (R4A-8): Pessimistic advisory lock on business identity (member + offering)
      await this.acquireAdvisoryLock(
        tx,
        `sub:create:${input.organizationId}:${input.customerProfileId}:${input.offeringId}`,
      )

      // Idempotency Policy: Return existing pending subscription and pending invoice
      const existingPendingSub = await tx.memberSubscription.findFirst({
        where: {
          organizationId: input.organizationId,
          customerProfileId: input.customerProfileId,
          offeringId: input.offeringId,
          status: 'PENDING',
        },
        include: {
          periods: { orderBy: { createdAt: 'desc' }, include: { invoice: true } },
          entitlements: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      })

      if (existingPendingSub) {
        const entitlement = existingPendingSub.entitlements[0]
        const opening = existingPendingSub.periods.find(period => period.periodStart.getTime() === existingPendingSub.currentPeriodStart.getTime()
          && period.periodEnd.getTime() === existingPendingSub.currentPeriodEnd.getTime() && period.invoiceId === entitlement?.invoiceId)
        if (!opening?.invoice || opening.invoice.status !== 'PENDING' || !entitlement) throw new MemberSubscriptionDomainError('The pending opening contract needs reconciliation', 'PERIOD_RECONCILIATION_REQUIRED', 409)
        return { subscription: existingPendingSub, period: opening, invoice: opening.invoice, entitlement }
      }

      const customer = await tx.customerProfile.findFirst({ where: { id: input.customerProfileId, organizationId: input.organizationId, deletedAt: null }, select: { id: true } })
      if (!customer) throw new MemberSubscriptionDomainError('Customer not found in this studio', 'CUSTOMER_NOT_FOUND', 404)

      // 2. Fetch offering and active price
      const offering = await tx.offering.findFirst({
        where: {
          id: input.offeringId,
          organizationId: input.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
        },
        include: {
          prices: {
            where: { organizationId: input.organizationId, status: 'ACTIVE', deletedAt: null, pricingModel: 'FLAT_FEE', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
            orderBy: { createdAt: 'desc' },
          },
        },
      })

      if (!offering) {
        throw new MemberSubscriptionDomainError(
          `Offering ${input.offeringId} not found in organization ${input.organizationId}`,
          'OFFERING_NOT_FOUND',
          404,
        )
      }

      const price = input.canonicalPriceId
        ? offering.prices.find((p) => p.id === input.canonicalPriceId)
        : offering.prices[0]

      if (!price) {
        throw new MemberSubscriptionDomainError(
          `No active price found for offering ${offering.id}`,
          'PRICE_NOT_FOUND',
          400,
        )
      }

      // Contract terms come from structured catalog fields or explicit, validated contract input.
      const intervalUnit = input.intervalUnit ?? offering.intervalUnit
      const intervalCount = input.intervalCount ?? offering.intervalCount
      const entitlementType = input.entitlementType ?? offering.entitlementType
      const creditsPerPeriod = entitlementType === 'CREDIT_BASED' ? input.creditsPerPeriod ?? offering.creditsPerPeriod ?? null : null
      if (!intervalUnit || !intervalCount || !Number.isInteger(intervalCount) || intervalCount < 1 || !entitlementType
        || (entitlementType === 'CREDIT_BASED' && (creditsPerPeriod === null || !Number.isInteger(creditsPerPeriod) || creditsPerPeriod < 1))) {
        throw new MemberSubscriptionDomainError('The offering needs a complete structured membership contract', 'PLAN_CONFIGURATION_REQUIRED', 409)
      }
      if (!Number.isFinite(Number(price.amount)) || Number(price.amount) < 0 || !/^[A-Z]{3}$/.test(price.currency)) {
        throw new MemberSubscriptionDomainError('The offering price or currency is invalid', 'INVALID_SUBSCRIPTION_PRICE', 409)
      }
      const rolloverPolicy = input.rolloverPolicy ?? offering.rolloverPolicy ?? 'EXPIRE'

      const startDate = new Date()
      const { periodStart, periodEnd } = calculatePeriodBounds(startDate, intervalUnit, intervalCount)

      const amountNum = Number(price.amount)
      const currency = price.currency
      const isZeroAmount = amountNum === 0

      // 4. Create MemberSubscription (PENDING by default)
      const subscription = await tx.memberSubscription.create({
        data: {
          organizationId: input.organizationId,
          customerProfileId: input.customerProfileId,
          offeringId: offering.id,
          canonicalPriceId: price.id,
          status: 'PENDING',
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          nextBillingAt: periodEnd,
          cancelAtPeriodEnd: false,
          billingProvider,
          billingExecutionMode,
          collectionMode,
          commercialModel: input.commercialModel ?? 'DIRECT_MERCHANT',
          intervalUnit,
          intervalCount,
          paymentMethodRef: input.paymentMethodRef ?? null,
          entitlementType,
          creditsPerPeriod,
          rolloverPolicy,
          version: 1,
        },
      })

      // 5. Create Deterministic MemberSubscriptionPeriod (R4A-5)
      const period = await tx.memberSubscriptionPeriod.create({
        data: {
          organizationId: input.organizationId,
          memberSubscriptionId: subscription.id,
          periodStart,
          periodEnd,
          status: 'PENDING',
        },
      })

      // 6. Create Invoice in PENDING status (with deterministic sourceKey)
      const paymentCode = this.generatePaymentCode()
      const invoiceSourceKey = `member-subscription-period:${subscription.id}:${periodStart.toISOString()}:${periodEnd.toISOString()}`

      const invoice = await tx.invoice.create({
        data: {
          organizationId: input.organizationId,
          customerProfileId: input.customerProfileId,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: subscription.id,
          sourceKey: invoiceSourceKey,
          amount: price.amount,
          currency,
          description: `Subscription Period [${offering.name}]`,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: price.id,
          status: 'PENDING',
          paymentCode,
          dueAt: periodEnd,
        },
      })

      // Link invoice to period
      await tx.memberSubscriptionPeriod.update({
        where: { id: period.id },
        data: { invoiceId: invoice.id },
      })

      // 7. Create immutable invoice line snapshot (R1/R4A-7)
      await tx.invoiceLine.create({
        data: {
          invoiceId: invoice.id,
          description: `${offering.name} (${intervalCount} ${intervalUnit})`,
          quantity: 1,
          unitAmount: price.amount,
          currency,
          discount: 0,
          tax: 0,
          lineTotal: price.amount,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: price.id,
        },
      })

      // 8. Create Entitlement in PENDING status (R4A-4: must not activate before settlement)
      const initialCredits = entitlementType === 'CREDIT_BASED' ? creditsPerPeriod : null
      const entitlement = await tx.entitlement.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerProfileId,
          offeringId: offering.id,
          invoiceId: invoice.id,
          memberSubscriptionId: subscription.id,
          status: 'PENDING',
          validFrom: periodStart,
          validUntil: periodEnd,
          initialCredits,
          remainingCredits: 0, // 0 until settlement confirmed
          autoRenew: true,
          renewalInterval: `${intervalCount}_${intervalUnit}`,
          nextBillingDate: periodEnd,
          tier: offering.name,
          version: 1,
        },
      })

      // If intentionally zero price, activate immediately via explicit zero-price rule (R4A-10)
      if (isZeroAmount) {
        const activatedAt = new Date()
        await this.executeZeroPriceActivationInternal(tx, input.organizationId, subscription.id, invoice.id, activatedAt)
        subscription.status = 'ACTIVE'
        invoice.status = 'PAID'
        invoice.paidAt = activatedAt
        period.status = 'ACTIVE'
        period.settledAt = activatedAt
        period.activatedAt = activatedAt
        entitlement.status = 'ACTIVE'
        entitlement.remainingCredits = initialCredits
      }

      return {
        subscription,
        period,
        invoice,
        entitlement,
      }
    })
  }

  /**
   * Settles a subscription period upon verified payment (R4A-4, R4A-21).
   * Transitions MemberSubscription to ACTIVE, Entitlement to ACTIVE, and grants credits exactly once.
   */
  async settleSubscriptionPeriod(input: SettleSubscriptionPeriodInput): Promise<{
    subscription: MemberSubscription; invoice: Invoice; entitlement: Entitlement
  }> {
    return this.db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      return settleVerifiedMemberPeriod(tx, input)
    })
  }

  /**
   * Activates an already-paid/settled MemberSubscriptionPeriod when its periodStart boundary arrives.
   * Enforces: SETTLEMENT_TIME != EFFECTIVE_TIME (R4B-1 Closing).
   * Exactly-once activation, exactly-once credit grant.
   */
  async activateSettledPeriod(input: ActivateSettledPeriodInput): Promise<ActivateSettledPeriodResult> {
    const asOf = input.asOf ?? new Date()
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      const periodRecord = await tx.memberSubscriptionPeriod.findFirst({
        where: {
          id: input.periodId,
          organizationId: input.organizationId,
        },
      })

      if (!periodRecord) {
        return { outcome: 'NOT_FOUND', reason: `Period ${input.periodId} not found` }
      }

      // Mutation order matches payment and cancellation: subscription before period.
      await this.acquireAdvisoryLock(tx, `sub:${periodRecord.memberSubscriptionId}`)
      await this.acquireAdvisoryLock(tx, `sub:activate_period:${periodRecord.id}`)

      // Refetch period inside lock
      const period = await tx.memberSubscriptionPeriod.findUnique({
        where: { id: periodRecord.id },
      })

      if (!period) {
        return { outcome: 'NOT_FOUND', reason: `Period ${periodRecord.id} not found` }
      }

      if (isManualPlanSnapshot(period.commercialSnapshot)) {
        return activateManualPlanPeriod(tx, input.organizationId, period, asOf)
      }

      if (period.activatedAt !== null || period.status === 'ACTIVE') {
        return {
          outcome: 'ALREADY_ACTIVATED',
          period,
          reason: 'Period is already activated',
        }
      }

      if (!period.settledAt || (period.status !== 'SETTLED' && period.status !== 'PAID')) {
        return {
          outcome: 'NOT_SETTLED',
          period,
          reason: 'Period is not financially settled',
        }
      }

      if (period.periodStart > asOf) {
        return {
          outcome: 'NOT_YET_DUE',
          period,
          reason: `Period starts at ${period.periodStart.toISOString()}, which is after asOf ${asOf.toISOString()}`,
        }
      }

      await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${period.memberSubscriptionId} AND "organizationId" = ${input.organizationId} FOR UPDATE`
      let subscription = await tx.memberSubscription.findFirst({
        where: { id: period.memberSubscriptionId, organizationId: input.organizationId },
      })
      if (!subscription) return { outcome: 'NOT_FOUND', reason: 'Subscription not found in this studio' }
      if (subscription.status === 'CANCELED' || subscription.status === 'EXPIRED' || period.periodEnd <= asOf || period.periodStart < subscription.currentPeriodStart) {
        await tx.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { status: subscription.status === 'CANCELED' ? 'CANCELED' : 'EXPIRED' } })
        return { outcome: 'NOT_SETTLED', period, reason: 'Paid period is no longer eligible for activation' }
      }

      if (subscription.billingExecutionMode === 'MANUAL') {
        if (!period.invoiceId) throw new MemberSubscriptionDomainError('The settled period needs an invoice', 'PERIOD_RECONCILIATION_REQUIRED', 409)
        const paid = await verifyManualPlanInvoice(tx, input.organizationId, period.invoiceId, subscription.id)
        if (paid.customerProfileId !== subscription.customerProfileId) throw new MemberSubscriptionDomainError('Invoice belongs to another customer', 'PERIOD_RECONCILIATION_REQUIRED', 409)
      }

      if (period.commercialSnapshot) subscription = await applyProviderPlanSnapshot(tx, subscription, period.commercialSnapshot)

      // 2. Mark period ACTIVE & activatedAt = asOf
      const updatedPeriod = await tx.memberSubscriptionPeriod.update({
        where: { id: period.id },
        data: {
          status: 'ACTIVE',
          activatedAt: asOf,
        },
      })

      // 4. Advance subscription bounds
      const updatedSubscription = await tx.memberSubscription.update({
        where: { id: subscription.id },
        data: {
          currentPeriodStart: period.periodStart,
          currentPeriodEnd: period.periodEnd,
          nextBillingAt: period.periodEnd,
          status: subscription.cancelAtPeriodEnd ? 'CANCELING' : 'ACTIVE',
          failedPaymentCount: 0,
          version: { increment: 1 },
        },
      })

      const updatedEntitlement = await this.grantPeriodEntitlement(tx, subscription,
        period.periodStart, period.periodEnd, period.invoiceId)

      // 6. Emit transactional outbox event
      await this.emitOutboxEvent(tx, {
        organizationId: input.organizationId,
        aggregateType: 'MEMBER_SUBSCRIPTION_PERIOD',
        aggregateId: period.id,
        eventType: 'member_subscription.period_activated',
        payload: {
          subscriptionId: subscription.id,
          periodId: period.id,
          periodStart: period.periodStart.toISOString(),
          periodEnd: period.periodEnd.toISOString(),
          activatedAt: asOf.toISOString(),
        },
        idempotencyKey: `evt:sub_period_activated:${period.id}:${asOf.toISOString()}`,
      })

      return {
        outcome: 'ACTIVATED',
        subscription: updatedSubscription,
        period: updatedPeriod,
        entitlement: updatedEntitlement!,
      }
    })
  }

  /**
   * Scans and activates all settled periods that have reached their periodStart boundary (R4B-1 Closing).
   */
  async activateDueSettledPeriods(input: ActivateDueSettledPeriodsInput = {}): Promise<ActivateDueSettledPeriodsResult> {
    const asOf = input.asOf ?? new Date()
    const limit = input.limit ?? 50

    const query = (tx: Prisma.TransactionClient) => tx.memberSubscriptionPeriod.findMany({
      where: {
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
        settledAt: { not: null },
        activatedAt: null,
        periodStart: { lte: asOf },
        status: { in: ['SETTLED', 'PAID'] },
      },
      orderBy: { periodStart: 'asc' },
      take: limit,
    })
    const organizationId = input.organizationId
    if (!organizationId && !this.discoveryDb) throw new MemberSubscriptionDomainError('Tenant context or an explicit discovery client is required', 'ORGANIZATION_REQUIRED', 400)
    const duePeriods = organizationId
      ? await withTenantContext(organizationId, query, this.db)
      : await query(this.discoveryDb!)

    const result: ActivateDueSettledPeriodsResult = {
      scanned: duePeriods.length,
      activated: 0,
      alreadyActivated: 0,
      skippedNotDue: 0,
      errors: 0,
    }

    for (const period of duePeriods) {
      try {
        const activation = await this.activateSettledPeriod({
          organizationId: period.organizationId,
          periodId: period.id,
          asOf,
        })
        if (activation.outcome === 'ACTIVATED') {
          result.activated++
        } else if (activation.outcome === 'ALREADY_ACTIVATED') {
          result.alreadyActivated++
        } else if (activation.outcome === 'NOT_YET_DUE') {
          result.skippedNotDue++
        }
      } catch {
        result.errors++
      }
    }

    return result
  }

  /**
   * Explicit Zero-Price Subscription Activation (R4A-10).
   * Does NOT fabricate fake Payment records.
   */
  async activateZeroPriceSubscription(input: ActivateZeroPriceSubscriptionInput): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.executeZeroPriceActivationInternal(
        tx,
        input.organizationId,
        input.memberSubscriptionId,
        input.invoiceId,
        input.activatedAt,
      )
    })
  }

  private async executeZeroPriceActivationInternal(
    tx: Prisma.TransactionClient,
    organizationId: string,
    memberSubscriptionId: string,
    invoiceId: string,
    activatedAt: Date = new Date(),
  ): Promise<void> {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: memberSubscriptionId } })
    if (!invoice || !invoice.amount.isZero() || !['PENDING', 'PAID'].includes(invoice.status)) throw new MemberSubscriptionDomainError('A genuine zero-price membership invoice is required', 'ZERO_PRICE_REQUIRED', 409)
    const settledAt = invoice.paidAt ?? activatedAt
    if (invoice.status !== 'PAID' || !invoice.paidAt) await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: settledAt } })
    await settleVerifiedMemberPeriod(tx, { organizationId, memberSubscriptionId, invoiceId, settledAt, idempotencyKey: `zero-price:${invoiceId}` })
  }

  /**
   * Generates a new billing period and associated invoice (R4A-5, R4B-1).
   * Enforces DB uniqueness @@unique([memberSubscriptionId, periodStart, periodEnd]).
   */
  async createPeriodInvoice(
    organizationId: string,
    memberSubscriptionId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<{ period: MemberSubscriptionPeriod; invoice: Invoice }> {
    if (!Number.isFinite(periodStart.getTime()) || !Number.isFinite(periodEnd.getTime()) || periodEnd <= periodStart) {
      throw new MemberSubscriptionDomainError('Invalid subscription period bounds', 'INVALID_PERIOD_BOUNDS', 400)
    }
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      // 1. Lock subscription
      await this.acquireAdvisoryLock(tx, `sub:${memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: memberSubscriptionId, organizationId },
        include: {
          offering: { include: { prices: true } },
        },
      })

      if (!subscription) {
        throw new SubscriptionNotFoundError(memberSubscriptionId)
      }

      // Check if period already exists
      const existingPeriod = await tx.memberSubscriptionPeriod.findUnique({
        where: {
          memberSubscriptionId_periodStart_periodEnd: {
            memberSubscriptionId,
            periodStart,
            periodEnd,
          },
        },
        include: { invoice: { include: { lines: true } } },
      })

      this.assertPeriodInvoiceOwner(existingPeriod, subscription)
      if (existingPeriod && existingPeriod.invoice) {
        return {
          period: existingPeriod,
          invoice: existingPeriod.invoice,
        }
      }

      this.assertUnbilledDraftPeriod(existingPeriod, organizationId)
      if (subscription.billingExecutionMode !== 'MANUAL' || !['BANK_TRANSFER', 'MANUAL_INVOICE'].includes(subscription.collectionMode)) {
        throw new MemberSubscriptionDomainError('Provider billing cannot issue manual renewal invoices', 'INELIGIBLE_COLLECTION_MODE', 400)
      }
      if (['CANCELED', 'EXPIRED', 'PAUSED', 'SUSPENDED', 'CANCELING'].includes(subscription.status)
        || (subscription.cancelAtPeriodEnd && periodStart >= subscription.currentPeriodEnd)) {
        throw new MemberSubscriptionDomainError('Subscription is not eligible for a new billing obligation', 'SUBSCRIPTION_NOT_RENEWABLE', 409)
      }

      // Promote pending offering if effective at period boundary
      let activeOffering = subscription.offering
      let canonicalPriceId = subscription.canonicalPriceId
      let planChanged = false

      if (
        subscription.pendingOfferingId &&
        (!subscription.pendingEffectiveAt || subscription.pendingEffectiveAt <= periodStart)
      ) {
        const targetOffering = await tx.offering.findUnique({
          where: { id: subscription.pendingOfferingId },
          include: { prices: { where: { status: 'ACTIVE' } } },
        })
        if (targetOffering) {
          activeOffering = targetOffering
          canonicalPriceId = subscription.pendingPriceId ?? targetOffering.prices[0]?.id ?? null
          planChanged = true
        }
      }

      const price = this.resolveRenewalPrice(organizationId, activeOffering.prices, canonicalPriceId, periodStart)
      const amount = price.amount
      const currency = price.currency
      const isZeroPrice = Number(amount) === 0

      const invoiceSourceKey = `member-subscription-period:${subscription.id}:${periodStart.toISOString()}:${periodEnd.toISOString()}`
      const paymentCode = this.generatePaymentCode()

      const invoice = await tx.invoice.create({
        data: {
          organizationId,
          customerProfileId: subscription.customerProfileId,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: subscription.id,
          sourceKey: invoiceSourceKey,
          amount,
          currency,
          description: `Subscription Renewal [${activeOffering.name}]`,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: price.id,
          status: isZeroPrice ? 'PAID' : 'PENDING',
          paidAt: isZeroPrice ? new Date() : null,
          paymentCode,
          dueAt: periodStart,
          lines: {
            create: [
              {
                description: `Subscription Renewal [${activeOffering.name}] (${periodStart.toISOString().slice(0, 10)} - ${periodEnd.toISOString().slice(0, 10)})`,
                quantity: 1,
                unitAmount: amount,
                currency,
                discount: 0,
                tax: 0,
                lineTotal: amount,
                pricingSourceType: 'OFFERING_PRICE',
                pricingSourceId: price.id,
              },
            ],
          },
        },
        include: { lines: true },
      })

      const period = await this.persistInvoicedPeriod(tx, existingPeriod, {
          organizationId,
          memberSubscriptionId,
          periodStart,
          periodEnd,
          invoiceId: invoice.id,
          status: isZeroPrice ? 'SETTLED' : 'PENDING',
          settledAt: isZeroPrice ? invoice.paidAt : null,
          activatedAt: null,
      })

      if (planChanged) {
        await tx.memberSubscription.update({
          where: { id: subscription.id },
          data: {
            offering: { connect: { id: activeOffering.id } },
            canonicalPriceId,
            pendingOfferingId: null,
            pendingPriceId: null,
            pendingEffectiveAt: null,
            version: { increment: 1 },
          },
        })
      }

      await this.emitOutboxEvent(tx, {
        organizationId,
        eventType: isZeroPrice
          ? 'billing.member_renewal_zero_price_settled'
          : 'billing.member_renewal_invoice_created',
        aggregateType: 'MEMBER_SUBSCRIPTION',
        aggregateId: subscription.id,
        payload: {
          subscriptionId: subscription.id,
          periodId: period.id,
          invoiceId: invoice.id,
          amount: Number(amount),
          currency,
          paymentCode,
          periodStart: periodStart.toISOString(),
          periodEnd: periodEnd.toISOString(),
        },
        idempotencyKey: `evt:sub_period_created:${subscription.id}:${periodStart.toISOString()}:${periodEnd.toISOString()}`,
      })

      return { period, invoice }
    })
  }

  /**
   * Queries due Domain A manual subscriptions ready for recurring period generation (R4B-1).
   * Safe filters: MANUAL billing, manual collection (BANK_TRANSFER / MANUAL_INVOICE),
   * ACTIVE / PAST_DUE status, nextBillingAt <= asOf.
   */
  async queryDueManualSubscriptions(
    options?: QueryDueManualSubscriptionsInput,
  ): Promise<MemberSubscription[]> {
    const asOf = options?.asOf ?? new Date()
    const limit = options?.limit ?? 100
    const leadDays = options?.renewalLeadDays ?? 0
    const eligibleBefore = leadDays > 0 ? new Date(asOf.getTime() + leadDays * 86400000) : asOf

    const query = (tx: Prisma.TransactionClient) => tx.memberSubscription.findMany({
      where: {
        ...(options?.organizationId ? { organizationId: options.organizationId } : {}),
        billingExecutionMode: 'MANUAL',
        collectionMode: { in: ['BANK_TRANSFER', 'MANUAL_INVOICE'] },
        OR: [
          { status: { in: ['ACTIVE', 'PAST_DUE'] }, nextBillingAt: { lte: eligibleBefore } },
          { status: { in: ['ACTIVE', 'PAST_DUE', 'CANCELING'] }, cancelAtPeriodEnd: true, currentPeriodEnd: { lte: asOf } },
        ],
      },
      include: {
        offering: { include: { prices: true } },
      },
      orderBy: {
        nextBillingAt: 'asc',
      },
      take: limit,
    })
    const organizationId = options?.organizationId
    if (!organizationId && !this.discoveryDb) throw new MemberSubscriptionDomainError('Tenant context or an explicit discovery client is required', 'ORGANIZATION_REQUIRED', 400)
    return organizationId
      ? await withTenantContext(organizationId, query, this.db)
      : await query(this.discoveryDb!)
  }

  /**
   * Processes renewal for a Domain A manual member subscription (R4B-1).
   * - Enforces Domain A manual collection safety invariants (zero card auto-charges).
   * - Strictly serializes via DB advisory lock.
   * - Handles cancelAtPeriodEnd transition at boundary.
   * - Promotes scheduled plan changes.
   * - Creates deterministic MemberSubscriptionPeriod + Invoice with InvoiceLine.
   * - Handles zero-price activations safely without synthetic payments.
   * - Emits transactional outbox event.
   */
  async processManualRenewal(
    input: ProcessManualRenewalInput,
  ): Promise<ProcessManualRenewalResult> {
    const asOf = input.asOf ?? new Date()
    if (!Number.isFinite(asOf.getTime())) throw new MemberSubscriptionDomainError('Invalid renewal date', 'INVALID_RENEWAL_DATE', 400)

    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      // Share the subscription lock with invoice creation, cancellation and plan changes.
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)
      await this.acquireAdvisoryLock(tx, `sub:renewal:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: {
          id: input.memberSubscriptionId,
          organizationId: input.organizationId,
        },
        include: {
          offering: { include: { prices: true } },
        },
      })

      if (!subscription) {
        throw new SubscriptionNotFoundError(input.memberSubscriptionId)
      }

      // Domain A Manual safety check (Fails closed)
      if (
        subscription.billingExecutionMode === 'PROVIDER_MANAGED' ||
        subscription.collectionMode === 'AUTO_CHARGE' ||
        !['BANK_TRANSFER', 'MANUAL_INVOICE'].includes(subscription.collectionMode)
      ) {
        throw new MemberSubscriptionDomainError(
          `Subscription ${input.memberSubscriptionId} is not configured for Domain A manual execution (mode=${subscription.billingExecutionMode}, collection=${subscription.collectionMode})`,
          'INELIGIBLE_COLLECTION_MODE',
          400,
        )
      }

      // 2. State & Pause Guards
      if (subscription.status === 'PAUSED') {
        return {
          outcome: 'SKIPPED_PAUSED',
          subscription,
          reason: 'Subscription is paused',
        }
      }

      if (subscription.status === 'CANCELED' || subscription.status === 'EXPIRED') {
        return {
          outcome: 'SKIPPED_CANCELED',
          subscription,
          reason: `Subscription is already ${subscription.status}`,
        }
      }

      if (!['ACTIVE', 'PAST_DUE'].includes(subscription.status) && !(subscription.status === 'CANCELING' && subscription.cancelAtPeriodEnd)) {
        throw new MemberSubscriptionDomainError('Subscription is not eligible for a renewal', 'SUBSCRIPTION_NOT_RENEWABLE', 409)
      }

      // 3. Cancel-at-period-end handling (must respect already-paid future service periods)
      if (subscription.cancelAtPeriodEnd) {
        const lastSettledPeriod = await tx.memberSubscriptionPeriod.findFirst({
          where: {
            memberSubscriptionId: subscription.id,
            status: { in: ['SETTLED', 'PAID', 'ACTIVE'] },
          },
          orderBy: { periodEnd: 'desc' },
        })

        const effectiveCancellationBoundary =
          lastSettledPeriod && lastSettledPeriod.periodEnd > subscription.currentPeriodEnd
            ? lastSettledPeriod.periodEnd
            : subscription.currentPeriodEnd

        if (asOf >= effectiveCancellationBoundary) {
          validateSubscriptionTransition(subscription.status, 'CANCELED', 'Canceled at period end')
          const canceledSub = await tx.memberSubscription.update({
            where: { id: subscription.id },
            data: {
              status: 'CANCELED',
              canceledAt: asOf,
              version: { increment: 1 },
            },
          })

          await tx.entitlement.updateMany({
            where: {
              memberSubscriptionId: subscription.id,
              organizationId: input.organizationId,
              status: { in: ['ACTIVE', 'PENDING'] },
            },
            data: {
              status: 'CANCELLED',
            },
          })

          await this.emitOutboxEvent(tx, {
            organizationId: input.organizationId,
            eventType: 'billing.subscription_canceled_at_period_end',
            aggregateType: 'MEMBER_SUBSCRIPTION',
            aggregateId: subscription.id,
            payload: {
              subscriptionId: subscription.id,
              canceledAt: asOf.toISOString(),
            },
            idempotencyKey: `evt:sub_cancel_period_end:${subscription.id}:${effectiveCancellationBoundary.toISOString()}`,
          })

          return {
            outcome: 'SKIPPED_CANCELED',
            subscription: canceledSub,
            reason: 'Subscription canceled at period end boundary',
          }
        } else {
          return {
            outcome: 'SKIPPED_CANCELED',
            subscription,
            reason: 'Subscription is scheduled to cancel at period end (future paid periods preserved)',
          }
        }
      }

      // 3b. Explicit Prepaid Manual-Renewal Policy: Prevent Unpaid Obligation Accumulation (R4B-1)
      // ONE_ACTIONABLE_UNPAID_RENEWAL_OBLIGATION_PER_SUBSCRIPTION = 1
      const existingUnpaidInvoice = await tx.invoice.findFirst({
        where: {
          organizationId: input.organizationId,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: subscription.id,
          status: 'PENDING',
        },
        include: { lines: true },
      })

      if (existingUnpaidInvoice) {
        if (existingUnpaidInvoice.customerProfileId !== subscription.customerProfileId) throw new MemberSubscriptionDomainError('The unpaid invoice belongs to another customer', 'PERIOD_RECONCILIATION_REQUIRED', 409)
        const existingPeriodForInvoice = await tx.memberSubscriptionPeriod.findFirst({
          where: {
            organizationId: input.organizationId,
            memberSubscriptionId: subscription.id,
            invoiceId: existingUnpaidInvoice.id,
          },
        })

        return {
          outcome: 'ALREADY_EXISTS',
          subscription,
          period: existingPeriodForInvoice ?? undefined,
          invoice: existingUnpaidInvoice,
          reason: 'An actionable unpaid renewal obligation already exists for this subscription',
        }
      }

      // A confirmed customer change owns its sealed period. The boundary worker applies that
      // snapshot; renewal must not re-price it from a later catalog edit.
      const scheduledChange = await tx.memberPlanChange.findFirst({ where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, status: 'SCHEDULED' }, include: { invoice: { include: { lines: true } } } })
      if (scheduledChange) {
        const scheduledPeriod = scheduledChange.invoiceId ? await tx.memberSubscriptionPeriod.findFirst({ where: { invoiceId: scheduledChange.invoiceId, organizationId: input.organizationId, memberSubscriptionId: subscription.id } }) : null
        if (!scheduledChange.invoice || !scheduledPeriod || !isManualPlanSnapshot(scheduledPeriod.commercialSnapshot) || !['PENDING', 'PAID'].includes(scheduledChange.invoice.status)) throw new MemberSubscriptionDomainError('The scheduled plan needs reconciliation', 'PERIOD_RECONCILIATION_REQUIRED', 409)
        return { outcome: 'ALREADY_EXISTS', subscription, invoice: scheduledChange.invoice, period: scheduledPeriod, reason: 'The confirmed customer change owns this billing boundary' }
      }

      // 4. Plan Change Promotion (R4A-18, R4A-19, R4B-1)
      let activeOffering = subscription.offering
      let canonicalPriceId = subscription.canonicalPriceId
      let planChanged = false

      if (
        subscription.pendingOfferingId &&
        (!subscription.pendingEffectiveAt || asOf >= subscription.pendingEffectiveAt)
      ) {
        const targetOffering = await tx.offering.findUnique({
          where: { id: subscription.pendingOfferingId },
          include: { prices: { where: { status: 'ACTIVE' } } },
        })

        if (targetOffering) {
          activeOffering = targetOffering
          canonicalPriceId = subscription.pendingPriceId ?? targetOffering.prices[0]?.id ?? null
          planChanged = true
        }
      }

      // 5. Calculate Deterministic Billing Period Bounds
      const periodStart = subscription.currentPeriodEnd
      const intervalUnit = planChanged ? activeOffering.intervalUnit : subscription.intervalUnit
      const intervalCount = planChanged ? activeOffering.intervalCount : subscription.intervalCount
      if (!intervalUnit || !intervalCount || !Number.isInteger(intervalCount) || intervalCount < 1) throw new MemberSubscriptionDomainError('A structured renewal interval is required', 'PLAN_CONFIGURATION_REQUIRED', 409)
      const { periodEnd: nextPeriodEnd } = calculatePeriodBounds(
        periodStart,
        intervalUnit,
        intervalCount,
      )
      const calculatedNextBillingAt = nextPeriodEnd

      // 6. Check if MemberSubscriptionPeriod already exists (DB unique @@unique([memberSubscriptionId, periodStart, periodEnd]))
      const existingPeriod = await tx.memberSubscriptionPeriod.findUnique({
        where: {
          memberSubscriptionId_periodStart_periodEnd: {
            memberSubscriptionId: subscription.id,
            periodStart,
            periodEnd: nextPeriodEnd,
          },
        },
        include: { invoice: { include: { lines: true } } },
      })

      this.assertPeriodInvoiceOwner(existingPeriod, subscription)
      if (existingPeriod && existingPeriod.invoice) {
        return {
          outcome: 'ALREADY_EXISTS',
          subscription,
          period: existingPeriod,
          invoice: existingPeriod.invoice,
          reason: 'Billing period and invoice already exist',
        }
      }

      this.assertUnbilledDraftPeriod(existingPeriod, input.organizationId)

      const leadDays = input.renewalLeadDays ?? 0
      if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 365) throw new MemberSubscriptionDomainError('Invalid renewal lead window', 'INVALID_RENEWAL_LEAD_DAYS', 400)
      const eligibleBefore = new Date(asOf.getTime() + leadDays * 86400_000)
      if ((subscription.nextBillingAt ?? subscription.currentPeriodEnd) > eligibleBefore) {
        return { outcome: 'SKIPPED_NOT_DUE', subscription, reason: 'The next renewal is outside its billing window' }
      }

      // 7. Resolve Price and Currency
      const price = this.resolveRenewalPrice(input.organizationId, activeOffering.prices, canonicalPriceId, asOf)
      const amount = price.amount
      const currency = price.currency
      const isZeroPrice = Number(amount) === 0

      // 8. Generate Unique Payment Code & Source Key
      const invoiceSourceKey = `member-subscription-period:${subscription.id}:${periodStart.toISOString()}:${nextPeriodEnd.toISOString()}`
      const paymentCode = this.generatePaymentCode()

      // 9. Create Invoice with InvoiceLine Snapshot
      const invoice = await tx.invoice.create({
        data: {
          organizationId: input.organizationId,
          customerProfileId: subscription.customerProfileId,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: subscription.id,
          sourceKey: invoiceSourceKey,
          amount,
          currency,
          description: `Subscription Renewal [${activeOffering.name}]`,
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: price.id,
          status: isZeroPrice ? 'PAID' : 'PENDING',
          paidAt: isZeroPrice ? asOf : null,
          paymentCode,
          dueAt: periodStart,
          lines: {
            create: [
              {
                description: `Subscription Renewal [${activeOffering.name}] (${periodStart.toISOString().slice(0, 10)} - ${nextPeriodEnd.toISOString().slice(0, 10)})`,
                quantity: 1,
                unitAmount: amount,
                currency,
                discount: 0,
                tax: 0,
                lineTotal: amount,
                pricingSourceType: 'OFFERING_PRICE',
                pricingSourceId: price.id,
              },
            ],
          },
        },
        include: { lines: true },
      })

      // 10. Create MemberSubscriptionPeriod
      const isEffectiveNow = periodStart <= asOf
      const period = await this.persistInvoicedPeriod(tx, existingPeriod, {
          organizationId: input.organizationId,
          memberSubscriptionId: subscription.id,
          periodStart,
          periodEnd: nextPeriodEnd,
          invoiceId: invoice.id,
          status: isZeroPrice ? (isEffectiveNow ? 'ACTIVE' : 'SETTLED') : 'PENDING',
          settledAt: isZeroPrice ? asOf : null,
          activatedAt: isZeroPrice && isEffectiveNow ? asOf : null,
      })

      // 11. Handle Zero-Price vs Regular Renewal
      if (isZeroPrice) {
        if (isEffectiveNow) {
          const updateData: Prisma.MemberSubscriptionUpdateInput = {
            status: 'ACTIVE',
            currentPeriodStart: periodStart,
            currentPeriodEnd: nextPeriodEnd,
            nextBillingAt: calculatedNextBillingAt,
            failedPaymentCount: 0,
            version: { increment: 1 },
          }

          if (planChanged) {
            updateData.offering = { connect: { id: activeOffering.id } }
            updateData.canonicalPriceId = canonicalPriceId
            updateData.pendingOfferingId = null
            updateData.pendingPriceId = null
            updateData.pendingEffectiveAt = null
          }

          const updatedSubscription = await tx.memberSubscription.update({
            where: { id: subscription.id },
            data: updateData,
          })

          await this.grantPeriodEntitlement(tx, updatedSubscription, periodStart, nextPeriodEnd, invoice.id)

          await this.emitOutboxEvent(tx, {
            organizationId: input.organizationId,
            eventType: 'billing.member_renewal_zero_price_activated',
            aggregateType: 'MEMBER_SUBSCRIPTION',
            aggregateId: subscription.id,
            payload: {
              subscriptionId: subscription.id,
              periodId: period.id,
              invoiceId: invoice.id,
              periodStart: periodStart.toISOString(),
              periodEnd: nextPeriodEnd.toISOString(),
            },
            idempotencyKey: `evt:sub_zero_renew:${subscription.id}:${periodStart.toISOString()}:${nextPeriodEnd.toISOString()}`,
          })

          return {
            outcome: 'ZERO_PRICE_ACTIVATED',
            subscription: updatedSubscription,
            period,
            invoice,
          }
        } else {
          // Future zero-price renewal: settled now, but activated at boundary
          await this.emitOutboxEvent(tx, {
            organizationId: input.organizationId,
            eventType: 'billing.member_renewal_zero_price_settled',
            aggregateType: 'MEMBER_SUBSCRIPTION', aggregateId: subscription.id,
            payload: {
              subscriptionId: subscription.id, periodId: period.id, invoiceId: invoice.id,
              periodStart: periodStart.toISOString(), periodEnd: nextPeriodEnd.toISOString(),
            },
            idempotencyKey: `evt:sub_zero_renew:${subscription.id}:${periodStart.toISOString()}:${nextPeriodEnd.toISOString()}`,
          })
          return {
            outcome: 'ZERO_PRICE_SETTLED',
            subscription,
            period,
            invoice,
          }
        }
      }

      // Non-zero price: update subscription nextBillingAt and clear pending change if promoted
      const updateData: Prisma.MemberSubscriptionUpdateInput = {
        nextBillingAt: calculatedNextBillingAt,
        version: { increment: 1 },
      }

      if (planChanged) {
        updateData.offering = { connect: { id: activeOffering.id } }
        updateData.canonicalPriceId = canonicalPriceId
        updateData.pendingOfferingId = null
        updateData.pendingPriceId = null
        updateData.pendingEffectiveAt = null
      }

      const updatedSubscription = await tx.memberSubscription.update({
        where: { id: subscription.id },
        data: updateData,
      })

      await this.emitOutboxEvent(tx, {
        organizationId: input.organizationId,
        eventType: 'billing.member_renewal_invoice_created',
        aggregateType: 'MEMBER_SUBSCRIPTION',
        aggregateId: subscription.id,
        payload: {
          subscriptionId: subscription.id,
          periodId: period.id,
          invoiceId: invoice.id,
          amount: Number(amount),
          currency,
          paymentCode,
          periodStart: periodStart.toISOString(),
          periodEnd: nextPeriodEnd.toISOString(),
        },
        idempotencyKey: `evt:sub_renewal:${subscription.id}:${periodStart.toISOString()}:${nextPeriodEnd.toISOString()}`,
      })

      return {
        outcome: 'CREATED',
        subscription: updatedSubscription,
        period,
        invoice,
      }
    })
  }

  /**
   * Requests a scheduled plan change effective at next period boundary (R4A-18, R4A-19).
   * Enforces at most ONE pending change with optimistic concurrency control.
   */
  async requestPlanChange(input: RequestPlanChangeInput): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      // Advisory lock ensures 20 concurrent change requests serialize cleanly
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: {
          id: input.memberSubscriptionId,
          organizationId: input.organizationId,
        },
      })

      if (!subscription) {
        throw new SubscriptionNotFoundError(input.memberSubscriptionId)
      }

      // Concurrency check: Reject if already has a pending change
      if (subscription.pendingOfferingId) {
        throw new PlanChangeConflictError(input.memberSubscriptionId)
      }

      // Verify target offering belongs to same organization (cross-tenant guard)
      const targetOffering = await tx.offering.findFirst({
        where: {
          id: input.targetOfferingId,
          organizationId: input.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
          type: 'MEMBERSHIP',
        },
        include: { prices: { where: { organizationId: input.organizationId, status: 'ACTIVE', deletedAt: null, pricingModel: 'FLAT_FEE', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] }, orderBy: { effectiveFrom: 'desc' } } },
      })

      if (!targetOffering) {
        throw new MemberSubscriptionDomainError(
          `Target offering ${input.targetOfferingId} not found in this studio`,
          'TARGET_OFFERING_NOT_FOUND',
          404,
        )
      }

      const targetPrice = input.targetPriceId
        ? targetOffering.prices.find((p) => p.id === input.targetPriceId)
        : targetOffering.prices[0]

      if (!targetPrice) throw new MemberSubscriptionDomainError('An effective target price is required', 'TARGET_PRICE_NOT_FOUND', 409)
      if (!input.targetPriceId && targetOffering.prices.length !== 1) throw new MemberSubscriptionDomainError('Select an explicit target price', 'PRICE_SELECTION_REQUIRED', 409)
      if (!targetOffering.intervalUnit || !targetOffering.intervalCount || !targetOffering.entitlementType || (targetOffering.entitlementType === 'CREDIT_BASED' && !(targetOffering.creditsPerPeriod && targetOffering.creditsPerPeriod > 0))) throw new MemberSubscriptionDomainError('The target contract is incomplete', 'PLAN_CONFIGURATION_REQUIRED', 409)

      // Determine next eligible unpaid boundary (R4B-1 Closing)
      const lastSettledPeriod = await tx.memberSubscriptionPeriod.findFirst({
        where: {
          memberSubscriptionId: subscription.id,
          status: { in: ['SETTLED', 'PAID', 'ACTIVE'] },
        },
        orderBy: { periodEnd: 'desc' },
      })

      const nextEligibleBoundary =
        lastSettledPeriod && lastSettledPeriod.periodEnd > subscription.currentPeriodEnd
          ? lastSettledPeriod.periodEnd
          : subscription.currentPeriodEnd

      const updated = await tx.memberSubscription.update({
        where: {
          id: subscription.id,
          ...(input.expectedVersion != null ? { version: input.expectedVersion } : {}),
        },
        data: {
          pendingOfferingId: targetOffering.id,
          pendingPriceId: targetPrice?.id ?? null,
          pendingEffectiveAt: nextEligibleBoundary,
          version: { increment: 1 },
        },
      })

      // Prebilling race resolution: If a future unpaid renewal invoice exists for old offering, supersede it! (R4B-1 Closing)
      // Already-settled future periods remain immutable and are NEVER superseded or mutated!
      const futurePeriods = await tx.memberSubscriptionPeriod.findMany({
        where: {
          memberSubscriptionId: subscription.id,
          periodStart: { gte: subscription.currentPeriodEnd },
          status: 'PENDING',
        },
        include: { invoice: true },
      })

      for (const futurePeriod of futurePeriods) {
        if (futurePeriod.invoice && futurePeriod.invoice.status === 'PENDING') {
          // Void old invoice
          await tx.invoice.update({
            where: { id: futurePeriod.invoice.id },
            data: {
              status: 'CANCELLED',
              description: `${futurePeriod.invoice.description} (Superseded by plan change to ${targetOffering.name})`,
            },
          })

          // Create new canonical invoice for target offering
          const newAmount = targetPrice?.amount ?? 0
          const newCurrency = targetPrice?.currency ?? 'VND'
          const newPaymentCode = this.generatePaymentCode()
          const newInvoiceSourceKey = `member-subscription-period:${subscription.id}:${futurePeriod.periodStart.toISOString()}:${futurePeriod.periodEnd.toISOString()}:v2`

          const newInvoice = await tx.invoice.create({
            data: {
              organizationId: input.organizationId,
              customerProfileId: subscription.customerProfileId,
              sourceType: 'MEMBER_SUBSCRIPTION',
              sourceId: subscription.id,
              sourceKey: newInvoiceSourceKey,
              amount: newAmount,
              currency: newCurrency,
              description: `Subscription Renewal [${targetOffering.name}]`,
              pricingSourceType: 'OFFERING_PRICE',
              pricingSourceId: targetPrice?.id ?? targetOffering.id,
              status: 'PENDING',
              paymentCode: newPaymentCode,
              dueAt: futurePeriod.periodStart,
              lines: {
                create: [
                  {
                    description: `Subscription Renewal [${targetOffering.name}] (${futurePeriod.periodStart.toISOString().slice(0, 10)} - ${futurePeriod.periodEnd.toISOString().slice(0, 10)})`,
                    quantity: 1,
                    unitAmount: newAmount,
                    currency: newCurrency,
                    discount: 0,
                    tax: 0,
                    lineTotal: newAmount,
                    pricingSourceType: 'OFFERING_PRICE',
                    pricingSourceId: targetPrice?.id ?? targetOffering.id,
                  },
                ],
              },
            },
          })

          // Link future period to new canonical invoice
          await tx.memberSubscriptionPeriod.update({
            where: { id: futurePeriod.id },
            data: { invoiceId: newInvoice.id },
          })
        }
      }

      return updated
    })
  }

  /**
   * Pauses an active subscription (R4A-15).
   */
  async pauseSubscription(input: PauseSubscriptionInput): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      validateSubscriptionTransition(subscription.status, 'PAUSED')

      const pausedAt = input.pausedAt ?? new Date()
      const updated = await tx.memberSubscription.update({
        where: { id: subscription.id, version: input.expectedVersion },
        data: {
          status: 'PAUSED',
          pausedAt,
          resumeAt: input.resumeAt ?? null,
          version: { increment: 1 },
        },
      })

      // Pause linked active entitlement
      await tx.entitlement.updateMany({
        where: {
          memberSubscriptionId: subscription.id,
          organizationId: input.organizationId,
          status: 'ACTIVE',
        },
        data: {
          status: 'PAUSED',
        },
      })

      return updated
    })
  }

  /**
   * Resumes a paused subscription (R4A-10, R4A-15).
   * If resumed before original period end: preserves period end and unlocks entitlement.
   * If resumed after original period end: resets period start to now and creates a new period.
   */
  async resumeSubscription(input: ResumeSubscriptionInput): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      validateSubscriptionTransition(subscription.status, 'ACTIVE')

      const now = input.resumedAt ?? new Date()
      const isPastPeriodEnd = now > subscription.currentPeriodEnd

      let newPeriodStart = subscription.currentPeriodStart
      let newPeriodEnd = subscription.currentPeriodEnd
      let nextBillingAt = subscription.nextBillingAt

      if (isPastPeriodEnd) {
        // Resuming after original period end: reset period bounds to start today
        const bounds = calculatePeriodBounds(now, subscription.intervalUnit, subscription.intervalCount)
        newPeriodStart = bounds.periodStart
        newPeriodEnd = bounds.periodEnd
        nextBillingAt = bounds.periodEnd

        // Create new deterministic period for this resumed cycle
        await tx.memberSubscriptionPeriod.create({
          data: {
            organizationId: input.organizationId,
            memberSubscriptionId: subscription.id,
            periodStart: newPeriodStart,
            periodEnd: newPeriodEnd,
            status: 'ACTIVE',
          },
        })
      }

      const updated = await tx.memberSubscription.update({
        where: { id: subscription.id, version: input.expectedVersion },
        data: {
          status: 'ACTIVE',
          currentPeriodStart: newPeriodStart,
          currentPeriodEnd: newPeriodEnd,
          nextBillingAt,
          pausedAt: null,
          resumeAt: null,
          version: { increment: 1 },
        },
      })

      // Resume linked paused entitlement
      await tx.entitlement.updateMany({
        where: {
          memberSubscriptionId: subscription.id,
          organizationId: input.organizationId,
          status: 'PAUSED',
        },
        data: {
          status: 'ACTIVE',
          ...(isPastPeriodEnd ? { validFrom: newPeriodStart, validUntil: newPeriodEnd, nextBillingDate: nextBillingAt } : {}),
        },
      })

      return updated
    })
  }

  /**
   * Cancels a subscription (R4A-9, R4A-16).
   * By default, marks cancelAtPeriodEnd = true (status -> CANCELING) preserving access until period end.
   * Concurrent cancellations are completely idempotent and safe against race conditions.
   */
  async cancelSubscription(input: CancelSubscriptionInput): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      // Query future periods for prebilled invoice resolution (R4B-1 Closing)
      const futurePeriods = await tx.memberSubscriptionPeriod.findMany({
        where: {
          memberSubscriptionId: subscription.id,
          periodStart: { gte: subscription.currentPeriodEnd },
        },
        include: { invoice: true },
      })

      if (input.immediate) {
        if (subscription.status === 'CANCELED') {
          return subscription // Idempotent no-op
        }
        validateSubscriptionTransition(subscription.status, 'CANCELED')
        const updated = await tx.memberSubscription.update({
          where: {
            id: subscription.id,
            ...(input.expectedVersion != null ? { version: input.expectedVersion } : {}),
          },
          data: {
            status: 'CANCELED',
            canceledAt: new Date(),
            cancelAtPeriodEnd: false,
            version: { increment: 1 },
          },
        })

        // Cancel linked entitlement immediately
        await tx.entitlement.updateMany({
          where: {
            memberSubscriptionId: subscription.id,
            organizationId: input.organizationId,
            status: { in: ['ACTIVE', 'PAUSED', 'PENDING'] },
          },
          data: { status: 'CANCELLED' },
        })

        // Void any unpaid future invoices and cancel future periods
        for (const fp of futurePeriods) {
          if (fp.invoice && fp.invoice.status === 'PENDING') {
            await tx.invoice.update({
              where: { id: fp.invoice.id },
              data: {
                status: 'CANCELLED',
                description: `${fp.invoice.description} (Voided due to immediate cancellation)`,
              },
            })
            await tx.memberSubscriptionPeriod.update({
              where: { id: fp.id },
              data: { status: 'CANCELED' },
            })
          }
        }

        return updated
      }

      // Default: Cancel at period end
      if (subscription.status === 'CANCELING' || subscription.cancelAtPeriodEnd) {
        return subscription // Idempotent no-op
      }

      validateSubscriptionTransition(subscription.status, 'CANCELING')

      // Prebilled future invoice handling for cancel-at-period-end:
      // If future invoice is unpaid -> void it immediately so member is not billed for period they canceled.
      // If future invoice is already paid -> preserve next period until that paid period's end!
      for (const fp of futurePeriods) {
        if (fp.invoice && fp.invoice.status === 'PENDING' && fp.status === 'PENDING') {
          await tx.invoice.update({
            where: { id: fp.invoice.id },
            data: {
              status: 'CANCELLED',
              description: `${fp.invoice.description} (Voided due to cancellation at period end)`,
            },
          })
          await tx.memberSubscriptionPeriod.update({
            where: { id: fp.id },
            data: { status: 'CANCELED' },
          })
        }
      }

      const updated = await tx.memberSubscription.update({
        where: {
          id: subscription.id,
          ...(input.expectedVersion != null ? { version: input.expectedVersion } : {}),
        },
        data: {
          status: 'CANCELING',
          cancelAtPeriodEnd: true,
          canceledAt: new Date(),
          version: { increment: 1 },
        },
      })

      return updated
    })
  }

  /**
   * Changes a customer's renewal preference without granting service access.
   */
  async updateCustomerAutoRenewPreference(input: {
    organizationId: string
    userId: string
    entitlementId: string
    autoRenew: boolean
  }): Promise<{ autoRenew: boolean; offeringName: string; reconciliationInvoiceIds: string[] }> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `customer-auto-renew:${input.entitlementId}`)
      const entitlement = await tx.entitlement.findFirst({
        where: { id: input.entitlementId, organizationId: input.organizationId, deletedAt: null },
        select: { id: true, customerId: true, memberSubscriptionId: true, autoRenew: true, offering: { select: { name: true } } },
      })
      if (!entitlement) throw new MemberSubscriptionDomainError('Entitlement not found', 'ENTITLEMENT_NOT_FOUND', 404)
      const owner = await tx.customerProfile.findFirst({
        where: { id: entitlement.customerId, organizationId: input.organizationId, userId: input.userId, deletedAt: null },
        select: { id: true },
      })
      const guardian = owner ? null : await tx.customerRelationship.findFirst({
        where: {
          organizationId: input.organizationId, relatedCustomerId: entitlement.customerId,
          relationshipType: { in: ['PARENT', 'GUARDIAN'] }, status: 'ACTIVE', deletedAt: null,
          effectiveDate: { lte: new Date() }, OR: [{ endDate: null }, { endDate: { gt: new Date() } }],
          customer: { organizationId: input.organizationId, userId: input.userId, deletedAt: null },
          relatedCustomer: { organizationId: input.organizationId, deletedAt: null },
        },
        select: { id: true },
      })
      if (!owner && !guardian) throw new MemberSubscriptionDomainError('You cannot manage this membership', 'UNAUTHORIZED_ACCESS', 403)

      const reconciliationInvoiceIds: string[] = []
      if (!entitlement.memberSubscriptionId) {
        if (input.autoRenew) throw new MemberSubscriptionDomainError('A reviewed subscription migration is required before enabling renewal', 'SUBSCRIPTION_MIGRATION_REQUIRED', 409)
        await tx.entitlement.updateMany({
          where: { id: entitlement.id, organizationId: input.organizationId, autoRenew: true, deletedAt: null },
          data: { autoRenew: false, version: { increment: 1 } },
        })
        return { autoRenew: false, offeringName: entitlement.offering.name, reconciliationInvoiceIds }
      }

      const subscriptionId = entitlement.memberSubscriptionId
      await this.acquireAdvisoryLock(tx, `sub:${subscriptionId}`)
      await this.acquireAdvisoryLock(tx, `sub:renewal:${subscriptionId}`)
      const subscription = await tx.memberSubscription.findFirst({
        where: { id: subscriptionId, organizationId: input.organizationId, customerProfileId: entitlement.customerId },
        include: { offering: { include: { prices: true } } },
      })
      if (!subscription) throw new SubscriptionNotFoundError(subscriptionId)
      const terminal = subscription.status === 'CANCELED' || subscription.status === 'EXPIRED'
      if (input.autoRenew && terminal) {
        throw new MemberSubscriptionDomainError('A canceled or expired subscription requires a new purchase', 'SUBSCRIPTION_TERMINAL', 409)
      }
      if (subscription.billingExecutionMode !== 'MANUAL' || !['BANK_TRANSFER', 'MANUAL_INVOICE'].includes(subscription.collectionMode)) {
        throw new MemberSubscriptionDomainError('Use the connected billing provider to change renewal', 'PROVIDER_RENEWAL_MANAGEMENT_REQUIRED', 409)
      }
      const renewalPrice = input.autoRenew
        ? this.resolveRenewalPrice(input.organizationId, subscription.offering.prices, subscription.canonicalPriceId, new Date())
        : null

      // Withdrawing a scheduled cancellation requires evidence of current paid access.
      // Paused, suspended, pending and past-due states otherwise remain untouched.
      let withdrawCancellation = false
      if (input.autoRenew && subscription.status === 'CANCELING') {
        const now = new Date()
        const paidPeriod = await tx.memberSubscriptionPeriod.findFirst({
          where: {
            organizationId: input.organizationId, memberSubscriptionId: subscription.id,
            periodStart: { lte: now }, periodEnd: { gt: now },
            status: { in: ['ACTIVE', 'PAID', 'SETTLED', 'COMPLETED'] },
            invoice: { organizationId: input.organizationId, status: 'PAID', sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id },
          },
          select: { id: true, invoice: { select: { id: true, amount: true, currency: true,
            payments: { include: { refunds: { where: { status: 'SUCCEEDED' }, include: { returns: true } } } } } } },
        })
        const cash = paidPeriod?.invoice ? await readMemberInvoiceCashBalance(tx, {
          organizationId: input.organizationId, invoiceId: paidPeriod.invoice.id,
        }) : null
        if (!paidPeriod?.invoice || !cash || cash.requiresReview ||
          (paidPeriod.invoice.amount.isZero() ? !renewalPrice?.amount.isZero() : cash.net.lt(paidPeriod.invoice.amount))) {
          throw new MemberSubscriptionDomainError('A current settled period is required to withdraw cancellation', 'SETTLED_PERIOD_REQUIRED', 409)
        }
        withdrawCancellation = true
      }

      if (!input.autoRenew && !terminal) {
        const futurePeriods = await tx.memberSubscriptionPeriod.findMany({
          where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, periodStart: { gte: subscription.currentPeriodEnd }, status: 'PENDING' },
          select: { id: true, invoiceId: true },
        })
        for (const period of futurePeriods) {
          if (!period.invoiceId) continue
          await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${period.invoiceId} AND "organizationId" = ${input.organizationId} FOR UPDATE`
          const invoice = await tx.invoice.findFirst({
            where: { id: period.invoiceId, organizationId: input.organizationId, status: 'PENDING' },
            select: {
              id: true,
              _count: { select: { payments: true, paymentTransactions: true, paymentAttempts: { where: { status: { in: ['PENDING', 'PROCESSING', 'UNKNOWN'] } } } } },
            },
          })
          if (!invoice) continue
          if (invoice._count.payments || invoice._count.paymentTransactions || invoice._count.paymentAttempts) {
            reconciliationInvoiceIds.push(invoice.id)
            continue
          }
          const canceled = await tx.invoice.updateMany({
            where: { id: invoice.id, organizationId: input.organizationId, status: 'PENDING' },
            data: { status: 'CANCELLED' },
          })
          if (canceled.count === 1) await tx.memberSubscriptionPeriod.updateMany({
            where: { id: period.id, organizationId: input.organizationId, status: 'PENDING' }, data: { status: 'CANCELED_RENEWAL_DISABLED' },
          })
        }
      }

      if (input.autoRenew) {
        const disabledPeriods = await tx.memberSubscriptionPeriod.findMany({
          where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, periodStart: { gte: subscription.currentPeriodEnd }, status: 'CANCELED_RENEWAL_DISABLED' },
          select: { id: true, invoiceId: true },
        })
        for (const period of disabledPeriods) {
          if (!period.invoiceId) throw new MemberSubscriptionDomainError('The canceled renewal needs review before enabling', 'RENEWAL_REVIEW_REQUIRED', 409)
          await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${period.invoiceId} AND "organizationId" = ${input.organizationId} FOR UPDATE`
          const invoice = await tx.invoice.findFirst({
            where: { id: period.invoiceId, organizationId: input.organizationId, status: 'CANCELLED', sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id },
            select: { id: true, pricingSourceId: true, amount: true, currency: true, _count: { select: { payments: true, paymentTransactions: true, paymentAttempts: { where: { status: { in: ['PENDING', 'PROCESSING', 'UNKNOWN'] } } } } } },
          })
          if (!invoice || !renewalPrice || invoice.pricingSourceId !== renewalPrice.id || !invoice.amount.equals(renewalPrice.amount) || invoice.currency !== renewalPrice.currency || invoice._count.payments || invoice._count.paymentTransactions || invoice._count.paymentAttempts) {
            throw new MemberSubscriptionDomainError('The canceled renewal needs review before enabling', 'RENEWAL_REVIEW_REQUIRED', 409)
          }
          await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PENDING' } })
          await tx.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { status: 'PENDING' } })
        }
      }

      const changed = !terminal && (subscription.cancelAtPeriodEnd === input.autoRenew || withdrawCancellation)
      if (changed) {
        await tx.memberSubscription.update({
          where: { id: subscription.id },
          data: {
            cancelAtPeriodEnd: !input.autoRenew,
            ...(input.autoRenew ? { canceledAt: null } : {}),
            ...(withdrawCancellation ? { status: 'ACTIVE' as const } : {}),
            version: { increment: 1 },
          },
        })
        await this.emitOutboxEvent(tx, {
          organizationId: input.organizationId, eventType: 'billing.member_renewal_preference_changed',
          aggregateType: 'MEMBER_SUBSCRIPTION', aggregateId: subscription.id,
          idempotencyKey: `evt:renewal_preference:${subscription.id}:${subscription.version + 1}`,
          payload: { subscriptionId: subscription.id, autoRenew: input.autoRenew, actorUserId: input.userId, reconciliationInvoiceIds },
        })
      }
      await tx.entitlement.updateMany({
        where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, customerId: entitlement.customerId, deletedAt: null, autoRenew: !input.autoRenew },
        data: { autoRenew: input.autoRenew, version: { increment: 1 } },
      })
      return { autoRenew: input.autoRenew, offeringName: entitlement.offering.name, reconciliationInvoiceIds }
    })
  }

  /**
   * Suspends a subscription due to policy violations or non-payment (R4A-2).
   * Strictly distinct from manual PAUSED.
   */
  async suspendSubscription(input: {
    organizationId: string
    memberSubscriptionId: string
    expectedVersion?: number
    reason?: string
  }): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      validateSubscriptionTransition(subscription.status, 'SUSPENDED', input.reason)

      const updated = await tx.memberSubscription.update({
        where: {
          id: subscription.id,
          ...(input.expectedVersion != null ? { version: input.expectedVersion } : {}),
        },
        data: {
          status: 'SUSPENDED',
          version: { increment: 1 },
        },
      })

      // Suspend linked active/pending entitlements
      await tx.entitlement.updateMany({
        where: {
          memberSubscriptionId: subscription.id,
          organizationId: input.organizationId,
          status: { in: ['ACTIVE', 'PENDING'] },
        },
        data: {
          status: 'PAUSED',
        },
      })

      return updated
    })
  }

  /**
   * Records payment failure and updates dunning/delinquency state (R4A-2).
   * Transitions: ACTIVE -> PAST_DUE -> SUSPENDED (when threshold >= 3).
   * NEVER transitions to PAUSED!
   */
  async recordPaymentFailure(input: {
    organizationId: string
    memberSubscriptionId: string
    reason?: string
    maxThreshold?: number
  }): Promise<{
    subscription: MemberSubscription
    status: MemberSubscriptionStatus
    failedCount: number
    isSuspended: boolean
  }> {
    const maxThreshold = input.maxThreshold ?? 3

    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      const newFailedCount = subscription.failedPaymentCount + 1
      const isSuspended = newFailedCount >= maxThreshold

      const targetStatus: MemberSubscriptionStatus = isSuspended ? 'SUSPENDED' : 'PAST_DUE'
      validateSubscriptionTransition(subscription.status, targetStatus, input.reason)

      const updated = await tx.memberSubscription.update({
        where: { id: subscription.id },
        data: {
          failedPaymentCount: newFailedCount,
          lastFailedPaymentAt: new Date(),
          status: targetStatus,
          version: { increment: 1 },
        },
      })

      if (isSuspended) {
        await tx.entitlement.updateMany({
          where: {
            memberSubscriptionId: subscription.id,
            organizationId: input.organizationId,
            status: { in: ['ACTIVE', 'PENDING'] },
          },
          data: {
            status: 'PAUSED',
          },
        })
      }

      return {
        subscription: updated,
        status: targetStatus,
        failedCount: newFailedCount,
        isSuspended,
      }
    })
  }

  /**
   * Records payment recovery, returning PAST_DUE or SUSPENDED subscriptions to ACTIVE (R4A-2).
   */
  async recordPaymentRecovery(input: {
    organizationId: string
    memberSubscriptionId: string
  }): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", input.organizationId)
      await this.acquireAdvisoryLock(tx, `sub:${input.memberSubscriptionId}`)

      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.memberSubscriptionId, organizationId: input.organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(input.memberSubscriptionId)

      validateSubscriptionTransition(subscription.status, 'ACTIVE', 'Payment settled / recovered')

      const updated = await tx.memberSubscription.update({
        where: { id: subscription.id },
        data: {
          status: 'ACTIVE',
          failedPaymentCount: 0,
          version: { increment: 1 },
        },
      })

      // Reactivate linked suspended entitlement
      await tx.entitlement.updateMany({
        where: {
          memberSubscriptionId: subscription.id,
          organizationId: input.organizationId,
          status: 'PAUSED',
        },
        data: {
          status: 'ACTIVE',
        },
      })

      return updated
    })
  }

  /**
   * Handles subscription expiration when fixed term or validity passes (R4A-17).
   */
  async expireSubscription(organizationId: string, memberSubscriptionId: string): Promise<MemberSubscription> {
    return await this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", organizationId)
      const subscription = await tx.memberSubscription.findFirst({
        where: { id: memberSubscriptionId, organizationId },
      })

      if (!subscription) throw new SubscriptionNotFoundError(memberSubscriptionId)

      validateSubscriptionTransition(subscription.status, 'EXPIRED')

      const updated = await tx.memberSubscription.update({
        where: { id: subscription.id },
        data: {
          status: 'EXPIRED',
          version: { increment: 1 },
        },
      })

      await tx.entitlement.updateMany({
        where: {
          memberSubscriptionId: subscription.id,
          organizationId,
          status: 'ACTIVE',
        },
        data: { status: 'EXPIRED' },
      })

      return updated
    })
  }
}
