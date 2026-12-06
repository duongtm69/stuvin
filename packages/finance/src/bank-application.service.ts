import { enqueueAppointmentPaymentFulfillment } from './appointment-payment-identity.ts'
import { createHash, randomUUID } from 'node:crypto'
import { Prisma, prisma, type BankReceipt, type BankApplicationCancellation, type PrismaClient } from '@stuvin/db'
import { bankReceiptFactsSql } from './bank-receipt-cash.ts'
import { InvoiceCollectionService } from './invoice-collection.service.ts'
import { lockInvoiceInstallmentPlan, applyInvoiceInstallmentPayment } from './invoice-installment-allocation.ts'
import { MembershipActivationService } from './subscription/membership-activation.service.ts'
import { bankApplicationId, bankApplicationCommandKey, bankApplicationInput, bankApplicationCancellationInput, bankApplicationOptionsQuery, bankApplicationStoredResult,
  type BankApplicationInput, type BankApplicationResult, type BankApplicationStatus, type BankApplicationCancellationResult,
  type BankApplicationReceipt, type BankApplicationOptions, type BankApplicationQuote } from './bank-application.contract.ts'

type Tx = Prisma.TransactionClient
type Authorize = (tx: Tx, permission: 'finance.write') => Promise<void>
type ReceiptProof = BankReceipt & { valid: boolean; reviewCount: number; applicationCount: number;
  appliedAmount: Prisma.Decimal; unappliedAmount: Prisma.Decimal; customerId: string | null; customerName: string | null }
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export class BankApplicationError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}
function fail(code: string, message: string, status = 409): never { throw new BankApplicationError(code, status, message) }

/** One received-cash budget, one explicit payer, and an immutable result in the authorized tenant transaction. */
export class BankApplicationService {
  constructor(private readonly authorize: Authorize, private readonly db: PrismaClient = prisma) {}
  private intent(organizationId: string, actorId: string, receiptId: string, input: BankApplicationInput) {
    return digest([organizationId, actorId, receiptId, input.invoiceId, input.customerProfileId, new Prisma.Decimal(input.amount).toFixed(4), input.currency,
      input.quoteHash, input.note, input.confirmed, input.confirmedOwner])
  }
  private cancellationDto(row: BankApplicationCancellation, replayed: boolean): BankApplicationCancellationResult {
    return { id: row.id, receiptId: row.receiptId, commandKey: row.commandKey, recordedAt: row.recordedAt.toISOString(), replayed }
  }

