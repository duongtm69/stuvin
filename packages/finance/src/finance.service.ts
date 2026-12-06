/**
 * finance.service.ts — Business logic for the Finance domain
 *
 * Payment flow:
 * 1. EnrollmentActivated → createInvoice (idempotent via sourceKey)
 * 2. Sepay webhook → verifyAndParse → match paymentCode → createPayment → mark PAID
 * 3. Admin manual confirm → createPayment (MANUAL provider) → mark PAID
 * 4. Refund request → reserve captured money; provider settlement is a separate command.
 *
 * Security invariants (see ARCHITECTURE.md §10 + §15 INC-001 for context):
 * - organizationId ALWAYS resolved server-side from PaymentProviderAccount
 * - Webhook returns 200 for all business logic failures (invoice not found, duplicate)
 * - Security and persistence failures are not acknowledged as successful receipt delivery.
 * - No plaintext secret or key material in logs
 */

import { createHash } from 'node:crypto'
import { createId } from '@paralleldrive/cuid2'

import type { EventBus } from '@stuvin/events'
import type {
  TenantContext,
  Invoice,
  Payment,
  PaymentProviderAccount,
  CreateInvoiceInput,
  VerifiedPayment,
} from './finance.types.ts'
import {
  WebhookSecurityError,
  InvoiceNotFoundError,
} from './finance.types.ts'
import { InvoiceRepository, PaymentRepository, PaymentTransactionRepository, PaymentProviderAccountRepository } from './finance.repository.ts'
import type { SepayAdapter } from './sepay.adapter.ts'
import { Prisma } from '@stuvin/db'
import type { EnrollmentActivatedEvent, EnrollmentCancelledEvent } from '@stuvin/events'
import { RefundService, RefundRequestError } from './refund.service.ts'
import type { Money } from './money.ts'

export type TenantReconciliationRunner = <T>(
  organizationId: string,
  fn: (tenantRepos: {
    invoiceRepo: InvoiceRepository
    paymentRepo: PaymentRepository
    transactionRepo: PaymentTransactionRepository
  }) => Promise<T>,
) => Promise<T>

export class FinanceService {
  private readonly transactionRepo: PaymentTransactionRepository
  private readonly tenantContextRunner: TenantReconciliationRunner | undefined

  constructor(
    private readonly invoiceRepo: InvoiceRepository,
    private readonly paymentRepo: PaymentRepository,
    private readonly accountRepo: PaymentProviderAccountRepository,
    private readonly sepayAdapter: SepayAdapter,
    private readonly eventBus: EventBus,
    private readonly encryptionKey: Buffer,
    transactionRepo?: PaymentTransactionRepository,
    tenantContextRunner?: TenantReconciliationRunner | undefined,
    private readonly refundService: RefundService = new RefundService(),
  ) {
    this.transactionRepo = transactionRepo ?? new PaymentTransactionRepository(invoiceRepo['db'])
    this.tenantContextRunner = tenantContextRunner
  }

  // ----------------------------------------------------------------
  // Invoice creation & cancellation — triggered by Enrollment events
  // ----------------------------------------------------------------

  /**
   * handleEnrollmentActivated — idempotent invoice creation.
   * sourceKey = "enrollment:{enrollmentId}:activation" — unique constraint prevents duplicates.
   *
   * Pricing rules (from plan):
   * - pricing = null → class has no configured fee → skip (log warning, not an error)
   * - pricing.amount = "0" → intentionally free → create Invoice with amount=0, status=PAID immediately
   * - pricing.amount > "0" → create Invoice PENDING
   */
  async handleEnrollmentActivated(
    event: EnrollmentActivatedEvent,
  ): Promise<Invoice | null> {
    const { enrollmentId, studentId, organizationId, activatedAt, pricing } = event.payload
    const customerProfileId = event.payload.customerProfileId ?? studentId

    if (!pricing) {
      console.warn(
        `[finance] EnrollmentActivated: no pricing on classSchedule ${event.payload.classScheduleId}, skipping invoice for enrollment ${enrollmentId}`,
      )
      return null
    }

    const sourceKey = `enrollment:${enrollmentId}:activation`

    // Idempotency: check if invoice already exists
    const existing = await this.invoiceRepo.findBySourceKey(sourceKey)
    if (existing) {
      return existing
    }

    const input: CreateInvoiceInput = {
      organizationId,
      studentId,
      customerProfileId,
      sourceType: 'ENROLLMENT',
      sourceId: enrollmentId,
      sourceKey,
      amount: pricing.amount,
      currency: pricing.currency,
      description: pricing.description,
      pricingSourceType: pricing.pricingSourceType,
      pricingSourceId: pricing.pricingSourceId,
    }

    const invoice = await this.invoiceRepo.createWithPaymentCode(input)

    // Free enrollment: mark PAID immediately
    const amountDecimal = new Prisma.Decimal(pricing.amount)
    if (amountDecimal.isNegative()) {
      throw new Error('Invoice amount cannot be negative')
    }
    if (amountDecimal.isZero()) {
      const paid = await this.invoiceRepo.updateStatus(invoice.id, 'PAID', activatedAt)
      await this.publishPaymentReceived(paid, 'MANUAL', enrollmentId)
      return paid
    }

    await this.publishInvoiceCreated(invoice)
    return invoice
  }

