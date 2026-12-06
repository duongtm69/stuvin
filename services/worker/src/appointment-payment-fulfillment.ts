import { type ClaimedOutboxEvent, withTenantContext } from '@stuvin/db'
import { readVerifiedAppointmentCheckoutContract } from '@stuvin/finance/appointment-checkout-contract'
import { readAppointmentPaymentEvidence } from '@stuvin/finance/appointment-payment-evidence'
import { fulfillSettledAppointment } from '@stuvin/location/paid-appointment-fulfillment'

function envelope(event: ClaimedOutboxEvent, eventType: string) {
  const value = event.payload
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('APPOINTMENT_PAYMENT_INVALID_ENVELOPE')
  const payload = value as Record<string, unknown>
  if (!event.organizationId || event.eventType !== eventType || event.aggregateType !== 'INVOICE' || payload.organizationId !== event.organizationId
    || typeof payload.invoiceId !== 'string' || payload.invoiceId !== event.aggregateId) throw new Error('APPOINTMENT_PAYMENT_INVALID_ENVELOPE')
  return { organizationId: event.organizationId, invoiceId: payload.invoiceId, payload }
}

export async function processAppointmentPaymentFulfillment(event: ClaimedOutboxEvent) {
  const { organizationId, invoiceId, payload } = envelope(event, 'appointment.payment_fulfillment')
  if (!['STUVIN_APPOINTMENT_PAYMENT_V1', 'STUVIN_APPOINTMENT_PAYMENT_V2','STUVIN_APPOINTMENT_PAYMENT_V3'].includes(String(payload.kind)) || typeof payload.appointmentId !== 'string' || typeof payload.pricingSourceId !== 'string'
    || (payload.customerProfileId !== null && typeof payload.customerProfileId !== 'string') || typeof payload.amount !== 'string' || typeof payload.currency !== 'string')
    throw new Error('APPOINTMENT_PAYMENT_INVALID_ENVELOPE')
  const nullableId = (value: unknown): value is string | null => value === null || typeof value === 'string'
  if (['STUVIN_APPOINTMENT_PAYMENT_V2','STUVIN_APPOINTMENT_PAYMENT_V3'].includes(String(payload.kind)) && (!nullableId(payload.bookingBuyerId) || !nullableId(payload.bookingParticipantId)))
    throw new Error('APPOINTMENT_PAYMENT_INVALID_ENVELOPE')
  if(payload.kind==='STUVIN_APPOINTMENT_PAYMENT_V3'&&(typeof payload.catalogQuoteId!=='string'||typeof payload.catalogQuoteHash!=='string'||!/^[a-f0-9]{64}$/.test(payload.catalogQuoteHash)))throw new Error('APPOINTMENT_PAYMENT_INVALID_QUOTE_ENVELOPE')
  return withTenantContext(organizationId, async tx => {
    const evidence = await readAppointmentPaymentEvidence(tx, organizationId, invoiceId)
    const invoice = evidence.invoice
    const commercialChanged = invoice.sourceType !== 'PACKAGE' || invoice.pricingSourceType !== 'APPOINTMENT'
      || invoice.sourceId !== payload.appointmentId || invoice.pricingSourceId !== payload.pricingSourceId
      || invoice.customerProfileId !== payload.customerProfileId || invoice.amount.toFixed(4) !== payload.amount || invoice.currency !== payload.currency
    const reason = commercialChanged ? 'COMMERCIAL_SNAPSHOT_CONFLICT'
      : !['STUVIN_APPOINTMENT_PAYMENT_V2','STUVIN_APPOINTMENT_PAYMENT_V3'].includes(String(payload.kind)) ? 'COMMERCIAL_SNAPSHOT_INCOMPLETE' : evidence.reason
    const result = reason ? { outcome: 'REVIEW_REQUIRED' as const, reason }
      : await fulfillSettledAppointment(tx, evidence.invoice, { buyerId: payload.bookingBuyerId as string | null, participantId: payload.bookingParticipantId as string | null, ...(payload.kind==='STUVIN_APPOINTMENT_PAYMENT_V3'?{quote:{id:payload.catalogQuoteId as string,hash:payload.catalogQuoteHash as string}}:{}) },
        async checkout => await readVerifiedAppointmentCheckoutContract(tx, evidence.invoice, checkout, true, 'FULFILLMENT') !== null)
    if (result.outcome !== 'REVIEW_REQUIRED') return result
    // Retain the initial observation. Retries cannot append another alert or erase received cash.
    const inserted = await tx.outboxEvent.createMany({ data: [{ organizationId, eventType: 'appointment.payment_review_required', aggregateType: 'INVOICE', aggregateId: invoiceId,
      idempotencyKey: `appointment-payment-review:${invoiceId}`, payload: { organizationId, invoiceId, reason: result.reason } }], skipDuplicates: true })
    if (inserted.count) await tx.auditLogBusiness.create({ data: { organizationId, actorId: 'system:appointment-payment', entity: 'Invoice', entityId: invoiceId,
      action: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED', metadata: { invoiceId, reason: result.reason } } })
    return result
  })
}

export async function processAppointmentPaymentReview(event: ClaimedOutboxEvent) {
  const { organizationId, invoiceId, payload } = envelope(event, 'appointment.payment_review_required')
  if (typeof payload.reason !== 'string') throw new Error('APPOINTMENT_PAYMENT_INVALID_ENVELOPE')
  const reason = payload.reason
  return withTenantContext(organizationId, async tx => {
    const audit = await tx.auditLogBusiness.findFirst({ where: { organizationId, entity: 'Invoice', entityId: invoiceId, action: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED',
      metadata: { path: ['reason'], equals: reason } } })
    if (!audit) throw new Error('APPOINTMENT_PAYMENT_REVIEW_EVIDENCE_CONFLICT')
    const recipients = await tx.membership.findMany({ where: { organizationId, role: 'ADMIN', deletedAt: null, user: { disabledAt: null } }, select: { userId: true } })
    if (!recipients.length) throw new Error('APPOINTMENT_PAYMENT_REVIEW_RECIPIENT_UNAVAILABLE')
    await tx.notification.createMany({ data: recipients.map(({ userId }) => ({ organizationId, recipientUserId: userId, type: 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED',
      title: 'STUVIN: Thanh toán lịch hẹn cần đối soát', body: 'Chứng từ thanh toán của lịch hẹn cần được kiểm tra trước khi xác nhận. Vui lòng đối soát hóa đơn và lịch hẹn.',
      sourceEventId: event.id, sourceEventType: event.eventType, idempotencyKey: `appointment-payment-review:${invoiceId}:${userId}`,
      data: { invoiceId, reason, href: '/appointments' } })), skipDuplicates: true })
  })
}
