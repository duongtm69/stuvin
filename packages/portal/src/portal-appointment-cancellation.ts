import { createHash } from "node:crypto";
import { withTenantContext } from "@stuvin/db";
import { z } from "zod";
import { PortalAccessService } from "./portal-access.service";
import { persistAppointmentNotifications } from "./portal-appointment";
import { assertCanAccessPortal, assertCanCancelBooking } from "./policies";
import {
  PortalAccessDeniedError,
  PortalDomainError,
  PortalNotFoundError,
  IdempotencyConflictError,
  type TenantContext,
} from "./types";

export const CancelPortalAppointmentSchema = z.object({
  appointmentId: z.string().trim().min(1).max(200),
  customerProfileId: z.string().trim().min(1).max(200).optional(),
  reason: z.string().trim().min(1).max(255).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});
type Input = z.infer<typeof CancelPortalAppointmentSchema>;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Customer cancellation authorizes the actual participant and commits delivery commands atomically. */
export async function cancelPortalAppointment(
  ctx: TenantContext,
  input: Input,
  access = new PortalAccessService(),
) {
  assertCanAccessPortal(ctx);
  assertCanCancelBooking(ctx);
  const dto = CancelPortalAppointmentSchema.parse(input);
  const commandKey = dto.idempotencyKey
    ? `appointment-cancel-intent:${digest([ctx.organizationId, ctx.userId, dto.idempotencyKey])}`
    : null;
  const intentHash = digest({
    appointmentId: dto.appointmentId,
    customerProfileId: dto.customerProfileId ?? null,
    reason: dto.reason ?? null,
  });
  return withTenantContext(
    ctx.organizationId,
    async (tx) => {
      if (commandKey)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${commandKey}))`;
      await tx.$queryRaw`SELECT id FROM appointments WHERE id=${dto.appointmentId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      const appointment = await tx.appointment.findFirst({
        where: {
          id: dto.appointmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      });
      if (!appointment) throw new PortalNotFoundError("Appointment not found");
      const participant =
        appointment.customerProfileId ?? appointment.customerId;
      if (!participant)
        throw new PortalAccessDeniedError(
          "Appointment participant is unavailable",
        );
      const now = new Date();
      const grants = await tx.customerPortalAccess.findMany({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          status: "ACTIVE",
          deletedAt: null,
          ...(dto.customerProfileId
            ? { customerProfileId: dto.customerProfileId }
            : {}),
          customerProfile: {
            organizationId: ctx.organizationId,
            status: "ACTIVE",
            deletedAt: null,
          },
        },
        select: { customerProfileId: true },
        orderBy: { customerProfileId: "asc" },
      });
      const ids = grants.map((grant) => grant.customerProfileId);
      const relationship = ids.includes(participant)
        ? null
        : await tx.customerRelationship.findFirst({
            where: {
              organizationId: ctx.organizationId,
              customerId: { in: ids },
              relatedCustomerId: participant,
              relationshipType: { in: ["PARENT", "GUARDIAN"] },
              status: "ACTIVE",
              deletedAt: null,
              effectiveDate: { lte: now },
              OR: [{ endDate: null }, { endDate: { gt: now } }],
            },
            orderBy: { customerId: "asc" },
            select: { customerId: true },
          });
      const base = ids.includes(participant)
        ? participant
        : relationship?.customerId;
      if (!base)
        throw new PortalAccessDeniedError(
          "Customer portal authority is not active for this participant",
        );
      await access.assertDependentAuthorized(ctx, base, participant, tx);
      if (
        await tx.featureFlag.findFirst({
          where: {
            organizationId: ctx.organizationId,
            key: "feature_customer_portal_enabled",
            enabled: false,
          },
          select: { id: true },
        })
      )
        throw new PortalDomainError(
          "Customer portal is disabled",
          "FEATURE_DISABLED",
          403,
        );
      const previousCommand = commandKey
        ? await tx.outboxEvent.findFirst({
            where: {
              organizationId: ctx.organizationId,
              idempotencyKey: commandKey,
            },
            select: { payload: true },
          })
        : null;
      if (
        previousCommand &&
        (previousCommand.payload as { intentHash?: string } | null)
          ?.intentHash !== intentHash
      )
        throw new IdempotencyConflictError();
      const recordCommand = async () => {
        if (commandKey && !previousCommand)
          await tx.outboxEvent.create({
            data: {
              organizationId: ctx.organizationId,
              eventType: "portal.appointment_cancel_command",
              idempotencyKey: commandKey,
              payload: {
                intentHash,
                appointmentId: appointment.id,
                actorUserId: ctx.userId,
                customerProfileId: base,
                participantCustomerProfileId: participant,
              },
            },
          });
      };
      if (appointment.status === "CANCELLED") {
        await recordCommand();
        return appointment;
      }
      if (!["REQUESTED", "HELD", "CONFIRMED"].includes(appointment.status))
        throw new PortalDomainError(
          "Appointment cannot be cancelled in its current state",
          "INVALID_BOOKING_STATE",
          409,
        );
      const transitionNow = new Date();
      if (appointment.startAt <= transitionNow)
        throw new PortalDomainError(
          "A past appointment cannot be cancelled",
          "APPOINTMENT_ALREADY_STARTED",
          409,
        );
      if (
        appointment.status === "HELD" &&
        (!appointment.holdExpiresAt ||
          appointment.holdExpiresAt <= transitionNow)
      )
        throw new PortalDomainError(
          "Appointment hold has expired",
          "HOLD_EXPIRED",
          409,
        );
      const [studio, offering, instructor] = await Promise.all([
        tx.organization.findFirstOrThrow({
          where: { id: ctx.organizationId, deletedAt: null },
          select: { timezone: true },
        }),
        tx.offering.findFirst({
          where: {
            id: appointment.offeringId,
            organizationId: ctx.organizationId,
          },
          select: { name: true },
        }),
        appointment.instructorProfileId
          ? tx.instructorProfile.findFirst({
              where: {
                id: appointment.instructorProfileId,
                organizationId: ctx.organizationId,
                deletedAt: null,
              },
              select: {
                userId: true,
                staffProfile: {
                  select: {
                    organizationId: true,
                    userId: true,
                    status: true,
                    deletedAt: true,
                  },
                },
              },
            })
          : null,
      ]);
      if (!offering)
        throw new PortalDomainError(
          "Appointment metadata is unavailable",
          "INTERNAL_ERROR",
          500,
        );
      const updated = await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancellationReason: dto.reason ?? "Khách hàng hủy hẹn",
          version: { increment: 1 },
        },
      });
      const staff = instructor?.staffProfile;
      const instructorUserId = staff
        ? staff.organizationId === ctx.organizationId &&
          staff.status === "ACTIVE" &&
          !staff.deletedAt
          ? staff.userId
          : null
        : (instructor?.userId ?? null);
      await persistAppointmentNotifications(
        tx,
        ctx,
        updated,
        offering.name,
        instructorUserId,
        studio.timezone,
        "CANCELLED",
      );
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.cancelled",
          idempotencyKey: `appointment:${appointment.id}:cancelled`,
          payload: {
            appointmentId: appointment.id,
            actorUserId: ctx.userId,
            customerProfileId: base,
            participantCustomerProfileId: participant,
            reason: updated.cancellationReason,
          },
        },
      });
      await recordCommand();
      return updated;
    },
    undefined,
    { maxWait: 5000, timeout: 5000 },
  );
}