  /**
   * handleEnrollmentCancelled — idempotent cancellation of pending invoice.
   * sourceKey = "enrollment:{enrollmentId}:activation"
   */
  async handleEnrollmentCancelled(
    event: EnrollmentCancelledEvent,
  ): Promise<Invoice | null> {
    const { enrollmentId } = event.payload
    const sourceKey = `enrollment:${enrollmentId}:activation`

    const cancelledInvoice = await this.invoiceRepo.cancelPendingInvoiceBySourceKey(sourceKey)
    if (cancelledInvoice) {
      await this.publishInvoiceCancelled(cancelledInvoice)
    }
    return cancelledInvoice
  }

  // ----------------------------------------------------------------
  // Sepay webhook handler
  // ----------------------------------------------------------------

  /**
   * handleSepayWebhook — full idempotent webhook processing.
   *
   * Returns an object indicating what happened (for logging/monitoring).
   * DOES NOT throw for business logic failures — caller should return 200.
   * DOES throw WebhookSecurityError for security failures — caller should return 400.
   */
  async handleSepayWebhook(
    rawBody: Buffer,
    headers: Record<string, string>,
  ): Promise<{ outcome: 'paid' | 'duplicate' | 'not_found' | 'underpaid' | 'overpaid' | 'ignored' | 'currency_mismatch' | 'recorded' | 'review_required'; invoiceId?: string }> {
    // 1. Extract bank account to resolve organization server-side
    const bodyJson: unknown = JSON.parse(rawBody.toString('utf8'))
    if (!bodyJson || typeof bodyJson !== 'object' || Array.isArray(bodyJson)) {
      throw new WebhookSecurityError('Invalid SePay payload', 'MISSING_HEADER')
    }
    const fields = bodyJson as Record<string, unknown>
    const officialAccount = fields['accountNumber']
    const legacyAccount = fields['bankAccountNumber']
    if (officialAccount !== undefined && legacyAccount !== undefined && officialAccount !== legacyAccount) {
      throw new WebhookSecurityError('Conflicting receiving bank accounts', 'MISSING_HEADER')
    }
    const bankAccount = officialAccount ?? legacyAccount
    if (typeof bankAccount !== 'string' || !bankAccount.length || bankAccount.length > 40) {
      throw new WebhookSecurityError('Missing receiving bank account in payload', 'MISSING_HEADER')
    }

    // 2. Resolve PaymentProviderAccount and organizationId server-side
    // NEVER trust organizationId from webhook payload
    const account = await this.accountRepo.findByBankAccount(bankAccount)
    if (!account || !account.encryptedSecret) {
      // An unresolved credential cannot authenticate a delivery or acknowledge durable receipt.
      throw new WebhookSecurityError('SePay webhook authentication failed', 'INVALID_SIGNATURE')
    }

    const { organizationId, id: accountId } = account

    // 3. Verify signature and parse (throws WebhookSecurityError if invalid)
    let verified: VerifiedPayment
    try {
      verified = this.sepayAdapter.verifyAndParse(
        rawBody,
        headers,
        account.encryptedSecret,
        this.encryptionKey,
        accountId,
        organizationId,
      )
    } catch (err) {
      if (err instanceof WebhookSecurityError) throw err
      throw new WebhookSecurityError(`Webhook parse error: ${String(err)}`)
    }

    if (verified.direction === 'out') return { outcome: 'ignored' }
    if (!verified.currency) throw new Error('[finance] PaymentTransaction persistence failed: missing explicit provider currency')
    const bankProof = { providerAccountId: accountId, accountVersion: account.updatedAt, bodyHash: createHash('sha256').update(rawBody).digest('hex') }

    // First commit only authenticated received cash. Invoice/domain settlement is a second transaction.
    const runInTenantContext = async <T>(processFn: (repos: {
      invoiceRepo: InvoiceRepository; paymentRepo: PaymentRepository; transactionRepo: PaymentTransactionRepository
    }) => Promise<T>): Promise<T> => this.tenantContextRunner
      ? this.tenantContextRunner(organizationId, processFn)
      : processFn({ invoiceRepo: this.invoiceRepo, paymentRepo: this.paymentRepo, transactionRepo: this.transactionRepo })
    const sanitizedPayload = this.sanitizePayload(verified.rawPayload)
    const ingress = await runInTenantContext(async ({ invoiceRepo, transactionRepo }) => {
      const candidate = verified.paymentCode ? await invoiceRepo.findByPaymentCodeGlobal(verified.paymentCode, organizationId) : null
      const invoice = candidate?.organizationId === organizationId ? candidate : null
      const comparison = invoice && invoice.currency === verified.currency ? new Prisma.Decimal(verified.amount).cmp(invoice.amount) : null
      return transactionRepo.receiveAuthenticated({ organizationId, provider: 'SEPAY', externalTransactionId: verified.externalTransactionId,
        amount: verified.amount, currency: verified.currency, paymentCode: verified.paymentCode, providerReferenceCode: verified.providerReferenceCode,
        invoiceId: invoice?.id ?? null, outcome: comparison === null ? 'UNMATCHED' : comparison < 0 ? 'UNDERPAID' : comparison > 0 ? 'OVERPAID' : 'EXACT',
        rawPayload: sanitizedPayload, receivedAt: verified.receivedAt, bankProof })
    })
    if (ingress.kind === 'review') return { outcome: 'review_required' }
    const fact = ingress.transaction
    // A replay can recover the original exact match; changed content never rematches received cash to another invoice.
    if (fact.outcome === 'EXACT' && fact.invoiceId) {
      try {
        const result = await runInTenantContext(({ invoiceRepo }) => invoiceRepo.confirmPaymentAtomic(fact.invoiceId!, {
          organizationId, provider: 'SEPAY', amount: fact.amount, externalTransactionId: fact.externalTransactionId,
          receivedAt: fact.receivedAt, ...(fact.providerReferenceCode ? { providerReferenceCode: fact.providerReferenceCode } : {}), metadata: fact.rawPayload,
        }, { bankReceiptId: ingress.receipt.id }))
        if (result) {
          await this.publishPaymentReceived(result.invoice, 'SEPAY', result.payment.id)
          return { outcome: 'paid', invoiceId: fact.invoiceId }
        }
        return { outcome: ingress.replayed ? 'duplicate' : 'recorded', invoiceId: fact.invoiceId }
      } catch (error) {
        // The durable receipt command remains pending for the worker. This ACK proves received cash,
        // not settlement or access; never roll it back because activation or the response path failed.
        console.error('[finance] Bank receipt recorded; settlement deferred', { receiptId: ingress.receipt.id, errorType: error instanceof Error ? error.name : 'Unknown' })
        return { outcome: 'recorded', invoiceId: fact.invoiceId }
      }
    }
    if (ingress.replayed) return { outcome: 'duplicate' }
    if (fact.outcome === 'UNDERPAID') return { outcome: 'underpaid', ...(fact.invoiceId ? { invoiceId: fact.invoiceId } : {}) }
    if (fact.outcome === 'OVERPAID') return { outcome: 'overpaid', ...(fact.invoiceId ? { invoiceId: fact.invoiceId } : {}) }
    return fact.invoiceId ? { outcome: 'currency_mismatch', invoiceId: fact.invoiceId } : { outcome: 'not_found' }
  }

