import { Prisma, type ClaimedOutboxEvent, type PrismaClient, withTenantContext } from '@stuvin/db'
import { CLASS_CHECKOUT_FULFILLMENT_EVENT, CLASS_CHECKOUT_REVIEW_EVENT, fulfillSettledClassInvoice } from '@stuvin/class'

function eventPayload(event: ClaimedOutboxEvent): Record<string, unknown> {
  if (!event.payload || typeof event.payload !== 'object' || Array.isArray(event.payload)) throw new Error('CLASS_FULFILLMENT_INVALID_ENVELOPE')
  return event.payload as Record<string, unknown>
}

/** Replay the durable command under the tenant role; an envelope is never settlement authority. */
export async function processClassPaymentFulfillment(event: ClaimedOutboxEvent) {
  const payload = eventPayload(event)
  const org = event.organizationId, invoiceId = payload.invoiceId, paymentId = payload.paymentId
  if (!org || !payload || payload.organizationId !== org || typeof invoiceId !== 'string'
    || (event.eventType === 'PAYMENT_CONFIRMED' && (typeof paymentId !== 'string' || event.aggregateType !== 'PAYMENT' || event.aggregateId !== paymentId))
    || (event.eventType === CLASS_CHECKOUT_FULFILLMENT_EVENT && (typeof payload.checkoutSessionId !== 'string' || event.aggregateType !== 'CHECKOUT_SESSION' || event.aggregateId !== payload.checkoutSessionId))
    || !['PAYMENT_CONFIRMED', CLASS_CHECKOUT_FULFILLMENT_EVENT].includes(event.eventType)) throw new Error('CLASS_FULFILLMENT_INVALID_ENVELOPE')
  return withTenantContext(org, async tx => {
    if (typeof paymentId === 'string' && !await tx.payment.findFirst({ where: { id: paymentId, invoiceId, organizationId: org } })) throw new Error('CLASS_FULFILLMENT_PAYMENT_ENVELOPE_CONFLICT')
    if (event.eventType === CLASS_CHECKOUT_FULFILLMENT_EVENT && !await tx.onlineCheckoutSession.findFirst({ where: { id: event.aggregateId!, invoiceId, organizationId: org, sessionType: 'CLASS_ENROLLMENT' } })) throw new Error('CLASS_FULFILLMENT_CHECKOUT_ENVELOPE_CONFLICT')
    return fulfillSettledClassInvoice(tx, { organizationId: org, invoiceId, ...(typeof paymentId === 'string' ? { paymentId } : {}) })
  })
}

