import { z } from 'zod'
import { type Prisma, type Invoice, type OnlineCheckoutSession } from '@stuvin/db'

const id = z.string().min(1)
const purchaseSchema = z.object({
  kind: z.literal('STUVIN_APPOINTMENT_PURCHASE_V1'),
  organizationId: id, appointmentId: id, buyerId: id, participantId: id, offeringId: id,
  amount: z.string().regex(/^\d+\.\d{4}$/), currency: z.string().regex(/^[A-Z]{3}$/),
  startAt: z.string().datetime(), endAt: z.string().datetime(), durationMinutes: z.number().int().positive(),
  locationId: id, instructorProfileId: id.nullable(), roomId: id.nullable(), resourceIds: z.array(id),
}).strict().refine(value => Date.parse(value.endAt) - Date.parse(value.startAt) === value.durationMinutes * 60000)

function readAppointmentCheckoutIdentity(invoice: Invoice, session: OnlineCheckoutSession) {
  const snapshot = session.itemSnapshot
  const parsed = purchaseSchema.safeParse(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.purchase : null)
  if (!parsed.success) return null
  const purchase = parsed.data
  if (session.sessionType !== 'APPOINTMENT' || session.entitlementId
    || session.organizationId !== invoice.organizationId || purchase.organizationId !== invoice.organizationId
    || session.invoiceId !== invoice.id || invoice.sourceType !== 'PACKAGE' || invoice.pricingSourceType !== 'APPOINTMENT'
    || invoice.sourceId !== purchase.appointmentId || invoice.pricingSourceId !== purchase.appointmentId || session.appointmentId !== purchase.appointmentId
    || invoice.customerProfileId !== purchase.buyerId || session.customerProfileId !== purchase.buyerId
    || !invoice.amount.eq(purchase.amount) || !session.totalAmount.eq(invoice.amount) || invoice.currency !== purchase.currency || session.currency !== invoice.currency) return null
  return purchase
}

/** Immutable receipt evidence remains readable after settlement or cancellation. */
export async function readVerifiedAppointmentCheckoutSnapshot(tx: Prisma.TransactionClient, invoice: Invoice, session: OnlineCheckoutSession) {
  const purchase=readAppointmentCheckoutIdentity(invoice,session)
  if(!purchase)return null
  const audit = await tx.auditLogBusiness.findFirst({ where: { organizationId: invoice.organizationId, entity: 'OnlineCheckoutSession',
    entityId: session.id, actorId: session.userId, action: 'APPOINTMENT_CHECKOUT_CREATED' } })
  const metadata = audit?.metadata
  const captured = purchaseSchema.safeParse(metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata.purchase : null)
  return captured.success && metadata && typeof metadata === 'object' && !Array.isArray(metadata) && metadata.invoiceId === invoice.id
    && JSON.stringify(captured.data) === JSON.stringify(purchase) ? purchase : null
}

/** Appointment obligations carry their own commercial contract, without package entitlements. */
export async function readVerifiedAppointmentCheckoutContract(tx: Prisma.TransactionClient, invoice: Invoice, session: OnlineCheckoutSession, lock = false, purpose: 'COLLECTION' | 'FULFILLMENT' = 'COLLECTION') {
  if (!['PENDING', 'HELD'].includes(session.status)) return null
  const purchase = readAppointmentCheckoutIdentity(invoice, session)
  if (!purchase) return null
  if (lock) {
    // The collection caller already owns the invoice lock; appointment edits wait for settlement.
    await tx.$queryRaw`SELECT id FROM appointments WHERE id=${purchase.appointmentId} AND "organizationId"=${invoice.organizationId} FOR SHARE`
    await tx.$queryRaw`SELECT id FROM appointment_resources WHERE "appointmentId"=${purchase.appointmentId} AND "organizationId"=${invoice.organizationId} ORDER BY id FOR SHARE`
  }
  const appointment = await tx.appointment.findFirst({ where: { id: purchase.appointmentId, organizationId: invoice.organizationId, deletedAt: null }, include: { resources: true } })
  if (!appointment || !['REQUESTED', 'HELD', 'CONFIRMED', 'COMPLETED'].includes(appointment.status)
    || appointment.status === 'COMPLETED' && !appointment.completedAt
    || appointment.customerId !== purchase.buyerId || appointment.customerProfileId !== purchase.participantId
    || appointment.offeringId !== purchase.offeringId || !appointment.priceAmount?.eq(purchase.amount) || appointment.currency !== purchase.currency
    || appointment.startAt.toISOString() !== purchase.startAt || appointment.endAt.toISOString() !== purchase.endAt
    || appointment.durationMinutes !== purchase.durationMinutes || appointment.locationId !== purchase.locationId
    || appointment.instructorProfileId !== purchase.instructorProfileId || appointment.roomId !== purchase.roomId
    || JSON.stringify(appointment.resources.map(row => row.resourceId).sort()) !== JSON.stringify([...purchase.resourceIds].sort())) return null
  // A verified existing confirmation has no remaining temporary seat hold. Collection still observes its deadline.
  if (session.holdExpiresAt && session.holdExpiresAt <= new Date() && appointment.status !== 'COMPLETED'
    && !(purpose === 'FULFILLMENT' && invoice.status === 'PAID' && invoice.paidAt && appointment.status === 'CONFIRMED')) return null
  // Read the audit after any calendar/appointment lock wait, as collection has always required.
  return readVerifiedAppointmentCheckoutSnapshot(tx, invoice, session)
}
