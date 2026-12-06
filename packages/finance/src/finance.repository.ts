import { enqueueAppointmentPaymentFulfillment } from './appointment-payment-identity.ts'
/**
 * finance.repository.ts — Data access for Invoice, Payment, PaymentProviderAccount
 *
 * Rule: Repository = data access ONLY. No business logic.
 * Every query MUST filter by organizationId (tenant isolation Layer 1).
 */

import type { TenantPrismaClient } from '@stuvin/db'
import { Prisma, getTenantDatabaseIdentity } from '@stuvin/db'
import { createHash, randomUUID } from 'node:crypto'
import type {
  TenantContext,
  Invoice,
  Payment,
  PaymentProviderAccount,
  CreateInvoiceInput,
} from './finance.types.ts'
import { PaymentAmountMismatchError } from './finance.types.ts'
import { assertBankTenantRole, recordAuthenticatedBankReceipt, type AuthenticatedBankProof } from './bank-receipt.ts'
import { bankDigest, recordBankReceiptReview } from './bank-receipt-review.ts'
import { applyInvoiceInstallmentPayment, lockInvoiceInstallmentPlan, validateInvoiceInstallmentPlan, InvoiceInstallmentAllocationError } from './invoice-installment-allocation.ts'
import { MembershipActivationService } from './subscription/membership-activation.service.ts'

const PAYMENT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
type AtomicPaymentResult = { invoice: Invoice; payment: Payment; transaction?: import('./finance.types.ts').PaymentTransaction | null | undefined } | null
const pendingSettlements = new WeakMap<object, Map<string, Promise<AtomicPaymentResult>>>()

const FINANCE_TX_OPTIONS = { maxWait: 15000, timeout: 45000 } as const

type TransactionRunner = {
  $transaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>
}

type TimeoutTransactionRunner = {
  $transaction<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<T>
}

async function runTenantTransaction<T>(
  db: TenantPrismaClient,
  organizationId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (typeof (db as { $transaction?: unknown }).$transaction === 'function') {
    return (db as unknown as TimeoutTransactionRunner).$transaction(async (tx) => {
      const transaction = asTransactionClient(tx)
      await setTenantContext(transaction, organizationId)
      return fn(transaction)
    }, FINANCE_TX_OPTIONS)
  }
  return fn(db as unknown as Prisma.TransactionClient)
}

type TenantSettingClient = {
  $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown>
}

function supportsTransactions(client: unknown): client is TransactionRunner {
  return typeof (client as { $transaction?: unknown }).$transaction === 'function'
}

function asTransactionClient(client: unknown): Prisma.TransactionClient {
  return client as Prisma.TransactionClient
}

async function setTenantContext(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<void> {
  const sqlClient = tx as unknown as TenantSettingClient
  if (typeof sqlClient.$executeRawUnsafe === 'function') {
    await sqlClient.$executeRawUnsafe(
      "SELECT set_config('app.current_organization_id', $1, true)",
      organizationId,
    ).catch(() => undefined)
  }
}

function generatePaymentCode(): string {
  let code = 'STV'
  for (let i = 0; i < 10; i++) {
    const idx = Math.floor(Math.random() * PAYMENT_CODE_ALPHABET.length)
    code += PAYMENT_CODE_ALPHABET[idx]
  }
  return code
}

function isUniqueConstraintError(err: unknown, field: string): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2002' &&
    Array.isArray(err.meta?.target) &&
    (err.meta.target as string[]).includes(field)
  )
}

export class InvoiceRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async findById(ctx: TenantContext, id: string): Promise<import('./finance.types.ts').InvoiceDTO | null> {
    const execute = async (tx: Prisma.TransactionClient) => {
      const inv = await tx.invoice.findFirst({
        where: { id, organizationId: ctx.organizationId },
      })
      if (!inv) return null

      let name = inv.customerProfileId ?? ''
      let phone: string | null = null

      // 1. Resolve via CustomerProfile
      if (inv.customerProfileId) {
        const profile = await tx.customerProfile.findFirst({
          where: { organizationId: ctx.organizationId, id: inv.customerProfileId },
          select: { fullName: true, phone: true },
        })
        if (profile) {
          name = profile.fullName
          phone = profile.phone
        }
      }

      return {
        ...inv,
        customerProfileId: inv.customerProfileId ?? null,
        studentName: name,
        studentPhone: phone,
      }
    }