/** The existing staff notification inbox exposes a durable, scoped review alert. */
export async function processClassFulfillmentReview(event: ClaimedOutboxEvent) {
  const payload = eventPayload(event), org = event.organizationId
  if (!payload || payload.organizationId !== org || event.eventType !== CLASS_CHECKOUT_REVIEW_EVENT || event.aggregateType !== 'CHECKOUT_SESSION'
    || typeof payload.checkoutSessionId !== 'string' || event.aggregateId !== payload.checkoutSessionId || typeof payload.invoiceId !== 'string' || typeof payload.reason !== 'string') throw new Error('CLASS_REVIEW_INVALID_ENVELOPE')
  const { checkoutSessionId, invoiceId, reason } = payload as { checkoutSessionId: string; invoiceId: string; reason: string }
  await withTenantContext(org, async tx => {
    const checkout = await tx.onlineCheckoutSession.findFirst({ where: { id: checkoutSessionId, organizationId: org, invoiceId, sessionType: 'CLASS_ENROLLMENT' } })
    const carriesCase = payload.reviewCaseId !== undefined || payload.reviewVersion !== undefined
    if (carriesCase && (typeof payload.reviewCaseId !== 'string' || typeof payload.reviewVersion !== 'number' || !Number.isSafeInteger(payload.reviewVersion) || payload.reviewVersion < 1)) throw new Error('CLASS_REVIEW_INVALID_ENVELOPE')
    const audit = await tx.auditLogBusiness.findFirst({ where: {
      organizationId: org, entity: 'OnlineCheckoutSession', entityId: checkoutSessionId, action: 'CLASS_CHECKOUT_FULFILLMENT_REVIEW_REQUIRED',
      ...(carriesCase ? { AND: [
        { metadata: { path: ['reviewCaseId'], equals: payload.reviewCaseId as string } },
        { metadata: { path: ['reviewVersion'], equals: payload.reviewVersion as number } },
      ] } : {}),
    } })
    const evidence = audit?.metadata as Record<string, unknown> | undefined
    if (!checkout || !audit || evidence?.reason !== reason || evidence?.invoiceId !== invoiceId) throw new Error('CLASS_REVIEW_EVIDENCE_CONFLICT')
    const reviewCase = await tx.classCheckoutReviewCase.findUnique({ where: { organizationId_checkoutSessionId: { organizationId: org, checkoutSessionId } } })
    if (carriesCase && (!reviewCase || reviewCase.id !== payload.reviewCaseId || reviewCase.invoiceId !== invoiceId)) throw new Error('CLASS_REVIEW_EVIDENCE_CONFLICT')
    // A delayed alert must not resurrect a closed case or notify for a superseded version.
    if (reviewCase && (reviewCase.status !== 'OPEN' || reviewCase.version !== (carriesCase ? payload.reviewVersion : 1))) return
    if (reviewCase && reviewCase.reason !== reason) throw new Error('CLASS_REVIEW_EVIDENCE_CONFLICT')
    const recipients = await tx.membership.findMany({ where: { organizationId: org, role: 'ADMIN', deletedAt: null, user: { disabledAt: null } }, select: { userId: true } })
    if (!recipients.length) throw new Error('CLASS_REVIEW_RECIPIENT_UNAVAILABLE')
    const explanations: Record<string, string> = {
      AMBIGUOUS_CHECKOUT_INVOICE: 'Một hóa đơn liên kết nhiều phiên đặt lớp.',
      MISSING_CLASS_OCCURRENCE: 'Thiếu thông tin buổi học.',
      CHECKOUT_TERMINAL_STATE: 'Phiên đặt lớp đã bị hủy hoặc chuyển sang trạng thái cần xử lý.',
      INVOICE_NOT_SETTLED: 'Hóa đơn chưa có trạng thái thanh toán phù hợp.',
      COMMERCIAL_SNAPSHOT_CONFLICT: 'Thông tin người học, lớp, số tiền hoặc tiền tệ không khớp điều kiện đã chốt.',
      CUSTOMER_NOT_ACTIVE: 'Hồ sơ người học không còn hoạt động.',
      SETTLEMENT_EVIDENCE_CONFLICT: 'Các khoản thanh toán không khớp nghĩa vụ của hóa đơn.',
      PAYMENT_REFUND_PENDING_OR_COMPLETED: 'Khoản thanh toán đã có yêu cầu hoàn tiền hoặc đã được hoàn tiền.',
      UNSUPPORTED_SETTLEMENT_PROVIDER: 'Nguồn thanh toán cần xác minh trước khi cấp chỗ.',
      BANK_RECEIPT_EVIDENCE_CONFLICT: 'Chứng từ ngân hàng không khớp khoản thanh toán.',
      CLASS_NOT_BOOKABLE: 'Lớp hoặc buổi học đã hủy, kết thúc hoặc không còn khả dụng.',
      CUSTOMER_ALREADY_BOOKED: 'Người học đã có đăng ký ở buổi học này.',
      CLASS_CAPACITY_EXCEEDED: 'Buổi học đã hết chỗ sau thời gian giữ chỗ.',
    }
    if (!explanations[reason]) throw new Error('CLASS_REVIEW_UNKNOWN_REASON')
    const invoice = await tx.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId: org } })
    await tx.notification.createMany({ data: recipients.map(({ userId }) => ({
      organizationId: org, recipientUserId: userId, type: 'CLASS_PAYMENT_REVIEW_REQUIRED',
      title: 'STUVIN: Thanh toán lớp cần đối soát',
      body: `Cần đối soát thanh toán hóa đơn ${invoice.paymentCode}: ${explanations[reason]} Đặt lớp chưa được hoàn tất. Vui lòng đối chiếu chứng từ và xử lý đặt lớp cho khách.`,
      data: { invoiceId, checkoutSessionId, reason, ...(reviewCase ? { reviewCaseId: reviewCase.id, reviewVersion: reviewCase.version, href: `/finance?tab=reviews&reviewCaseId=${encodeURIComponent(reviewCase.id)}` } : {}) }, sourceEventId: event.id, sourceEventType: event.eventType,
      idempotencyKey: `class-review:${checkoutSessionId}:${userId}${reviewCase && reviewCase.version > 1 ? `:v${reviewCase.version}` : ''}`,
    })), skipDuplicates: true })
  })
}

