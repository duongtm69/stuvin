import { createHash, randomUUID } from 'node:crypto'
import { Prisma, prisma, withTenantContext } from '@stuvin/db'
import {
  NetworkPassLifecycleProtocolError,
  aggregateNetworkPassReconciliation,
  evaluateNetworkPassHolderActivation,
  evaluateNetworkPassRedemption,
  evaluateNetworkPassRedemptionRestore,
  evaluateNetworkPassRefund,
  type NetworkPassC4VerifiedSettlementProof,
  type NetworkPassC5ActivationOrderSnapshot,
  type NetworkPassC5HolderRecord,
  type NetworkPassC6RedemptionDecision,
  type NetworkPassC6TargetServiceDescriptor,
  type NetworkPassC7RefundDecision,
  type NetworkPassC7RefundPolicyMode,
  type NetworkPassC8CurrencyBucket,
  type NetworkPassC8RedemptionFact,
  type NetworkPassC8SalesFact,
} from './network-pass-lifecycle-protocol'
import { NETWORK_PURCHASE_CURRENCY_SCALES } from './network-pass-purchase-currency-registry'

export interface NetworkPassLifecycleScope {
  organizationId: string
  actorId: string
  sessionId: string
}

export type NetworkPassC4Channel =
  | 'ISSUER_MANUAL_ATTESTATION_V1'
  | 'SEPAY_VND_RECEIPT_V1'
  | 'STRIPE_CONNECT_ISSUER_V1'
  | 'ZERO_PRICE_NO_PAYMENT_V1'

export interface NetworkPassC4SettleCommand {
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassLifecycleScope
  purchaseCommandId: string
  channel: NetworkPassC4Channel
  providerEventId: string
  receivedAmount: string
  currency: string
  signatureVerified: boolean
  providerCertified?: boolean
  manualMethod?: 'CASH' | 'BANK_TRANSFER_MANUAL' | null
}

export interface NetworkPassC5ActivateCommand {
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassLifecycleScope
  purchaseCommandId: string
}

export interface NetworkPassC6RedeemCommand {
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassLifecycleScope
  issuerOrganizationId: string
  purchaseCommandId: string
  service: NetworkPassC6TargetServiceDescriptor
  currentEnrolledCount: number
  bookingRequestedAt?: string | undefined
}

export interface NetworkPassC6RestoreCommand {
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassLifecycleScope
  issuerOrganizationId: string
  purchaseCommandId: string
  redemptionCommandKey: string
  cancelledAt?: string | undefined
  cancelledByStudio: boolean
}

export interface NetworkPassC7RefundCommand {
  commandKey: string
  confirmed: true
  expectedScope: NetworkPassLifecycleScope
  purchaseCommandId: string
  policyMode: NetworkPassC7RefundPolicyMode
  reason: string
}

export interface NetworkPassLifecycleTenantRunner {
  withTenantContext<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T>
}

interface C3CheckoutItemSnapshot {
  kind: 'STUVIN_NETWORK_PASS_PURCHASE_V1'
  purchaseCommandId: string
  quoteHash: string
  snapshot: {
    quoteId: string
    pass: { id: string; name: string; version: number }
    seller: { organizationId: string; name: string }
    source: {
      organizationId: string
      linkId: string
      configId: string
      scopeHash: string
    }
    buyer: {
      customerProfileId: string
      beneficiaryCustomerProfileId: string
    }
    price: {
      currency: string
      scale: number
      totalAmount: string
    }
    benefits: {
      credits: { kind: 'LIMITED'; count: number } | { kind: 'UNLIMITED' }
      validity: {
        duration:
          | { kind: 'ELAPSED_HOURS'; hours: number }
          | { kind: 'CALENDAR_DAYS'; days: number }
      }
    }
    terms: {
      hash: string
    }
  }
}

function parseFixed4(value: string): bigint {
  if (!/^(0|[1-9]\d{0,14})\.\d{4}$/u.test(value)) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_AMOUNT_INVALID', 400)
  }
  const [whole, frac] = value.split('.')
  return BigInt(whole!) * 10000n + BigInt(frac!)
}

function normalizeFixed4(raw: string): string {
  const trimmed = raw.trim()
  if (!/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/u.test(trimmed)) {
    throw new NetworkPassLifecycleProtocolError('NETWORK_PASS_LIFECYCLE_AMOUNT_INVALID', 400)
  }
  const [whole, frac = ''] = trimmed.split('.')
  return `${whole!}.${frac.padEnd(4, '0')}`
}