  private sanitizePayload(raw: unknown): Record<string, unknown> | null {
    if (!raw || typeof raw !== 'object') return null
    const obj = { ...(raw as Record<string, unknown>) }
    delete obj.secretKey
    delete obj.webhookSecret
    delete obj.token
    delete obj.password
    delete obj.authorization
    return obj
  }

  // ----------------------------------------------------------------
  // Manual payment confirmation (admin)
  // ----------------------------------------------------------------

  async confirmPaymentManual(
    ctx: TenantContext,
    invoiceId: string,
    note?: string,
  ): Promise<{ invoice: Invoice; payment: Payment }> {
    const invoice = await this.invoiceRepo.findById(ctx, invoiceId)
    if (!invoice) throw new InvoiceNotFoundError(invoiceId)

    if (invoice.status !== 'PENDING') {
      throw new Error(`Invoice is not in PENDING state (current: ${invoice.status})`)
    }

    const result = await this.invoiceRepo.confirmPaymentAtomic(invoice.id, {
      organizationId: ctx.organizationId,
      amount: invoice.amount.toString(),
      provider: 'MANUAL',
      externalTransactionId: createId(),
      receivedAt: new Date(),
      metadata: { note: note ?? null, confirmedBy: ctx.userId },
    })

    if (!result) {
      throw new Error('Invoice is no longer in PENDING state')
    }

    await this.publishPaymentReceived(result.invoice, 'MANUAL', result.payment.id)

    return result
  }

