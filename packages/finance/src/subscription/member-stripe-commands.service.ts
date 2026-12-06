import { createHash } from 'node:crypto'
import type Stripe from 'stripe'
import { Prisma, prisma, withTenantContext, lockMemberInvoicePayments } from '@stuvin/db'
import { getStripeClient } from '../stripe/stripe-client.ts'
import { fromGatewayMinorUnits, toGatewayMinorUnits } from '../money.ts'
import { readMemberInvoiceCashBalance } from '../member-invoice-cash.ts'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'
import { assertDomainAMerchantBoundary } from './provider-capabilities.ts'
import { recordProviderInvoice } from './provider-invoice-settlement.ts'
import { copySchedulePhase } from './stripe-schedule-phase.ts'
import {
  applyProviderPlanSnapshot,
  parseProviderPlanSnapshot,
  assertProviderPlanSnapshotMatchesResult,
} from './provider-plan-snapshot.ts'

type StripeFactory = () => Stripe
type CommandKind =
  | 'CUSTOMER_CREATE'
  | 'SUBSCRIPTION_CREATE'
  | 'SUBSCRIPTION_CANCEL'
  | 'PLAN_CHANGE'
  | 'REFUND'
  | 'WEBHOOK'
const fail = (message: string, code: string, status = 409): never => {
  throw new MemberSubscriptionDomainError(message, code, status)
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const asJsonObject = (value: Prisma.JsonValue | null | undefined): Prisma.JsonObject | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null
const requestOptions = (
  account: string,
  idempotencyKey?: string,
): Stripe.RequestOptions => ({
  stripeAccount: account,
  ...(idempotencyKey ? { idempotencyKey } : {}),
  timeout: 6000,
  maxNetworkRetries: 0,
})

/** Studio member commerce only. Every Stripe resource request uses the connected account. */
export class MemberStripeCommands {
  constructor(
    private readonly db: typeof prisma = prisma,
    private readonly stripeFactory: StripeFactory = getStripeClient,
  ) {}

  private tenant<T>(
    org: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return withTenantContext(org, fn, this.db, {
      maxWait: 30_000,
      timeout: 40_000,
    })
  }

  async merchant(
    organizationId: string,
    requestedAccount?: string,
    requireCharges = true,
  ) {
    return this.tenant(organizationId, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { settings: true, currency: true },
      })
      if (!org) return fail('Studio not found', 'ORG_NOT_FOUND', 404)
      const settings = org.settings as {
        finance?: {
          stripeConnectedAccountId?: string
          stripeAccountStatus?: string
          chargesEnabled?: boolean
          payoutsEnabled?: boolean
        }
      } | null
      const finance = settings?.finance
      const account = finance?.stripeConnectedAccountId
      if (!account || !/^acct_[A-Za-z0-9]+$/.test(account))
        return fail(
          'Studio connected Stripe account is not configured',
          'STUDIO_MERCHANT_NOT_CONFIGURED',
          400,
        )
      assertDomainAMerchantBoundary({
        organizationId,
        merchantDomain: 'MEMBER_COMMERCE',
        stripeAccountId: account,
      })
      if (requestedAccount && requestedAccount !== account)
        return fail(
          'Requested account does not belong to this studio',
          'MERCHANT_BOUNDARY_VIOLATION',
          403,
        )
      if (
        requireCharges &&
        (finance?.stripeAccountStatus !== 'active' ||
          finance.chargesEnabled !== true)
      )
        return fail(
          'Studio merchant is not enabled for charges',
          'STUDIO_MERCHANT_NOT_READY',
          409,
        )
      if (!org.currency)
        return fail('Studio currency is required', 'CURRENCY_REQUIRED', 409)
      return {
        account,
        currency: org.currency.toUpperCase(),
        payoutsEnabled: finance.payoutsEnabled === true,
      }
    })
  }

  /** Commit the command before network I/O. Retrying reuses its persisted Stripe key. */
  private async command(
    org: string,
    kind: CommandKind,
    businessKey: string,
    request: Prisma.InputJsonObject,
    execute: (
      tx: Prisma.TransactionClient,
      operationId: string,
    ) => Promise<{ externalId: string; result: Prisma.InputJsonObject }>,
  ) {
    if (
      typeof businessKey !== 'string' ||
      !businessKey.trim() ||
      businessKey.length > 200
    )
      return fail(
        'A business operation key of 1–200 characters is required',
        'BUSINESS_OPERATION_ID_REQUIRED',
        400,
      )
    const requestHash = hash(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(request).sort(([a], [b]) => a.localeCompare(b)),
        ),
      ),
    )
    const operation = await this.tenant(org, async (tx) => {
      const lockKey =
        kind === 'PLAN_CHANGE'
          ? `member-provider-plan:${org}:${String(request.subscriptionId)}`
          : `member-provider:${org}:${kind}:${businessKey}`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      const existing = await tx.memberProviderOperation.findUnique({
        where: {
          organizationId_kind_businessKey: {
            organizationId: org,
            kind,
            businessKey,
          },
        },
      })
      if (existing) {
        if (existing.requestHash !== requestHash && !(kind === 'REFUND' && await this.matchesLegacyCompletedRefund(tx, org, existing, request)))
          return fail(
            'Operation key was already used with different input',
            'IDEMPOTENCY_CONFLICT',
          )
        return existing
      }
      if (kind === 'PLAN_CHANGE') {
        const unresolved = await tx.memberProviderOperation.findFirst({
          where: {
            organizationId: org,
            kind,
            status: { in: ['PENDING', 'UNKNOWN'] },
            request: {
              path: ['subscriptionId'],
              equals: String(request.subscriptionId),
            },
          },
        })
        const mapping = await tx.memberProviderSubscriptionMapping.findFirst({
          where: {
            organizationId: org,
            memberSubscriptionId: String(request.subscriptionId),
            provider: 'STRIPE',
            isAuthoritative: true,
          },
        })
        if (
          unresolved ||
          (mapping?.metadata as Prisma.JsonObject | null)?.pendingPlanChange
        )
          return fail(
            'Another plan change requires completion or reconciliation',
            'PROVIDER_PLAN_CONFLICT',
          )
      }
      return tx.memberProviderOperation.create({
        data: { organizationId: org, kind, businessKey, requestHash, request },
      })
    })
    try {
      return await this.tenant(org, async (tx) => {
        await tx.$queryRaw`SELECT id FROM member_provider_operations WHERE id = ${operation.id} AND "organizationId" = ${org} FOR UPDATE`
        const current = await tx.memberProviderOperation.findUniqueOrThrow({
          where: { id: operation.id },
        })
        if (current.status === 'COMPLETED')
          return {
            result: current.result as Prisma.JsonObject,
            alreadyExists: true,
          }
        // Stripe may discard idempotency keys after 24 hours. Never blindly reissue an old intent.
        if (
          (kind === 'CUSTOMER_CREATE' ||
            kind === 'SUBSCRIPTION_CREATE' ||
            kind === 'PLAN_CHANGE') &&
          Date.now() - current.createdAt.getTime() >= 23 * 60 * 60_000
        )
          return fail(
            'Provider outcome requires reconciliation before retrying this operation',
            'PROVIDER_RECONCILIATION_REQUIRED',
          )
        const response = await execute(tx, operation.id)
        await tx.memberProviderOperation.update({
          where: { id: operation.id },
          data: {
            status: 'COMPLETED',
            externalId: response.externalId,
            result: response.result,
          },
        })
        return {
          result: response.result as Prisma.JsonObject,
          alreadyExists: false,
        }
      })
    } catch (error) {
      await this.tenant(org, (tx) =>
        tx.memberProviderOperation.updateMany({
          where: { id: operation.id, status: { not: 'COMPLETED' } },
          data: { status: 'UNKNOWN' },
        }),
      )
      throw error
    }
  }

  async customer(input: { organizationId: string; customerProfileId: string }) {
    const { organizationId: org, customerProfileId } = input
    const merchant = await this.merchant(org)
    const profile = await this.tenant(org, (tx) =>
      tx.customerProfile.findFirst({
        where: { id: customerProfileId, organizationId: org, deletedAt: null },
      }),
    )
    if (!profile)
      return fail(
        'Customer does not belong to this studio',
        'CROSS_TENANT_CUSTOMER_VIOLATION',
        403,
      )
    const key = {
      domain_entityId_provider: {
        domain: 'MEMBER',
        entityId: customerProfileId,
        provider: 'STRIPE',
      },
    }
    const existing = await this.tenant(org, (tx) =>
      tx.providerCustomerMapping.findUnique({ where: key }),
    )
    if (existing) {
      const metadata = existing.metadata as Prisma.JsonObject | null
      if (
        metadata?.organizationId !== org ||
        metadata.stripeAccountId !== merchant.account ||
        !/^cus_[A-Za-z0-9]+$/.test(existing.externalCustomerId)
      )
        return fail(
          'Customer mapping requires provider reconciliation',
          'PROVIDER_CUSTOMER_MAPPING_INVALID',
        )
      const customer = await this.stripeFactory().customers.retrieve(
        existing.externalCustomerId,
        requestOptions(merchant.account),
      )
      if (
        customer.deleted ||
        customer.metadata.organizationId !== org ||
        customer.metadata.customerProfileId !== customerProfileId
      )
        return fail(
          'Provider customer ownership is invalid',
          'PROVIDER_CUSTOMER_MAPPING_INVALID',
        )
      return existing
    }
    // A customer name/email edit must not change an in-flight provider request.
    const intent = await this.tenant(org, (tx) =>
      tx.memberProviderOperation.findUnique({
        where: {
          organizationId_kind_businessKey: {
            organizationId: org,
            kind: 'CUSTOMER_CREATE',
            businessKey: customerProfileId,
          },
        },
      }),
    )
    const payload = (intent?.request as Prisma.InputJsonObject | undefined) ?? {
      customerProfileId,
      stripeAccountId: merchant.account,
      name: profile.fullName,
      email: profile.email,
    }
    if (payload.stripeAccountId !== merchant.account)
      return fail(
        'Merchant changed while customer creation was pending',
        'MERCHANT_BOUNDARY_VIOLATION',
        403,
      )
    await this.command(
      org,
      'CUSTOMER_CREATE',
      customerProfileId,
      payload,
      async (tx, operationId) => {
        const stripe = this.stripeFactory()
        const response = await stripe.customers.create(
          {
            name: String(payload.name),
            ...(payload.email ? { email: String(payload.email) } : {}),
            metadata: {
              organizationId: org,
              customerProfileId,
              domain: 'MEMBER',
            },
          },
          requestOptions(merchant.account, `member-customer:${operationId}`),
        )
        if (!/^cus_[A-Za-z0-9]+$/.test(response.id))
          return fail(
            'Provider returned an invalid customer',
            'PROVIDER_RESPONSE_INVALID',
            502,
          )
        const mapping = await tx.providerCustomerMapping.create({
          data: {
            domain: 'MEMBER',
            entityId: customerProfileId,
            provider: 'STRIPE',
            externalCustomerId: response.id,
            metadata: {
              organizationId: org,
              stripeAccountId: merchant.account,
            },
          },
        })
        return { externalId: response.id, result: { mappingId: mapping.id } }
      },
    )
    return this.tenant(org, (tx) =>
      tx.providerCustomerMapping.findUniqueOrThrow({ where: key }),
    )
  }

  async price(organizationId: string, offeringId: string, priceId?: string) {
    const merchant = await this.merchant(organizationId)
    const resolved = await this.tenant(organizationId, async (tx) => {
      const offering = await tx.offering.findFirst({
        where: {
          id: offeringId,
          organizationId,
          status: 'ACTIVE',
          deletedAt: null,
        },
      })
      if (!offering || offering.type !== 'MEMBERSHIP')
        return fail(
          'An active membership offering in this studio is required',
          'OFFERING_NOT_FOUND',
          404,
        )
      const now = new Date()
      const prices = await tx.offeringPrice.findMany({
        where: {
          ...(priceId ? { id: priceId } : {}),
          organizationId,
          offeringId,
          status: 'ACTIVE',
          deletedAt: null,
          effectiveFrom: { lte: now },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        },
        take: 2,
      })
      if (prices.length !== 1)
        return fail(
          'Exactly one effective canonical price is required',
          'PRICE_NOT_FOUND',
          409,
        )
      const price = prices[0]!
      if (!price.stripePriceId || price.stripeAccountId !== merchant.account)
        return fail(
          'The canonical price has no mapping in this studio Stripe account',
          'PROVIDER_PRICE_MAPPING_REQUIRED',
        )
      if (
        !offering.intervalUnit ||
        !offering.intervalCount ||
        offering.intervalCount < 1
      )
        return fail(
          'The offering must define its recurring interval',
          'BILLING_INTERVAL_REQUIRED',
        )
      if (
        !offering.entitlementType ||
        (offering.entitlementType === 'CREDIT_BASED' &&
          (!offering.creditsPerPeriod || offering.creditsPerPeriod < 1))
      )
        return fail(
          'The offering must define its entitlement and credits',
          'ENTITLEMENT_CONFIGURATION_REQUIRED',
        )
      if (price.currency.toUpperCase() !== merchant.currency)
        return fail(
          'Offering and studio currency do not match',
          'PROVIDER_PRICE_MISMATCH',
          400,
        )
      const minor = toGatewayMinorUnits(price.amount, price.currency)
      if (
        !Number.isSafeInteger(minor) ||
        minor < 0 ||
        !fromGatewayMinorUnits(minor, price.currency).equals(price.amount)
      )
        return fail(
          'Price cannot be represented exactly by the provider',
          'INVALID_CURRENCY_PRECISION',
          400,
        )
      return { offering, price, minor }
    })
    const remote = await this.stripeFactory().prices.retrieve(
      resolved.price.stripePriceId!,
      requestOptions(merchant.account),
    )
    if (
      !remote.active ||
      remote.currency.toUpperCase() !== resolved.price.currency.toUpperCase() ||
      remote.unit_amount !== resolved.minor ||
      remote.type !== 'recurring' ||
      remote.recurring?.interval !==
        resolved.offering.intervalUnit!.toLowerCase() ||
      remote.recurring?.interval_count !== resolved.offering.intervalCount ||
      remote.recurring.usage_type !== 'licensed' ||
      remote.billing_scheme !== 'per_unit' ||
      remote.transform_quantity
    )
      return fail(
        'Stripe price does not match the canonical amount, currency or interval',
        'PROVIDER_PRICE_MISMATCH',
        400,
      )
    return {
      ...resolved,
      account: merchant.account,
      externalPriceId: remote.id,
    }
  }

  async create(input: {
    organizationId: string
    customerProfileId: string
    offeringId: string
    priceId?: string | undefined
    paymentMethodToken?: string | undefined
    businessOperationId: string
    requestedStripeAccountId?: string | undefined
  }) {
    const org = input.organizationId
    const completed = await this.tenant(org, (tx) =>
      tx.memberProviderOperation.findUnique({
        where: {
          organizationId_kind_businessKey: {
            organizationId: org,
            kind: 'SUBSCRIPTION_CREATE',
            businessKey: input.businessOperationId,
          },
        },
      }),
    )
    if (completed?.status === 'COMPLETED') {
      const previous = completed.request as Prisma.JsonObject
      if (
        previous.customerProfileId !== input.customerProfileId ||
        previous.offeringId !== input.offeringId ||
        (input.priceId && previous.priceId !== input.priceId) ||
        previous.paymentMethod !== (input.paymentMethodToken ?? null) ||
        (input.requestedStripeAccountId &&
          previous.stripeAccountId !== input.requestedStripeAccountId)
      )
        return fail(
          'Operation key was already used with different input',
          'IDEMPOTENCY_CONFLICT',
        )
      const saved = completed.result as Prisma.JsonObject
      return this.tenant(org, async (tx) => ({
        subscription: await tx.memberSubscription.findUniqueOrThrow({
          where: { id: String(saved.subscriptionId) },
        }),
        mapping: await tx.memberProviderSubscriptionMapping.findUniqueOrThrow({
          where: { id: String(saved.mappingId) },
        }),
        alreadyExists: true,
      }))
    }
    const merchant = await this.merchant(org, input.requestedStripeAccountId)
    const resolved = await this.price(org, input.offeringId, input.priceId)
    if (resolved.account !== merchant.account)
      return fail(
        'Merchant changed during price resolution',
        'MERCHANT_BOUNDARY_VIOLATION',
        403,
      )
    const customer = await this.customer(input)
    const paymentMethod = input.paymentMethodToken
    if (paymentMethod && !/^pm_[A-Za-z0-9]+$/.test(paymentMethod))
      return fail(
        'A customer-bound Stripe PaymentMethod is required',
        'INVALID_PAYMENT_METHOD',
        400,
      )
    const result = await this.command(
      org,
      'SUBSCRIPTION_CREATE',
      input.businessOperationId,
      {
        customerProfileId: input.customerProfileId,
        offeringId: input.offeringId,
        priceId: resolved.price.id,
        externalPriceId: resolved.externalPriceId,
        amountMinor: resolved.minor,
        intervalUnit: resolved.offering.intervalUnit,
        intervalCount: resolved.offering.intervalCount,
        entitlementType: resolved.offering.entitlementType,
        creditsPerPeriod: resolved.offering.creditsPerPeriod,
        rolloverPolicy: resolved.offering.rolloverPolicy,
        stripeAccountId: merchant.account,
        externalCustomerId: customer.externalCustomerId,
        paymentMethod: paymentMethod ?? null,
      },
      async (tx, operationId) => {
        const stripe = this.stripeFactory()
        if (paymentMethod) {
          const method = await stripe.paymentMethods.retrieve(
            paymentMethod,
            requestOptions(merchant.account),
          )
          const owner =
            typeof method.customer === 'string'
              ? method.customer
              : method.customer?.id
          if (owner !== customer.externalCustomerId)
            return fail(
              'Payment method must be attached to this member through a SetupIntent',
              'INVALID_PAYMENT_METHOD',
              400,
            )
        }
        const subscriptionId = `mps_${hash(`${org}:${operationId}`)}`
        const remote = await stripe.subscriptions.create(
          {
            customer: customer.externalCustomerId,
            items: [{ price: resolved.externalPriceId }],
            payment_behavior: 'default_incomplete',
            payment_settings: {
              save_default_payment_method: 'on_subscription',
            },
            ...(paymentMethod ? { default_payment_method: paymentMethod } : {}),
            metadata: {
              organizationId: org,
              customerProfileId: input.customerProfileId,
              memberSubscriptionId: subscriptionId,
              domain: 'MEMBER_COMMERCE',
            },
          },
          requestOptions(
            merchant.account,
            `member-subscription:${operationId}`,
          ),
        )
        const start = new Date(remote.current_period_start * 1000),
          end = new Date(remote.current_period_end * 1000)
        if (
          !/^sub_[A-Za-z0-9]+$/.test(remote.id) ||
          !Number.isFinite(start.getTime()) ||
          !Number.isFinite(end.getTime()) ||
          end <= start ||
          remote.customer !== customer.externalCustomerId
        )
          return fail(
            'Provider subscription response is invalid; reconciliation is required',
            'PROVIDER_RESPONSE_INVALID',
            502,
          )
        const subscription = await tx.memberSubscription.create({
          data: {
            id: subscriptionId,
            organizationId: org,
            customerProfileId: input.customerProfileId,
            offeringId: input.offeringId,
            canonicalPriceId: resolved.price.id,
            status: 'PENDING',
            billingExecutionMode: 'PROVIDER_MANAGED',
            collectionMode: 'PROVIDER_SUBSCRIPTION',
            commercialModel: 'CONNECTED_MERCHANT',
            billingProvider: 'STRIPE',
            intervalUnit: resolved.offering.intervalUnit!,
            intervalCount: resolved.offering.intervalCount!,
            entitlementType: resolved.offering.entitlementType!,
            creditsPerPeriod: resolved.offering.creditsPerPeriod,
            ...(resolved.offering.rolloverPolicy
              ? { rolloverPolicy: resolved.offering.rolloverPolicy }
              : {}),
            currentPeriodStart: start,
            currentPeriodEnd: end,
            nextBillingAt: end,
            paymentMethodRef: paymentMethod ?? null,
          },
        })
        const mapping = await tx.memberProviderSubscriptionMapping.create({
          data: {
            organizationId: org,
            memberSubscriptionId: subscription.id,
            provider: 'STRIPE',
            externalSubscriptionId: remote.id,
            status: remote.status.toUpperCase(),
            isAuthoritative: true,
            metadata: {
              businessOperationId: input.businessOperationId,
              operationId,
              stripeAccountId: merchant.account,
              externalCustomerId: customer.externalCustomerId,
              externalPriceId: resolved.externalPriceId,
            },
          },
        })
        return {
          externalId: remote.id,
          result: { subscriptionId: subscription.id, mappingId: mapping.id },
        }
      },
    )
    return this.tenant(org, async (tx) => ({
      subscription: await tx.memberSubscription.findUniqueOrThrow({
        where: { id: String(result.result.subscriptionId) },
      }),
      mapping: await tx.memberProviderSubscriptionMapping.findUniqueOrThrow({
        where: { id: String(result.result.mappingId) },
      }),
      alreadyExists: result.alreadyExists,
    }))
  }

  async changePlan(input: {
    organizationId?: string | undefined
    subscriptionId: string
    newOfferingId: string
    newPriceId: string
    immediate?: boolean | undefined
    businessOperationId?: string | undefined
  }) {
    const org = input.organizationId
    if (!org)
      return fail(
        'Tenant context is required for provider plan changes',
        'ORGANIZATION_REQUIRED',
        400,
      )
    if (!input.businessOperationId)
      return fail(
        'A plan change operation ID is required',
        'BUSINESS_OPERATION_ID_REQUIRED',
        400,
      )
    const previous = await this.tenant(org, (tx) =>
      tx.memberProviderOperation.findUnique({
        where: {
          organizationId_kind_businessKey: {
            organizationId: org,
            kind: 'PLAN_CHANGE',
            businessKey: input.businessOperationId!,
          },
        },
      }),
    )
    const saved = previous?.request as Prisma.JsonObject | undefined
    if (
      saved &&
      (saved.subscriptionId !== input.subscriptionId ||
        saved.targetOfferingId !== input.newOfferingId ||
        saved.targetPriceId !== input.newPriceId ||
        saved.immediate !== (input.immediate ?? false))
    )
      return fail(
        'Operation key was already used with another plan change',
        'IDEMPOTENCY_CONFLICT',
      )
    if (previous?.status === 'COMPLETED')
      return this.planResult(
        org,
        previous.id,
        previous.result as Prisma.JsonObject,
      )
    const target = await this.price(org, input.newOfferingId, input.newPriceId)
    const initial = await this.tenant(org, async (tx) => {
      const subscription = await tx.memberSubscription.findFirst({
        where: { id: input.subscriptionId, organizationId: org },
        include: { providerMappings: { where: { isAuthoritative: true } } },
      })
      if (!subscription)
        return fail('Subscription not found in this studio', 'NOT_FOUND', 404)
      const mapping = subscription.providerMappings[0]
      if (
        subscription.billingExecutionMode !== 'PROVIDER_MANAGED' ||
        subscription.providerMappings.length !== 1 ||
        mapping?.provider !== 'STRIPE' ||
        (mapping.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
          target.account
      )
        return fail(
          'An authoritative provider mapping in this studio is required',
          'PROVIDER_MAPPING_INVALID',
        )
      if (subscription.status !== 'ACTIVE' || subscription.cancelAtPeriodEnd)
        return fail(
          'Only a paid active subscription can change plans',
          'PROVIDER_PLAN_REQUIRES_ACTIVE_SUBSCRIPTION',
        )
      if (subscription.canonicalPriceId === input.newPriceId && !previous)
        return fail(
          'The requested price is already active',
          'PROVIDER_PLAN_ALREADY_ACTIVE',
        )
      const current = await tx.memberSubscriptionPeriod.findFirst({
        where: {
          organizationId: org,
          memberSubscriptionId: subscription.id,
          periodStart: subscription.currentPeriodStart,
          periodEnd: subscription.currentPeriodEnd,
          activatedAt: { not: null },
          invoice: {
            status: 'PAID',
            memberProviderSettlement: { isNot: null },
          },
        },
      })
      if (!current)
        return fail(
          'The current period requires verified provider settlement',
          'PROVIDER_CURRENT_PERIOD_UNSETTLED',
        )
      const future = await tx.memberSubscriptionPeriod.findFirst({
        where: {
          organizationId: org,
          memberSubscriptionId: subscription.id,
          periodStart: { gte: subscription.currentPeriodEnd },
          settledAt: { not: null },
          status: { in: ['SETTLED', 'PAID'] },
        },
      })
      if (future)
        return fail(
          'Paid future periods must be resolved before changing plans',
          'PROVIDER_PREPAID_PERIOD_CONFLICT',
        )
      const metadata = mapping.metadata as Prisma.JsonObject
      if (metadata.pendingPlanChange) {
        const operation = await tx.memberProviderOperation.findUnique({
          where: {
            id: String(
              (metadata.pendingPlanChange as Prisma.JsonObject).operationId,
            ),
          },
        })
        if (operation?.businessKey !== input.businessOperationId)
          return fail(
            'Another provider plan change is pending',
            'PROVIDER_PLAN_CONFLICT',
          )
      }
      return { subscription, mapping, metadata }
    })
    const request = {
      subscriptionId: initial.subscription.id,
      previousExternalPriceId: String(initial.metadata.externalPriceId),
      previousPriceId: initial.subscription.canonicalPriceId,
      targetOfferingId: target.offering.id,
      targetPriceId: target.price.id,
      externalPriceId: target.externalPriceId,
      amount: target.price.amount.toString(),
      currency: target.price.currency,
      intervalUnit: target.offering.intervalUnit,
      intervalCount: target.offering.intervalCount,
      entitlementType: target.offering.entitlementType,
      creditsPerPeriod: target.offering.creditsPerPeriod,
      rolloverPolicy: target.offering.rolloverPolicy ?? 'EXPIRE',
      immediate: input.immediate ?? false,
      stripeAccountId: target.account,
    }
    const result = await this.command(
      org,
      'PLAN_CHANGE',
      input.businessOperationId,
      request,
      async (tx, operationId) => {
        await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${initial.subscription.id} AND "organizationId" = ${org} FOR UPDATE`
        const local = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: initial.subscription.id },
        })
        const mapping =
          await tx.memberProviderSubscriptionMapping.findUniqueOrThrow({
            where: { id: initial.mapping.id },
          })
        const metadata = mapping.metadata as Prisma.JsonObject
        const pending = metadata.pendingPlanChange as
          | Prisma.JsonObject
          | null
          | undefined
        if (
          local.status !== 'ACTIVE' ||
          local.cancelAtPeriodEnd ||
          (pending && pending.operationId !== operationId)
        )
          return fail(
            'The subscription changed while the request was pending',
            'PROVIDER_PLAN_CONFLICT',
          )
        const stripe = this.stripeFactory()
        const remote = await stripe.subscriptions.retrieve(
          mapping.externalSubscriptionId,
          requestOptions(target.account),
        )
        if (
          remote.metadata.organizationId !== org ||
          remote.metadata.memberSubscriptionId !== local.id ||
          remote.metadata.customerProfileId !== local.customerProfileId
        )
          return fail(
            'Provider subscription ownership is invalid',
            'MERCHANT_BOUNDARY_VIOLATION',
            403,
          )
        if (
          remote.status !== 'active' ||
          remote.cancel_at_period_end ||
          remote.pause_collection ||
          remote.items.has_more ||
          remote.items.data.length !== 1 ||
          remote.items.data[0]?.quantity !== 1 ||
          remote.collection_method !== 'charge_automatically'
        )
          return fail(
            'Provider subscription needs reconciliation before plan changes',
            'PROVIDER_PLAN_CONFLICT',
          )
        const item = remote.items.data[0]!
        if (
          item.price.id !== metadata.externalPriceId &&
          item.price.id !== target.externalPriceId
        )
          return fail(
            'The provider price differs from the contract',
            'PROVIDER_PRICE_MISMATCH',
          )
        if (remote.pending_update && !previous)
          return fail(
            'Provider has an untracked pending update',
            'PROVIDER_PLAN_CONFLICT',
          )
        const intent = await tx.memberProviderOperation.findUniqueOrThrow({
          where: { id: operationId },
        })
        if (
          !previous &&
          (remote.current_period_start * 1000 !==
            local.currentPeriodStart.getTime() ||
            remote.current_period_end * 1000 !==
              local.currentPeriodEnd.getTime())
        )
          return fail(
            'Reconcile the provider billing period before changing plans',
            'PROVIDER_PERIOD_DRIFT',
          )
        if (
          input.immediate &&
          Math.floor(Date.now() / 1000) <= remote.current_period_start
        )
          return fail(
            'The current billing boundary is still being processed; retry this operation',
            'PROVIDER_BOUNDARY_IN_PROGRESS',
          )
        let providerInvoiceId: string | null = null,
          providerScheduleId: string | null = null
        let effectiveAt = remote.current_period_end
        if (remote.schedule && !previous) {
          const scheduleId =
            typeof remote.schedule === 'string'
              ? remote.schedule
              : remote.schedule.id
          const schedule = await stripe.subscriptionSchedules.retrieve(
            scheduleId,
            requestOptions(target.account),
          )
          const applied = metadata.appliedPlanChange as
            | Prisma.JsonObject
            | undefined
          if (
            applied?.providerScheduleId !== scheduleId ||
            schedule.metadata?.organizationId !== org ||
            schedule.metadata.memberSubscriptionId !== local.id
          )
            return fail(
              'Provider already has an untracked schedule',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          await stripe.subscriptionSchedules.release(
            scheduleId,
            { preserve_cancel_date: false },
            requestOptions(
              target.account,
              `member-plan-release:${operationId}`,
            ),
          )
          remote.schedule = null
        }
        if (input.immediate) {
          if (remote.schedule)
            return fail(
              'Release the existing provider schedule before an immediate change',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          const changed = await stripe.subscriptions.update(
            remote.id,
            {
              items: [
                { id: item.id, price: target.externalPriceId, quantity: 1 },
              ],
              billing_cycle_anchor: 'now',
              payment_behavior: 'pending_if_incomplete',
              proration_behavior: 'always_invoice',
              proration_date: Math.floor(intent.createdAt.getTime() / 1000),
            },
            requestOptions(target.account, `member-plan-change:${operationId}`),
          )
          if (
            changed.id !== remote.id ||
            (!changed.pending_update &&
              changed.items.data[0]?.price.id !== target.externalPriceId)
          )
            return fail(
              'Provider did not confirm the requested change',
              'PROVIDER_RESPONSE_INVALID',
              502,
            )
          providerInvoiceId =
            typeof changed.latest_invoice === 'string'
              ? changed.latest_invoice
              : (changed.latest_invoice?.id ?? null)
          if (!providerInvoiceId)
            return fail(
              'Provider change has no invoice to reconcile',
              'PROVIDER_RESPONSE_INVALID',
              502,
            )
          effectiveAt = changed.pending_update
            ? Math.floor(intent.createdAt.getTime() / 1000)
            : changed.current_period_start
        } else {
          // Reissuing the exact create key also recovers a schedule whose first response was lost.
          if (remote.schedule && !previous)
            return fail(
              'Provider already has a schedule',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          const schedule = await stripe.subscriptionSchedules.create(
            { from_subscription: remote.id },
            requestOptions(
              target.account,
              `member-plan-schedule:${operationId}`,
            ),
          )
          if (
            schedule.subscription !== remote.id ||
            schedule.status !== 'active' ||
            !schedule.current_phase ||
            schedule.phases.length !== 1
          )
            return fail(
              'Provider schedule requires reconciliation',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          const phase = schedule.phases[0]!
          if (
            phase.end_date !== remote.current_period_end ||
            phase.items.length !== 1 ||
            (typeof phase.items[0]!.price === 'string'
              ? phase.items[0]!.price
              : phase.items[0]!.price.id) !== metadata.externalPriceId
          )
            return fail(
              'Provider schedule does not match the paid current period',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          const currentPhase = copySchedulePhase(phase)
          const nextPhase = {
            ...currentPhase,
            start_date: effectiveAt,
            iterations: 1,
            billing_cycle_anchor: 'phase_start' as const,
            proration_behavior: 'none' as const,
            items: currentPhase.items.map((entry) => ({
              ...entry,
              price: target.externalPriceId,
            })),
            add_invoice_items: [],
          }
          delete nextPhase.end_date
          delete nextPhase.trial_end
          const changed = await stripe.subscriptionSchedules.update(
            schedule.id,
            {
              end_behavior: 'release',
              proration_behavior: 'none',
              metadata: {
                organizationId: org,
                memberSubscriptionId: local.id,
                operationId,
              },
              phases: [currentPhase, nextPhase],
            },
            requestOptions(
              target.account,
              `member-plan-schedule-update:${operationId}`,
            ),
          )
          const next = changed.phases[1]
          if (
            changed.subscription !== remote.id ||
            changed.end_behavior !== 'release' ||
            !next ||
            next.start_date !== effectiveAt ||
            next.items.length !== 1 ||
            (typeof next.items[0]!.price === 'string'
              ? next.items[0]!.price
              : next.items[0]!.price.id) !== target.externalPriceId
          )
            return fail(
              'Provider did not confirm the future phase',
              'PROVIDER_RESPONSE_INVALID',
              502,
            )
          providerScheduleId = changed.id
        }
        const snapshot = parseProviderPlanSnapshot({
          organizationId: org,
          operationId,
          offeringId: target.offering.id,
          priceId: target.price.id,
          externalPriceId: target.externalPriceId,
          amount: target.price.amount.toString(),
          currency: target.price.currency,
          intervalUnit: target.offering.intervalUnit,
          intervalCount: target.offering.intervalCount,
          entitlementType: target.offering.entitlementType,
          creditsPerPeriod: target.offering.creditsPerPeriod,
          rolloverPolicy: target.offering.rolloverPolicy ?? 'EXPIRE',
          effectiveAt,
          immediate: input.immediate ?? false,
          providerInvoiceId,
          providerScheduleId,
        })
        await tx.memberProviderSubscriptionMapping.update({
          where: { id: mapping.id },
          data: {
            metadata: {
              ...metadata,
              pendingPlanChange: snapshot as unknown as Prisma.InputJsonObject,
            },
          },
        })
        await tx.memberSubscription.update({
          where: { id: local.id },
          data: {
            pendingOfferingId: target.offering.id,
            pendingPriceId: target.price.id,
            pendingEffectiveAt: new Date(effectiveAt * 1000),
            version: { increment: 1 },
          },
        })
        return {
          externalId: providerScheduleId ?? providerInvoiceId!,
          result: {
            subscriptionId: local.id,
            providerInvoiceId,
            providerScheduleId,
            snapshot: snapshot as unknown as Prisma.InputJsonObject,
          },
        }
      },
    )
    const operation = await this.tenant(org, (tx) =>
      tx.memberProviderOperation.findUniqueOrThrow({
        where: {
          organizationId_kind_businessKey: {
            organizationId: org,
            kind: 'PLAN_CHANGE',
            businessKey: input.businessOperationId!,
          },
        },
      }),
    )
    return this.planResult(org, operation.id, result.result)
  }

  private async planResult(
    org: string,
    operationId: string,
    result: Prisma.JsonObject,
  ) {
    return this.tenant(org, async (tx) => {
      const subscription = await tx.memberSubscription.findFirstOrThrow({
        where: { id: String(result.subscriptionId), organizationId: org },
      })
      const mapping =
        await tx.memberProviderSubscriptionMapping.findFirstOrThrow({
          where: {
            organizationId: org,
            memberSubscriptionId: subscription.id,
            isAuthoritative: true,
            provider: 'STRIPE',
          },
        })
      const metadata = mapping.metadata as Prisma.JsonObject
      const pending = metadata.pendingPlanChange as
        | Prisma.JsonObject
        | null
        | undefined
      const applied = await tx.memberSubscriptionPeriod.findFirst({
        where: {
          organizationId: org,
          memberSubscriptionId: subscription.id,
          activatedAt: { not: null },
          commercialSnapshot: { path: ['operationId'], equals: operationId },
        },
      })
      const outcome = applied
        ? 'APPLIED'
        : pending?.operationId === operationId
          ? pending.immediate
            ? 'AWAITING_PROVIDER_SETTLEMENT'
            : 'SCHEDULED_AT_PERIOD_END'
          : (metadata.expiredPlanChange as Prisma.JsonObject | undefined)
                ?.operationId === operationId
            ? 'EXPIRED'
            : (metadata.canceledPlanChange as Prisma.JsonObject | undefined)
                  ?.operationId === operationId
              ? 'CANCELED'
              : 'RECONCILIATION_REQUIRED'
      return {
        subscription,
        outcome,
        providerInvoiceId: result.providerInvoiceId,
        providerScheduleId: result.providerScheduleId,
      }
    })
  }

  async cancel(input: {
    organizationId?: string | undefined
    subscriptionId: string
    immediately?: boolean | undefined
    reason?: string | undefined
    businessOperationId?: string | undefined
  }) {
    const org = input.organizationId
    if (!org)
      return fail(
        'Tenant context is required for provider cancellation',
        'ORGANIZATION_REQUIRED',
        400,
      )
    if (!input.businessOperationId)
      return fail(
        'Cancellation requires a business operation ID',
        'BUSINESS_OPERATION_ID_REQUIRED',
        400,
      )
    const merchant = await this.merchant(org, undefined, false)
    const subscription = await this.tenant(org, (tx) =>
      tx.memberSubscription.findFirst({
        where: { id: input.subscriptionId, organizationId: org },
        include: { providerMappings: true },
      }),
    )
    if (!subscription)
      return fail('Subscription not found in this studio', 'NOT_FOUND', 404)
    const mappings = subscription.providerMappings.filter(
      (mapping) => mapping.isAuthoritative,
    )
    const mapping = mappings[0]
    if (
      subscription.billingExecutionMode !== 'PROVIDER_MANAGED' ||
      mappings.length !== 1 ||
      mapping?.provider !== 'STRIPE' ||
      (mapping.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
        merchant.account
    )
      return fail(
        'An authoritative Stripe mapping in this studio is required',
        'PROVIDER_MAPPING_INVALID',
      )
    const result = await this.command(
      org,
      'SUBSCRIPTION_CANCEL',
      input.businessOperationId,
      {
        subscriptionId: subscription.id,
        stripeAccountId: merchant.account,
        externalSubscriptionId: mapping.externalSubscriptionId,
        immediately: input.immediately ?? false,
      },
      async (tx, operationId) => {
        await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${subscription.id} AND "organizationId" = ${org} FOR UPDATE`
        const currentMapping =
          await tx.memberProviderSubscriptionMapping.findUniqueOrThrow({
            where: { id: mapping.id },
          })
        const metadata = currentMapping.metadata as Prisma.JsonObject
        const pendingPlan = metadata.pendingPlanChange
          ? parseProviderPlanSnapshot(metadata.pendingPlanChange)
          : null
        let clearPendingPlan = false
        const stripe = this.stripeFactory()
        const current = await stripe.subscriptions.retrieve(
          mapping.externalSubscriptionId,
          requestOptions(merchant.account),
        )
        if (
          current.metadata.organizationId !== org ||
          current.metadata.memberSubscriptionId !== subscription.id ||
          current.metadata.customerProfileId !== subscription.customerProfileId
        )
          return fail(
            'Provider subscription ownership is invalid',
            'MERCHANT_BOUNDARY_VIOLATION',
            403,
          )
        if (!input.immediately && pendingPlan?.providerScheduleId) {
          const prepaid = await tx.memberSubscriptionPeriod.findFirst({
            where: {
              organizationId: org,
              memberSubscriptionId: subscription.id,
              settledAt: { not: null },
              periodStart: { gte: subscription.currentPeriodEnd },
              status: { in: ['SETTLED', 'PAID'] },
            },
          })
          if (prepaid)
            return fail(
              'Resolve the paid future period before changing its provider schedule',
              'PROVIDER_PREPAID_PERIOD_CONFLICT',
            )
        }
        if (current.schedule) {
          const scheduleId =
            typeof current.schedule === 'string'
              ? current.schedule
              : current.schedule.id
          const schedule = await stripe.subscriptionSchedules.retrieve(
            scheduleId,
            requestOptions(merchant.account),
          )
          if (schedule.subscription !== current.id)
            return fail(
              'Provider schedule belongs to another subscription',
              'PROVIDER_SCHEDULE_CONFLICT',
            )
          await stripe.subscriptionSchedules.release(
            scheduleId,
            { preserve_cancel_date: false },
            requestOptions(
              merchant.account,
              `member-cancel-release:${operationId}`,
            ),
          )
        }
        if (
          pendingPlan?.providerScheduleId &&
          current.current_period_start < pendingPlan.effectiveAt
        )
          clearPendingPlan = true
        if (pendingPlan?.immediate && pendingPlan.providerInvoiceId) {
          const invoice = await stripe.invoices.retrieve(
            pendingPlan.providerInvoiceId,
            requestOptions(merchant.account),
          )
          if (invoice.subscription !== current.id)
            return fail(
              'Pending change invoice belongs to another subscription',
              'PROVIDER_EVENT_INVALID',
            )
          if (invoice.status === 'open' && invoice.amount_paid === 0) {
            await stripe.invoices.voidInvoice(
              invoice.id,
              {},
              requestOptions(
                merchant.account,
                `member-cancel-void:${operationId}`,
              ),
            )
            clearPendingPlan = true
          } else if (invoice.status === 'void') clearPendingPlan = true
        }
        const remote =
          current.status === 'canceled'
            ? current
            : input.immediately
              ? await stripe.subscriptions.cancel(
                  current.id,
                  { prorate: false, invoice_now: false },
                  requestOptions(
                    merchant.account,
                    `member-cancel:${operationId}`,
                  ),
                )
              : await stripe.subscriptions.update(
                  current.id,
                  { cancel_at_period_end: true },
                  requestOptions(
                    merchant.account,
                    `member-cancel:${operationId}`,
                  ),
                )
        if (
          remote.id !== mapping.externalSubscriptionId ||
          (input.immediately
            ? remote.status !== 'canceled'
            : remote.status !== 'canceled' && !remote.cancel_at_period_end)
        )
          return fail(
            'Provider did not confirm the cancellation',
            'PROVIDER_RESPONSE_INVALID',
            502,
          )
        const canceled = remote.status === 'canceled'
        await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${subscription.id} AND "organizationId" = ${org} FOR UPDATE`
        const local = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscription.id },
        })
        await tx.memberSubscription.update({
          where: { id: subscription.id },
          data: {
            ...(canceled
              ? { status: 'CANCELED' }
              : local.status === 'ACTIVE'
                ? { status: 'CANCELING' }
                : {}),
            cancelAtPeriodEnd: !canceled && remote.cancel_at_period_end,
            canceledAt: remote.canceled_at
              ? new Date(remote.canceled_at * 1000)
              : null,
            ...(clearPendingPlan
              ? {
                  pendingOfferingId: null,
                  pendingPriceId: null,
                  pendingEffectiveAt: null,
                }
              : {}),
            version: { increment: 1 },
          },
        })
        if (canceled)
          await tx.entitlement.updateMany({
            where: {
              organizationId: org,
              memberSubscriptionId: subscription.id,
              status: {
                in: ['ACTIVE', 'PENDING', 'PAUSED', 'FROZEN', 'TRIAL'],
              },
            },
            data: { status: 'CANCELLED', version: { increment: 1 } },
          })
        await tx.memberProviderSubscriptionMapping.update({
          where: { id: mapping.id },
          data: {
            status: remote.status.toUpperCase(),
            ...(clearPendingPlan
              ? {
                  metadata: {
                    ...metadata,
                    pendingPlanChange: null,
                    canceledPlanChange:
                      pendingPlan as unknown as Prisma.InputJsonObject,
                  },
                }
              : {}),
          },
        })
        return {
          externalId: remote.id,
          result: {
            subscriptionId: subscription.id,
            outcome: canceled
              ? 'CANCELED_IMMEDIATELY'
              : 'SCHEDULED_AT_PERIOD_END',
          },
        }
      },
    )
    return {
      subscription: await this.tenant(org, (tx) =>
        tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscription.id },
        }),
      ),
      outcome: String(result.result.outcome),
    }
  }

  async reconcile(input: {
    organizationId?: string | undefined
    subscriptionId: string
  }) {
    const org = input.organizationId
    if (!org)
      return fail(
        'Tenant context is required for provider reconciliation',
        'ORGANIZATION_REQUIRED',
        400,
      )
    const merchant = await this.merchant(org, undefined, false)
    return this.tenant(org, async (tx) => {
      await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${input.subscriptionId} AND "organizationId" = ${org} FOR UPDATE`
      const local = await tx.memberSubscription.findFirst({
        where: { id: input.subscriptionId, organizationId: org },
        include: { providerMappings: { where: { isAuthoritative: true } } },
      })
      if (!local)
        return fail('Subscription not found in this studio', 'NOT_FOUND', 404)
      const mapping = local.providerMappings[0]
      if (
        local.billingExecutionMode !== 'PROVIDER_MANAGED' ||
        local.providerMappings.length !== 1 ||
        mapping?.provider !== 'STRIPE' ||
        (mapping.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
          merchant.account
      )
        return fail(
          'Authoritative provider mapping is required',
          'PROVIDER_MAPPING_INVALID',
        )
      const remote = await this.stripeFactory().subscriptions.retrieve(
        mapping.externalSubscriptionId,
        requestOptions(merchant.account),
      )
      if (
        remote.metadata.organizationId !== org ||
        remote.metadata.memberSubscriptionId !== local.id ||
        remote.metadata.customerProfileId !== local.customerProfileId
      )
        return fail(
          'Provider subscription ownership is invalid',
          'MERCHANT_BOUNDARY_VIOLATION',
          403,
        )
      const discrepancies: string[] = []
      let repaired = false,
        needsManualReview = false
      const changes: Prisma.MemberSubscriptionUpdateInput = {}
      if (
        remote.status === 'active' &&
        !['ACTIVE', 'CANCELING'].includes(local.status)
      ) {
        discrepancies.push('PAYMENT_RECONCILIATION_REQUIRED')
        needsManualReview = true
      }
      if (
        local.currentPeriodStart.getTime() !==
          remote.current_period_start * 1000 ||
        local.currentPeriodEnd.getTime() !== remote.current_period_end * 1000
      ) {
        discrepancies.push('PERIOD_BOUNDS_REQUIRE_SETTLEMENT_RECONCILIATION')
        needsManualReview = true
      }
      if (
        remote.status === 'past_due' &&
        !['PAST_DUE', 'CANCELED', 'EXPIRED'].includes(local.status)
      ) {
        discrepancies.push('STATUS_DRIFT_PAST_DUE')
        changes.status = 'PAST_DUE'
      }
      if (remote.status === 'canceled' && local.status !== 'CANCELED') {
        discrepancies.push('STATUS_DRIFT_CANCELED')
        changes.status = 'CANCELED'
        changes.canceledAt = remote.canceled_at
          ? new Date(remote.canceled_at * 1000)
          : new Date()
        await tx.entitlement.updateMany({
          where: {
            organizationId: org,
            memberSubscriptionId: local.id,
            status: { in: ['ACTIVE', 'PENDING', 'PAUSED', 'FROZEN', 'TRIAL'] },
          },
          data: { status: 'CANCELLED', version: { increment: 1 } },
        })
      }
      const cancelAtEnd =
        remote.status !== 'canceled' && remote.cancel_at_period_end
      if (local.cancelAtPeriodEnd !== cancelAtEnd) {
        discrepancies.push('CANCEL_AT_PERIOD_END_DRIFT')
        changes.cancelAtPeriodEnd = cancelAtEnd
        if (cancelAtEnd && local.status === 'ACTIVE')
          changes.status = 'CANCELING'
        if (
          !cancelAtEnd &&
          local.status === 'CANCELING' &&
          remote.status !== 'canceled'
        )
          needsManualReview = true
      }
      if (Object.keys(changes).length) {
        await tx.memberSubscription.update({
          where: { id: local.id },
          data: { ...changes, version: { increment: 1 } },
        })
        repaired = true
      }
      await tx.memberProviderSubscriptionMapping.update({
        where: { id: mapping.id },
        data: { status: remote.status.toUpperCase() },
      })
      return {
        subscriptionId: local.id,
        discrepancies,
        repaired,
        needsManualReview,
      }
    })
  }

  /** Old completed commands omitted money from their hash. Only persisted matching money can prove a replay. */
  private async matchesLegacyCompletedRefund(
    tx: Prisma.TransactionClient,
    organizationId: string,
    existing: { status: string; request: Prisma.JsonValue },
    request: Prisma.InputJsonObject,
  ): Promise<boolean> {
    if (existing.status !== 'COMPLETED' || request.refundIntentVersion !== 2
      || !existing.request || typeof existing.request !== 'object' || Array.isArray(existing.request)) return false
    const previous = existing.request
    if (Object.keys(previous).sort().join(',') !== 'paymentId,providerRefundId,stripeAccountId'
      || ['paymentId', 'providerRefundId', 'stripeAccountId'].some(key => previous[key] !== request[key])) return false
    const rows = await tx.refund.findMany({
      where: { organizationId, paymentId: String(request.paymentId), providerRefundId: String(request.providerRefundId), provider: 'STRIPE', status: 'SUCCEEDED' },
      take: 2,
    })
    const record = rows[0]
    const metadata = record?.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata) ? record.metadata : null
    return rows.length === 1 && !!record && record.amount.equals(String(request.amount))
      && record.currency === request.currency && (record.reason?.trim() || null) === request.reason
      && metadata?.stripeAccountId === request.stripeAccountId
  }

  async refund(input: {
    organizationId: string
    paymentId: string
    amount: number
    currency: string
    providerRefundId: string
    reason?: string | undefined
  }) {
    const org = input.organizationId
    if (
      !Number.isFinite(input.amount) ||
      input.amount <= 0 ||
      !/^[A-Za-z]{3}$/.test(input.currency) ||
      (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 2000))
    )
      return fail(
        'A valid refund amount and currency are required',
        'INVALID_REFUND_INPUT',
        400,
      )
    const merchant = await this.merchant(org, undefined, false)
    const result = await this.command(
      org,
      'REFUND',
      input.providerRefundId,
      {
        paymentId: input.paymentId,
        providerRefundId: input.providerRefundId,
        stripeAccountId: merchant.account,
        amount: new Prisma.Decimal(input.amount).toString(),
        currency: input.currency.toUpperCase(),
        reason: input.reason?.trim() || null,
        refundIntentVersion: 2,
      },
      async (tx, operationId) => {
        const initial = await tx.payment.findFirst({
          where: { id: input.paymentId, organizationId: org, provider: 'STRIPE' },
          select: { invoiceId: true },
        })
        if (!initial?.invoiceId || !await lockMemberInvoicePayments(tx, org, initial.invoiceId))
          return fail('Original Stripe payment invoice not found in this studio', 'PAYMENT_NOT_FOUND', 404)
        const payment = await tx.payment.findFirst({
          where: {
            id: input.paymentId,
            organizationId: org,
            provider: 'STRIPE',
            invoiceId: initial.invoiceId,
          },
          include: { invoice: true },
        })
        if (
          !payment ||
          payment.amount.lte(0) ||
          !payment.invoice ||
          payment.invoice.organizationId !== org
        )
          return fail(
            'Original Stripe payment not found in this studio',
            'PAYMENT_NOT_FOUND',
            404,
          )
        const metadata = payment.metadata as Prisma.JsonObject | null
        if (
          metadata?.stripeAccountId !== merchant.account ||
          typeof metadata.providerPaymentIntentId !== 'string'
        )
          return fail(
            'Original payment requires provider reconciliation',
            'PROVIDER_PAYMENT_REQUIRED',
          )
        const refund = await this.stripeFactory().refunds.retrieve(
          input.providerRefundId,
          requestOptions(merchant.account),
        )
        const intent =
          typeof refund.payment_intent === 'string'
            ? refund.payment_intent
            : refund.payment_intent?.id
        const amount = fromGatewayMinorUnits(refund.amount, refund.currency)
        if (
          refund.id !== input.providerRefundId ||
          refund.status !== 'succeeded' ||
          intent !== metadata.providerPaymentIntentId ||
          !Number.isSafeInteger(refund.amount) ||
          refund.amount <= 0 ||
          refund.currency.toUpperCase() !== payment.invoice.currency ||
          refund.currency.toUpperCase() !== input.currency.toUpperCase() ||
          !amount.equals(input.amount)
        )
          return fail(
            'Provider refund is not a matching confirmed refund',
            'PROVIDER_REFUND_INVALID',
          )
        const previous = await tx.refund.findMany({
          where: {
            organizationId: org,
            paymentId: payment.id,
            status: 'SUCCEEDED',
          },
          include: { returns: { where: { organizationId: org } } },
        })
        const refunded = previous.reduce((sum, row) => sum.add(row.amount).sub(row.returns.reduce((returned, fact) => returned.add(fact.amount), new Prisma.Decimal(0))), new Prisma.Decimal(0)).add(amount)
        if (refunded.gt(payment.amount))
          return fail(
            'Refund total exceeds the original payment',
            'PROVIDER_REFUND_RECONCILIATION_REQUIRED',
          )
        const record = await tx.refund.create({
          data: {
            organizationId: org,
            paymentId: payment.id,
            amount,
            currency: refund.currency.toUpperCase(),
            status: 'SUCCEEDED',
            provider: 'STRIPE',
            providerRefundId: refund.id,
            idempotencyKey: `member-refund:${merchant.account}:${refund.id}`,
            reason: input.reason?.trim() || null,
            metadata: { stripeAccountId: merchant.account },
          },
        })
        if (!record.recognizedAt || record.recognitionSource !== 'RECORDED_TRANSACTION') {
          return fail('Refund recognition schema is not ready', 'REFUND_RECOGNITION_SCHEMA_REQUIRED')
        }
        await tx.payment.create({
          data: {
            organizationId: org,
            invoiceId: payment.invoice.id,
            provider: 'STRIPE',
            externalTransactionId: `${merchant.account}:refund:${refund.id}`,
            amount: amount.neg(),
            receivedAt: record.recognizedAt,
            metadata: {
              refundId: record.id,
              originalPaymentId: payment.id,
              stripeAccountId: merchant.account,
              currency: refund.currency.toUpperCase(),
            },
          },
        })
        const cash = await readMemberInvoiceCashBalance(tx, {
          organizationId: org, invoiceId: payment.invoice.id,
        })
        if (cash.requiresReview)
          return fail(
            'Invoice payment records require refund reconciliation',
            'PROVIDER_REFUND_RECONCILIATION_REQUIRED',
          )
        const settlement = await tx.memberProviderInvoiceSettlement.findUnique({
          where: { invoiceId: payment.invoice.id },
        })
        const fullInvoiceRefund = cash.net.isZero() &&
          (!settlement || settlement.totalAmount.lte(settlement.cashPaid))
        if (fullInvoiceRefund) {
          await tx.invoice.update({
            where: { id: payment.invoice.id },
            data: { status: 'REFUNDED' },
          })
          await tx.memberSubscriptionPeriod.updateMany({
            where: { organizationId: org, invoiceId: payment.invoice.id },
            data: { status: 'REFUNDED' },
          })
          const entitlements = await tx.entitlement.findMany({
            where: {
              organizationId: org,
              invoiceId: payment.invoice.id,
              deletedAt: null,
              status: { in: ['ACTIVE', 'PENDING', 'FROZEN', 'PAUSED'] },
            },
          })
          for (const entitlement of entitlements) {
            await tx.$queryRaw`SELECT id FROM entitlements WHERE id = ${entitlement.id} AND "organizationId" = ${org} FOR UPDATE`
            const current = await tx.entitlement.findUniqueOrThrow({
              where: { id: entitlement.id },
            })
            const remaining = current.remainingCredits ?? 0
            await tx.entitlement.update({
              where: { id: current.id },
              data: {
                status: 'REVOKED',
                remainingCredits: current.remainingCredits === null ? null : 0,
                version: { increment: 1 },
              },
            })
            if (remaining > 0)
              await tx.creditLedgerEntry.create({
                data: {
                  organizationId: org,
                  customerId: current.customerId,
                  entitlementId: current.id,
                  type: 'CREDIT_FORFEITED',
                  amount: -remaining,
                  balanceAfter: 0,
                  sourceType: 'PROVIDER_REFUND',
                  sourceId: record.id,
                  idempotencyKey: `member-refund:credits:${record.id}:${current.id}`,
                },
              })
          }
        }
        await tx.auditLogBusiness.create({ data: {
          organizationId: org, entity: 'Refund', entityId: record.id,
          action: 'MEMBER_PROVIDER_REFUND_RECORDED', actorId: 'system:stripe-refund',
          metadata: {
            operationId, paymentId: payment.id, invoiceId: payment.invoice.id,
            providerRefundId: refund.id, providerAccountId: merchant.account,
            providerCreatedAt: refund.created, amount: amount.toString(), currency: record.currency,
            capturedCash: cash.captured.toString(), refundedCash: cash.refunded.toString(),
            netCash: cash.net.toString(), fullInvoiceRefund,
          },
        } })
        return { externalId: refund.id, result: { refundId: record.id } }
      },
    )
    return this.tenant(org, async (tx) => {
      const receiptId = asJsonObject(result.result)?.refundId
      if (typeof receiptId !== 'string' || !receiptId.trim())
        return fail('Stored refund receipt requires reconciliation', 'PROVIDER_REFUND_RECONCILIATION_REQUIRED')
      const [operation, saved] = await Promise.all([
        tx.memberProviderOperation.findUnique({ where: { organizationId_kind_businessKey: {
          organizationId: org, kind: 'REFUND', businessKey: input.providerRefundId,
        } } }),
        tx.refund.findFirst({ where: { id: receiptId, organizationId: org }, include: {
          payment: { include: { invoice: true } },
        } }),
      ])
      if (!saved)
        return fail('Stored refund receipt requires reconciliation', 'PROVIDER_REFUND_RECONCILIATION_REQUIRED')
      // Keep the public receipt shape; the parent is loaded only to verify its binding.
      const { payment: capture, ...receipt } = saved
      const capturedMetadata = asJsonObject(capture?.metadata)
      const commandMatches = operation?.status === 'COMPLETED' &&
        (operation.externalId === null || operation.externalId === input.providerRefundId) &&
        asJsonObject(operation.result)?.refundId === receiptId
      const receiptMatches = receipt.paymentId === input.paymentId && receipt.provider === 'STRIPE' && receipt.status === 'SUCCEEDED' &&
        receipt.providerRefundId === input.providerRefundId && receipt.amount.equals(input.amount) &&
        receipt.currency === input.currency.toUpperCase() && (receipt.reason?.trim() || null) === (input.reason?.trim() || null) &&
        asJsonObject(receipt.metadata)?.stripeAccountId === merchant.account
      const captureMatches = capture?.organizationId === org && capture.provider === 'STRIPE' && capture.amount.gt(0) &&
        capture.amount.gte(receipt.amount) && capturedMetadata?.stripeAccountId === merchant.account &&
        typeof capturedMetadata.providerPaymentIntentId === 'string' && !!capturedMetadata.providerPaymentIntentId.trim() &&
        capture.invoice?.organizationId === org && capture.invoice.currency === receipt.currency
      if (!commandMatches || !receiptMatches || !captureMatches)
        return fail('Stored refund receipt requires reconciliation', 'PROVIDER_REFUND_RECONCILIATION_REQUIRED')
      return receipt
    })
  }

  /** Input amounts/status are hints only; Stripe event, invoice and PaymentIntent are re-read. */
  async webhook(input: {
    expectedLivemode?: boolean | undefined
    organizationId?: string | undefined
    id: string
    type: string
    providerAccountId: string
    externalSubscriptionId: string
  }) {
    const org = input.organizationId
    if (!org)
      return fail(
        'Tenant context is required to process member provider events',
        'ORGANIZATION_REQUIRED',
        400,
      )
    const merchant = await this.merchant(org, input.providerAccountId, false)
    const result = await this.command(
      org,
      'WEBHOOK',
      input.id,
      {
        externalSubscriptionId: input.externalSubscriptionId,
        stripeAccountId: merchant.account,
      },
      async (tx) => {
        let mapping = await tx.memberProviderSubscriptionMapping.findFirst({
          where: {
            organizationId: org,
            externalSubscriptionId: input.externalSubscriptionId,
            provider: 'STRIPE',
            isAuthoritative: true,
          },
        })
        if (
          !mapping ||
          (mapping.metadata as Prisma.JsonObject | null)?.stripeAccountId !==
            merchant.account
        )
          return fail(
            'Authoritative member provider mapping not found',
            'MAPPING_NOT_FOUND',
            404,
          )
        await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${mapping.memberSubscriptionId} AND "organizationId" = ${org} FOR UPDATE`
        mapping = await tx.memberProviderSubscriptionMapping.findUniqueOrThrow({
          where: { id: mapping.id },
        })
        let subscription = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: mapping.memberSubscriptionId },
        })
        if (subscription.billingExecutionMode !== 'PROVIDER_MANAGED')
          return fail(
            'Provider event cannot mutate a manual subscription',
            'INVALID_PROVIDER_AUTHORITY',
          )
        const stripe = this.stripeFactory()
        const event = await stripe.events.retrieve(
          input.id,
          requestOptions(merchant.account),
        )
        if (
          event.id !== input.id ||
          event.type !== input.type ||
          (input.expectedLivemode !== undefined && event.livemode !== input.expectedLivemode) ||
          (event.account && event.account !== merchant.account)
        )
          return fail(
            'Provider event does not match its envelope',
            'PROVIDER_EVENT_INVALID',
            403,
          )
        const remote = await stripe.subscriptions.retrieve(
          mapping.externalSubscriptionId,
          requestOptions(merchant.account),
        )
        if (
          remote.metadata.organizationId !== org ||
          remote.metadata.memberSubscriptionId !== subscription.id ||
          remote.metadata.customerProfileId !== subscription.customerProfileId
        )
          return fail(
            'Provider subscription ownership is invalid',
            'MERCHANT_BOUNDARY_VIOLATION',
            403,
          )
        let outcome = 'IGNORED',
          periodId: string | null = null
        const pendingPlan = (mapping.metadata as Prisma.JsonObject | null)
          ?.pendingPlanChange
        const appliedSnapshot = pendingPlan
          ? parseProviderPlanSnapshot(pendingPlan)
          : null
        const appliedEvent =
          event.type === 'customer.subscription.pending_update_applied' &&
          appliedSnapshot?.immediate === true &&
          appliedSnapshot.providerInvoiceId !== null
        if (
          appliedEvent &&
          (event.data.object as Stripe.Subscription).id !== remote.id
        )
          return fail(
            'Provider event belongs to another subscription',
            'PROVIDER_EVENT_INVALID',
            403,
          )
        if (
          event.type === 'invoice.paid' ||
          event.type === 'invoice.payment_failed' ||
          appliedEvent
        ) {
          const envelope = appliedEvent
            ? {
                id: appliedSnapshot!.providerInvoiceId!,
                object: 'invoice',
                subscription: remote.id,
              }
            : (event.data.object as Stripe.Invoice)
          if (
            envelope.object !== 'invoice' ||
            envelope.subscription !== mapping.externalSubscriptionId
          )
            return fail(
              'Event invoice belongs to another subscription',
              'PROVIDER_EVENT_INVALID',
              403,
            )
          const invoice = await stripe.invoices.retrieve(
            envelope.id,
            requestOptions(merchant.account),
          )
          if (
            invoice.subscription !== mapping.externalSubscriptionId ||
            invoice.customer !== remote.customer
          )
            return fail(
              'Provider invoice ownership is invalid',
              'PROVIDER_EVENT_INVALID',
              403,
            )
          if (event.type === 'invoice.paid' || appliedEvent) {
            const lines = invoice.lines.data
            const fullLines = lines.filter((entry) => !entry.proration)
            const line = fullLines[0]
            if (
              invoice.lines.has_more ||
              fullLines.length !== 1 ||
              !line ||
              line.type !== 'subscription' ||
              lines.some(
                (entry) =>
                  (entry.type !== 'subscription' &&
                    !(entry.proration && entry.type === 'invoiceitem')) ||
                  entry.subscription !== remote.id ||
                  entry.quantity !== 1,
              )
            )
              return fail(
                'Provider invoice contains untracked items or periods',
                'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
              )
            const start = new Date(line.period.start * 1000),
              end = new Date(line.period.end * 1000)
            if (
              !Number.isFinite(start.getTime()) ||
              !Number.isFinite(end.getTime()) ||
              end <= start
            )
              return fail(
                'Provider period is invalid',
                'PROVIDER_RESPONSE_INVALID',
                502,
              )
            const invoiceId = `mpi_${hash(`${merchant.account}:${invoice.id}`)}`
            const existing = await tx.memberSubscriptionPeriod.findUnique({
              where: {
                memberSubscriptionId_periodStart_periodEnd: {
                  memberSubscriptionId: subscription.id,
                  periodStart: start,
                  periodEnd: end,
                },
              },
            })
            if (existing && existing.invoiceId !== invoiceId)
              return fail(
                'Period is linked to another provider invoice',
                'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
              )
            const metadata = mapping.metadata as Prisma.JsonObject
            const pending = metadata.pendingPlanChange
              ? parseProviderPlanSnapshot(metadata.pendingPlanChange)
              : null
            const fromPeriod = existing?.commercialSnapshot
              ? parseProviderPlanSnapshot(existing.commercialSnapshot)
              : null
            const plan =
              fromPeriod ??
              (pending?.externalPriceId === line.price?.id ? pending : null)
            if (
              plan &&
              (plan.organizationId !== org ||
                start.getTime() < plan.effectiveAt * 1000 ||
                (plan.immediate && plan.providerInvoiceId !== invoice.id))
            )
              return fail(
                'Invoice does not match its authorized plan change',
                'INVALID_PROVIDER_PLAN_SNAPSHOT',
              )
            if (
              plan?.immediate &&
              (!existing || !existing.activatedAt) &&
              (remote.pending_update ||
                remote.items.data[0]?.price.id !== plan.externalPriceId ||
                remote.current_period_start !== line.period.start ||
                remote.current_period_end !== line.period.end)
            )
              return fail(
                'Provider has not applied the paid plan change',
                'PROVIDER_PLAN_NOT_APPLIED',
              )
            const operation = plan
              ? await tx.memberProviderOperation.findFirst({
                  where: {
                    id: plan.operationId,
                    organizationId: org,
                    kind: 'PLAN_CHANGE',
                    status: 'COMPLETED',
                  },
                })
              : null
            const planRequest = operation?.request as
              | Prisma.JsonObject
              | undefined
            if (plan)
              assertProviderPlanSnapshotMatchesResult(plan, operation?.result)
            if (
              plan &&
              (planRequest?.subscriptionId !== subscription.id ||
                planRequest.targetPriceId !== plan.priceId)
            )
              return fail(
                'Plan change command is not complete',
                'INVALID_PROVIDER_PLAN_SNAPSHOT',
              )
            const priorInvoice = existing
              ? await tx.invoice.findUnique({ where: { id: invoiceId } })
              : null
            const canonical = await tx.offeringPrice.findFirst({
              where: {
                id:
                  priorInvoice?.pricingSourceId ??
                  plan?.priceId ??
                  subscription.canonicalPriceId ??
                  '',
                organizationId: org,
              },
            })
            if (
              !canonical ||
              line.price?.id !== canonical.stripePriceId ||
              invoice.currency.toUpperCase() !==
                canonical.currency.toUpperCase()
            )
              return fail(
                'Provider invoice does not match its canonical price',
                'PROVIDER_PRICE_MISMATCH',
              )
            const allowedPrices = plan
              ? [
                  plan.externalPriceId,
                  String(planRequest?.previousExternalPriceId),
                ]
              : [
                  String(metadata.externalPriceId),
                  ...(existing ? [canonical.stripePriceId] : []),
                ]
            if (
              lines.some(
                (entry) =>
                  !allowedPrices.includes(entry.price?.id ?? '') ||
                  (entry.proration && !plan?.immediate),
              )
            )
              return fail(
                'Invoice pricing requires reconciliation',
                'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
              )
            const { paidAt } = await recordProviderInvoice(tx, {
              stripe,
              options: requestOptions(merchant.account),
              organizationId: org,
              account: merchant.account,
              subscriptionId: subscription.id,
              customerProfileId: subscription.customerProfileId,
              canonicalPriceId: canonical.id,
              invoiceId,
              invoice,
              eventId: event.id,
            })
            if (existing?.settledAt) {
              if (existing.invoiceId !== invoiceId)
                return fail(
                  'Period is already linked to another provider invoice',
                  'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
                )
              outcome = 'DUPLICATE_IGNORED'
              periodId = existing.id
            } else {
              if (existing)
                return fail(
                  'Unsettled local period requires reconciliation with the provider invoice',
                  'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
                )
              const now = new Date()
              const activate =
                start <= now &&
                end > now &&
                start >= subscription.currentPeriodStart &&
                subscription.status !== 'CANCELED' &&
                subscription.status !== 'EXPIRED' &&
                remote.status !== 'canceled'
              const period = await tx.memberSubscriptionPeriod.create({
                data: {
                  organizationId: org,
                  memberSubscriptionId: subscription.id,
                  invoiceId,
                  ...(plan
                    ? {
                        commercialSnapshot:
                          plan as unknown as Prisma.InputJsonObject,
                      }
                    : {}),
                  periodStart: start,
                  periodEnd: end,
                  status: activate ? 'ACTIVE' : 'SETTLED',
                  settledAt: paidAt,
                  activatedAt: activate ? now : null,
                },
              })
              periodId = period.id
              if (
                start > now &&
                subscription.status !== 'CANCELED' &&
                subscription.status !== 'EXPIRED'
              ) {
                const pending = await tx.entitlement.findFirst({
                  where: {
                    organizationId: org,
                    memberSubscriptionId: subscription.id,
                    deletedAt: null,
                  },
                })
                if (!pending)
                  await tx.entitlement.create({
                    data: {
                      organizationId: org,
                      customerId: subscription.customerProfileId,
                      offeringId: subscription.offeringId,
                      memberSubscriptionId: subscription.id,
                      invoiceId,
                      status: 'PENDING',
                      validFrom: start,
                      validUntil: end,
                      initialCredits:
                        subscription.entitlementType === 'CREDIT_BASED'
                          ? subscription.creditsPerPeriod
                          : null,
                      remainingCredits:
                        subscription.entitlementType === 'CREDIT_BASED'
                          ? 0
                          : null,
                    },
                  })
              }
              if (activate) {
                if (plan)
                  subscription = await applyProviderPlanSnapshot(
                    tx,
                    subscription,
                    plan,
                  )
                const credits =
                  subscription.entitlementType === 'CREDIT_BASED'
                    ? subscription.creditsPerPeriod
                    : null
                if (
                  subscription.entitlementType === 'CREDIT_BASED' &&
                  (!credits || credits < 1)
                )
                  return fail(
                    'Contract credit configuration requires reconciliation',
                    'ENTITLEMENT_CONFIGURATION_REQUIRED',
                  )
                let current = await tx.entitlement.findFirst({
                  where: {
                    organizationId: org,
                    memberSubscriptionId: subscription.id,
                    deletedAt: null,
                  },
                })
                if (current) {
                  await tx.$queryRaw`SELECT id FROM entitlements WHERE id = ${current.id} AND "organizationId" = ${org} FOR UPDATE`
                  current = await tx.entitlement.findUniqueOrThrow({
                    where: { id: current.id },
                  })
                  if (
                    current.status === 'CANCELLED' ||
                    current.status === 'REVOKED'
                  )
                    return fail(
                      'Revoked access requires reconciliation',
                      'ENTITLEMENT_RECONCILIATION_REQUIRED',
                    )
                }
                const previous = current?.remainingCredits ?? 0
                const balance =
                  credits === null
                    ? null
                    : credits +
                      (subscription.rolloverPolicy === 'ROLLOVER_ALL'
                        ? previous
                        : 0)
                const values = {
                  offeringId: subscription.offeringId,
                  status: 'ACTIVE' as const,
                  validFrom: start,
                  validUntil: end,
                  initialCredits: credits,
                  remainingCredits: balance,
                  invoiceId,
                  autoRenew: !remote.cancel_at_period_end,
                }
                const entitlement = current
                  ? await tx.entitlement.update({
                      where: { id: current.id },
                      data: { ...values, version: { increment: 1 } },
                    })
                  : await tx.entitlement.create({
                      data: {
                        ...values,
                        organizationId: org,
                        customerId: subscription.customerProfileId,
                        offeringId: subscription.offeringId,
                        memberSubscriptionId: subscription.id,
                      },
                    })
                const grantKey = `cle:sub_period:${subscription.id}:${start.toISOString()}:${end.toISOString()}`
                if (
                  previous > 0 &&
                  (credits === null || subscription.rolloverPolicy === 'EXPIRE')
                )
                  await tx.creditLedgerEntry.create({
                    data: {
                      organizationId: org,
                      customerId: subscription.customerProfileId,
                      entitlementId: entitlement.id,
                      type: 'CREDIT_FORFEITED',
                      amount: -previous,
                      balanceAfter: 0,
                      sourceType: 'SUBSCRIPTION_SETTLEMENT',
                      sourceId: invoiceId,
                      idempotencyKey: `${grantKey}:expire`,
                    },
                  })
                if (credits !== null) {
                  await tx.creditLedgerEntry.create({
                    data: {
                      organizationId: org,
                      customerId: subscription.customerProfileId,
                      entitlementId: entitlement.id,
                      type: 'CREDIT_GRANTED',
                      amount: credits,
                      balanceAfter: balance!,
                      sourceType: 'SUBSCRIPTION_SETTLEMENT',
                      sourceId: invoiceId,
                      idempotencyKey: grantKey,
                    },
                  })
                }
                await tx.memberSubscription.update({
                  where: { id: subscription.id },
                  data: {
                    status: remote.cancel_at_period_end
                      ? 'CANCELING'
                      : 'ACTIVE',
                    currentPeriodStart: start,
                    currentPeriodEnd: end,
                    nextBillingAt: end,
                    cancelAtPeriodEnd: remote.cancel_at_period_end,
                    failedPaymentCount: 0,
                    version: { increment: 1 },
                  },
                })
              }
              outcome = 'SETTLED'
            }
          } else if (
            !invoice.paid &&
            remote.status === 'past_due' &&
            subscription.status !== 'CANCELED'
          ) {
            await tx.memberSubscription.update({
              where: { id: subscription.id },
              data: {
                status: 'PAST_DUE',
                failedPaymentCount: Math.max(
                  subscription.failedPaymentCount,
                  invoice.attempt_count,
                ),
                lastFailedPaymentAt: new Date(event.created * 1000),
                version: { increment: 1 },
              },
            })
            outcome = 'PAYMENT_FAILED'
          }
        } else if (event.type.startsWith('customer.subscription.')) {
          if (
            (event.data.object as Stripe.Subscription).id !==
            mapping.externalSubscriptionId
          )
            return fail(
              'Provider event belongs to another subscription',
              'PROVIDER_EVENT_INVALID',
              403,
            )
          if (
            event.type === 'customer.subscription.pending_update_expired' &&
            appliedSnapshot?.immediate &&
            appliedSnapshot.providerInvoiceId
          ) {
            const invoice = await stripe.invoices.retrieve(
              appliedSnapshot.providerInvoiceId,
              requestOptions(merchant.account),
            )
            if (
              remote.pending_update ||
              invoice.subscription !== remote.id ||
              invoice.status !== 'void'
            )
              return fail(
                'Expired plan change requires provider reconciliation',
                'PROVIDER_PLAN_CONFLICT',
              )
            await tx.memberSubscription.update({
              where: { id: subscription.id },
              data: {
                pendingOfferingId: null,
                pendingPriceId: null,
                pendingEffectiveAt: null,
                version: { increment: 1 },
              },
            })
            const metadata = mapping.metadata as Prisma.JsonObject
            await tx.memberProviderSubscriptionMapping.update({
              where: { id: mapping.id },
              data: {
                metadata: {
                  ...metadata,
                  pendingPlanChange: null,
                  expiredPlanChange:
                    appliedSnapshot as unknown as Prisma.InputJsonObject,
                },
              },
            })
            outcome = 'PLAN_CHANGE_EXPIRED'
          } else if (remote.status === 'canceled') {
            await tx.memberSubscription.update({
              where: { id: subscription.id },
              data: {
                status: 'CANCELED',
                canceledAt: remote.canceled_at
                  ? new Date(remote.canceled_at * 1000)
                  : new Date(event.created * 1000),
                cancelAtPeriodEnd: false,
                version: { increment: 1 },
              },
            })
            await tx.entitlement.updateMany({
              where: {
                organizationId: org,
                memberSubscriptionId: subscription.id,
                status: {
                  in: ['ACTIVE', 'PENDING', 'PAUSED', 'FROZEN', 'TRIAL'],
                },
              },
              data: { status: 'CANCELLED', version: { increment: 1 } },
            })
            outcome = 'CANCELED'
          } else {
            // An 'active' provider status is not proof that the current invoice was paid.
            await tx.memberSubscription.update({
              where: { id: subscription.id },
              data: {
                cancelAtPeriodEnd: remote.cancel_at_period_end,
                ...(remote.cancel_at_period_end &&
                subscription.status === 'ACTIVE'
                  ? { status: 'CANCELING' }
                  : {}),
                version: { increment: 1 },
              },
            })
            outcome = 'UPDATED'
          }
        }
        await tx.memberProviderSubscriptionMapping.update({
          where: { id: mapping.id },
          data: { status: remote.status.toUpperCase() },
        })
        return {
          externalId: event.id,
          result: { subscriptionId: subscription.id, periodId, outcome },
        }
      },
    )
    return this.tenant(org, async (tx) => ({
      subscription: await tx.memberSubscription.findUniqueOrThrow({
        where: { id: String(result.result.subscriptionId) },
      }),
      ...(result.result.periodId
        ? {
            period: await tx.memberSubscriptionPeriod.findUniqueOrThrow({
              where: { id: String(result.result.periodId) },
            }),
          }
        : {}),
      outcome: result.alreadyExists
        ? 'DUPLICATE_IGNORED'
        : String(result.result.outcome),
    }))
  }
}
