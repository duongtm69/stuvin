import { checkPermission } from '@stuvin/auth'
import type { Prisma } from '@stuvin/db'
import { z } from 'zod'
import { requireClassCheckoutReviewAccess } from './checkout-review-access.ts'
import { ClassCheckoutReviewError } from './paid-checkout-fulfillment.ts'
import { getClassInvoiceFulfillmentProjection } from './invoice-fulfillment-projection.ts'

const cursorSchema = z.object({ organizationId: z.string(), status: z.enum(['OPEN', 'RESOLVED', 'ALL']), openedAt: z.string().datetime(), id: z.string().min(1).max(200) }).strict()
const listSchema = z.object({ status: z.enum(['OPEN', 'RESOLVED', 'ALL']).default('OPEN'), limit: z.coerce.number().int().min(1).max(50).default(20), cursor: z.string().min(1).max(2048).optional() }).strict()
export async function listClassCheckoutReviews(tx: Prisma.TransactionClient, organizationId: string, actorUserId: string, input: z.input<typeof listSchema>) {
  await requireClassCheckoutReviewAccess(tx, organizationId, actorUserId, 'finance.read')
  const query = listSchema.parse(input)
  let cursor: z.infer<typeof cursorSchema> | undefined
  if (query.cursor) {
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(query.cursor)) throw new Error('Invalid cursor')
      cursor = cursorSchema.parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')))
      if (cursor.organizationId !== organizationId || cursor.status !== query.status) throw new Error('Cursor scope mismatch')
    } catch { throw new ClassCheckoutReviewError('CLASS_REVIEW_CURSOR_INVALID', 400, 'The queue cursor is invalid for this studio or filter.') }
  }
  const rows = await tx.classCheckoutReviewCase.findMany({
    where: { organizationId, ...(query.status !== 'ALL' ? { status: query.status } : {}), ...(cursor ? { OR: [{ openedAt: { lt: new Date(cursor.openedAt) } }, { openedAt: new Date(cursor.openedAt), id: { lt: cursor.id } }] } : {}) },
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: query.limit + 1,
    include: { invoice: { select: { paymentCode: true, amount: true, currency: true, status: true, customerProfileId: true } }, checkout: { select: { classScheduleId: true, classSessionId: true } } },
  })
  const page = rows.slice(0, query.limit), last = page.at(-1)
  const [customers, schedules] = await Promise.all([
    tx.customerProfile.findMany({ where: { organizationId, id: { in: page.flatMap(r => r.invoice.customerProfileId ? [r.invoice.customerProfileId] : []) } }, select: { id: true, fullName: true } }),
    tx.classSchedule.findMany({ where: { organizationId, id: { in: page.flatMap(r => r.checkout.classScheduleId ? [r.checkout.classScheduleId] : []) } }, select: { id: true, name: true } }),
  ])
  return { items: page.map(row => ({ id: row.id, invoiceId: row.invoiceId, checkoutSessionId: row.checkoutSessionId, status: row.status, reason: row.reason, initialReason: row.initialReason, version: row.version, openedAt: row.openedAt.toISOString(), updatedAt: row.updatedAt.toISOString(), paymentCode: row.invoice.paymentCode, amountExact: row.invoice.amount.toString(), currency: row.invoice.currency, invoiceStatus: row.invoice.status, customerName: customers.find(c => c.id === row.invoice.customerProfileId)?.fullName ?? null, className: schedules.find(c => c.id === row.checkout.classScheduleId)?.name ?? null })), nextCursor: rows.length > query.limit && last ? Buffer.from(JSON.stringify({ organizationId, status: query.status, openedAt: last.openedAt.toISOString(), id: last.id })).toString('base64url') : null }
}