  // ----------------------------------------------------------------
  // Refund request: no payment reversal or success event without settlement evidence.
  // ----------------------------------------------------------------

  async requestRefund(ctx: TenantContext, input: {
    paymentId: string
    businessRequestId: string
    amount: Money
    reason: string
  }) {
    if (!ctx.permissions.some(permission => ['*', 'finance.*', 'finance.refund'].includes(permission)))
      throw new RefundRequestError('REFUND_PERMISSION_DENIED', 'Không có quyền yêu cầu hoàn tiền cho studio này')
    if (typeof input.reason !== 'string' || input.reason.trim().length < 5)
      throw new RefundRequestError('INVALID_REFUND_REQUEST', 'Cần lý do hoàn tiền ít nhất 5 ký tự')
    return this.refundService.requestMemberRefund({
      organizationId: ctx.organizationId,
      paymentId: input.paymentId,
      businessRequestId: input.businessRequestId,
      amount: input.amount,
      reason: input.reason,
      requestedBy: ctx.userId,
    })
  }

  /** @deprecated The legacy shape cannot identify a durable intent or prove money was returned. */
  async processRefund(_ctx: TenantContext, _paymentId: string, _reason: string): Promise<never> {
    void _ctx; void _paymentId; void _reason
    throw new RefundRequestError('REFUND_COMMAND_REQUIRED',
      'Cần tạo yêu cầu hoàn tiền có mã lệnh và số tiền chính xác; chỉ ghi nhận hoàn tất sau khi có bằng chứng giao dịch')
  }

  // ----------------------------------------------------------------
  // Private helpers
  // ----------------------------------------------------------------

  private async publishInvoiceCreated(invoice: Invoice): Promise<void> {
    if (this.eventBus && typeof this.eventBus.publish === 'function') {
      await this.eventBus.publish({
        type: 'finance.invoice_created',
        organizationId: invoice.organizationId,
        actorId: 'system:finance',
        timestamp: new Date(),
        payload: {
          invoiceId: invoice.id,
          organizationId: invoice.organizationId,
          studentId: invoice.customerProfileId ?? '',
          ...(invoice.customerProfileId ? { customerProfileId: invoice.customerProfileId } : {}),
          amount: invoice.amount.toString(),
          currency: invoice.currency,
          paymentCode: invoice.paymentCode,
          sourceType: invoice.sourceType,
          sourceId: invoice.sourceId,
        },
      } as Parameters<typeof this.eventBus.publish>[0])
    }
  }

  private async publishInvoiceCancelled(invoice: Invoice): Promise<void> {
    if (this.eventBus && typeof this.eventBus.publish === 'function') {
      await this.eventBus.publish({
        type: 'finance.invoice_cancelled',
        organizationId: invoice.organizationId,
        actorId: 'system:finance',
        timestamp: new Date(),
        payload: {
          invoiceId: invoice.id,
          organizationId: invoice.organizationId,
          studentId: invoice.customerProfileId ?? '',
          ...(invoice.customerProfileId ? { customerProfileId: invoice.customerProfileId } : {}),
          sourceKey: invoice.sourceKey,
        },
      } as Parameters<typeof this.eventBus.publish>[0])
    }
  }

  private async publishPaymentReceived(
    invoice: Invoice,
    provider: 'SEPAY' | 'MANUAL',
    paymentId: string,
  ): Promise<void> {
    if (this.eventBus && typeof this.eventBus.publish === 'function') {
      await this.eventBus.publish({
        type: 'finance.payment_received',
        organizationId: invoice.organizationId,
        actorId: 'system:finance',
        timestamp: new Date(),
        payload: {
          invoiceId: invoice.id,
          paymentId,
          organizationId: invoice.organizationId,
          studentId: invoice.customerProfileId ?? '',
          ...(invoice.customerProfileId ? { customerProfileId: invoice.customerProfileId } : {}),
          amount: invoice.amount.toString(),
          currency: invoice.currency,
          provider,
          sourceType: invoice.sourceType,
          sourceId: invoice.sourceId,
        },
      } as Parameters<typeof this.eventBus.publish>[0])
    }
  }