  private async context(tx: Tx, organizationId: string, actorId: string) {
    if (!organizationId || !actorId) fail('BANK_APPLICATION_CONTEXT_REQUIRED', 'Thiếu thông tin studio hoặc tài khoản.', 403)
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`
    const [role] = await tx.$queryRaw<Array<{ role: string; safe: boolean }>>`SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe FROM pg_roles WHERE rolname=current_user`
    if (role?.role !== 'stuvin_app' || !role.safe) fail('BANK_APPLICATION_TENANT_ROLE_REQUIRED', 'Thiếu quyền truy cập dữ liệu studio.', 403)
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`
    const [actor] = await tx.$queryRaw<Array<{ id: string; disabledAt: Date | null }>>`SELECT id,"disabledAt" FROM users WHERE id=${actorId} FOR SHARE`
    const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM memberships WHERE "organizationId"=${organizationId} AND "userId"=${actorId} AND "deletedAt" IS NULL FOR SHARE`
    if (!actor || actor.disabledAt || !membership.length) fail('BANK_APPLICATION_ACTOR_UNAVAILABLE', 'Tài khoản không còn được phép thao tác trong studio này.', 403)
    await this.authorize(tx, 'finance.write')
  }
  private transaction<T>(organizationId: string, actorId: string, run: (tx: Tx) => Promise<T>, read = false) {
    return this.db.$transaction(async tx => { await this.context(tx, organizationId, actorId); return run(tx) }, {
      maxWait: 10000, timeout: 20000,
      isolationLevel: read ? Prisma.TransactionIsolationLevel.RepeatableRead : Prisma.TransactionIsolationLevel.ReadCommitted,
    })
  }
  private async receipt(tx: Tx, organizationId: string, receiptId: string, requireAvailable = true) {
    const [receipt] = await tx.$queryRaw<ReceiptProof[]>(Prisma.sql`
      WITH bank AS (${bankReceiptFactsSql(organizationId, undefined, Prisma.sql`b.id=${receiptId}`)}) SELECT * FROM bank`)
    if (!receipt) fail('BANK_RECEIPT_NOT_FOUND', 'Không tìm thấy chứng từ trong studio này.', 404)
    if (!receipt.valid || receipt.reviewCount || receipt.currency !== 'VND' || (receipt.applicationCount > 0 && !receipt.customerId))
      fail('BANK_APPLICATION_RECEIPT_REVIEW_REQUIRED', 'Chứng từ ngân hàng hoặc chủ tiền cần được đối soát trước khi phân bổ.')
    if (requireAvailable && receipt.unappliedAmount.lte(0)) fail('BANK_APPLICATION_NO_AVAILABLE_FUNDS', 'Chứng từ không còn tiền chưa phân bổ.')
    return receipt
  }
  private receiptDto(receipt: ReceiptProof): BankApplicationReceipt {
    return { id: receipt.id, externalTransactionId: receipt.externalTransactionId, currency: 'VND' as const,
      amount: receipt.amount.toFixed(4), appliedAmount: receipt.appliedAmount.toFixed(4), availableAmount: receipt.unappliedAmount.toFixed(4),
      receivedAt: receipt.receivedAt.toISOString(), recordedAt: receipt.recordedAt.toISOString(), applicationCount: receipt.applicationCount,
      customerProfileId: receipt.customerId, customerName: receipt.customerName }
  }
  private async target(tx: Tx, organizationId: string, actorId: string, receipt: ReceiptProof, invoiceId: string, lockAppointments = false) {
    const proof = await new InvoiceCollectionService(tx).readBankApplicationTarget(organizationId, actorId, invoiceId, receipt.id, lockAppointments)
    const invoice = proof.invoice
    if (invoice.currency !== receipt.currency || invoice.paidAt || invoice.amount.decimalPlaces() !== 0 || !invoice.customerProfileId)
      fail('BANK_APPLICATION_INVOICE_REVIEW_REQUIRED', 'Cần xác minh số tiền, tiền tệ và người thanh toán trên hóa đơn.')
    const payer = await tx.customerProfile.findFirst({ where: { id: invoice.customerProfileId, organizationId,
      status: 'ACTIVE', deletedAt: null, archivedAt: null }, select: { id: true, fullName: true, phone: true, email: true } })
    if (!payer || (receipt.customerId && receipt.customerId !== payer.id))
      fail('BANK_APPLICATION_OWNER_CONFLICT', 'Khoản tiền này phải được dùng cho các hóa đơn của cùng người thanh toán đã xác nhận.')
    const enrollment = invoice.sourceType === 'ENROLLMENT' ? await tx.enrollment.findFirst({
      where: { id: invoice.sourceId, organizationId, deletedAt: null },
      select: { status: true, classSchedule: { select: { status: true, deletedAt: true } },
        customerProfile: { select: { status: true, deletedAt: true, archivedAt: true } } },
    }) : null
    // Checkout-linked enrollment must pass the canonical seat/commercial review;
    // this tuition command cannot activate it through a second fulfillment path.
    if (invoice.sourceType === 'ENROLLMENT' && await tx.onlineCheckoutSession.findFirst({ where: {
      organizationId, invoiceId: invoice.id, sessionType: 'CLASS_ENROLLMENT',
    }, select: { id: true } }))
      fail('BANK_APPLICATION_ENROLLMENT_REVIEW_REQUIRED', 'Hóa đơn có phiên đặt lớp trực tuyến. Cần xử lý qua luồng đối soát đặt lớp trước khi cấp quyền học.')
    if (invoice.sourceType === 'ENROLLMENT' && (!enrollment || enrollment.status === 'BOOKED'
      && (enrollment.classSchedule.deletedAt || enrollment.classSchedule.status === 'CANCELLED' || enrollment.customerProfile.status !== 'ACTIVE'
        || enrollment.customerProfile.deletedAt || enrollment.customerProfile.archivedAt)))
      fail('BANK_APPLICATION_ENROLLMENT_REVIEW_REQUIRED', 'Đăng ký hoặc lớp cần được đối soát trước khi thanh toán và cấp quyền học.')
    const maximum = Prisma.Decimal.min(receipt.unappliedAmount, proof.quote.maximumAmount)
    if (maximum.lte(0) || maximum.decimalPlaces() !== 0) fail('BANK_APPLICATION_BALANCE_REVIEW_REQUIRED', 'Số dư chứng từ hoặc công nợ cần được đối soát.')
    const quoteHash = digest(['STUVIN_BANK_APPLICATION_QUOTE_V1', organizationId, actorId, receipt.id, receipt.proofHash,
      receipt.amount.toFixed(4), receipt.unappliedAmount.toFixed(4), receipt.applicationCount, receipt.customerId, proof.quote.quoteHash, payer])
    return { proof, payer, enrollment, quoteHash, maximum, dto: { invoiceId: invoice.id, description: invoice.description, paymentCode: invoice.paymentCode,
      currency: 'VND' as const, invoiceAmount: invoice.amount.toFixed(4), outstandingAmount: proof.quote.maximumAmount,
      maximumAmount: maximum.toFixed(4), customerProfile: payer, quoteHash } }
  }
  options(organizationId: string, actorId: string, receiptId: string, raw: unknown): Promise<BankApplicationOptions> {
    bankApplicationId.parse(receiptId)
    const query = bankApplicationOptionsQuery.parse(raw)
    return this.transaction(organizationId, actorId, async tx => {
      const receipt = await this.receipt(tx, organizationId, receiptId, false)
      const history = await tx.bankReceiptApplication.findMany({ where: { organizationId, receiptId },
        orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }], take: 51,
        include: { invoice: { select: { description: true } }, actor: { select: { name: true } } } })
      const rows = receipt.unappliedAmount.gt(0) ? await tx.invoice.findMany({ where: { organizationId, status: 'PENDING', currency: receipt.currency,
        sourceType: { not: 'POS_CHECKOUT' }, customerProfileId: receipt.customerId ?? { not: null },
        ...(query.search ? { OR: [{ description: { contains: query.search, mode: 'insensitive' as const } },
          { paymentCode: { contains: query.search, mode: 'insensitive' as const } }, { customerProfile: { fullName: { contains: query.search, mode: 'insensitive' as const } } }] } : {}),
      }, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26 }) : []
      const data = []
      for (const row of rows.slice(0, 25)) {
        try { data.push((await this.target(tx, organizationId, actorId, receipt, row.id)).dto) }
        catch (error) {
          // Ineligible invoices remain unchanged; selecting one directly still returns its real domain error.
          if (!(error instanceof BankApplicationError || error instanceof Error && 'status' in error && [404, 409].includes(Number(error.status)))) throw error
        }
      }
      const studio = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } })
      return { organizationId, viewerUserId: actorId, timezone: studio.timezone, receipt: this.receiptDto(receipt), data, hasMore: rows.length > 25,
        historyHasMore: history.length > 50, history: history.slice(0, 50).map(row => ({ id: row.id, invoiceId: row.invoiceId,
          description: row.invoice.description, amount: row.amount.toFixed(4), currency: row.currency, invoiceBalanceAfter: row.invoiceBalanceAfter.toFixed(4),
          receiptBalanceAfter: row.receiptBalanceAfter.toFixed(4), actorName: row.actor.name, note: row.note, recordedAt: row.recordedAt.toISOString() })) }
    }, true)
  }
  quote(organizationId: string, actorId: string, receiptId: string, invoiceId: string): Promise<BankApplicationQuote> {
    bankApplicationId.parse(receiptId); bankApplicationId.parse(invoiceId)
    return this.transaction(organizationId, actorId, async tx => {
      const receipt = await this.receipt(tx, organizationId, receiptId)
      const target = await this.target(tx, organizationId, actorId, receipt, invoiceId)
      return { organizationId, viewerUserId: actorId, receipt: this.receiptDto(receipt), ...target.dto }
    }, true)
  }
  status(organizationId: string, actorId: string, receiptId: string, commandKey: string): Promise<BankApplicationStatus> {
    bankApplicationId.parse(receiptId); bankApplicationCommandKey.parse(commandKey)
    return this.transaction(organizationId, actorId, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-application-command:${organizationId}:${commandKey}`},0))`
      const existing = await tx.bankReceiptApplication.findFirst({ where: { organizationId, commandKey } })
      if (!existing) {
        const closed = await tx.bankApplicationCancellation.findFirst({ where: { organizationId, commandKey } })
        if (!closed) return { state: 'NOT_COMMITTED' as const }
        if (closed.actorId !== actorId || closed.receiptId !== receiptId)
          fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận không thuộc yêu cầu của tài khoản này.')
        return { state: 'CANCELLED' as const, data: this.cancellationDto(closed, true) }
      }
      if (existing.actorId !== actorId || existing.receiptId !== receiptId)
        fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận không thuộc yêu cầu của tài khoản này.')
      const result = bankApplicationStoredResult.safeParse(existing.result)
      if (!result.success) fail('BANK_APPLICATION_RESULT_REVIEW_REQUIRED', 'Kết quả phân bổ đã lưu cần được đối soát.')
      return { state: 'COMMITTED' as const, data: { ...result.data, recordedAt: existing.recordedAt.toISOString(), replayed: true } }
    })
  }
  cancel(organizationId: string, actorId: string, receiptId: string, raw: unknown): Promise<Exclude<BankApplicationStatus, { state: 'NOT_COMMITTED' }>> {
    bankApplicationId.parse(receiptId)
    const input = bankApplicationCancellationInput.parse(raw), intentHash = this.intent(organizationId, actorId, receiptId, input)
    const cancellationHash = digest([intentHash, input.cancellationReason])
    return this.transaction(organizationId, actorId, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-application-command:${organizationId}:${input.commandKey}`},0))`
      const committed = await tx.bankReceiptApplication.findFirst({ where: { organizationId, commandKey: input.commandKey } })
      if (committed) {
        if (committed.intentHash !== intentHash || committed.actorId !== actorId || committed.receiptId !== receiptId)
          fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận đã được dùng với thông tin khác.')
        const result = bankApplicationStoredResult.safeParse(committed.result)
        if (!result.success) fail('BANK_APPLICATION_RESULT_REVIEW_REQUIRED', 'Kết quả phân bổ đã lưu cần được đối soát.')
        return { state: 'COMMITTED' as const, data: { ...result.data, recordedAt: committed.recordedAt.toISOString(), replayed: true } }
      }
      const closed = await tx.bankApplicationCancellation.findFirst({ where: { organizationId, commandKey: input.commandKey } })
      if (closed) {
        if (closed.intentHash !== intentHash || closed.cancellationHash !== cancellationHash || closed.actorId !== actorId || closed.receiptId !== receiptId)
          fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận đã được đóng với thông tin khác.')
        return { state: 'CANCELLED' as const, data: this.cancellationDto(closed, true) }
      }
      if (!await tx.bankReceipt.findFirst({ where: { id: receiptId, organizationId }, select: { id: true } }))
        fail('BANK_RECEIPT_NOT_FOUND', 'Không tìm thấy chứng từ trong studio này.', 404)
      const row = await tx.bankApplicationCancellation.create({ data: { organizationId, receiptId, actorId, commandKey: input.commandKey,
        intentHash, cancellationHash, reason: input.cancellationReason } })
      await tx.auditLogBusiness.create({ data: { organizationId, actorId, entity: 'BankApplicationCancellation', entityId: row.id,
        action: 'BANK_APPLICATION_COMMAND_CANCELLED', metadata: { receiptId, commandKey: input.commandKey, intentHash, cancellationHash, reason: input.cancellationReason } } })
      await tx.outboxEvent.create({ data: { organizationId, eventType: 'billing.bank_application_command_cancelled', aggregateType: 'BANK_APPLICATION_CANCELLATION', aggregateId: row.id,
        idempotencyKey: `bank-application-cancellation:${row.id}`, payload: { organizationId, receiptId, cancellationId: row.id, actorId } } })
      return { state: 'CANCELLED' as const, data: this.cancellationDto(row, false) }
    })
  }
  apply(organizationId: string, actorId: string, receiptId: string, raw: unknown): Promise<BankApplicationResult> {
    bankApplicationId.parse(receiptId)
    const input = bankApplicationInput.parse(raw), amount = new Prisma.Decimal(input.amount)
    const intentHash = this.intent(organizationId, actorId, receiptId, input)
    return this.transaction(organizationId, actorId, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-application-command:${organizationId}:${input.commandKey}`},0))`
      const existing = await tx.bankReceiptApplication.findFirst({ where: { organizationId, commandKey: input.commandKey } })
      if (existing) {
        if (existing.intentHash !== intentHash || existing.receiptId !== receiptId || existing.actorId !== actorId)
          fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận đã được dùng với thông tin khác.')
        const result = bankApplicationStoredResult.safeParse(existing.result)
        if (!result.success) fail('BANK_APPLICATION_RESULT_REVIEW_REQUIRED', 'Kết quả phân bổ đã lưu cần được đối soát.')
        return { ...result.data, recordedAt: existing.recordedAt.toISOString(), replayed: true }
      }
      const closed = await tx.bankApplicationCancellation.findFirst({ where: { organizationId, commandKey: input.commandKey } })
      if (closed) {
        if (closed.intentHash !== intentHash || closed.actorId !== actorId || closed.receiptId !== receiptId)
          fail('BANK_APPLICATION_COMMAND_CONFLICT', 'Mã xác nhận đã được dùng với thông tin khác.')
        fail('BANK_APPLICATION_COMMAND_CANCELLED', 'Yêu cầu này đã được đóng. Vui lòng kiểm tra thông tin mới trước khi xác nhận lại.')
      }
      const pointer = await tx.bankReceipt.findFirst({ where: { id: receiptId, organizationId }, select: { externalTransactionId: true } })
      if (!pointer) fail('BANK_RECEIPT_NOT_FOUND', 'Không tìm thấy chứng từ trong studio này.', 404)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${pointer.externalTransactionId}`},0))`
      const receipt = await this.receipt(tx, organizationId, receiptId)
      const invoicePointer = await tx.invoice.findFirst({ where: { id: input.invoiceId, organizationId }, select: { sourceType: true, sourceId: true } })
      const contracts = await tx.memberSubscription.findMany({ where: { organizationId, OR: [
        { id: invoicePointer?.sourceType === 'MEMBER_SUBSCRIPTION' ? invoicePointer.sourceId : '' },
        { periods: { some: { invoiceId: input.invoiceId, organizationId } } }, { entitlements: { some: { invoiceId: input.invoiceId, organizationId } } },
      ] }, select: { id: true }, orderBy: { id: 'asc' } })
      for (const contract of contracts) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${contract.id}`}))`
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${input.invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
      const invoice = await tx.invoice.findFirst({ where: { id: input.invoiceId, organizationId } })
      if (!invoice) fail('INVOICE_NOT_FOUND', 'Không tìm thấy hóa đơn trong studio này.', 404)
      if (!invoicePointer || invoice.sourceType !== invoicePointer.sourceType || invoice.sourceId !== invoicePointer.sourceId)
        fail('BANK_APPLICATION_INVOICE_CHANGED', 'Hóa đơn đã thay đổi. Vui lòng tải lại thông tin phân bổ.')
      if (invoice.sourceType === 'ENROLLMENT') await tx.$queryRaw`SELECT id FROM enrollments WHERE id=${invoice.sourceId} AND "organizationId"=${organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${invoice.customerProfileId} AND "organizationId"=${organizationId} FOR SHARE`
      await lockInvoiceInstallmentPlan(tx, organizationId, invoice.id)
      const target = await this.target(tx, organizationId, actorId, receipt, invoice.id, true)
      if (input.quoteHash !== target.quoteHash || input.customerProfileId !== target.payer.id || amount.gt(target.maximum))
        fail('BANK_APPLICATION_QUOTE_CHANGED', 'Chủ tiền, số dư hoặc công nợ đã thay đổi. Vui lòng tải lại và xác nhận thông tin mới.')
      const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`
      if (!clock) throw new Error('BANK_APPLICATION_DATABASE_TIME_UNAVAILABLE')
      const appliedAt = clock.now, id = randomUUID(), commandId = `bank-application:${id}`
      const payment = await tx.payment.create({ data: { organizationId, invoiceId: invoice.id, amount, provider: 'SEPAY',
        externalTransactionId: receipt.applicationCount === 0 ? receipt.externalTransactionId : commandId, receivedAt: receipt.receivedAt,
        metadata: { kind: 'STUVIN_BANK_APPLICATION_V1', applicationId: id, receiptId, receiptProofHash: receipt.proofHash, currency: receipt.currency,
          confirmedBy: actorId, confirmedOwner: true, intentHash } } })
      const balanceBefore = new Prisma.Decimal(target.proof.quote.maximumAmount), balanceAfter = balanceBefore.sub(amount)
      const receiptBalanceAfter = receipt.unappliedAmount.sub(amount), fullyPaid = balanceAfter.isZero()
      // Captured cash keeps its bank date. Installment/access settlement happens when staff actually apply it.
      await applyInvoiceInstallmentPayment(tx, { invoice, plan: target.proof.plan, payment, balanceBefore, receivedAt: appliedAt, commandId })
      const settled = fullyPaid ? await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: appliedAt } }) : invoice
      const result = bankApplicationStoredResult.parse({ applicationId: id, receiptId, invoiceId: invoice.id, paymentId: payment.id,
        customerProfileId: target.payer.id, amount: amount.toFixed(4), currency: receipt.currency,
        invoiceBalanceAfter: balanceAfter.toFixed(4), receiptBalanceAfter: receiptBalanceAfter.toFixed(4),
        invoiceStatus: fullyPaid ? 'PAID' : 'PENDING', appliedAt: appliedAt.toISOString() })
      const journal = await tx.bankReceiptApplication.create({ data: { id, organizationId, receiptId, invoiceId: invoice.id, paymentId: payment.id,
        customerProfileId: target.payer.id, actorId, commandKey: input.commandKey, intentHash, receiptProofHash: receipt.proofHash,
        amount, currency: receipt.currency, invoiceBalanceBefore: balanceBefore, invoiceBalanceAfter: balanceAfter, receiptBalanceAfter,
        note: input.note, result } })
      if (fullyPaid) {
        await MembershipActivationService.activateSettledPurchase(tx, { organizationId, invoice: settled, receivedAt: appliedAt })
        if (invoice.sourceType === 'ENROLLMENT' && target.enrollment?.status === 'BOOKED') {
          const activated = await tx.enrollment.updateMany({ where: { id: invoice.sourceId, organizationId, deletedAt: null, status: 'BOOKED',
            classSchedule: { deletedAt: null, status: { not: 'CANCELLED' } }, customerProfile: { deletedAt: null, archivedAt: null, status: 'ACTIVE' } },
          data: { status: 'ACTIVE', activatedAt: appliedAt } })
          if (activated.count !== 1) fail('BANK_APPLICATION_ENROLLMENT_REVIEW_REQUIRED', 'Đăng ký hoặc lớp đã thay đổi. Cần đối soát trước khi cấp quyền học.')
        }
        await enqueueAppointmentPaymentFulfillment(tx, settled)
      }
      await tx.auditLogBusiness.create({ data: { organizationId, actorId, entity: 'BankReceiptApplication', entityId: id,
        action: 'BANK_RECEIPT_APPLICATION_COMMITTED', metadata: { ...result, receiptProofHash: receipt.proofHash, intentHash, confirmedOwner: true, note: input.note } } })
      await tx.outboxEvent.create({ data: { organizationId, eventType: fullyPaid ? 'PAYMENT_CONFIRMED' : 'billing.bank_receipt_application_committed',
        aggregateType: 'PAYMENT', aggregateId: payment.id, idempotencyKey: commandId, status: 'PENDING',
        payload: { ...result, organizationId, sourceType: invoice.sourceType, sourceId: invoice.sourceId, provider: 'SEPAY', actorId } } })
      return { ...result, recordedAt: journal.recordedAt.toISOString(), replayed: false }
    })
  }
}