export async function getClassCheckoutReview(tx: Prisma.TransactionClient, organizationId: string, actorUserId: string, caseId: string, input: { beforeVersion?: number } = {}) {
  await requireClassCheckoutReviewAccess(tx, organizationId, actorUserId, 'finance.read')
  z.string().min(1).max(200).parse(caseId)
  const beforeVersion = input.beforeVersion === undefined ? undefined : z.number().int().min(2).max(2147483647).parse(input.beforeVersion)
  const row = await tx.classCheckoutReviewCase.findFirst({ where: { id: caseId, organizationId }, include: { invoice: true, checkout: true } })
  if (!row) throw new ClassCheckoutReviewError('CLASS_REVIEW_NOT_FOUND', 404, 'Review case not found.')
  const [customer, schedule, occurrence, payments, receipts, refunds, history, canWrite] = await Promise.all([
    row.invoice.customerProfileId ? tx.customerProfile.findFirst({ where: { id: row.invoice.customerProfileId, organizationId }, select: { id: true, fullName: true, status: true, deletedAt: true } }) : null,
    row.checkout.classScheduleId ? tx.classSchedule.findFirst({ where: { id: row.checkout.classScheduleId, organizationId }, select: { id: true, name: true } }) : null,
    row.checkout.classSessionId ? tx.classSession.findFirst({ where: { id: row.checkout.classSessionId, organizationId }, select: { id: true, startsAt: true, endsAt: true, status: true } }) : null,
    tx.payment.findMany({ where: { organizationId, invoiceId: row.invoiceId }, select: { id: true, amount: true, provider: true, status: true, externalTransactionId: true, receivedAt: true }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] }),
    tx.paymentTransaction.findMany({ where: { organizationId, invoiceId: row.invoiceId }, select: { id: true, amount: true, currency: true, provider: true, externalTransactionId: true, outcome: true, receivedAt: true }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] }),
    tx.refund.findMany({ where: { organizationId, payment: { organizationId, invoiceId: row.invoiceId } }, select: { id: true, amount: true, currency: true, status: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    tx.classCheckoutReviewCommand.findMany({ where: { organizationId, caseId, ...(beforeVersion ? { resultVersion: { lt: beforeVersion } } : {}) }, orderBy: { resultVersion: 'desc' }, take: 21, include: { actor: { select: { name: true } } } }),
    checkPermission(actorUserId, organizationId, 'finance.write', tx),
  ])
  const projection = row.invoice.customerProfileId ? await getClassInvoiceFulfillmentProjection(tx, { organizationId, customerProfileId: row.invoice.customerProfileId, invoiceId: row.invoiceId }) : null
  const commands = history.slice(0, 20), last = commands.at(-1)
  return {
    review: { id: row.id, invoiceId: row.invoiceId, checkoutSessionId: row.checkoutSessionId, status: row.status, initialReason: row.initialReason, reason: row.reason, version: row.version, openedAt: row.openedAt.toISOString(), updatedAt: row.updatedAt.toISOString(), resolvedAt: row.resolvedAt?.toISOString() ?? null, resolvedByUserId: row.resolvedByUserId, enrollmentId: row.enrollmentId },
    invoice: { id: row.invoice.id, paymentCode: row.invoice.paymentCode, amountExact: row.invoice.amount.toString(), currency: row.invoice.currency, status: row.invoice.status, paidAt: row.invoice.paidAt?.toISOString() ?? null },
    checkout: { id: row.checkout.id, status: row.checkout.status, classSessionId: row.checkout.classSessionId, classScheduleId: row.checkout.classScheduleId },
    customer: customer ? { id: customer.id, fullName: customer.fullName, active: customer.status === 'ACTIVE' && !customer.deletedAt } : null,
    className: schedule?.name ?? null, occurrence: occurrence ? { id: occurrence.id, startsAt: occurrence.startsAt.toISOString(), endsAt: occurrence.endsAt.toISOString(), status: occurrence.status } : null,
    fulfillment: projection?.fulfillment ?? null,
    payments: payments.map(p => ({ id: p.id, amountExact: p.amount.toString(), provider: p.provider, status: p.status, externalTransactionId: p.externalTransactionId, receivedAt: p.receivedAt.toISOString() })),
    receipts: receipts.map(p => ({ id: p.id, amountExact: p.amount.toString(), currency: p.currency, provider: p.provider, externalTransactionId: p.externalTransactionId, outcome: p.outcome, receivedAt: p.receivedAt.toISOString() })),
    refunds: refunds.map(r => ({ id: r.id, amountExact: r.amount.toString(), currency: r.currency, status: r.status, createdAt: r.createdAt.toISOString() })),
    history: { items: commands.map(c => ({ id: c.id, actorUserId: c.actorUserId, actorName: c.actor.name, note: c.note, expectedVersion: c.expectedVersion, resultVersion: c.resultVersion, outcome: c.outcome, reason: c.reason, enrollmentId: c.enrollmentId, createdAt: c.createdAt.toISOString() })), nextBeforeVersion: history.length > 20 && last ? last.resultVersion : null },
    actions: { canRetry: row.status === 'OPEN' && canWrite },
  }
}

/** Read-only recovery of an uncertain response; never reruns enrollment or requires finance.write. */
export async function getClassCheckoutReviewCommand(tx: Prisma.TransactionClient, organizationId: string, actorUserId: string, caseId: string, commandKey: string) {
  await requireClassCheckoutReviewAccess(tx, organizationId, actorUserId, 'finance.read')
  z.string().min(1).max(200).parse(caseId); z.string().regex(/^[A-Za-z0-9:_-]{8,100}$/).parse(commandKey)
  const command = await tx.classCheckoutReviewCommand.findFirst({ where: { organizationId, caseId, commandKey } })
  if (!command) throw new ClassCheckoutReviewError('CLASS_REVIEW_COMMAND_NOT_FOUND', 404, 'The decision has not been found. Its outcome may still be pending.')
  return { commandId: command.id, caseId, commandKey: command.commandKey, actorUserId: command.actorUserId, note: command.note, expectedVersion: command.expectedVersion, version: command.resultVersion, outcome: command.outcome, reason: command.reason, enrollmentId: command.enrollmentId, createdAt: command.createdAt.toISOString() }
}
