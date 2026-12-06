import { verifyAppointmentQuoteForPayment } from './appointment-quote.ts'
import { Prisma, type Invoice, type OnlineCheckoutSession, type TenantPrismaClient } from '@stuvin/db'
import { OverlapValidator } from './overlap.validator.ts'

export type AppointmentPaymentFulfillment =
  | { outcome: 'CONFIRMED' | 'ALREADY_CONFIRMED' | 'ALREADY_COMPLETED'; appointmentId: string }
  | { outcome: 'REVIEW_REQUIRED'; reason: string; appointmentId?: string }

/** The caller owns verified Finance settlement and its invoice/payment locks. No human permission is fabricated. */
export async function fulfillSettledAppointment(tx: Prisma.TransactionClient, invoice: Invoice,
  parties: { buyerId: string | null; participantId: string | null; quote?: {id:string;hash:string} },
  verifyCheckout: (checkout: OnlineCheckoutSession) => Promise<boolean>): Promise<AppointmentPaymentFulfillment> {
  const org = invoice.organizationId
  const review = (reason: string): AppointmentPaymentFulfillment => ({ outcome: 'REVIEW_REQUIRED', reason, appointmentId: invoice.sourceId })
  const [scope] = await tx.$queryRaw<Array<{ role: string; safe: boolean; org: string | null; isolation: string }>>`
    SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe,
      current_setting('app.current_organization_id',true) AS org,current_setting('transaction_isolation') AS isolation
    FROM pg_roles WHERE rolname=current_user`
  if (!scope || scope.role !== 'stuvin_app' || !scope.safe || scope.org !== org || scope.isolation !== 'read committed')
    throw new Error('APPOINTMENT_FULFILLMENT_TENANT_TRANSACTION_REQUIRED')
  if (invoice.sourceType !== 'PACKAGE' || invoice.pricingSourceType !== 'APPOINTMENT'
    || !invoice.sourceId || invoice.pricingSourceId !== invoice.sourceId || !invoice.customerProfileId) return review('COMMERCIAL_IDENTITY_CONFLICT')
  const candidate = await tx.appointment.findFirst({ where: { id: invoice.sourceId, organizationId: org }, include: { resources: true } })
  if (!candidate) return review('APPOINTMENT_NOT_FOUND')
  const resources = candidate.resources.map(row => row.resourceId).sort()
  const keys = [
    ...(candidate.instructorProfileId ? [`org:${org}:teacher:${candidate.instructorProfileId}`] : []),
    ...(candidate.roomId ? [`org:${org}:room:${candidate.roomId}`] : []),
    ...resources.map(id => `org:${org}:resource:${id}`),
  ].sort()
  // Use the same calendar fences as manual appointment commands and class assignment.
  for (const key of keys) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  await tx.$queryRaw`SELECT id FROM appointments WHERE id=${candidate.id} AND "organizationId"=${org} FOR UPDATE`
  const appointment = await tx.appointment.findFirstOrThrow({ where: { id: candidate.id, organizationId: org }, include: { resources: true } })
  if (appointment.version !== candidate.version || appointment.instructorProfileId !== candidate.instructorProfileId
    || appointment.roomId !== candidate.roomId || appointment.locationId !== candidate.locationId
    || appointment.startAt.getTime() !== candidate.startAt.getTime() || appointment.endAt.getTime() !== candidate.endAt.getTime()
    || JSON.stringify(appointment.resources.map(row => row.resourceId).sort()) !== JSON.stringify(resources)) return review('APPOINTMENT_CHANGED')
  if (appointment.customerId !== parties.buyerId || appointment.customerProfileId !== parties.participantId) return review('COMMERCIAL_SNAPSHOT_CONFLICT')
  const buyerId = appointment.customerId ?? appointment.customerProfileId
  const participantId = appointment.customerProfileId ?? appointment.customerId
  if (appointment.deletedAt || buyerId !== invoice.customerProfileId || !participantId) return review('COMMERCIAL_IDENTITY_CONFLICT')
  const fulfilled = await tx.outboxEvent.findUnique({ where: { idempotencyKey: `appointment-payment-confirmed:${invoice.id}` } })
  if (fulfilled) {
    if (fulfilled.organizationId !== org || fulfilled.aggregateType !== 'APPOINTMENT' || fulfilled.aggregateId !== appointment.id
      || !['appointment.confirmed', 'appointment.payment_fulfilled'].includes(fulfilled.eventType)) throw new Error('APPOINTMENT_FULFILLMENT_HISTORY_CONFLICT')
    // A lost ACK never recreates a booking that staff subsequently cancelled.
    return { outcome: appointment.status === 'COMPLETED' ? 'ALREADY_COMPLETED' : 'ALREADY_CONFIRMED', appointmentId: appointment.id }
  }
  const quoteConflict=await verifyAppointmentQuoteForPayment(tx,appointment,invoice,parties.quote)
  if(quoteConflict)return review(quoteConflict)
  if (!appointment.priceAmount?.eq(invoice.amount) || appointment.currency !== invoice.currency) return review('COMMERCIAL_SNAPSHOT_CONFLICT')
  const alreadyConfirmed = appointment.status === 'CONFIRMED'
  const alreadyCompleted = appointment.status === 'COMPLETED' && appointment.completedAt !== null
  const alreadyBooked = alreadyConfirmed || alreadyCompleted
  if (!['REQUESTED', 'HELD', 'CONFIRMED'].includes(appointment.status) && !alreadyCompleted) return review('APPOINTMENT_TERMINAL_STATE')
  await tx.$queryRaw`SELECT id FROM online_checkout_sessions WHERE "organizationId"=${org} AND "invoiceId"=${invoice.id} AND "sessionType"='APPOINTMENT' ORDER BY id FOR UPDATE`
  const checkouts = await tx.onlineCheckoutSession.findMany({ where: { organizationId: org, invoiceId: invoice.id, sessionType: 'APPOINTMENT' } })
  if (checkouts.length > 1) return review('AMBIGUOUS_APPOINTMENT_CHECKOUT')
  const checkout = checkouts[0]
  if (checkout && (checkout.appointmentId !== appointment.id || checkout.customerProfileId !== invoice.customerProfileId
    || !checkout.totalAmount.eq(invoice.amount) || checkout.currency !== invoice.currency)) return review('CHECKOUT_IDENTITY_CONFLICT')
  if (checkout && (!['PENDING', 'HELD', ...(alreadyBooked ? ['COMPLETED'] : [])].includes(checkout.status))) return review('CHECKOUT_TERMINAL_STATE')
  if (checkout?.holdExpiresAt && checkout.holdExpiresAt <= new Date() && !alreadyBooked) return review('HOLD_EXPIRED')
  // Validate the paid contract after acquiring calendar, appointment and checkout locks.
  if (checkout && !await verifyCheckout(checkout)) return review('CHECKOUT_COMMERCIAL_CONTRACT_CONFLICT')
  const finish = async (): Promise<AppointmentPaymentFulfillment> => {
    if (checkout && checkout.status !== 'COMPLETED') await tx.onlineCheckoutSession.update({ where: { id: checkout.id }, data: { status: 'COMPLETED', completedAt: new Date() } })
    await tx.auditLogBusiness.create({ data: { organizationId: org, actorId: 'system:appointment-payment', entity: 'Appointment', entityId: appointment.id,
      action: 'APPOINTMENT_PAYMENT_FULFILLED', metadata: { invoiceId: invoice.id, previousVersion: appointment.version, version: appointment.version + (alreadyBooked ? 0 : 1), alreadyConfirmed, alreadyCompleted } } })
    await tx.outboxEvent.create({ data: { organizationId: org, eventType: alreadyBooked ? 'appointment.payment_fulfilled' : 'appointment.confirmed', aggregateType: 'APPOINTMENT', aggregateId: appointment.id,
      idempotencyKey: `appointment-payment-confirmed:${invoice.id}`, payload: { organizationId: org, appointmentId: appointment.id, invoiceId: invoice.id,
        priceAmount: invoice.amount.toFixed(4), currency: invoice.currency } } })
    return { outcome: alreadyCompleted ? 'ALREADY_COMPLETED' : alreadyConfirmed ? 'ALREADY_CONFIRMED' : 'CONFIRMED', appointmentId: appointment.id }
  }
  if (alreadyBooked) return finish()
  if (!appointment.instructorProfileId) return review('INSTRUCTOR_REQUIRED')

  await tx.$queryRaw`SELECT id FROM offerings WHERE id=${appointment.offeringId} AND "organizationId"=${org} FOR SHARE`
  await tx.$queryRaw`SELECT id FROM locations WHERE id=${appointment.locationId} AND "organizationId"=${org} FOR SHARE`
  const customerIds = [...new Set([buyerId, participantId])].sort()
  await tx.$queryRaw(Prisma.sql`SELECT id FROM customer_profiles WHERE "organizationId"=${org} AND id IN (${Prisma.join(customerIds)}) ORDER BY id FOR SHARE`)
  const [instructorIdentity] = await tx.$queryRaw<Array<{ staffProfileId: string | null }>>`
    SELECT "staffProfileId" FROM instructor_profiles WHERE id=${appointment.instructorProfileId} AND "organizationId"=${org} FOR SHARE`
  if (instructorIdentity?.staffProfileId) await tx.$queryRaw`SELECT id FROM staff_profiles WHERE id=${instructorIdentity.staffProfileId} AND "organizationId"=${org} FOR SHARE`
  if (appointment.roomId) await tx.$queryRaw`SELECT id FROM rooms WHERE id=${appointment.roomId} AND "organizationId"=${org} FOR SHARE`
  if (resources.length) await tx.$queryRaw(Prisma.sql`SELECT id FROM resources WHERE "organizationId"=${org} AND id IN (${Prisma.join(resources)}) ORDER BY id FOR SHARE`)
  const [offering, location, customers, instructor, room, assets] = await Promise.all([
    tx.offering.findFirst({ where: { id: appointment.offeringId, organizationId: org, deletedAt: null, status: 'ACTIVE' } }),
    tx.location.findFirst({ where: { id: appointment.locationId, organizationId: org, deletedAt: null, status: 'ACTIVE' } }),
    tx.customerProfile.findMany({ where: { id: { in: customerIds }, organizationId: org, deletedAt: null, archivedAt: null, status: 'ACTIVE' }, select: { id: true } }),
    tx.instructorProfile.findFirst({ where: { id: appointment.instructorProfileId, organizationId: org, deletedAt: null, status: 'ACTIVE' }, include: { staffProfile: true } }),
    appointment.roomId ? tx.room.findFirst({ where: { id: appointment.roomId, organizationId: org, locationId: appointment.locationId, deletedAt: null, status: 'ACTIVE' } }) : null,
    tx.resource.findMany({ where: { id: { in: resources }, organizationId: org, locationId: appointment.locationId, deletedAt: null, status: 'ACTIVE' } }),
  ])
  if (!offering || !location) return review('SERVICE_OR_LOCATION_UNAVAILABLE')
  if (customers.length !== customerIds.length) return review('CUSTOMER_UNAVAILABLE')
  const staff = instructor?.staffProfile
  if (!instructor || (instructor.staffProfileId && !staff) || (staff && (staff.organizationId !== org || staff.deletedAt || staff.status !== 'ACTIVE')))
    return review('INSTRUCTOR_UNAVAILABLE')
  if ((appointment.roomId && !room) || assets.length !== resources.length
    || assets.some(asset => asset.roomId && asset.roomId !== appointment.roomId)) return review('RESOURCE_UNAVAILABLE')
  const now = new Date()
  if (appointment.startAt <= now || appointment.endAt <= appointment.startAt
    || appointment.endAt.getTime() - appointment.startAt.getTime() !== appointment.durationMinutes * 60000) return review('APPOINTMENT_TIME_INVALID')
  if (appointment.status === 'HELD' && (!appointment.holdExpiresAt || appointment.holdExpiresAt <= now)) return review('HOLD_EXPIRED')
  const overlap = await new OverlapValidator(tx as unknown as TenantPrismaClient).checkOverlaps({ organizationId: org,
    startAt: appointment.startAt, endAt: appointment.endAt, instructorProfileId: appointment.instructorProfileId,
    locationId: appointment.locationId, roomId: appointment.roomId, resourceIds: resources, excludeAppointmentId: appointment.id })
  if (overlap.hasOverlap) return review(`SCHEDULE_CONFLICT_${overlap.conflictType ?? 'UNKNOWN'}`)
  const snapshot = JSON.stringify({ offeringName: offering.name, offeringType: offering.type,
    teacherName: staff?.fullName ?? instructor.fullName, locationName: location.name, roomName: room?.name ?? null, paidInvoiceId: invoice.id, buyerId, participantId })
  // Evaluate the hold/time boundary in PostgreSQL after every possible lock wait.
  const updated = await tx.$queryRaw<Array<{ id: string }>>`UPDATE appointments SET status='CONFIRMED',"confirmedAt"=clock_timestamp(),
    "holdExpiresAt"=NULL,version=version+1,"updatedAt"=clock_timestamp(),
    "serviceSnapshot"=(CASE WHEN jsonb_typeof("serviceSnapshot")='object' THEN "serviceSnapshot" ELSE '{}'::jsonb END) || ${snapshot}::jsonb
    WHERE id=${appointment.id} AND "organizationId"=${org} AND version=${appointment.version} AND "deletedAt" IS NULL
      AND "startAt">clock_timestamp() AND (status='REQUESTED' OR (status='HELD' AND "holdExpiresAt">clock_timestamp())) RETURNING id`
  if (updated.length !== 1) return review('APPOINTMENT_TIME_OR_STATE_CHANGED')
  return finish()
}
