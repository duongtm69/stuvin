import type { Invoice, Prisma } from '@stuvin/db'

/** Persist a command with the payment. Location fulfillment owns all booking transitions. */
export async function enqueueAppointmentPaymentFulfillment(tx: Prisma.TransactionClient, invoice: Invoice) {
  if (invoice.sourceType !== 'PACKAGE' || invoice.pricingSourceType !== 'APPOINTMENT') return
  const booking = await tx.appointment.findFirst({ where: { id: invoice.sourceId, organizationId: invoice.organizationId },
    select: { customerId: true, customerProfileId: true, catalogQuoteId:true } })
  const quote=booking?.catalogQuoteId?await tx.appointmentCatalogQuote.findFirst({where:{id:booking.catalogQuoteId,organizationId:invoice.organizationId,boundAppointmentId:invoice.sourceId}}):null
  if(booking?.catalogQuoteId&&(!quote||!quote.amount.eq(invoice.amount)||quote.currency!==invoice.currency))throw new Error('APPOINTMENT_QUOTE_COMMERCIAL_CONFLICT')
  await tx.outboxEvent.createMany({ data: [{ organizationId: invoice.organizationId, eventType: 'appointment.payment_fulfillment',
    aggregateType: 'INVOICE', aggregateId: invoice.id, idempotencyKey: `appointment-payment:${invoice.id}`,
    payload: { kind: quote?'STUVIN_APPOINTMENT_PAYMENT_V3':'STUVIN_APPOINTMENT_PAYMENT_V2',
      catalogQuoteId:quote?.id??null,catalogQuoteHash:quote?.snapshotHash??null, organizationId: invoice.organizationId, invoiceId: invoice.id,
      appointmentId: invoice.sourceId, pricingSourceId: invoice.pricingSourceId, customerProfileId: invoice.customerProfileId,
      bookingBuyerId: booking?.customerId ?? null, bookingParticipantId: booking?.customerProfileId ?? null,
      amount: invoice.amount.toFixed(4), currency: invoice.currency } }], skipDuplicates: true })
}
