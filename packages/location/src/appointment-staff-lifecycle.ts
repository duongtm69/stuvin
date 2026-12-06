import type { Prisma } from '@stuvin/db'
import { lockAppointmentSession, setAppointmentCatalogActor } from './appointment-quote.ts'
import type { TenantContext } from './appointment.types.ts'

const authority = (ctx: TenantContext) => ({
  organizationId: ctx.organizationId,
  userId: ctx.userId,
  sessionId: ctx.sessionId ?? '',
  actorKind: 'STAFF' as const,
})

/** Acquire current staff authority before any calendar or appointment locks. */
export async function authorizeAppointmentStaffMutation(tx: Prisma.TransactionClient, ctx: TenantContext) {
  await setAppointmentCatalogActor(tx, authority(ctx), 'appointment.manage')
}

/** Wait for the appointment row, then recheck clocks before changing its state. */
export async function lockAppointmentStaffMutation(
  tx: Prisma.TransactionClient,
  ctx: TenantContext,
  appointmentId: string,
  checkHold = false,
) {
  await tx.$queryRaw`SELECT id FROM public.appointments
    WHERE id=${appointmentId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`
  await lockAppointmentSession(tx, authority(ctx))
  if (checkHold) {
    const [row] = await tx.$queryRaw<Array<{ expired: boolean }>>`SELECT
      (status='HELD' AND "holdExpiresAt" IS NOT NULL
        AND "holdExpiresAt"<=clock_timestamp() AT TIME ZONE 'UTC') AS expired
      FROM public.appointments WHERE id=${appointmentId} AND "organizationId"=${ctx.organizationId}`
    if (row?.expired) throw Object.assign(
      new Error('Hold has expired and cannot be confirmed'),
      { code: 'HOLD_EXPIRED', statusCode: 409 },
    )
  }
}
