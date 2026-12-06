import { readVerifiedPackageCheckoutContract } from './package-checkout-contract.ts'
import { readVerifiedAppointmentCheckoutContract } from './appointment-checkout-contract.ts'
import { enqueueAppointmentPaymentFulfillment } from './appointment-payment-identity.ts'
import { createHash } from 'node:crypto'
import { Prisma, prisma, type PrismaClient } from '@stuvin/db'
import { Money, getCurrencyDecimals } from './money.ts'
import { readMemberInvoiceCashBalance } from './member-invoice-cash.ts'
import { TuitionCollectionService } from './tuition-collection.service.ts'
import { MembershipActivationService } from './subscription/membership-activation.service.ts'
import { readInvoiceBankReconciliation } from './invoice-bank-reconciliation.ts'
import { applyInvoiceInstallmentPayment, lockInvoiceInstallmentPlan, validateInvoiceInstallmentPlan, InvoiceInstallmentAllocationError } from './invoice-installment-allocation.ts'

export class InvoiceCollectionError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}
export interface InvoiceCollectionInput {
  amount: string
  currency: string
  paymentMethod: 'CASH' | 'BANK_TRANSFER_MANUAL'
  quoteHash: string
  commandKey: string
  confirmed: true
  note?: string | undefined
}
type Authority = (tx: Prisma.TransactionClient) => Promise<void>
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const conflict = (code = 'INVOICE_COLLECTION_REVIEW_REQUIRED', message = 'Cần đối soát hóa đơn và chứng từ trước khi thu tiền.') => new InvoiceCollectionError(code, 409, message)

