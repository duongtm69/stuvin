import { Prisma, withTenantContext, type ClaimedOutboxEvent, type PrismaClient } from '@stuvin/db'
import { settleExactBankReceipt, markBankReceiptSettlementReview } from '@stuvin/finance'

function payloadOf(event: ClaimedOutboxEvent) {
  const payload = event.payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('BANK_RECEIPT_INVALID_ENVELOPE')
  return payload as Record<string, unknown>
}

export async function processBankReceiptRecorded(event: ClaimedOutboxEvent) {
  const payload = payloadOf(event), org = event.organizationId
  if (!org || event.eventType !== 'billing.bank_receipt_recorded' || event.aggregateType !== 'BANK_RECEIPT'
    || typeof payload.bankReceiptId !== 'string' || payload.bankReceiptId !== event.aggregateId || typeof payload.proofHash !== 'string'
    || typeof payload.transactionId !== 'string' || payload.provider !== 'SEPAY' || typeof payload.amount !== 'string' || payload.currency !== 'VND') throw new Error('BANK_RECEIPT_INVALID_ENVELOPE')
  await withTenantContext(org, async tx => {
    const receipt = await tx.bankReceipt.findFirst({ where: { id: payload.bankReceiptId as string, organizationId: org } })
    if (!receipt || receipt.proofHash !== payload.proofHash || receipt.transactionId !== payload.transactionId
      || receipt.amount.toFixed(4) !== payload.amount || receipt.currency !== payload.currency) throw new Error('BANK_RECEIPT_ENVELOPE_CONFLICT')
    await settleExactBankReceipt(tx, org, receipt.id, receipt.proofHash)
  })
}

export async function markBankReceiptRecoveryExhausted(event: ClaimedOutboxEvent) {
  const payload = payloadOf(event), org = event.organizationId
  if (!org || event.eventType !== 'billing.bank_receipt_recorded' || event.aggregateType !== 'BANK_RECEIPT'
    || typeof payload.bankReceiptId !== 'string' || payload.bankReceiptId !== event.aggregateId) return
  await withTenantContext(org, async tx => {
    const receipt = await tx.bankReceipt.findFirst({ where: { id: event.aggregateId!, organizationId: org } })
    if (!receipt || receipt.proofHash !== payload.proofHash || receipt.transactionId !== payload.transactionId
      || receipt.amount.toFixed(4) !== payload.amount || receipt.currency !== payload.currency || payload.provider !== 'SEPAY') return
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${receipt.externalTransactionId}`},0))`
    await markBankReceiptSettlementReview(tx, receipt, 'BANK_SETTLEMENT_RETRY_EXHAUSTED')
  })
}

export async function processBankReceiptReview(event: ClaimedOutboxEvent) {
  const payload = payloadOf(event), org = event.organizationId
  if (!org || payload.organizationId !== org || event.eventType !== 'billing.bank_receipt_review_required'
    || event.aggregateType !== 'BANK_RECEIPT_REVIEW' || typeof payload.reviewId !== 'string' || event.aggregateId !== payload.reviewId) throw new Error('BANK_REVIEW_INVALID_ENVELOPE')
  await withTenantContext(org, async tx => {
    const review = await tx.bankReceiptReview.findFirst({ where: { id: payload.reviewId as string, organizationId: org } })
    if (!review || review.proofHash !== payload.proofHash) throw new Error('BANK_REVIEW_ENVELOPE_CONFLICT')
    const recipients = await tx.membership.findMany({ where: { organizationId: org, role: 'ADMIN', deletedAt: null, user: { disabledAt: null } }, select: { userId: true } })
    if (!recipients.length) throw new Error('BANK_REVIEW_RECIPIENT_UNAVAILABLE')
    await tx.notification.createMany({ data: recipients.map(({ userId }) => ({ organizationId: org, recipientUserId: userId,
      type: 'BANK_TRANSFER_REVIEW_REQUIRED', title: 'STUVIN: Chuyển khoản cần đối soát',
      body: `Giao dịch ngân hàng ${review.externalTransactionId} cần được đối soát trước khi phân bổ hoặc yêu cầu thanh toán thêm.`,
      sourceEventId: event.id, sourceEventType: event.eventType, idempotencyKey: `bank-review:${review.id}:${userId}`,
      data: { reviewId: review.id, bankReceiptId: review.bankReceiptId, reason: review.reason, href: '/finance?tab=bank-receipts' },
    })), skipDuplicates: true })
  })
}

/** Repairs exact-receipt commands ACKed by the pre-recovery consumer, with one durable repair identity. */
export async function enqueueBankReceiptSettlementRecovery(discoveryDb: PrismaClient, options: { organizationId?: string | string[]; batchSize?: number } = {}) {
  const orgs = options.organizationId ? (Array.isArray(options.organizationId) ? options.organizationId : [options.organizationId]) : null
  if (orgs?.length === 0) return { scanned: 0, enqueued: 0 }
  const limit = Math.max(1,Math.min(options.batchSize ?? 100,500))
  const candidates = await discoveryDb.$queryRaw<Array<{ id: string; organizationId: string }>>(Prisma.sql`
    SELECT b.id,b."organizationId" FROM bank_receipts b JOIN payment_transactions r ON r.id=b."transactionId" AND r."organizationId"=b."organizationId"
    WHERE r.outcome='EXACT' AND r."invoiceId" IS NOT NULL ${orgs ? Prisma.sql`AND b."organizationId" IN (${Prisma.join(orgs)})` : Prisma.empty}
      AND NOT EXISTS(SELECT 1 FROM payments p WHERE p."organizationId"=b."organizationId" AND p.provider=b.provider AND p."externalTransactionId"=b."externalTransactionId")
      AND NOT EXISTS(SELECT 1 FROM bank_receipt_reviews x WHERE x."organizationId"=b."organizationId" AND x."externalTransactionId"=b."externalTransactionId")
      AND NOT EXISTS(SELECT 1 FROM outbox_events o WHERE o."organizationId"=b."organizationId" AND o."idempotencyKey"='bank-exact-recovery:'||b.id||':v1')
      AND NOT EXISTS(SELECT 1 FROM outbox_events o WHERE o."organizationId"=b."organizationId" AND o."idempotencyKey"='bank-receipt:'||b.provider::text||':'||b."externalTransactionId" AND o.status<>'PROCESSED')
    ORDER BY b."recordedAt",b.id LIMIT ${limit}`)
  let enqueued = 0
  for (const candidate of candidates) await withTenantContext(candidate.organizationId, async tx => {
    const receipt = await tx.bankReceipt.findFirst({ where: { id: candidate.id, organizationId: candidate.organizationId } })
    if (!receipt || await tx.bankReceiptReview.findFirst({ where: { organizationId: candidate.organizationId, externalTransactionId: receipt.externalTransactionId } })
      || await tx.payment.findFirst({ where: { organizationId: candidate.organizationId, provider: receipt.provider, externalTransactionId: receipt.externalTransactionId } })) return
    const created = await tx.outboxEvent.createMany({ data: [{ organizationId: candidate.organizationId, eventType: 'billing.bank_receipt_recorded', aggregateType: 'BANK_RECEIPT', aggregateId: receipt.id,
      idempotencyKey: `bank-exact-recovery:${receipt.id}:v1`, payload: { bankReceiptId: receipt.id, transactionId: receipt.transactionId,
        amount: receipt.amount.toFixed(4), currency: receipt.currency, provider: receipt.provider, proofHash: receipt.proofHash } }], skipDuplicates: true })
    enqueued += created.count
  })
  return { scanned: candidates.length, enqueued }
}
