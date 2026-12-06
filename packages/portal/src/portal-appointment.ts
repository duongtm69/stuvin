import {appointmentBookingIntent} from '@stuvin/location/appointment-catalog-contract';
import { setAppointmentCatalogActor, readAppointmentQuoteForBooking, bindAppointmentQuote } from '@stuvin/location/appointment-quote';
import { readAppointmentBoardTimezones } from '@stuvin/location/appointment-board-timezone';
import { createHash } from "node:crypto";
import {
  withTenantContext,
  type Appointment,
  type Prisma,
  type TenantPrismaClient,
} from "@stuvin/db";
import { WaiverService } from "@stuvin/customer";
import { OverlapValidator } from "@stuvin/location";
import {
  BookAppointmentSchema,
  type BookAppointmentDTO,
  type TenantContext,
  PortalDomainError,
  PortalNotFoundError,
  PortalConcurrencyError,
  IdempotencyConflictError,
} from "./types";
import { PortalAccessService } from "./portal-access.service";

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Both customer requests and portal holds commit booking, delivery commands and event together. */
export async function createPortalAppointment(
  ctx: TenantContext,
  input: BookAppointmentDTO,
  access: PortalAccessService,
  mode: "REQUESTED" | "HELD",
) {
  const dto = BookAppointmentSchema.parse(input);
  const participant =
    dto.participantCustomerProfileId ?? dto.studentId ?? dto.customerProfileId;
  const start = new Date(dto.startTime),
    end = new Date(dto.endTime);
  const duration = (end.getTime() - start.getTime()) / 60000;
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440)
    throw new PortalDomainError(
      "Appointment duration must be between 1 and 1440 whole minutes",
      "INVALID_TIME_RANGE",
      400,
    );
  const resources = [...(dto.resourceIds ?? [])].sort();
  const intentHash=digest(appointmentBookingIntent({actorUserId:ctx.userId,buyerId:dto.customerProfileId,participantId:participant,offeringId:dto.offeringId,instructorId:dto.instructorId,locationId:dto.locationId,roomId:dto.roomId??null,resourceIds:resources,startAt:start.toISOString(),endAt:end.toISOString(),notes:dto.notes??null,mode,holdDurationSeconds:dto.holdDurationSeconds,...(dto.catalogQuoteId?{catalogQuoteId:dto.catalogQuoteId,...(dto.catalogQuoteHash!==undefined?{catalogQuoteHash:dto.catalogQuoteHash}:{})}:{})}));

  const key = dto.idempotencyKey
    ? `portal-appointment:${digest([ctx.organizationId, ctx.userId, dto.customerProfileId, dto.idempotencyKey])}`
    : null;
  return withTenantContext(
    ctx.organizationId,
    async (tx) => {
      await access.assertDependentAuthorized(
        ctx,
        dto.customerProfileId,
        participant,
        tx,
      );
      await setAppointmentCatalogActor(tx,{...ctx,sessionId:ctx.sessionId??'',actorKind:'PORTAL'});
      if (key) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
        let existing = await tx.appointment.findFirst({
          where: { organizationId: ctx.organizationId, idempotencyKey: key },
        });
        // Preserve retries for bookings written before namespaced intent keys were introduced.
        if (!existing)
          existing = await tx.appointment.findFirst({
            where: {
              organizationId: ctx.organizationId,
              customerId: dto.customerProfileId,
              idempotencyKey: dto.idempotencyKey!,
            },
          });
        if (!existing) {
          const legacy = await tx.outboxEvent.findFirst({
            where: {
              organizationId: ctx.organizationId,
              eventType: "portal.appointment_held",
              idempotencyKey: dto.idempotencyKey!,
            },
          });
          const payload = legacy?.payload as {
            appointment?: { id?: string };
          } | null;
          if (payload?.appointment?.id)
            existing = await tx.appointment.findFirst({
              where: {
                organizationId: ctx.organizationId,
                id: payload.appointment.id,
              },
            });
        }
        if (existing) {
          const snapshot = existing.serviceSnapshot as {
            intentHash?: string;
            actorUserId?: string;
          } | null;
          const assigned = await tx.appointmentResource.findMany({
            where: {
              organizationId: ctx.organizationId,
              appointmentId: existing.id,
            },
            select: { resourceId: true },
          });
          if (
            existing.customerId !== dto.customerProfileId ||
            existing.customerProfileId !== participant ||
            existing.offeringId !== dto.offeringId ||
            existing.instructorProfileId !== dto.instructorId ||
            existing.locationId !== dto.locationId ||
            existing.roomId !== (dto.roomId ?? null) ||
            existing.startAt.getTime() !== start.getTime() ||
            existing.endAt.getTime() !== end.getTime() ||
            (existing.notes ?? null) !== (dto.notes ?? null) ||
            JSON.stringify(assigned.map((row) => row.resourceId).sort()) !==
              JSON.stringify(resources) ||
            (snapshot?.intentHash && snapshot.intentHash !== intentHash) ||
            (snapshot?.actorUserId && snapshot.actorUserId !== ctx.userId)
          )
            throw new IdempotencyConflictError(
              "Appointment intent has a different actor or payload",
            );
          if (
            existing.status === "HELD" &&
            existing.holdExpiresAt &&
            existing.holdExpiresAt <= new Date()
          ) {
            const expired = await tx.appointment.updateMany({
              where: {
                id: existing.id,
                organizationId: ctx.organizationId,
                status: "HELD",
                holdExpiresAt: { lte: new Date() },
              },
              data: { status: "EXPIRED", version: { increment: 1 } },
            });
            if (expired.count)
              await tx.outboxEvent.create({
                data: {
                  organizationId: ctx.organizationId,
                  aggregateType: "APPOINTMENT",
                  aggregateId: existing.id,
                  eventType: "appointment.expired",
                  idempotencyKey: `appointment:${existing.id}:expired`,
                  payload: { appointmentId: existing.id },
                },
              });
            return tx.appointment.findFirstOrThrow({
              where: { id: existing.id, organizationId: ctx.organizationId },
            });
          }
          return existing;
        }
      }
      if(!dto.catalogQuoteId||!dto.catalogQuoteHash)throw new PortalDomainError('A current quote is required for a new appointment','APPOINTMENT_QUOTE_REQUIRED',409);
      if (start.getTime() <= Date.now())
        throw new PortalDomainError(
          "Appointment must start in the future",
          "INVALID_TIME_RANGE",
          400,
        );
      const disabledFeature = await tx.featureFlag.findFirst({
        where: {
          organizationId: ctx.organizationId,
          key: {
            in: [
              "feature_customer_portal_enabled",
              "feature_appointments_enabled",
            ],
          },
          enabled: false,
        },
      });
      if (disabledFeature)
        throw new PortalDomainError(
          "Appointment booking is disabled",
          "FEATURE_DISABLED",
          403,
        );
      const lockKeys = [
        `org:${ctx.organizationId}:teacher:${dto.instructorId}`,
        ...(dto.roomId ? [`org:${ctx.organizationId}:room:${dto.roomId}`] : []),
        ...resources.map((id) => `org:${ctx.organizationId}:resource:${id}`),
      ].sort();
      for (const lock of lockKeys)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
      await tx.$queryRaw`SELECT id FROM offerings WHERE id=${dto.offeringId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM offering_prices WHERE "offeringId"=${dto.offeringId} AND "organizationId"=${ctx.organizationId} ORDER BY id FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM instructor_profiles WHERE id=${dto.instructorId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM locations WHERE id=${dto.locationId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      if (dto.roomId)
        await tx.$queryRaw`SELECT id FROM rooms WHERE id=${dto.roomId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      for (const id of resources)
        await tx.$queryRaw`SELECT id FROM resources WHERE id=${id} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      const now = new Date();
      const [offering, instructor, location, room, assignedResources, org] =
        await Promise.all([
          tx.offering.findFirst({
            where: {
              organizationId: ctx.organizationId,
              id: dto.offeringId,
              type: "SERVICE",
              status: "ACTIVE",
              deletedAt: null,
            },
            include: {
              prices: {
                where: {
                  organizationId: ctx.organizationId,
                  status: "ACTIVE",
                  deletedAt: null,
                  effectiveFrom: { lte: now },
                  OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
                },
              },
              locationAvailabilities: {
                where: {
                  organizationId: ctx.organizationId,
                  locationId: dto.locationId,
                },
              },
            },
          }),
          tx.instructorProfile.findFirst({
            where: {
              organizationId: ctx.organizationId,
              id: dto.instructorId,
              status: "ACTIVE",
              deletedAt: null,
            },
            include: { staffProfile: true },
          }),
          tx.location.findFirst({
            where: {
              organizationId: ctx.organizationId,
              id: dto.locationId,
              status: "ACTIVE",
              deletedAt: null,
            },
          }),
          dto.roomId
            ? tx.room.findFirst({
                where: {
                  organizationId: ctx.organizationId,
                  locationId: dto.locationId,
                  id: dto.roomId,
                  status: "ACTIVE",
                  deletedAt: null,
                },
              })
            : null,
          tx.resource.findMany({
            where: {
              organizationId: ctx.organizationId,
              id: { in: resources },
              locationId: dto.locationId,
              status: "ACTIVE",
              deletedAt: null,
              OR: [{ roomId: null }, { roomId: dto.roomId ?? "" }],
            },
          }),
          tx.organization.findFirstOrThrow({
            where: { id: ctx.organizationId, deletedAt: null },
          }),
        ]);
      if (
        !offering ||
        !instructor ||
        !location ||
        (dto.roomId && !room) ||
        assignedResources.length !== resources.length ||
        (instructor.staffProfile &&
          (instructor.staffProfile.organizationId !== ctx.organizationId ||
            instructor.staffProfile.deletedAt ||
            instructor.staffProfile.status !== "ACTIVE")) ||
        (!offering.isAllLocations && !offering.locationAvailabilities.length)
      )
        throw new PortalNotFoundError(
          "Appointment service or selected resources are unavailable",
        );
      if (instructor.staffProfileId) {
        await tx.$queryRaw`SELECT id FROM staff_profiles WHERE id=${instructor.staffProfileId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
        const staff = await tx.staffProfile.findFirst({
          where: {
            id: instructor.staffProfileId,
            organizationId: ctx.organizationId,
            status: "ACTIVE",
            deletedAt: null,
          },
        });
        if (!staff) throw new PortalNotFoundError("Instructor is unavailable");
      }
      const instructorUsers = [
        ...new Set(
          [instructor.userId, instructor.staffProfile?.userId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ];
      if (
        (await tx.user.count({
          where: { id: { in: instructorUsers }, disabledAt: null },
        })) !== instructorUsers.length
      )
        throw new PortalNotFoundError("Instructor is unavailable");
      if (offering.prices.length !== 1)
        throw new PortalDomainError(
          "Exactly one effective service price is required",
          "PRICING_NOT_CONFIGURED",
          409,
        );
      const price = offering.prices[0]!;
      if (
        !price.amount.isFinite() ||
        price.amount.isNegative() ||
        !/^[A-Z]{3}$/.test(price.currency)
      )
        throw new PortalDomainError(
          "Service price is invalid",
          "PRICING_NOT_CONFIGURED",
          409,
        );
      const settings = org.settings as {
        waivers?: {
          required?: boolean;
          GENERAL?: { version?: string };
          version?: string;
        };
      } | null;
      if (
        settings?.waivers?.required &&
        !(await WaiverService.isWaiverValid(
          ctx.organizationId,
          participant,
          "GENERAL",
          tx,
          settings.waivers.GENERAL?.version ??
            settings.waivers.version ??
            "v1.0",
        ))
      )
        throw new PortalDomainError(
          "Vui lòng ký cam kết trước khi đặt lịch hẹn",
          "WAIVER_REQUIRED",
          400,
        );
      // Validate current tenant entities before comparing a stored quote selection.
      const quote=await readAppointmentQuoteForBooking(tx,{...ctx,sessionId:ctx.sessionId??'',actorKind:'PORTAL'},dto.catalogQuoteId,dto.catalogQuoteHash,{offeringId:dto.offeringId,instructorId:dto.instructorId,locationId:dto.locationId,roomId:dto.roomId??null,resourceIds:resources,startAt:start});
      if(quote.endAt.getTime()!==end.getTime()||quote.durationMinutes!==duration)throw new PortalDomainError('Quoted duration changed','APPOINTMENT_QUOTE_SELECTION_CONFLICT',409);
      const overlap = await new OverlapValidator(
        tx as unknown as TenantPrismaClient,
      ).checkOverlaps({
        organizationId: ctx.organizationId,
        startAt: start,
        endAt: end,
        instructorProfileId: dto.instructorId,
        locationId: dto.locationId,
        roomId: dto.roomId,
        resourceIds: resources,
      });
      if (overlap.hasOverlap)
        throw new PortalConcurrencyError(
          "Selected appointment resources have a scheduling conflict",
        );
      const appointment = await tx.appointment.create({
        data: {
          organizationId: ctx.organizationId,
          customerId: dto.customerProfileId,
          customerProfileId: participant,
          offeringId: offering.id,
          instructorProfileId: instructor.id,
          locationId: location.id,
          roomId: dto.roomId ?? null,
          startAt: start,
          endAt: end,
          durationMinutes: duration,
          status: mode,
          holdExpiresAt:
            mode === "HELD"
              ? new Date(Date.now() + dto.holdDurationSeconds * 1000)
              : null,
          notes: dto.notes ?? null,
          catalogQuoteId: quote.id,
          priceAmount: quote.amount,
          currency: quote.currency,
          idempotencyKey: key,
          serviceSnapshot: {
            catalogQuote:{id:quote.id,hash:quote.hash,terms:quote.terms as unknown as Prisma.InputJsonValue},
            offeringId: offering.id,
            offeringName: offering.name,
            priceId: quote.terms.basePriceId,
            amount: quote.amount.toFixed(4),
            currency: quote.currency,
            timezone: org.timezone,
            intentHash,
            actorUserId: ctx.userId,
            bookingMode: mode,
          },
          resources: {
            create: resources.map((resourceId) => ({
              organizationId: ctx.organizationId,
              resourceId,
            })),
          },
        },
      });
      await bindAppointmentQuote(tx,ctx.organizationId,quote.id,appointment.id);
      await persistAppointmentNotifications(
        tx,
        ctx,
        appointment,
        offering.name,
        instructor.staffProfile?.userId ?? instructor.userId,
        org.timezone,
      );
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          aggregateType: "APPOINTMENT",
          aggregateId: appointment.id,
          eventType:
            mode === "REQUESTED"
              ? "portal.appointment_requested"
              : "portal.appointment_held",
          idempotencyKey: `appointment:${appointment.id}:created`,
          payload: {
            version: 1,
            appointmentId: appointment.id,
            customerProfileId: participant,
            actorUserId: ctx.userId,
            initialStatus: mode,
          },
        },
      });
      return appointment;
    },
    undefined,
    { maxWait: 5000, timeout: 5000 },
  );
}