/** Backfill commands for old paid checkouts, even when a legacy consumer already ACKed payment. */
export async function enqueuePaidClassCheckoutRecovery(
  discoveryDb: PrismaClient,
  options: { organizationId?: string; batchSize?: number } = {},
) {
  const limit = Math.min(Math.max(options.batchSize ?? 100, 1), 500)
  const scoped = options.organizationId ? Prisma.sql`AND s."organizationId"=${options.organizationId}` : Prisma.empty
  const candidates = await discoveryDb.$queryRaw<Array<{ id: string; organizationId: string; invoiceId: string }>>(Prisma.sql`
    SELECT s.id,s."organizationId",s."invoiceId" FROM online_checkout_sessions s
    JOIN invoices i ON i.id=s."invoiceId" AND i."organizationId"=s."organizationId"
    WHERE s."sessionType"='CLASS_ENROLLMENT' AND s.status IN ('HELD','EXPIRED','FAILED','CANCELLED')
      AND i.status='PAID' AND i.amount>0
      AND NOT EXISTS(SELECT 1 FROM outbox_events o WHERE o."organizationId"=s."organizationId" AND o."idempotencyKey"='class-checkout-settlement:'||s.id)
      ${scoped} ORDER BY i."paidAt" ASC NULLS LAST,s.id ASC LIMIT ${limit}
  `)
  const stats = { scanned: candidates.length, enqueued: 0, skipped: 0, errors: 0 }
  for (const candidate of candidates) {
    try {
      const created = await withTenantContext(candidate.organizationId, async tx => {
        const checkout = await tx.onlineCheckoutSession.findFirst({ where: { id: candidate.id, organizationId: candidate.organizationId, invoiceId: candidate.invoiceId, sessionType: 'CLASS_ENROLLMENT', status: { in: ['HELD', 'EXPIRED', 'FAILED', 'CANCELLED'] } } })
        const invoice = await tx.invoice.findFirst({ where: { id: candidate.invoiceId, organizationId: candidate.organizationId, status: 'PAID', amount: { gt: 0 } } })
        if (!checkout || !invoice) return 0
        const inserted = await tx.outboxEvent.createMany({ data: [{
          organizationId: candidate.organizationId, eventType: CLASS_CHECKOUT_FULFILLMENT_EVENT, aggregateType: 'CHECKOUT_SESSION', aggregateId: checkout.id,
          idempotencyKey: `class-checkout-settlement:${checkout.id}`,
          payload: { organizationId: candidate.organizationId, checkoutSessionId: checkout.id, invoiceId: invoice.id },
        }], skipDuplicates: true })
        return inserted.count
      })
      if (created) stats.enqueued++; else stats.skipped++
    } catch {
      stats.errors++
      console.error('[class-fulfillment] Could not persist recovery command', candidate.id)
    }
  }
  return stats
}