  // ----------------------------------------------------------------
  // Query methods for admin API
  // ----------------------------------------------------------------

  async listInvoices(
    ctx: TenantContext,
    input: import('./finance.types.ts').ListInvoicesInput,
  ): Promise<import('./finance.types.ts').PaginatedResult<Invoice>> {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 20))
    return this.invoiceRepo.findMany(ctx, {
      status: input.status,
      search: input.search,
      studentId: input.studentId,
      customerProfileId: input.customerProfileId,
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
  }

  async getInvoice(ctx: TenantContext, id: string): Promise<Invoice> {
    const invoice = await this.invoiceRepo.findById(ctx, id)
    if (!invoice) throw new InvoiceNotFoundError(id)
    return invoice
  }

  async listPaymentsByInvoice(ctx: TenantContext, invoiceId: string): Promise<Payment[]> {
    // Verify invoice belongs to this org first (tenant safety)
    const invoice = await this.invoiceRepo.findById(ctx, invoiceId)
    if (!invoice) throw new InvoiceNotFoundError(invoiceId)
    return this.paymentRepo.findByInvoiceId(ctx, invoiceId)
  }

  async listProviderAccounts(
    ctx: TenantContext,
  ): Promise<import('./finance.types.ts').ProviderAccountSafeView[]> {
    return this.accountRepo.findAllSafe(ctx)
  }

  async createProviderAccount(
    ctx: TenantContext,
    input: import('./finance.types.ts').CreateProviderAccountInput,
  ): Promise<import('./finance.types.ts').ProviderAccountSafeView> {
    const bankCode = input.bankCode ? input.bankCode.trim().toUpperCase() : undefined
    const bankAccount = input.bankAccount ? input.bankAccount.trim() : undefined

    const existingAccount = await this.accountRepo.findByOrganization(ctx, input.provider)
    const { createId } = await import('@paralleldrive/cuid2')
    const accountId = existingAccount?.id ?? createId()

    let encryptedSecret: string | undefined = undefined
    if (input.webhookSecret) {
      const { encrypt } = await import('@stuvin/crypto')
      encryptedSecret = encrypt(
        input.webhookSecret,
        this.encryptionKey,
        'v1',
        {
          organizationId: ctx.organizationId,
          providerAccountId: accountId,
          provider: input.provider,
        }
      )
    }

    try {
      const repoAny = this.accountRepo as unknown as {
        createOrUpdate?: (...args: unknown[]) => unknown
        create: (...args: unknown[]) => unknown
      }
      const account = (typeof repoAny.createOrUpdate === 'function'
        ? await repoAny.createOrUpdate({
            id: accountId,
            organizationId: ctx.organizationId,
            provider: input.provider,
            ...(bankAccount ? { bankAccount } : {}),
            ...(bankCode ? { bankCode } : {}),
            ...(encryptedSecret ? { encryptedSecret } : {}),
          })
        : await repoAny.create({
            id: accountId,
            organizationId: ctx.organizationId,
            provider: input.provider,
            ...(bankAccount ? { bankAccount } : {}),
            ...(bankCode ? { bankCode } : {}),
            ...(encryptedSecret ? { encryptedSecret } : {}),
          })) as PaymentProviderAccount

      // Return safe view — never expose encryptedSecret
      return {
        id: account.id,
        organizationId: account.organizationId,
        provider: account.provider,
        bankAccount: account.bankAccount ?? null,
        bankCode: account.bankCode ?? null,
        isActive: account.isActive,
        hasSecret: !!account.encryptedSecret,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      }
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.constructor.name === 'PrismaClientKnownRequestError' ||
          (typeof err === 'object' && err !== null && 'code' in err && (err as Record<string, unknown>).code === 'P2002'))
      ) {
        throw new Error(`Account already configured for provider ${input.provider}, bank ${bankCode ?? ''}, account ${bankAccount ?? ''}`)
      }
      throw err
    }
  }

  /**
   * getInvoiceForVietQR — Fetch invoice details scoped to organization for VietQR payment generator.
   * Security Invariant: Scoped strictly to organizationId + invoiceId.
   */
  async getInvoiceForVietQR(organizationId: string, invoiceId: string) {
    return this.invoiceRepo.findById({ organizationId, userId: '', role: 'MEMBER', permissions: [] }, invoiceId)
  }
}

