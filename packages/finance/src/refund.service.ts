import { createHash } from 'node:crypto'
import {
  prisma,
  lockMemberInvoicePayments,
  lockPlatformInvoicePayments,
  Prisma,
} from '@stuvin/db'
import { Money, CurrencyMismatchError } from './money.ts'
import { buildRefundKey } from './idempotency.ts'

export class RefundExceedsPaymentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RefundExceedsPaymentError'
  }
}
export class PaymentNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentNotFoundError'
  }
}
export class RefundRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'RefundRequestError'
  }
}
export interface RequestMemberRefundInput {
  organizationId: string
  paymentId: string
  amount: Money
  reason?: string
  requestedBy: string
  businessRequestId: string
  approvedBy?: string
}
export interface RequestPlatformRefundInput {
  platformPaymentId: string
  amount: Money
  reason?: string
  requestedBy: string
  businessRequestId: string
}
function intent(
  input: RequestPlatformRefundInput | RequestMemberRefundInput,
  paymentId: string,
  domain: 'MEMBER' | 'PLATFORM',
) {
  if (!input.amount.amount.isFinite() || input.amount.amount.lte(0))
    throw new RefundRequestError(
      'INVALID_REFUND_AMOUNT',
      'Refund amount must be finite and positive',
    )
  if (
    !paymentId?.trim() ||
    !input.businessRequestId?.trim() ||
    !input.requestedBy?.trim()
  )
    throw new RefundRequestError(
      'INVALID_REFUND_REQUEST',
      'Payment, business request and actor are required',
    )
  if (
    input.reason !== undefined &&
    (typeof input.reason !== 'string' || input.reason.length > 2000)
  )
    throw new RefundRequestError(
      'INVALID_REFUND_REQUEST',
      'Refund reason must be at most 2000 characters',
    )
  const approvedBy = 'approvedBy' in input ? input.approvedBy : undefined
  if (approvedBy !== undefined && !approvedBy.trim())
    throw new RefundRequestError(
      'INVALID_REFUND_REQUEST',
      'Approval actor must not be empty',
    )
  const key = buildRefundKey(paymentId, input.businessRequestId)
  if (key.length > 255)
    throw new RefundRequestError(
      'INVALID_REFUND_REQUEST',
      'Refund operation key is too long',
    )
  const request = {
    domain,
    paymentId,
    amount: input.amount.amount.toString(),
    currency: input.amount.currency,
    requestedBy: input.requestedBy,
    reason: input.reason?.trim() || null,
    approvedBy: approvedBy ?? null,
  }
  return {
    ...request,
    key,
    requestHash: createHash('sha256')
      .update(JSON.stringify(request))
      .digest('hex'),
  }
}
type Intent = ReturnType<typeof intent>
function assertReplay(
  existing: {
    amount: Prisma.Decimal
    currency: string
    requestedBy: string | null
    reason: string | null
    metadata: Prisma.JsonValue
    approvedBy?: string | null
  },
  request: Intent,
) {
  const metadata =
    existing.metadata &&
    typeof existing.metadata === 'object' &&
    !Array.isArray(existing.metadata)
      ? existing.metadata
      : null
  if (
    !existing.amount.equals(request.amount) ||
    existing.currency !== request.currency ||
    existing.requestedBy !== request.requestedBy ||
    existing.reason !== request.reason ||
    (existing.approvedBy ?? null) !== request.approvedBy ||
    (typeof metadata?.refundRequestHash === 'string' &&
      metadata.refundRequestHash !== request.requestHash)
  )
    throw new RefundRequestError(
      'REFUND_IDEMPOTENCY_CONFLICT',
      'Refund operation key was already used for another intent',
    )
}
function assertBalance(
  refunds: { amount: Prisma.Decimal; currency: string }[],
  currency: string,
  captured: Prisma.Decimal,
  requested: Money,
  returned: Prisma.Decimal = new Prisma.Decimal(0),
) {
  if (!captured.isFinite() || captured.lte(0))
    throw new RefundRequestError(
      'REFUND_PAYMENT_NOT_SETTLED',
      'A positive captured payment is required',
    )
  let reserved = Money.zero(currency)
  for (const refund of refunds) {
    if (
      refund.currency !== currency ||
      !refund.amount.isFinite() ||
      refund.amount.lte(0)
    )
      throw new RefundRequestError(
        'REFUND_BALANCE_REVIEW_REQUIRED',
        'Existing refund evidence needs reconciliation',
      )
    reserved = reserved.add(new Money(refund.amount, currency))
  }
  if (!returned.isFinite() || returned.lt(0) || returned.gt(reserved.amount))
    throw new RefundRequestError('REFUND_BALANCE_REVIEW_REQUIRED', 'Returned refund evidence needs reconciliation')
  const total = reserved.add(requested).subtract(new Money(returned, currency)),
    payment = new Money(captured, currency)
  if (total.greaterThan(payment))
    throw new RefundExceedsPaymentError(
      'Total refunded (' +
        total.format() +
        ') would exceed original payment (' +
        payment.format() +
        ')',
    )
}
/** Reserves captured money; REQUESTED does not prove that a provider transferred funds. */
export class RefundService {
  constructor(private readonly db: typeof prisma = prisma) {}
  async requestMemberRefund(input: RequestMemberRefundInput) {
    const request = intent(input, input.paymentId, 'MEMBER'),
      { organizationId, paymentId } = input
    if (!organizationId?.trim())
      throw new RefundRequestError(
        'INVALID_REFUND_REQUEST',
        'Studio is required',
      )
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`
      const initial = await tx.payment.findFirst({
        where: { id: paymentId, organizationId },
        select: { invoiceId: true },
      })
      if (!initial)
        throw new PaymentNotFoundError('Payment not found in this studio')
      if (!initial.invoiceId)
        throw new RefundRequestError(
          'REFUND_INVOICE_REQUIRED',
          'Payment currency and obligation require an invoice',
        )
      // Serialize the persisted intent before balance locks. Replays need no financial mutation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':member-refund:' + request.key}, 0))`
      const existing = await tx.refund.findUnique({
        where: { idempotencyKey: request.key },
      })
      if (existing) {
        if (
          existing.organizationId !== organizationId ||
          existing.paymentId !== paymentId
        )
          throw new RefundRequestError(
            'REFUND_IDEMPOTENCY_CONFLICT',
            'Refund operation key belongs to another payment',
          )
        assertReplay(existing, request)
        return { refund: existing, isDuplicate: true }
      }
      if (
        !(await lockMemberInvoicePayments(
          tx,
          organizationId,
          initial.invoiceId,
        ))
      )
        throw new PaymentNotFoundError(
          'Payment invoice not found in this studio',
        )
      const payment = await tx.payment.findFirst({
        where: { id: paymentId, organizationId, invoiceId: initial.invoiceId },
        include: {
          invoice: true,
          refunds: {
            where: { status: { in: ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] } },
            include: { returns: { where: { organizationId } } },
          },
        },
      })
      if (
        !payment?.invoice ||
        payment.invoice.organizationId !== organizationId
      )
        throw new PaymentNotFoundError('Payment not found in this studio')
      if (
        payment.status !== 'COMPLETED' ||
        payment.invoice.status === 'REFUNDED'
      )
        throw new RefundRequestError(
          'REFUND_PAYMENT_NOT_SETTLED',
          'Payment is already refunded or requires reconciliation',
        )
      const currency = payment.invoice.currency.toUpperCase()
      if (input.amount.currency !== currency)
        throw new CurrencyMismatchError(
          'Refund currency does not match the payment invoice',
        )
      const returned = payment.refunds.reduce((sum, refund) => sum.add(refund.returns.reduce((total, record) => total.add(record.amount), new Prisma.Decimal(0))), new Prisma.Decimal(0))
      assertBalance(payment.refunds, currency, payment.amount, input.amount, returned)
      const refund = await tx.refund.create({
        data: {
          organizationId,
          paymentId,
          amount: input.amount.amount,
          currency,
          status: 'REQUESTED',
          provider: payment.provider,
          idempotencyKey: request.key,
          requestedBy: request.requestedBy,
          approvedBy: request.approvedBy,
          reason: request.reason,
          metadata: { refundRequestHash: request.requestHash },
        },
      })
      return { refund, isDuplicate: false }
    })
  }
  /** Domain B requires a privileged platform client; member commerce tables are never queried. */
  async requestPlatformRefund(input: RequestPlatformRefundInput) {
    const request = intent(input, input.platformPaymentId, 'PLATFORM'),
      paymentId = input.platformPaymentId
    return this.db.$transaction(async (tx) => {
      const initial = await tx.platformPayment.findUnique({
        where: { id: paymentId },
        select: { invoiceId: true },
      })
      if (!initial) throw new PaymentNotFoundError('Platform payment not found')
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'platform-refund:' + request.key}, 0))`
      const existing = await tx.platformRefund.findUnique({
        where: { idempotencyKey: request.key },
      })
      if (existing) {
        if (existing.platformPaymentId !== paymentId)
          throw new RefundRequestError(
            'REFUND_IDEMPOTENCY_CONFLICT',
            'Refund operation key belongs to another payment',
          )
        assertReplay(existing, request)
        return { platformRefund: existing, isDuplicate: true }
      }
      if (!(await lockPlatformInvoicePayments(tx, initial.invoiceId)))
        throw new PaymentNotFoundError('Platform payment not found')
      const payment = await tx.platformPayment.findUnique({
        where: { id: paymentId },
        include: {
          invoice: true,
          refunds: {
            where: { status: { in: ['REQUESTED', 'PROCESSING', 'SUCCEEDED'] } },
          },
        },
      })
      if (!payment || payment.invoiceId !== initial.invoiceId)
        throw new PaymentNotFoundError('Platform payment binding changed')
      if (payment.invoice.status === 'REFUNDED')
        throw new RefundRequestError(
          'REFUND_PAYMENT_NOT_SETTLED',
          'Platform invoice is already refunded',
        )
      const currency = payment.currency.toUpperCase()
      if (payment.invoice.currency.toUpperCase() !== currency)
        throw new RefundRequestError(
          'REFUND_BALANCE_REVIEW_REQUIRED',
          'Platform payment currency differs from its invoice',
        )
      if (input.amount.currency !== currency)
        throw new CurrencyMismatchError(
          'Refund currency does not match the platform payment',
        )
      assertBalance(payment.refunds, currency, payment.amount, input.amount)
      const platformRefund = await tx.platformRefund.create({
        data: {
          platformPaymentId: paymentId,
          amount: input.amount.amount,
          currency,
          status: 'REQUESTED',
          provider: payment.provider,
          idempotencyKey: request.key,
          requestedBy: request.requestedBy,
          reason: request.reason,
          metadata: { refundRequestHash: request.requestHash },
        },
      })
      return { platformRefund, isDuplicate: false }
    })
  }
}