/** Staff attestations of actual cash/manual bank receipts; provider capture authority stays with verified provider ingress. */
export class InvoiceCollectionService {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient = prisma) {}
  private transaction<T>(org: string, authorize: Authority, run: (tx: Prisma.TransactionClient) => Promise<T>, quote = false) {
    const execute = async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${org}, true)`
      await authorize(tx)
      return run(tx)
    }
    return '$transaction' in this.db
      ? this.db.$transaction(execute, { maxWait: 10000, timeout: 20000, ...(quote ? { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead } : {}) })
      : execute(this.db)
  }
  private async proof(tx: Prisma.TransactionClient, org: string, id: string, actor: string, applyingReceiptId?: string, lockAppointments = false) {
    const invoice = await tx.invoice.findFirst({ where: { id, organizationId: org } })
    if (!invoice) throw new InvoiceCollectionError('INVOICE_NOT_FOUND', 404, 'Không tìm thấy hóa đơn.')
    try { new Money(invoice.amount, invoice.currency) } catch { throw conflict() }
    if (invoice.status !== 'PENDING' || invoice.sourceType === 'POS_CHECKOUT') throw conflict()
    const [cash, payments, attempts, raw, checkouts, contracts, plan, entitlements, bank] = await Promise.all([
      readMemberInvoiceCashBalance(tx, { organizationId: org, invoiceId: id }),
      tx.payment.findMany({ where: { organizationId: org, invoiceId: id }, orderBy: { id: 'asc' } }),
      tx.paymentAttempt.findMany({ where: { organizationId: org, invoiceId: id, status: { notIn: ['FAILED', 'CANCELED'] } } }),
      tx.paymentTransaction.findMany({ where: { organizationId: org, invoiceId: id } }),
      tx.onlineCheckoutSession.findMany({ where: { organizationId: org, invoiceId: id, status: { in: ['PENDING', 'HELD'] } } }),
      tx.memberSubscription.findMany({ where: { organizationId: org, OR: [
        { id: invoice.sourceType === 'MEMBER_SUBSCRIPTION' ? invoice.sourceId : '' },
        { periods: { some: { invoiceId: id, organizationId: org } } },
        { entitlements: { some: { invoiceId: id, organizationId: org } } },
      ] }, orderBy: { id: 'asc' } }),
      tx.paymentPlan.findFirst({ where: { organizationId: org, invoiceId: id }, include: { installments: { orderBy: [{ dueAt: 'asc' }, { installmentNumber: 'asc' }] } } }),
      tx.entitlement.findMany({ where: { organizationId: org, invoiceId: id, deletedAt: null }, orderBy: { id: 'asc' } }),
      readInvoiceBankReconciliation(tx, org, id, invoice.paymentCode, applyingReceiptId),
    ])
    const checkoutContracts = await Promise.all(checkouts.map(async session => {
      if (session.sessionType === 'APPOINTMENT') return readVerifiedAppointmentCheckoutContract(tx, invoice, session, lockAppointments)
      if (session.sessionType !== 'MEMBERSHIP_OR_PACK') return null
      const entitlement = entitlements.find(row => row.id === session.entitlementId)
      return entitlement ? readVerifiedPackageCheckoutContract(tx, invoice, session, entitlement) : null
    }))
    if ((invoice.sourceType === 'MEMBER_SUBSCRIPTION' && !contracts.some(row => row.id === invoice.sourceId))
      || entitlements.some(row => row.customerId !== invoice.customerProfileId || (row.memberSubscriptionId && !contracts.some(contract => contract.id === row.memberSubscriptionId)))
      || bank.requiresReview || cash.requiresReview || cash.grossRefunded.gt(0) || cash.reserved.gt(0) || checkouts.length > 1 || checkoutContracts.some(contract => !contract)
      || contracts.some(row => row.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE', 'BANK_TRANSFER'].includes(row.collectionMode))
      || attempts.some(row => row.status !== 'SUCCEEDED' || !row.externalAttemptId || !payments.some(p => p.provider === row.provider && p.externalTransactionId === row.externalAttemptId))
      || payments.some(row => row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) && typeof row.metadata.currency === 'string' && row.metadata.currency !== invoice.currency)
      || raw.filter(row => row.provider !== 'SEPAY').some(row => row.currency !== invoice.currency || !['EXACT', 'UNDERPAID'].includes(row.outcome) || !payments.some(p => p.provider === row.provider && p.externalTransactionId === row.externalTransactionId && p.amount.eq(row.amount)))) throw conflict()
    const maximum = invoice.amount.minus(cash.net)
    if (!invoice.amount.isFinite() || invoice.amount.lte(0) || maximum.lte(0) || maximum.gt(invoice.amount)) throw conflict()
    try { await validateInvoiceInstallmentPlan(tx, invoice, plan, maximum) } catch (error) {
      if (error instanceof InvoiceInstallmentAllocationError) throw conflict()
      throw error
    }
    const tuition = invoice.sourceType === 'ENROLLMENT' ? await new TuitionCollectionService(tx).quote(org, invoice.sourceId, applyingReceiptId) : null
    if (tuition && (tuition.invoiceId !== id || !maximum.eq(tuition.maximumAmount))) throw conflict()
    const quoteHash = hash([org, actor, invoice, payments, contracts, plan, entitlements, tuition?.quoteHash ?? null, checkoutContracts])
    return { invoice, plan, tuition, quote: { organizationId: org, actorId: actor, invoiceId: id, currency: invoice.currency, maximumAmount: maximum.toFixed(4), quoteHash } }
  }
  quote(org: string, actor: string, id: string, authorize: Authority) {
    return this.transaction(org, authorize, async tx => (await this.proof(tx, org, id, actor)).quote, true)
  }
  /** Internal bank writer reuses all collection/tuition authority in its already-authorized transaction. */
  readBankApplicationTarget(org: string, actor: string, id: string, receiptId: string, lockAppointments = false) {
    if ('$transaction' in this.db) throw new Error('BANK_APPLICATION_CALLER_TRANSACTION_REQUIRED')
    return this.proof(this.db, org, id, actor, receiptId, lockAppointments)
  }
  async collect(org: string, actor: string, id: string, input: InvoiceCollectionInput, authorize: Authority) {
    if (!org || !actor || !/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(input.amount)
      || !/^[A-Z]{3}$/.test(input.currency) || !/^[a-f0-9]{64}$/.test(input.quoteHash)
      || !/^[A-Za-z0-9_-]{16,100}$/.test(input.commandKey) || input.confirmed !== true
      || !['CASH', 'BANK_TRANSFER_MANUAL'].includes(input.paymentMethod) || (input.note?.length ?? 0) > 1000)
      throw new InvoiceCollectionError('INVALID_COLLECTION_INPUT', 400, 'Thông tin xác nhận thu tiền không hợp lệ.')
    const amount = new Prisma.Decimal(input.amount)
    if (amount.lte(0) || amount.decimalPlaces() > getCurrencyDecimals(input.currency))
      throw new InvoiceCollectionError('INVALID_COLLECTION_AMOUNT', 400, 'Số tiền không hợp lệ cho tiền tệ này.')
    const commandId = `invoice-manual:${hash([org, input.commandKey])}`
    const intentHash = hash([org, actor, id, amount.toFixed(4), input.currency, input.paymentMethod, input.quoteHash, input.note ?? null])
    return this.transaction(org, authorize, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandId},0))`
      const existing = await tx.payment.findFirst({ where: { organizationId: org, externalTransactionId: commandId } })
      if (existing) {
        const metadata = existing.metadata
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || metadata.intentHash !== intentHash || existing.invoiceId !== id) throw conflict('COLLECTION_COMMAND_CONFLICT', 'Mã giao dịch đã được dùng với thông tin khác.')
        return { invoice: await tx.invoice.findFirstOrThrow({ where: { id, organizationId: org } }), payment: existing, replayed: true }
      }
      // Membership commands fence the contract before the invoice, matching cancellation/settlement.
      const subscriptions = await tx.memberSubscription.findMany({ where: { organizationId: org, OR: [
        { periods: { some: { invoiceId: id, organizationId: org } } }, { entitlements: { some: { invoiceId: id, organizationId: org } } },
      ] }, select: { id: true }, orderBy: { id: 'asc' } })
      for (const sub of subscriptions) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${sub.id}`}))`
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM invoices WHERE id=${id} AND "organizationId"=${org} FOR UPDATE`
      if (!locked.length) throw new InvoiceCollectionError('INVOICE_NOT_FOUND', 404, 'Không tìm thấy hóa đơn.')
      await lockInvoiceInstallmentPlan(tx, org, id)
      const proof = await this.proof(tx, org, id, actor, undefined, true)
      if (input.currency !== proof.quote.currency || input.quoteHash !== proof.quote.quoteHash || amount.gt(proof.quote.maximumAmount))
        throw conflict('COLLECTION_QUOTE_CHANGED', 'Công nợ đã thay đổi. Vui lòng tải lại và xác nhận số tiền mới.')
      if (proof.tuition) {
        // Keep the canonical tuition allocation/attendance policy, in this same authorized transaction.
        const result = await new TuitionCollectionService(tx).collect(org, actor, proof.tuition.enrollmentId, {
          ...input, invoiceId: id, quoteHash: proof.tuition.quoteHash, commandKey: input.commandKey,
        }, { externalTransactionId: commandId, intentHash, note: input.note })
        const payment = await tx.payment.findFirstOrThrow({ where: { id: result.paymentId, organizationId: org } })
        return { invoice: await tx.invoice.findFirstOrThrow({ where: { id, organizationId: org } }), payment, replayed: false }
      }
      const receivedAt = new Date(), provider = input.paymentMethod === 'CASH' ? 'CASH' : 'MANUAL'
      const payment = await tx.payment.create({ data: { organizationId: org, invoiceId: id, amount, provider, externalTransactionId: commandId, receivedAt,
        metadata: { intentHash, confirmedBy: actor, currency: input.currency, paymentMethod: input.paymentMethod, note: input.note ?? null } } })
      await tx.paymentTransaction.create({ data: { organizationId: org, invoiceId: id, provider, externalTransactionId: commandId, amount,
        currency: input.currency, paymentCode: proof.invoice.paymentCode, receivedAt, outcome: amount.eq(proof.quote.maximumAmount) ? 'EXACT' : 'UNDERPAID',
        rawPayload: { intentHash, confirmedBy: actor, paymentMethod: input.paymentMethod, comparison: 'OUTSTANDING_BALANCE', balanceBefore: proof.quote.maximumAmount } } })
      await applyInvoiceInstallmentPayment(tx, { invoice: proof.invoice, plan: proof.plan, payment, balanceBefore: new Prisma.Decimal(proof.quote.maximumAmount), receivedAt, commandId })
      const fullyPaid = amount.eq(proof.quote.maximumAmount)
      const invoice = fullyPaid ? await tx.invoice.update({ where: { id }, data: { status: 'PAID', paidAt: receivedAt } }) : proof.invoice
      if (fullyPaid) {
        await MembershipActivationService.activateSettledPurchase(tx, { organizationId: org, invoice, receivedAt })
        await enqueueAppointmentPaymentFulfillment(tx, invoice)
      }
      await tx.auditLogBusiness.create({ data: { organizationId: org, actorId: actor, entity: 'Payment', entityId: payment.id,
        action: 'INVOICE_MANUAL_PAYMENT_RECORDED', metadata: { invoiceId: id, amount: amount.toFixed(4), currency: input.currency, paymentMethod: input.paymentMethod, intentHash } } })
      await tx.outboxEvent.create({ data: { organizationId: org, eventType: fullyPaid ? 'PAYMENT_CONFIRMED' : 'billing.invoice_partial_payment_recorded',
        aggregateType: 'PAYMENT', aggregateId: payment.id, idempotencyKey: commandId, status: 'PENDING',
        payload: { invoiceId: id, paymentId: payment.id, sourceType: invoice.sourceType, sourceId: invoice.sourceId, organizationId: org, amount: amount.toFixed(4), currency: input.currency, provider, actorId: actor } } })
      return { invoice, payment, replayed: false }
    })
  }
}