    if (supportsTransactions(this.db)) {
      return this.db.$transaction(async (tx) => {
        const transaction = asTransactionClient(tx)
        await setTenantContext(transaction, ctx.organizationId)
        return execute(transaction)
      })
    }
    return execute(this.db as unknown as Prisma.TransactionClient)
  }

  async findByPaymentCode(ctx: TenantContext, paymentCode: string): Promise<Invoice | null> {
    return this.db.invoice.findFirst({
      where: { paymentCode, organizationId: ctx.organizationId },
    })
  }

  /**
   * A code lookup uses only this repository's database identity and existing tenant context.
   * Provider account routing has already resolved the receiving tenant before this call.
   */
  async findByPaymentCodeGlobal(paymentCode: string, organizationId: string): Promise<Invoice | null> {
    return this.db.invoice.findFirst({ where: { paymentCode, organizationId } })
  }

  async findBySourceKey(sourceKey: string): Promise<Invoice | null> {
    return this.db.invoice.findUnique({ where: { sourceKey } })
  }

  /**
   * createWithPaymentCode — retries up to 5 times on paymentCode unique collision.
   * sourceKey unique constraint prevents duplicate invoices for the same enrollment.
   */
  async createWithPaymentCode(data: CreateInvoiceInput): Promise<Invoice> {
    const {
      organizationId, studentId, customerProfileId, sourceType, sourceId, sourceKey,
      amount, currency, description, pricingSourceType, pricingSourceId, dueAt,
    } = data
    const resolvedCustomerProfileId = customerProfileId ?? studentId

    for (let attempt = 0; attempt < 5; attempt++) {
      const paymentCode = generatePaymentCode()
      try {
        return await this.db.invoice.create({
          data: {
            organizationId,
            ...(resolvedCustomerProfileId ? { customerProfileId: resolvedCustomerProfileId } : {}),
            sourceType,
            sourceId,
            sourceKey,
            amount: new Prisma.Decimal(amount),
            currency,
            description,
            pricingSourceType,
            pricingSourceId,
            paymentCode,
            ...(dueAt ? { dueAt } : {}),
          },
        })
      } catch (err) {
        if (isUniqueConstraintError(err, 'paymentCode') && attempt < 4) continue
        throw err
      }
    }
    // Should never reach here — TypeScript exhaustiveness
    throw new Error('Failed to generate unique paymentCode after 5 attempts')
  }

  async updateStatus(
    id: string,
    status: 'PAID' | 'REFUNDED' | 'CANCELLED',
    paidAt?: Date,
  ): Promise<Invoice> {
    return this.db.invoice.update({
      where: { id },
      data: {
        status,
        ...(paidAt ? { paidAt } : {}),
      },
    })
  }

  /**
   * updateStatusAtomic — performs an atomic transition from fromStatus (e.g. PENDING) to toStatus.
   * Returns updated Invoice if transition succeeded, or null if status was not fromStatus.
   */
  async updateStatusAtomic(
    id: string,
    fromStatus: 'PENDING',
    toStatus: 'PAID' | 'CANCELLED',
    paidAt?: Date,
  ): Promise<Invoice | null> {
    return this.db.$transaction(async (tx) => {
      const res = await tx.invoice.updateMany({
        where: { id, status: fromStatus },
        data: {
          status: toStatus,
          ...(paidAt ? { paidAt } : {}),
        },
      })
      if (res.count === 0) return null
      return tx.invoice.findUnique({ where: { id } })
    })
  }

  /**
   * confirmPaymentAtomic — atomically transitions Invoice PENDING -> PAID, creates raw PaymentTransaction (EXACT), and creates applied Payment record in the SAME DB transaction.
   */
  async confirmPaymentAtomic(
    id: string,
    paymentData: {
      organizationId: string
      amount: number | string | Prisma.Decimal
      provider: 'SEPAY' | 'MANUAL'
      externalTransactionId: string
      providerReferenceCode?: string
      receivedAt: Date
      metadata?: unknown
    },
    transactionData?: {
      paymentCode?: string | null
      rawPayload?: unknown
      bankProof?: AuthenticatedBankProof
      bankReceiptId?: string
    },
  ): Promise<{ invoice: Invoice; payment: Payment; transaction?: import('./finance.types.ts').PaymentTransaction | null | undefined } | null> {
    const execute = async (tx: Prisma.TransactionClient) => {
      if (transactionData?.bankReceiptId) {
        await assertBankTenantRole(tx, paymentData.organizationId)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${paymentData.externalTransactionId}`},0))`
      }
      const plannedPeriod = await tx.memberSubscriptionPeriod.findFirst({
        where: { invoiceId: id, organizationId: paymentData.organizationId },
        select: { memberSubscriptionId: true, commercialSnapshot: true },
      })
      const pendingEntitlements = await tx.entitlement.findMany({
        where: { organizationId: paymentData.organizationId, invoiceId: id, status: 'PENDING', deletedAt: null },
        select: { memberSubscriptionId: true },
      })
      const subscriptions = [...new Set([
        ...(plannedPeriod ? [plannedPeriod.memberSubscriptionId] : []),
        ...pendingEntitlements.flatMap(row => row.memberSubscriptionId ? [row.memberSubscriptionId] : []),
      ])].sort()
      // All full and partial settlement paths lock membership contracts before the invoice.
      for (const subscriptionId of subscriptions) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${subscriptionId}`}))`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${id} AND "organizationId"=${paymentData.organizationId} FOR UPDATE`
      const pendingInvoice = await tx.invoice.findFirst({ where: { id, organizationId: paymentData.organizationId, status: 'PENDING' }, select: { id: true, organizationId: true, customerProfileId: true, amount: true, currency: true } })
      if (!pendingInvoice) return null
      const receivedAmount = new Prisma.Decimal(paymentData.amount)
      if (!receivedAmount.isFinite() || receivedAmount.lte(0) || !receivedAmount.equals(pendingInvoice.amount) || !/^[A-Z]{3}$/.test(pendingInvoice.currency)) throw new PaymentAmountMismatchError()
      let authenticatedRaw: import('@stuvin/db').PaymentTransaction | null = null
      if (transactionData?.bankReceiptId) {
        const receipt = await tx.bankReceipt.findFirst({ where: { id: transactionData.bankReceiptId, organizationId: paymentData.organizationId } })
        if (!receipt || receipt.provider !== 'SEPAY' || paymentData.provider !== 'SEPAY' || !receipt.amount.eq(receivedAmount)
          || receipt.currency !== pendingInvoice.currency || receipt.externalTransactionId !== paymentData.externalTransactionId
          || receipt.receivedAt.getTime() !== paymentData.receivedAt.getTime()) throw new Error('BANK_SETTLEMENT_RECEIPT_BINDING_MISMATCH')
        authenticatedRaw = await tx.paymentTransaction.findFirst({ where: { id: receipt.transactionId, organizationId: paymentData.organizationId,
          provider: receipt.provider, externalTransactionId: receipt.externalTransactionId, invoiceId: id, outcome: 'EXACT', currency: receipt.currency, amount: receipt.amount } })
        if (!authenticatedRaw || await tx.bankReceiptReview.findFirst({ where: { organizationId: paymentData.organizationId, externalTransactionId: receipt.externalTransactionId }, select: { id: true } })) throw new Error('BANK_SETTLEMENT_REVIEW_REQUIRED')
        const contracts = await tx.memberSubscription.findMany({ where: { organizationId: paymentData.organizationId, id: { in: subscriptions } }, select: { billingExecutionMode: true, collectionMode: true } })
        if (contracts.some(row => row.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE', 'BANK_TRANSFER'].includes(row.collectionMode))
          || await tx.paymentAttempt.findFirst({ where: { organizationId: paymentData.organizationId, invoiceId: id, status: { notIn: ['FAILED', 'CANCELED'] } }, select: { id: true } }))
          throw new Error('BANK_SETTLEMENT_OTHER_COLLECTION_AUTHORITY')
      }
      // This legacy authority settles the entire face value. An existing receipt needs
      // balance-aware reconciliation; never apply the full face value a second time.
      if (await tx.payment.findFirst({ where: { organizationId: paymentData.organizationId, invoiceId: id }, select: { id: true } })) return null
      const installmentPlan = await lockInvoiceInstallmentPlan(tx, paymentData.organizationId, id)
      try { await validateInvoiceInstallmentPlan(tx, pendingInvoice, installmentPlan, pendingInvoice.amount) }
      catch (error) {
        if (transactionData?.bankReceiptId && error instanceof InvoiceInstallmentAllocationError) throw new Error('BANK_SETTLEMENT_INSTALLMENT_REVIEW_REQUIRED')
        throw error
      }
      const res = await tx.invoice.updateMany({
        where: { id, organizationId: paymentData.organizationId, status: 'PENDING' },
        data: {
          status: 'PAID',
          paidAt: paymentData.receivedAt,
        },
      })
      if (res.count === 0) return null

      const paidInvoice = await tx.invoice.findUnique({ where: { id } })
      if (!paidInvoice) return null

      // Create raw PaymentTransaction fact if tx.paymentTransaction exists
      const rawTx: import('./finance.types.ts').PaymentTransaction = authenticatedRaw ?? await tx.paymentTransaction.create({
        data: {
          organizationId: paymentData.organizationId,
          provider: paymentData.provider,
          externalTransactionId: paymentData.externalTransactionId,
          amount: new Prisma.Decimal(paymentData.amount),
          currency: paidInvoice.currency,
          ...(transactionData?.paymentCode ? { paymentCode: transactionData.paymentCode } : { paymentCode: paidInvoice.paymentCode }),
          ...(paymentData.providerReferenceCode ? { providerReferenceCode: paymentData.providerReferenceCode } : {}),
          invoiceId: id,
          outcome: 'EXACT',
          ...(transactionData?.rawPayload ?? paymentData.metadata ? { rawPayload: (transactionData?.rawPayload ?? paymentData.metadata) as Prisma.InputJsonValue } : {}),
          receivedAt: paymentData.receivedAt,
        },
      })

      if (transactionData?.bankProof) await recordAuthenticatedBankReceipt(tx, rawTx, transactionData.bankProof)

      const payment = await tx.payment.create({
        data: {
          organizationId: paymentData.organizationId,
          invoiceId: id,
          amount: new Prisma.Decimal(paymentData.amount),
          provider: paymentData.provider,
          externalTransactionId: paymentData.externalTransactionId,
          ...(paymentData.providerReferenceCode ? { providerReferenceCode: paymentData.providerReferenceCode } : {}),
          receivedAt: paymentData.receivedAt,
          metadata: paymentData.metadata as Prisma.InputJsonValue ?? undefined,
        },
      })

      await applyInvoiceInstallmentPayment(tx, { invoice: paidInvoice, plan: installmentPlan, payment,
        balanceBefore: pendingInvoice.amount, receivedAt: paymentData.receivedAt, commandId: `invoice-payment:${payment.id}` })

      // If invoice is for an Enrollment, activate Enrollment status
      if (paidInvoice.sourceType === 'ENROLLMENT' && paidInvoice.sourceId) {
        await tx.enrollment.updateMany({
          where: { id: paidInvoice.sourceId, organizationId: paymentData.organizationId, deletedAt: null, status: 'BOOKED' },
          data: {
            status: 'ACTIVE',
            activatedAt: paymentData.receivedAt,
          },
        })
      }

      await enqueueAppointmentPaymentFulfillment(tx, paidInvoice)

      // Canonical Payment -> Domain-06 Activation Authority (D06-FIND-04)
      // Finance delegates all Domain-06 lifecycle transitions to MembershipActivationService.
      // Payment core does NOT directly mutate MemberSubscription, Entitlement, or CreditLedgerEntry.
      await MembershipActivationService.activateSettledPurchase(tx, {
        organizationId: paymentData.organizationId,
        invoice: paidInvoice,
        receivedAt: paymentData.receivedAt,
      })
      if (transactionData?.bankReceiptId) await tx.auditLogBusiness.create({ data: { organizationId: paymentData.organizationId,
        actorId: 'system:bank-settlement', entity: 'BankReceipt', entityId: transactionData.bankReceiptId, action: 'BANK_RECEIPT_APPLIED',
        metadata: { invoiceId: id, paymentId: payment.id, amount: receivedAmount.toFixed(4), currency: paidInvoice.currency } } })

      // Emit OutboxEvent in the same database transaction
      await tx.outboxEvent.create({
          data: {
            organizationId: paymentData.organizationId,
            eventType: 'PAYMENT_CONFIRMED',
            aggregateType: 'PAYMENT',
            aggregateId: payment.id,
            idempotencyKey: `outbox:payment:${payment.id}`,
            status: 'PENDING',
            payload: {
              organizationId: paymentData.organizationId,
              invoiceId: id,
              paymentId: payment.id,
              sourceType: paidInvoice.sourceType,
              sourceId: paidInvoice.sourceId,
              amount: new Prisma.Decimal(paymentData.amount).toString(),
              currency: paidInvoice.currency,
            },
          },
      })

      return { invoice: paidInvoice, payment, transaction: rawTx }
    }

    if (supportsTransactions(this.db)) {
      const identity = getTenantDatabaseIdentity(this.db)
      let pending = pendingSettlements.get(identity.client)
      if (!pending) { pending = new Map(); pendingSettlements.set(identity.client, pending) }
      const key = createHash('sha256').update(JSON.stringify([
        identity.organizationId, paymentData.organizationId, id, paymentData.provider,
        paymentData.externalTransactionId, new Prisma.Decimal(paymentData.amount).toString(),
        paymentData.receivedAt.toISOString(), paymentData.providerReferenceCode ?? null,
        paymentData.metadata ?? null, transactionData ?? null,
      ])).digest('hex')
      const existing = pending.get(key)
      // Concurrent identical retries share only in-flight execution. SQL still decides settlement,
      // and a later retry reads the durable invoice again after the entry is removed.
      if (existing) { await existing; return null }
      const operation = this.db.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${paymentData.organizationId}, true)`
        return execute(asTransactionClient(tx))
      })
      pending.set(key, operation)
      try { return await operation } finally { if (pending.get(key) === operation) pending.delete(key) }
    }
    return execute(this.db as unknown as Prisma.TransactionClient)
  }

  /**
   * cancelPendingInvoiceBySourceKey — atomically cancels a PENDING invoice by sourceKey.
   * Returns updated Invoice if PENDING -> CANCELLED transition occurred, or null if no-op.
   */
  async cancelPendingInvoiceBySourceKey(
    sourceKey: string,
  ): Promise<Invoice | null> {
    const execute = async (tx: Prisma.TransactionClient) => {
      const existing = await tx.invoice.findUnique({ where: { sourceKey } })
      if (!existing || existing.status !== 'PENDING') return null

      const res = await tx.invoice.updateMany({
        where: { id: existing.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      })
      if (res.count === 0) return null
      return tx.invoice.findUnique({ where: { id: existing.id } })
    }

    if (supportsTransactions(this.db)) {
      return this.db.$transaction(execute)
    }
    return execute(this.db as unknown as Prisma.TransactionClient)
  }

  /**
   * findActiveEnrollmentsWithoutInvoice — used by ReconciliationJob.
   * Finds ACTIVE enrollments (from the context of payments, meaning invoices that should exist).
   * Note: This is a cross-domain query by sourceKey pattern — finance reconciliation use case.
   */
  async findUnreconciledSourceKeys(organizationId: string, sourceKeys: string[]): Promise<string[]> {
    const existing = await this.db.invoice.findMany({
      where: { organizationId, sourceKey: { in: sourceKeys } },
      select: { sourceKey: true },
    })
    const existingKeys = new Set(existing.map((i) => i.sourceKey))
    return sourceKeys.filter((k) => !existingKeys.has(k))
  }

  async findMany(
    ctx: TenantContext,
    filter: {
      status?: string | undefined
      search?: string | undefined
      studentId?: string | undefined
      customerProfileId?: string | undefined
      skip?: number | undefined
      take?: number | undefined
    },
  ): Promise<{ items: import('./finance.types.ts').InvoiceDTO[]; total: number }> {
    const where: Prisma.InvoiceWhereInput = { organizationId: ctx.organizationId }
    if (filter.status === 'FAILED') {
      where.status = 'PENDING'
      where.paymentAttempts = { some: { organizationId: ctx.organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' } }
    } else if (filter.status === 'OVERDUE') {
      where.status = 'PENDING'; where.dueAt = { lt: new Date() }
      where.paymentAttempts = { none: { organizationId: ctx.organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' } }
    } else if (filter.status) where.status = filter.status as 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED'
    const search = filter.search?.trim()
    if (search) where.OR = [
      { paymentCode: { contains: search, mode: 'insensitive' } },
      { customerProfile: { is: { organizationId: ctx.organizationId, OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } } },
    ]

    const targetId = filter.customerProfileId ?? filter.studentId
    if (targetId) {
      where.customerProfileId = targetId
    }

    const [items, total] = await Promise.all([
      this.db.invoice.findMany({
        where,
        skip: filter.skip ?? 0,
        take: filter.take ?? 20,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { paymentAttempts: { where: { organizationId: ctx.organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' }, select: { id: true }, take: 1 } },
      }),
      this.db.invoice.count({ where }),
    ])

    const profileIds = Array.from(
      new Set(items.map((i) => i.customerProfileId).filter(Boolean)),
    )

    const profiles = profileIds.length > 0 && this.db.customerProfile
      ? await this.db.customerProfile.findMany({
          where: { organizationId: ctx.organizationId, id: { in: profileIds as string[] } },
          select: { id: true, fullName: true, phone: true },
        })
      : []

    const profileMap = new Map(profiles.map((p) => [p.id, p]))

    const enrichedItems = items.map((row) => {
      const { paymentAttempts, ...inv } = row
      const p = inv.customerProfileId ? profileMap.get(inv.customerProfileId) : undefined
      const name = p?.fullName ?? inv.customerProfileId ?? ''
      const phone = p?.phone ?? null
      return {
        ...inv,
        customerProfileId: inv.customerProfileId ?? null,
        studentName: name,
        studentPhone: phone,
        displayStatus: inv.status === 'PENDING' ? (paymentAttempts?.length ? 'FAILED' as const : inv.dueAt && inv.dueAt < new Date() ? 'OVERDUE' as const : 'PENDING' as const) : inv.status,
      }
    })

    return { items: enrichedItems, total }
  }
}

export class PaymentRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async existsByProviderTxId(
    provider: 'SEPAY' | 'MANUAL',
    externalTransactionId: string,
  ): Promise<boolean> {
    const count = await this.db.payment.count({
      where: { provider, externalTransactionId },
    })
    return count > 0
  }

  async findById(ctx: TenantContext, id: string): Promise<Payment | null> {
    return this.db.payment.findFirst({
      where: { id, organizationId: ctx.organizationId },
    })
  }

  async findByInvoiceId(ctx: TenantContext, invoiceId: string): Promise<Payment[]> {
    return this.db.payment.findMany({
      where: { invoiceId, organizationId: ctx.organizationId },
      orderBy: { createdAt: 'asc' },
    })
  }

  async create(data: {
    organizationId: string
    invoiceId: string
    amount: number | string | Prisma.Decimal
    provider: 'SEPAY' | 'MANUAL'
    externalTransactionId: string
    providerReferenceCode?: string
    status?: 'COMPLETED' | 'REFUNDED'
    receivedAt: Date
    metadata?: unknown
  }): Promise<Payment> {
    return this.db.payment.create({
      data: {
        organizationId: data.organizationId,
        invoiceId: data.invoiceId,
        amount: new Prisma.Decimal(data.amount),
        provider: data.provider,
        externalTransactionId: data.externalTransactionId,
        ...(data.status ? { status: data.status } : {}),
        ...(data.providerReferenceCode ? { providerReferenceCode: data.providerReferenceCode } : {}),
        receivedAt: data.receivedAt,
        metadata: data.metadata as Prisma.InputJsonValue ?? undefined,
      },
    })
  }

  async updateStatus(
    ctx: TenantContext,
    id: string,
    status: 'COMPLETED' | 'REFUNDED',
  ): Promise<Payment | null> {
    return this.db.payment.update({
      where: { id, organizationId: ctx.organizationId },
      data: { status },
    })
  }
}

export class PaymentTransactionRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  /** Authenticate a new raw receipt or a matching legacy fact before acknowledging provider delivery. */
  async receiveAuthenticated(data: Parameters<PaymentTransactionRepository['create']>[0] & { bankProof: AuthenticatedBankProof }): Promise<
    { kind: 'accepted'; transaction: import('@stuvin/db').PaymentTransaction; receipt: import('@stuvin/db').BankReceipt; replayed: boolean }
    | { kind: 'review'; reviewId: string }
  > {
    const execute = async (tx: Prisma.TransactionClient) => {
      if (data.provider !== 'SEPAY' || data.currency !== 'VND') throw new Error('Invalid authenticated bank receipt scope')
      await assertBankTenantRole(tx, data.organizationId)
      const amount = new Prisma.Decimal(data.amount)
      if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() !== 0 || !Number.isFinite(data.receivedAt.getTime())) throw new Error('Invalid authenticated bank receipt facts')
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${data.externalTransactionId}`},0))`
      const account = await tx.paymentProviderAccount.findFirst({ where: { id: data.bankProof.providerAccountId, organizationId: data.organizationId, provider: 'SEPAY', isActive: true } })
      if (!account || account.updatedAt.getTime() !== data.bankProof.accountVersion.getTime()) throw new Error('Bank authentication account changed')
      const payload = data.rawPayload && typeof data.rawPayload === 'object' && !Array.isArray(data.rawPayload) ? data.rawPayload as Record<string, unknown> : null
      const receivingAccount = payload?.accountNumber ?? payload?.bankAccountNumber
      if (!payload || payload.transferType !== 'in' || receivingAccount !== account.bankAccount) throw new Error('Bank receiving account mismatch')
      let fact = await tx.paymentTransaction.findFirst({ where: { organizationId: data.organizationId, provider: 'SEPAY', externalTransactionId: data.externalTransactionId } })
      const replayed = !!fact
      if (!fact) {
        // ON CONFLICT does not abort this transaction. A hidden cross-tenant collision becomes
        // review evidence in the authenticated receiving tenant, without reading the other tenant.
        await tx.paymentTransaction.createMany({ data: [{ id: randomUUID(), organizationId: data.organizationId, provider: 'SEPAY',
          externalTransactionId: data.externalTransactionId, amount, currency: data.currency, receivedAt: data.receivedAt,
          paymentCode: data.paymentCode ?? null, providerReferenceCode: data.providerReferenceCode ?? null, invoiceId: data.invoiceId ?? null,
          outcome: data.outcome, rawPayload: payload as Prisma.InputJsonValue }], skipDuplicates: true })
        fact = await tx.paymentTransaction.findFirst({ where: { organizationId: data.organizationId, provider: 'SEPAY', externalTransactionId: data.externalTransactionId } })
      }
      const receipt = fact ? await tx.bankReceipt.findFirst({ where: { organizationId: data.organizationId, transactionId: fact.id } }) : null
      const storedPayload = fact?.rawPayload && typeof fact.rawPayload === 'object' && !Array.isArray(fact.rawPayload) ? fact.rawPayload : null
      // An omitted provider date uses the first authenticated observation time. A later
      // retry does not change that time; an unverified legacy timestamp is never guessed.
      const comparisonTime = receipt && !payload.transactionDate && !storedPayload?.transactionDate ? receipt.receivedAt : data.receivedAt
      const fingerprint = (values: unknown[]) => bankDigest(values)
      const receivedFingerprint = fingerprint([data.organizationId, 'SEPAY', data.externalTransactionId, amount.toFixed(4), data.currency,
        !payload.transactionDate && !receipt && (replayed || !fact) ? null : comparisonTime.toISOString(), data.paymentCode ?? null, receivingAccount, data.bankProof.providerAccountId])
      const expectedFingerprint = fact ? fingerprint([fact.organizationId, fact.provider, fact.externalTransactionId, fact.amount.toFixed(4), fact.currency,
        fact.receivedAt.toISOString(), fact.paymentCode, storedPayload?.accountNumber ?? storedPayload?.bankAccountNumber ?? null,
        receipt?.providerAccountId ?? data.bankProof.providerAccountId]) : null
      if (!fact || receivedFingerprint !== expectedFingerprint || storedPayload?.transferType !== 'in') {
        const review = await recordBankReceiptReview(tx, { organizationId: data.organizationId, bankReceiptId: receipt?.id ?? null,
          externalTransactionId: data.externalTransactionId, amount, currency: data.currency, receivedAt: data.receivedAt,
          proof: data.bankProof, reason: receipt || !fact ? 'DELIVERY_CONFLICT' : 'LEGACY_PROOF_CONFLICT',
          providerDateKnown: !!payload.transactionDate,
          details: { code: fact ? 'AUTHENTICATED_FINANCIAL_IDENTITY_CONFLICT' : 'PROVIDER_IDENTITY_UNAVAILABLE_IN_RECEIVING_TENANT',
            ...(expectedFingerprint ? { expectedFingerprint } : {}), receivedFingerprint } })
        return { kind: 'review' as const, reviewId: review.id }
      }
      if (await tx.bankReceiptReview.findFirst({ where: { organizationId: data.organizationId, externalTransactionId: data.externalTransactionId }, select: { id: true } })) {
        const review = await tx.bankReceiptReview.findFirstOrThrow({ where: { organizationId: data.organizationId, externalTransactionId: data.externalTransactionId }, orderBy: { recordedAt: 'asc' }, select: { id: true } })
        return { kind: 'review' as const, reviewId: review.id }
      }
      const authenticated = receipt ?? await recordAuthenticatedBankReceipt(tx, fact, data.bankProof)
      return { kind: 'accepted' as const, transaction: fact, receipt: authenticated, replayed }
    }
    if (supportsTransactions(this.db)) return this.db.$transaction(async tx => {
      const transaction = asTransactionClient(tx)
      await transaction.$executeRaw`SELECT set_config('app.current_organization_id',${data.organizationId},true)`
      return execute(transaction)
    })
    return execute(this.db as unknown as Prisma.TransactionClient)
  }

  async existsByProviderTxId(provider: 'SEPAY' | 'MANUAL', externalTransactionId: string): Promise<boolean> {
    const record = await this.db.paymentTransaction.findUnique({
      where: { provider_externalTransactionId: { provider, externalTransactionId } },
    })
    return !!record
  }

  async create(data: {
    organizationId: string
    provider: 'SEPAY' | 'MANUAL'
    externalTransactionId: string
    amount: number | string | Prisma.Decimal
    currency: string
    paymentCode?: string | null
    providerReferenceCode?: string | null
    invoiceId?: string | null
    outcome: 'UNDERPAID' | 'EXACT' | 'OVERPAID' | 'UNMATCHED'
    rawPayload?: unknown
    receivedAt: Date
    bankProof?: AuthenticatedBankProof
  }): Promise<import('./finance.types.ts').PaymentTransaction> {
    if (!/^[A-Z]{3}$/.test(data.currency)) throw new Error('Explicit receipt currency is required')
    const execute = async (tx: Prisma.TransactionClient) => {
    const fact = await tx.paymentTransaction.create({
      data: {
        organizationId: data.organizationId,
        provider: data.provider,
        externalTransactionId: data.externalTransactionId,
        amount: new Prisma.Decimal(data.amount),
        currency: data.currency,
        ...(data.paymentCode ? { paymentCode: data.paymentCode } : {}),
        ...(data.providerReferenceCode ? { providerReferenceCode: data.providerReferenceCode } : {}),
        ...(data.invoiceId ? { invoiceId: data.invoiceId } : {}),
        outcome: data.outcome,
        ...(data.rawPayload ? { rawPayload: data.rawPayload as Prisma.InputJsonValue } : {}),
        receivedAt: data.receivedAt,
      },
    })
    if (data.bankProof) await recordAuthenticatedBankReceipt(tx, fact, data.bankProof)
    return fact
    }
    if (data.bankProof && supportsTransactions(this.db)) return this.db.$transaction(async tx => {
      await setTenantContext(asTransactionClient(tx), data.organizationId)
      return execute(tx as unknown as Prisma.TransactionClient)
    })
    return execute(this.db as unknown as Prisma.TransactionClient)
  }

  async findManyByOrganization(
    ctx: TenantContext,
    options?: { skip?: number; take?: number },
  ): Promise<import('./finance.types.ts').PaymentTransaction[]> {
    return this.db.paymentTransaction.findMany({
      where: { organizationId: ctx.organizationId },
      ...(options?.skip !== undefined ? { skip: options.skip } : {}),
      ...(options?.take !== undefined ? { take: options.take } : {}),
      orderBy: { createdAt: 'desc' },
    })
  }
}

export class PaymentProviderAccountRepository {
  constructor(private readonly db: TenantPrismaClient) {}

  async findByBankAccount(bankAccount: string): Promise<PaymentProviderAccount | null> {
    try {
      const res = await this.db.paymentProviderAccount.findMany({
        where: { bankAccount, isActive: true },
      })
      if (res && res.length > 1) {
        console.error(
          `[finance] AMBIGUOUS_PROVIDER_ACCOUNT: Multiple active studios configured with bank account ${bankAccount}. Failing closed.`,
        )
        return null
      }
      if (res && res.length === 1 && res[0]) return res[0]
    } catch {
      // Fall through to platformPrisma if RLS blocks cross-tenant resolution
    }
    const { platformPrisma } = await import('@stuvin/db')
    const accounts = await platformPrisma.paymentProviderAccount.findMany({
      where: { bankAccount, isActive: true },
    })
    if (accounts.length > 1) {
      console.error(
        `[finance] AMBIGUOUS_PROVIDER_ACCOUNT: Multiple active studios configured with bank account ${bankAccount}. Failing closed.`,
      )
      return null
    }
    return accounts[0] ?? null
  }

  async findByOrganization(
    ctx: TenantContext,
    provider: 'SEPAY' | 'MANUAL',
  ): Promise<PaymentProviderAccount | null> {
    return runTenantTransaction(this.db, ctx.organizationId, (tx) =>
      tx.paymentProviderAccount.findFirst({
        where: { organizationId: ctx.organizationId, provider, isActive: true },
      }),
    )
  }

  /** findActive — list all active provider accounts for an org (Layer 2 tests + admin UI) */
  async findActive(ctx: TenantContext): Promise<PaymentProviderAccount[]> {
    return runTenantTransaction(this.db, ctx.organizationId, (tx) =>
      tx.paymentProviderAccount.findMany({
        where: { organizationId: ctx.organizationId, isActive: true },
      }),
    )
  }

  /** createOrUpdate — upserts provider account for tenant (handles unique org+provider constraint) */
  async createOrUpdate(data: {
    id?: string
    organizationId: string
    provider: 'SEPAY' | 'MANUAL'
    bankAccount?: string
    bankCode?: string
    encryptedSecret?: string
  }): Promise<PaymentProviderAccount> {
    return runTenantTransaction(this.db, data.organizationId, (client) =>
      client.paymentProviderAccount.upsert({
        where: {
          organizationId_provider: {
            organizationId: data.organizationId,
            provider: data.provider,
          },
        },
        create: {
          ...(data.id ? { id: data.id } : {}),
          organizationId: data.organizationId,
          provider: data.provider,
          isActive: true,
          ...(data.bankAccount ? { bankAccount: data.bankAccount } : {}),
          ...(data.bankCode ? { bankCode: data.bankCode } : {}),
          ...(data.encryptedSecret ? { encryptedSecret: data.encryptedSecret } : {}),
        },
        update: {
          isActive: true,
          ...(data.bankAccount ? { bankAccount: data.bankAccount } : {}),
          ...(data.bankCode ? { bankCode: data.bankCode } : {}),
          ...(data.encryptedSecret ? { encryptedSecret: data.encryptedSecret } : {}),
        },
      }),
    )
  }

  /** create — used in tests and admin setup */
  async create(data: {
    id?: string
    organizationId: string
    provider: 'SEPAY' | 'MANUAL'
    bankAccount?: string
    bankCode?: string
    encryptedSecret?: string
  }): Promise<PaymentProviderAccount> {
    return runTenantTransaction(this.db, data.organizationId, (client) =>
      client.paymentProviderAccount.create({
        data: {
          ...(data.id ? { id: data.id } : {}),
          organizationId: data.organizationId,
          provider: data.provider,
          ...(data.bankAccount ? { bankAccount: data.bankAccount } : {}),
          ...(data.bankCode ? { bankCode: data.bankCode } : {}),
          ...(data.encryptedSecret ? { encryptedSecret: data.encryptedSecret } : {}),
        },
      }),
    )
  }

  async findAllSafe(ctx: TenantContext): Promise<import('./finance.types.ts').ProviderAccountSafeView[]> {
    return runTenantTransaction(this.db, ctx.organizationId, async (client) => {
      const accounts = await client.paymentProviderAccount.findMany({
        where: { organizationId: ctx.organizationId },
        select: {
          id: true,
          organizationId: true,
          provider: true,
          bankAccount: true,
          bankCode: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          encryptedSecret: true,
        },
      })
      return accounts.map((account) => ({
        id: account.id,
        organizationId: account.organizationId,
        provider: account.provider,
        bankAccount: account.bankAccount,
        bankCode: account.bankCode,
        isActive: account.isActive,
        hasSecret: !!account.encryptedSecret,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      }))
    })
  }
}