export async function persistAppointmentNotifications(
  tx: Prisma.TransactionClient,
  ctx: TenantContext,
  appointment: Appointment,
  serviceName: string,
  instructorUserId: string | null,
  fallbackTimezone: string,
  event: "CREATED" | "CANCELLED" = "CREATED",
) {
  const timezone = (await readAppointmentBoardTimezones(tx, ctx.organizationId, [appointment.id])).get(appointment.id) ?? fallbackTimezone;
  const admins = await tx.membership.findMany({
    where: {
      organizationId: ctx.organizationId,
      role: "ADMIN",
      deletedAt: null,
      user: { disabledAt: null },
    },
    select: { userId: true },
  });
  const ids = [
    ...new Set([
      ctx.userId,
      ...admins.map((row) => row.userId),
      ...(instructorUserId ? [instructorUserId] : []),
    ]),
  ];
  const recipients = await tx.user.findMany({
    where: { id: { in: ids }, disabledAt: null },
    select: { id: true, email: true },
  });
  for (const user of recipients) {
    const cancelled = event === "CANCELLED";
    const type = cancelled
      ? "CANCELLATION_CONFIRMED"
      : appointment.status === "REQUESTED"
        ? "APPOINTMENT_REQUESTED"
        : "APPOINTMENT_HELD";
    const notification = await tx.notification.create({
      data: {
        organizationId: ctx.organizationId,
        recipientUserId: user.id,
        type,
        title: cancelled
          ? "Đã hủy lịch hẹn dịch vụ"
          : appointment.status === "REQUESTED"
            ? "Yêu cầu hẹn dịch vụ mới"
            : "Đã giữ lịch hẹn tạm thời",
        body: `Dịch vụ ${serviceName}. ${cancelled ? "Lịch hẹn đã được hủy." : appointment.status === "REQUESTED" ? "Chờ studio xác nhận." : "Lịch được giữ tạm thời."} ${new Intl.DateTimeFormat("vi-VN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(appointment.startAt)} – ${new Intl.DateTimeFormat("vi-VN", { timeZone: timezone, timeStyle: "short" }).format(appointment.endAt)} (${timezone}).`,
        sourceEventId: appointment.id,
        sourceEventType: cancelled
          ? "appointment.cancelled"
          : "appointment.created",
        idempotencyKey: cancelled
          ? `appointment:${appointment.id}:cancelled:${user.id}`
          : `appointment:${appointment.id}:${user.id}`,
        data: {
          appointmentId: appointment.id,
          status: appointment.status,
          bodyFormat: "TEXT",
        },
      },
    });
    await tx.notificationDelivery.create({
      data: {
        organizationId: ctx.organizationId,
        notificationId: notification.id,
        channel: "IN_APP",
        destination: user.id,
        provider: "INTERNAL",
        status: "PENDING",
        idempotencyKey: `${notification.id}:IN_APP`,
      },
    });
    if (user.email)
      await tx.notificationDelivery.create({
        data: {
          organizationId: ctx.organizationId,
          notificationId: notification.id,
          channel: "EMAIL",
          destination: user.email,
          provider: "RESEND",
          status: "PENDING",
          idempotencyKey: `${notification.id}:EMAIL`,
        },
      });
  }
}