function deterministicUuidFromKey(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export class NetworkPassLifecycleService {
  constructor(
    private readonly tenant: NetworkPassLifecycleTenantRunner = {
      withTenantContext: (orgId, fn) =>
        withTenantContext(orgId, fn, prisma, { maxWait: 20000, timeout: 60000 }),
    },
  ) {}

  private async withScope<T>(
    scope: NetworkPassLifecycleScope,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.tenant.withTenantContext(scope.organizationId, async tx => {
      await tx.$executeRaw`
        SELECT
          set_config('app.current_user_id', ${scope.actorId}, true),
          set_config('app.current_session_id', ${scope.sessionId}, true)
      `
      return fn(tx)
    })
  }

  private async verifyStaffActor(
    tx: Prisma.TransactionClient,
    scope: NetworkPassLifecycleScope,
  ): Promise<Date> {
    const rows = await tx.$queryRaw<
      Array<{
        dbUser: string
        isSuper: boolean
        isBypass: boolean
        userActive: boolean
        sessionActive: boolean
        orgActive: boolean
        staffActive: boolean
        now: Date
      }>
    >`
      SELECT
        current_user AS "dbUser",
        (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS "isSuper",
        (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS "isBypass",
        EXISTS(
          SELECT 1 FROM public.users u
          WHERE u.id = ${scope.actorId} AND u."disabledAt" IS NULL
        ) AS "userActive",
        EXISTS(
          SELECT 1 FROM public.sessions s
          WHERE s.id = ${scope.sessionId}
            AND s."userId" = ${scope.actorId}
            AND s."expiresAt" > clock_timestamp()
        ) AS "sessionActive",
        EXISTS(
          SELECT 1 FROM public.organizations o
          WHERE o.id = ${scope.organizationId} AND o."deletedAt" IS NULL
        ) AS "orgActive",
        EXISTS(
          SELECT 1 FROM public.memberships m
          WHERE m."organizationId" = ${scope.organizationId}
            AND m."userId" = ${scope.actorId}
            AND m."deletedAt" IS NULL
            AND m.role::TEXT IN ('OWNER', 'ADMIN', 'STAFF')
        ) AS "staffActive",
        (clock_timestamp() AT TIME ZONE 'UTC')::timestamptz(3) AS "now"
    `
    const check = rows[0]
    if (!check || check.dbUser !== 'stuvin_app' || check.isSuper || check.isBypass) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_LIFECYCLE_APP_ROLE_REQUIRED',
        403,
        'Yêu cầu vòng đời thẻ liên studio STUVIN bắt buộc thực thi dưới quyền ứng dụng chuẩn.',
      )
    }
    if (!check.userActive || !check.sessionActive) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_LIFECYCLE_SESSION_UNAVAILABLE',
        401,
        'Phiên đăng nhập STUVIN không còn hiệu lực.',
      )
    }
    if (!check.orgActive || !check.staffActive) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_LIFECYCLE_STAFF_AUTHORITY_REQUIRED',
        403,
        'Tài khoản không có thẩm quyền vận hành thẻ liên studio tại STUVIN.',
      )
    }
    return check.now
  }

  private async loadC3OrderSnapshot(
    tx: Prisma.TransactionClient,
    issuerOrganizationId: string,
    purchaseCommandId: string,
  ): Promise<{
    order: NetworkPassC5ActivationOrderSnapshot
    sourceOrganizationId: string
    configId: string
  }> {
    const invoice = await tx.invoice.findFirst({
      where: {
        organizationId: issuerOrganizationId,
        pricingSourceType: 'NETWORK_PASS_C3',
        sourceId: purchaseCommandId,
      },
    })
    if (!invoice) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_LIFECYCLE_ORDER_NOT_FOUND',
        404,
        'Không tìm thấy đơn đặt mua thẻ liên studio (C3) tại studio phát hành STUVIN.',
      )
    }
    const checkout = await tx.onlineCheckoutSession.findFirst({
      where: {
        organizationId: issuerOrganizationId,
        invoiceId: invoice.id,
      },
    })
    const item = checkout?.itemSnapshot as unknown as C3CheckoutItemSnapshot | null
    if (!checkout || !item || item.kind !== 'STUVIN_NETWORK_PASS_PURCHASE_V1' || item.purchaseCommandId !== purchaseCommandId) {
      throw new NetworkPassLifecycleProtocolError(
        'NETWORK_LIFECYCLE_SNAPSHOT_CORRUPT',
        409,
        'Chứng từ snapshot C3 không khớp với hóa đơn tại STUVIN.',
      )
    }
    const snap = item.snapshot
    const durationDays =
      snap.benefits.validity.duration.kind === 'ELAPSED_HOURS'
        ? Math.max(1, Math.round(snap.benefits.validity.duration.hours / 24))
        : snap.benefits.validity.duration.days
    const totalCredits =
      snap.benefits.credits.kind === 'LIMITED' ? snap.benefits.credits.count : null

    return {
      order: {
        purchaseCommandId,
        issuerOrganizationId,
        passId: snap.pass.id,
        buyerCustomerProfileId: snap.buyer.customerProfileId,
        beneficiaryCustomerProfileId: snap.buyer.beneficiaryCustomerProfileId,
        invoiceId: invoice.id,
        currency: snap.price.currency,
        totalAmount: normalizeFixed4(snap.price.totalAmount),
        durationDays,
        totalCredits,
        quoteHash: item.quoteHash,
        termsHash: snap.terms.hash,
      },
      sourceOrganizationId: snap.source.organizationId,
      configId: snap.source.configId,
    }
  }

  /**
   * C4: Settle or classify payment proof for a C3 purchase order at the issuing studio.
   */
  async settlePayment(command: NetworkPassC4SettleCommand): Promise<{
    settlement: NetworkPassC4VerifiedSettlementProof & {
      reason: string
      channel: NetworkPassC4Channel
      providerEventId: string
      commandKey: string
    }
    replayed: boolean
  }> {
    const { expectedScope: scope } = command
    return this.withScope(
      scope,
      async tx => {
        const now = await this.verifyStaffActor(tx, scope)
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`network-pass-lifecycle:${scope.organizationId}:${command.purchaseCommandId}`}, 0)
          )
        `
        const { order } = await this.loadC3OrderSnapshot(tx, scope.organizationId, command.purchaseCommandId)

        const priorAudits = await tx.auditLogBusiness.findMany({
          where: {
            organizationId: scope.organizationId,
            entity: 'NetworkPassC4Payment',
            entityId: command.purchaseCommandId,
          },
          orderBy: { createdAt: 'asc' },
        })

        const requestDigest = createHash('sha256')
          .update(
            JSON.stringify({
              purchaseCommandId: command.purchaseCommandId,
              channel: command.channel,
              providerEventId: command.providerEventId,
              receivedAmount: normalizeFixed4(command.receivedAmount),
              currency: command.currency.trim().toUpperCase(),
              signatureVerified: command.signatureVerified,
            }),
          )
          .digest('hex')

        for (const audit of priorAudits) {
          const meta = audit.metadata as Record<string, unknown> | null
          if (meta?.commandKey === command.commandKey) {
            if (meta.requestDigest !== requestDigest) {
              throw new NetworkPassLifecycleProtocolError(
                'NETWORK_C4_COMMAND_CONFLICT',
                409,
                'Khóa lệnh thanh toán C4 đã được sử dụng với dữ liệu chứng từ khác tại STUVIN.',
              )
            }
            return {
              settlement: meta.settlement as NetworkPassC4VerifiedSettlementProof & {
                reason: string
                channel: NetworkPassC4Channel
                providerEventId: string
                commandKey: string
              },
              replayed: true,
            }
          }
        }

        const currency = command.currency.trim().toUpperCase()
        if (NETWORK_PURCHASE_CURRENCY_SCALES[currency] === undefined) {
          throw new NetworkPassLifecycleProtocolError('NETWORK_C4_CURRENCY_UNRECOGNIZED', 400)
        }
        const receivedCanonicalAmount = normalizeFixed4(command.receivedAmount)
        const duplicateEvent = priorAudits.some(a => {
          const m = a.metadata as Record<string, unknown> | null
          return m?.providerEventId === command.providerEventId
        })

        let outcome: 'SETTLED_EXACT' | 'RECONCILIATION_REQUIRED' | 'REJECTED' = 'SETTLED_EXACT'
        let reason = 'NONE'
        if (!command.signatureVerified) {
          outcome = 'REJECTED'
          reason = 'SIGNATURE_INVALID'
        } else if (command.channel === 'STRIPE_CONNECT_ISSUER_V1' && !command.providerCertified) {
          outcome = 'REJECTED'
          reason = 'PROVIDER_CERTIFICATION_REQUIRED'
        } else if (duplicateEvent) {
          outcome = 'REJECTED'
          reason = 'DUPLICATE_PROVIDER_EVENT'
        } else if (currency !== order.currency) {
          outcome = 'REJECTED'
          reason = 'CURRENCY_MISMATCH'
        } else {
          const expectedScaled = parseFixed4(order.totalAmount)
          const receivedScaled = parseFixed4(receivedCanonicalAmount)
          if (receivedScaled < expectedScaled) {
            outcome = 'RECONCILIATION_REQUIRED'
            reason = 'UNDERPAID'
          } else if (receivedScaled > expectedScaled) {
            outcome = 'RECONCILIATION_REQUIRED'
            reason = 'OVERPAID'
          }
        }

        const evidenceHash = createHash('sha256')
          .update(
            JSON.stringify({
              schemaVersion: 1,
              issuerOrganizationId: scope.organizationId,
              purchaseCommandId: order.purchaseCommandId,
              invoiceId: order.invoiceId,
              channel: command.channel,
              providerEventId: command.providerEventId,
              currency,
              receivedCanonicalAmount,
              outcome,
              reason,
            }),
          )
          .digest('hex')

        const settlement = {
          outcome,
          reason,
          canActivateHolder: outcome === 'SETTLED_EXACT' && reason === 'NONE',
          purchaseCommandId: order.purchaseCommandId,
          issuerOrganizationId: scope.organizationId,
          invoiceId: order.invoiceId,
          currency,
          receivedCanonicalAmount,
          evidenceHash,
          settledAt: now.toISOString(),
          channel: command.channel,
          providerEventId: command.providerEventId,
          commandKey: command.commandKey,
        }

        await tx.auditLogBusiness.create({
          data: {
            id: randomUUID(),
            organizationId: scope.organizationId,
            actorId: scope.actorId,
            action: `NETWORK_PASS_C4_${outcome}`,
            entity: 'NetworkPassC4Payment',
            entityId: order.purchaseCommandId,
            metadata: {
              protocol: 'STUVIN_NETWORK_PASS_C4_V1',
              commandKey: command.commandKey,
              requestDigest,
              providerEventId: command.providerEventId,
              channel: command.channel,
              manualMethod: command.manualMethod ?? null,
              settlement,
            },
          },
        })

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            organizationId: scope.organizationId,
            aggregateType: 'NETWORK_PASS_LIFECYCLE',
            aggregateId: order.purchaseCommandId,
            eventType: `network.pass_c4_${outcome.toLowerCase()}`,
            idempotencyKey: `network-c4:${scope.organizationId}:${command.commandKey}`,
            payload: settlement,
          },
        })

        return { settlement, replayed: false }
      },
    )
  }

  private async reconstructHolderState(
    tx: Prisma.TransactionClient,
    issuerOrganizationId: string,
    purchaseCommandId: string,
  ): Promise<{
    holder: NetworkPassC5HolderRecord | null
    settledAmount: string
    redemptions: Array<{
      commandKey: string
      redemptionId: string
      hostOrganizationId: string
      service: NetworkPassC6TargetServiceDescriptor
      creditsConsumed: number
      restored: boolean
    }>
    refundedAmount: string
  }> {
    const audits = await tx.auditLogBusiness.findMany({
      where: {
        organizationId: issuerOrganizationId,
        entity: {
          in: [
            'NetworkPassC4Payment',
            'NetworkPassC5Holder',
            'NetworkPassC6Redemption',
            'NetworkPassC7Refund',
          ],
        },
        entityId: purchaseCommandId,
      },
      orderBy: { createdAt: 'asc' },
    })

    let settledAmount = '0.0000'
    let holder: NetworkPassC5HolderRecord | null = null
    const redemptions: Array<{
      commandKey: string
      redemptionId: string
      hostOrganizationId: string
      service: NetworkPassC6TargetServiceDescriptor
      creditsConsumed: number
      restored: boolean
    }> = []
    let refundedAmount = '0.0000'

    for (const audit of audits) {
      const meta = audit.metadata as Record<string, unknown> | null
      if (!meta) continue
      if (audit.entity === 'NetworkPassC4Payment') {
        const s = meta.settlement as NetworkPassC4VerifiedSettlementProof | undefined
        if (s?.outcome === 'SETTLED_EXACT') {
          settledAmount = s.receivedCanonicalAmount
        }
      } else if (audit.entity === 'NetworkPassC5Holder') {
        const h = meta.holder as NetworkPassC5HolderRecord | undefined
        if (h) holder = { ...h }
      } else if (audit.entity === 'NetworkPassC6Redemption' && holder !== null) {
        const prevHolder: NetworkPassC5HolderRecord = holder
        if (meta.operation === 'REDEEM' && meta.allowed === true) {
          const credits = Number(meta.creditsConsumed ?? 0)
          holder = {
            ...prevHolder,
            usedCredits: prevHolder.usedCredits + credits,
          }
          redemptions.push({
            commandKey: String(meta.commandKey),
            redemptionId: String(meta.redemptionId),
            hostOrganizationId: String(meta.hostOrganizationId),
            service: meta.service as NetworkPassC6TargetServiceDescriptor,
            creditsConsumed: credits,
            restored: false,
          })
        } else if (meta.operation === 'RESTORE' && meta.restored === true) {
          const targetKey = String(meta.redemptionCommandKey)
          const target = redemptions.find(r => r.commandKey === targetKey && !r.restored)
          if (target) {
            target.restored = true
            holder = {
              ...prevHolder,
              usedCredits: Math.max(0, prevHolder.usedCredits - target.creditsConsumed),
            }
          }
        }
      } else if (audit.entity === 'NetworkPassC7Refund' && holder !== null) {
        const prevHolder: NetworkPassC5HolderRecord = holder
        if (meta.allowed === true) {
          refundedAmount = String(meta.refundableAmount ?? '0.0000')
          holder = {
            ...prevHolder,
            status: 'REFUNDED',
          }
        }
      }
    }

    return { holder, settledAmount, redemptions, refundedAmount }
  }

  /**
   * C5: Activate CustomerNetworkPassHolder after C4 SETTLED_EXACT proof (or zero-price C3 order).
   */
  async activateHolder(command: NetworkPassC5ActivateCommand): Promise<{
    holder: NetworkPassC5HolderRecord
    replayed: boolean
  }> {
    const { expectedScope: scope } = command
    return this.withScope(
      scope,
      async tx => {
        const now = await this.verifyStaffActor(tx, scope)
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`network-pass-lifecycle:${scope.organizationId}:${command.purchaseCommandId}`}, 0)
          )
        `
        const { order } = await this.loadC3OrderSnapshot(tx, scope.organizationId, command.purchaseCommandId)
        const state = await this.reconstructHolderState(tx, scope.organizationId, command.purchaseCommandId)

        // Find verified C4 settlement or synthesize zero-price settlement proof
        const c4Audits = await tx.auditLogBusiness.findMany({
          where: {
            organizationId: scope.organizationId,
            entity: 'NetworkPassC4Payment',
            entityId: command.purchaseCommandId,
          },
          orderBy: { createdAt: 'desc' },
        })
        let settlement: NetworkPassC4VerifiedSettlementProof | null = null
        for (const a of c4Audits) {
          const m = a.metadata as Record<string, unknown> | null
          const s = m?.settlement as NetworkPassC4VerifiedSettlementProof | undefined
          if (s?.outcome === 'SETTLED_EXACT') {
            settlement = s
            break
          }
        }
        if (!settlement && order.totalAmount === '0.0000') {
          settlement = {
            outcome: 'SETTLED_EXACT',
            canActivateHolder: true,
            purchaseCommandId: order.purchaseCommandId,
            issuerOrganizationId: order.issuerOrganizationId,
            invoiceId: order.invoiceId,
            currency: order.currency,
            receivedCanonicalAmount: '0.0000',
            evidenceHash: createHash('sha256')
              .update(`ZERO_PRICE:${order.purchaseCommandId}:${order.quoteHash}`)
              .digest('hex'),
            settledAt: now.toISOString(),
          }
        }
        if (!settlement) {
          throw new NetworkPassLifecycleProtocolError(
            'NETWORK_C5_SETTLEMENT_PROOF_REQUIRED',
            409,
            'Chưa có chứng từ thanh toán C4 hợp lệ để kích hoạt thẻ liên studio tại STUVIN.',
          )
        }

        const beneficiary = await tx.customerProfile.findFirst({
          where: {
            id: order.beneficiaryCustomerProfileId,
            organizationId: scope.organizationId,
            status: 'ACTIVE',
            archivedAt: null,
            deletedAt: null,
          },
        })

        const holderId = deterministicUuidFromKey(`holder:${order.issuerOrganizationId}:${order.purchaseCommandId}`)
        const evaluated = evaluateNetworkPassHolderActivation({
          holderId,
          order,
          settlement,
          beneficiaryActiveAtIssuer: Boolean(beneficiary),
          existingHolderForPurchaseCommandId: state.holder,
        })

        if (evaluated.replayed) {
          return evaluated
        }

        await tx.auditLogBusiness.create({
          data: {
            id: randomUUID(),
            organizationId: scope.organizationId,
            actorId: scope.actorId,
            action: 'NETWORK_PASS_C5_HOLDER_ACTIVATED',
            entity: 'NetworkPassC5Holder',
            entityId: order.purchaseCommandId,
            metadata: {
              protocol: 'STUVIN_NETWORK_PASS_C5_V1',
              commandKey: command.commandKey,
              holder: evaluated.holder,
            } as unknown as Prisma.InputJsonValue,
          },
        })

        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            organizationId: scope.organizationId,
            aggregateType: 'NETWORK_PASS_LIFECYCLE',
            aggregateId: order.purchaseCommandId,
            eventType: 'network.pass_c5_holder_activated',
            idempotencyKey: `network-c5:${scope.organizationId}:${order.purchaseCommandId}`,
            payload: evaluated.holder as unknown as Prisma.InputJsonValue,
          },
        })

        return evaluated
      },
    )
  }

  /**
   * C6: Redeem credits on an active Network Pass holder (supports Private Class maxCapacity >= 1, Group Class, Appointment).
   */
  async redeemCredit(command: NetworkPassC6RedeemCommand): Promise<{
    decision: NetworkPassC6RedemptionDecision
    replayed: boolean
  }> {
    const { expectedScope: scope } = command
    return this.withScope(
      {
        organizationId: command.issuerOrganizationId,
        actorId: scope.actorId,
        sessionId: scope.sessionId,
      },
      async tx => {
        const now = await this.verifyStaffActor(tx, {
          organizationId: command.issuerOrganizationId,
          actorId: scope.actorId,
          sessionId: scope.sessionId,
        })
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`network-pass-lifecycle:${command.issuerOrganizationId}:${command.purchaseCommandId}`}, 0)
          )
        `
        const { order, configId } = await this.loadC3OrderSnapshot(
          tx,
          command.issuerOrganizationId,
          command.purchaseCommandId,
        )

        // Check commandKey replay
        const priorC6 = await tx.auditLogBusiness.findMany({
          where: {
            organizationId: command.issuerOrganizationId,
            entity: 'NetworkPassC6Redemption',
            entityId: command.purchaseCommandId,
          },
          orderBy: { createdAt: 'asc' },
        })
        for (const a of priorC6) {
          const m = a.metadata as Record<string, unknown> | null
          if (m?.commandKey === command.commandKey && m?.operation === 'REDEEM') {
            return {
              decision: m.decision as NetworkPassC6RedemptionDecision,
              replayed: true,
            }
          }
        }

        const state = await this.reconstructHolderState(
          tx,
          command.issuerOrganizationId,
          command.purchaseCommandId,
        )
        if (!state.holder) {
          throw new NetworkPassLifecycleProtocolError(
            'NETWORK_C6_HOLDER_NOT_FOUND',
            404,
            'Thẻ liên studio chưa được kích hoạt (C5) tại STUVIN.',
          )
        }

        // Check C1 agreement if host studio differs from issuer studio
        let partnerAgreementActive = true
        if (command.service.hostOrganizationId !== command.issuerOrganizationId) {
          const agreement = await tx.networkPassAgreement.findFirst({
            where: {
              issuerOrganizationId: command.issuerOrganizationId,
              partnerOrganizationId: command.service.hostOrganizationId,
              passId: order.passId,
              status: 'ACCEPTED',
            },
          })
          partnerAgreementActive = Boolean(agreement)
        }

        // Check C2 target eligibility in network_pass_c2_targets
        const c2Targets = await tx.$queryRaw<Array<{ ordinal: number }>>`
          SELECT ordinal FROM public.network_pass_c2_targets
          WHERE "configId" = ${configId}
            AND (
              "classScheduleId" = ${command.service.targetId}
              OR "serviceProfileId" = ${command.service.targetId}
            )
          LIMIT 1
        `

        const decision = evaluateNetworkPassRedemption({
          holder: state.holder,
          service: command.service,
          partnerAgreementActive,
          c2TargetIncluded: c2Targets.length > 0,
          currentEnrolledCount: command.currentEnrolledCount,
          bookingRequestedAt: command.bookingRequestedAt ?? now.toISOString(),
        })

        const redemptionId = randomUUID()
        await tx.auditLogBusiness.create({
          data: {
            id: randomUUID(),
            organizationId: command.issuerOrganizationId,
            actorId: scope.actorId,
            action: decision.allowed ? 'NETWORK_PASS_C6_CREDIT_CONSUMED' : `NETWORK_PASS_C6_DENIED_${decision.code}`,
            entity: 'NetworkPassC6Redemption',
            entityId: command.purchaseCommandId,
            metadata: {
              protocol: 'STUVIN_NETWORK_PASS_C6_V1',
              operation: 'REDEEM',
              commandKey: command.commandKey,
              redemptionId,
              hostOrganizationId: command.service.hostOrganizationId,
              service: command.service,
              allowed: decision.allowed,
              creditsConsumed: decision.allowed ? command.service.creditsRequired : 0,
              decision,
            } as unknown as Prisma.InputJsonValue,
          },
        })

        if (decision.allowed) {
          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              organizationId: command.issuerOrganizationId,
              aggregateType: 'NETWORK_PASS_LIFECYCLE',
              aggregateId: command.purchaseCommandId,
              eventType: 'network.pass_c6_credit_consumed',
              idempotencyKey: `network-c6:${command.issuerOrganizationId}:${command.commandKey}`,
              payload: {
                redemptionId,
                purchaseCommandId: command.purchaseCommandId,
                hostOrganizationId: command.service.hostOrganizationId,
                targetType: command.service.targetType,
                targetId: command.service.targetId,
                creditsConsumed: command.service.creditsRequired,
                decision,
              } as unknown as Prisma.InputJsonValue,
            },
          })
        }

        return { decision, replayed: false }
      },
    )
  }

  /**
   * C6: Restore consumed credits when a booking is cancelled within cutoff or by the studio.
   */
  async restoreCredit(command: NetworkPassC6RestoreCommand): Promise<{
    restored: boolean
    code: string
    usedCreditsAfter: number
    replayed: boolean
  }> {
    const { expectedScope: scope } = command
    return this.withScope(
      {
        organizationId: command.issuerOrganizationId,
        actorId: scope.actorId,
        sessionId: scope.sessionId,
      },
      async tx => {
        const now = await this.verifyStaffActor(tx, {
          organizationId: command.issuerOrganizationId,
          actorId: scope.actorId,
          sessionId: scope.sessionId,
        })
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`network-pass-lifecycle:${command.issuerOrganizationId}:${command.purchaseCommandId}`}, 0)
          )
        `
        const priorC6 = await tx.auditLogBusiness.findMany({
          where: {
            organizationId: command.issuerOrganizationId,
            entity: 'NetworkPassC6Redemption',
            entityId: command.purchaseCommandId,
          },
          orderBy: { createdAt: 'asc' },
        })
        for (const a of priorC6) {
          const m = a.metadata as Record<string, unknown> | null
          if (m?.commandKey === command.commandKey && m?.operation === 'RESTORE') {
            return {
              restored: Boolean(m.restored),
              code: String(m.code),
              usedCreditsAfter: Number(m.usedCreditsAfter),
              replayed: true,
            }
          }
        }

        const state = await this.reconstructHolderState(
          tx,
          command.issuerOrganizationId,
          command.purchaseCommandId,
        )
        if (!state.holder) {
          throw new NetworkPassLifecycleProtocolError('NETWORK_C6_HOLDER_NOT_FOUND', 404)
        }
        const targetRedemption = state.redemptions.find(
          r => r.commandKey === command.redemptionCommandKey && !r.restored,
        )
        if (!targetRedemption) {
          throw new NetworkPassLifecycleProtocolError(
            'NETWORK_C6_REDEMPTION_NOT_FOUND',
            404,
            'Không tìm thấy bút toán trừ credit cần hoàn trả tại STUVIN.',
          )
        }

        const evaluated = evaluateNetworkPassRedemptionRestore({
          holder: state.holder,
          service: targetRedemption.service,
          creditsConsumed: targetRedemption.creditsConsumed,
          cancelledAt: command.cancelledAt ?? now.toISOString(),
          cancelledByStudio: command.cancelledByStudio,
        })

        await tx.auditLogBusiness.create({
          data: {
            id: randomUUID(),
            organizationId: command.issuerOrganizationId,
            actorId: scope.actorId,
            action: evaluated.restored ? 'NETWORK_PASS_C6_CREDIT_RESTORED' : `NETWORK_PASS_C6_RESTORE_DENIED`,
            entity: 'NetworkPassC6Redemption',
            entityId: command.purchaseCommandId,
            metadata: {
              protocol: 'STUVIN_NETWORK_PASS_C6_V1',
              operation: 'RESTORE',
              commandKey: command.commandKey,
              redemptionCommandKey: command.redemptionCommandKey,
              restored: evaluated.restored,
              code: evaluated.code,
              usedCreditsAfter: evaluated.usedCreditsAfter,
            },
          },
        })

        return { ...evaluated, replayed: false }
      },
    )
  }

  /**
   * C7: Refund a Network Pass purchase at the issuing studio and revoke remaining holder entitlement.
   */
  async refundPass(command: NetworkPassC7RefundCommand): Promise<{
    decision: NetworkPassC7RefundDecision
    replayed: boolean
  }> {
    const { expectedScope: scope } = command
    return this.withScope(
      scope,
      async tx => {
        await this.verifyStaffActor(tx, scope)
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended(${`network-pass-lifecycle:${scope.organizationId}:${command.purchaseCommandId}`}, 0)
          )
        `
        const { order } = await this.loadC3OrderSnapshot(tx, scope.organizationId, command.purchaseCommandId)

        const priorC7 = await tx.auditLogBusiness.findMany({
          where: {
            organizationId: scope.organizationId,
            entity: 'NetworkPassC7Refund',
            entityId: command.purchaseCommandId,
          },
          orderBy: { createdAt: 'asc' },
        })
        for (const a of priorC7) {
          const m = a.metadata as Record<string, unknown> | null
          if (m?.commandKey === command.commandKey) {
            return {
              decision: m.decision as NetworkPassC7RefundDecision,
              replayed: true,
            }
          }
        }

        const state = await this.reconstructHolderState(tx, scope.organizationId, command.purchaseCommandId)
        if (!state.holder) {
          throw new NetworkPassLifecycleProtocolError('NETWORK_C7_HOLDER_NOT_FOUND', 404)
        }

        const decision = evaluateNetworkPassRefund({
          actingOrganizationId: scope.organizationId,
          holder: state.holder,
          settledAmount: state.settledAmount,
          currency: order.currency,
          policyMode: command.policyMode,
        })

        await tx.auditLogBusiness.create({
          data: {
            id: randomUUID(),
            organizationId: scope.organizationId,
            actorId: scope.actorId,
            action: decision.allowed ? 'NETWORK_PASS_C7_REFUND_APPROVED' : `NETWORK_PASS_C7_DENIED_${decision.code}`,
            entity: 'NetworkPassC7Refund',
            entityId: command.purchaseCommandId,
            metadata: {
              protocol: 'STUVIN_NETWORK_PASS_C7_V1',
              commandKey: command.commandKey,
              policyMode: command.policyMode,
              reason: command.reason,
              allowed: decision.allowed,
              refundableAmount: decision.refundableAmount,
              decision,
            } as unknown as Prisma.InputJsonValue,
          },
        })

        if (decision.allowed) {
          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              organizationId: scope.organizationId,
              aggregateType: 'NETWORK_PASS_LIFECYCLE',
              aggregateId: command.purchaseCommandId,
              eventType: 'network.pass_c7_refund_approved',
              idempotencyKey: `network-c7:${scope.organizationId}:${command.commandKey}`,
              payload: {
                purchaseCommandId: command.purchaseCommandId,
                policyMode: command.policyMode,
                reason: command.reason,
                decision,
              } as unknown as Prisma.InputJsonValue,
            },
          })
        }

        return { decision, replayed: false }
      },
    )
  }

  /**
   * C8: Currency-Isolated Sales, Holder & Cross-Studio Redemption Reconciliation Report from real PostgreSQL.
   */
  async getReconciliationReport(scope: NetworkPassLifecycleScope): Promise<{
    issuerOrganizationId: string
    buckets: NetworkPassC8CurrencyBucket[]
    orders: Array<{
      purchaseCommandId: string
      passId: string
      currency: string
      billedAmount: string
      settledAmount: string
      refundedAmount: string
      holderStatus: string
      usedCredits: number
      totalCredits: number | null
    }>
  }> {
    return this.withScope(
      scope,
      async tx => {
        await this.verifyStaffActor(tx, scope)
        const c3Invoices = await tx.invoice.findMany({
          where: {
            organizationId: scope.organizationId,
            pricingSourceType: 'NETWORK_PASS_C3',
          },
          orderBy: { createdAt: 'asc' },
        })

        const salesFacts: NetworkPassC8SalesFact[] = []
        const redemptionFacts: NetworkPassC8RedemptionFact[] = []
        const orders: Array<{
          purchaseCommandId: string
          passId: string
          currency: string
          billedAmount: string
          settledAmount: string
          refundedAmount: string
          holderStatus: string
          usedCredits: number
          totalCredits: number | null
        }> = []

        for (const inv of c3Invoices) {
          if (!inv.sourceId) continue
          const { order } = await this.loadC3OrderSnapshot(tx, scope.organizationId, inv.sourceId)
          const state = await this.reconstructHolderState(tx, scope.organizationId, inv.sourceId)
          const holderStatus = state.holder ? state.holder.status : 'PENDING_PAYMENT'

          salesFacts.push({
            purchaseCommandId: order.purchaseCommandId,
            issuerOrganizationId: scope.organizationId,
            passId: order.passId,
            currency: order.currency,
            billedAmount: order.totalAmount,
            settledAmount: state.settledAmount,
            refundedAmount: state.refundedAmount,
            holderStatus,
          })

          orders.push({
            purchaseCommandId: order.purchaseCommandId,
            passId: order.passId,
            currency: order.currency,
            billedAmount: order.totalAmount,
            settledAmount: state.settledAmount,
            refundedAmount: state.refundedAmount,
            holderStatus,
            usedCredits: state.holder?.usedCredits ?? 0,
            totalCredits: state.holder?.totalCredits ?? order.totalCredits,
          })

          for (const red of state.redemptions) {
            redemptionFacts.push({
              redemptionId: red.redemptionId,
              passId: order.passId,
              issuerOrganizationId: scope.organizationId,
              hostOrganizationId: red.hostOrganizationId,
              currency: order.currency,
              creditsConsumed: red.creditsConsumed,
              restored: red.restored,
            })
          }
        }

        const buckets = aggregateNetworkPassReconciliation({
          issuerOrganizationId: scope.organizationId,
          sales: salesFacts,
          redemptions: redemptionFacts,
        })

        return {
          issuerOrganizationId: scope.organizationId,
          buckets,
          orders,
        }
      },
    )
  }
}

export const networkPassLifecycleService = new NetworkPassLifecycleService({
  withTenantContext: (orgId, fn) =>
    withTenantContext(orgId, fn, prisma, { maxWait: 20000, timeout: 60000 }),
})
