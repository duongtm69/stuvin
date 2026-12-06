import { authorizeAppointmentStaffMutation, lockAppointmentStaffMutation } from './appointment-staff-lifecycle.ts';
import {createHash} from 'node:crypto';
import { readAppointmentQuoteForBooking, bindAppointmentQuote, readBoundAppointmentQuote, setAppointmentCatalogActor } from './appointment-quote.ts';
import type { TenantPrismaClient, PrismaClient } from "@stuvin/db";
import { Prisma } from "@stuvin/db";
import { OverlapValidator } from "./overlap.validator.ts";
import { AppointmentPolicies } from "./policies.ts";
import type {
  TenantContext,
  RequestAppointmentInput,
  HoldAppointmentInput,
  ConfirmAppointmentInput,
  RescheduleAppointmentInput,
  CancelAppointmentInput,
  AppointmentFilter,
  AvailableRoomOption,
  ResolveRoomsForAppointmentResult,
} from "./appointment.types.ts";

export class AppointmentService {
  constructor(private readonly db: TenantPrismaClient) {}

  private async withTransaction<T>(
    ctx: TenantContext,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const run = async (tx: Prisma.TransactionClient) => {
      if (typeof tx.$executeRawUnsafe === "function")
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        );
      return fn(tx);
    };
    if (typeof this.db.$transaction === "function")
      return (this.db as unknown as PrismaClient).$transaction(run, {
        maxWait: 5000,
        timeout: 5000,
      });
    return run(this.db as unknown as Prisma.TransactionClient);
  }

  private async readConfirmInstructor(
    tx: Prisma.TransactionClient,
    organizationId: string,
    instructorId: string | null,
  ) {
    if (!instructorId) return null;

    // Lock metadata before reading eligibility. A concurrent deactivation must
    // finish before this transition decides whether the effective provider is active.
    if (typeof tx.$queryRaw === "function") {
      const [identity] = await tx.$queryRaw<
        Array<{ id: string; staffProfileId: string | null }>
      >`SELECT id,"staffProfileId" FROM instructor_profiles
        WHERE id=${instructorId} AND "organizationId"=${organizationId} FOR SHARE`;
      if (!identity) throw new Error("Teacher is inactive or not found");
      if (identity.staffProfileId) {
        await tx.$queryRaw`SELECT id FROM staff_profiles
          WHERE id=${identity.staffProfileId} AND "organizationId"=${organizationId} FOR SHARE`;
      }
    }

    const instructor = await tx.instructorProfile.findFirst({
      where: { id: instructorId, organizationId, deletedAt: null },
      include: { staffProfile: true },
    });
    const staff = instructor?.staffProfile;
    if (
      !instructor ||
      instructor.status !== "ACTIVE" ||
      (instructor.staffProfileId && !staff) ||
      (staff &&
        (staff.organizationId !== organizationId ||
          staff.status !== "ACTIVE" ||
          staff.deletedAt !== null))
    ) {
      throw new Error("Teacher is inactive or not found");
    }
    return instructor;
  }

  private async validateRescheduleVenue(
    tx: Prisma.TransactionClient,
    organizationId: string,
    locationId: string,
    roomId: string | null,
  ) {
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT id FROM locations WHERE id=${locationId}
        AND "organizationId"=${organizationId} FOR SHARE`;
      if (roomId) await tx.$queryRaw`SELECT id FROM rooms WHERE id=${roomId}
        AND "organizationId"=${organizationId} FOR SHARE`;
    }
    const location = await tx.location.findFirst({where:{id:locationId,organizationId,deletedAt:null}});
    if (!location) throw new Error(`Location not found: ${locationId}`);
    if (location.status === "ARCHIVED") throw new Error(`Cannot reschedule appointment at ARCHIVED location: ${locationId}`);
    if (roomId) {
      const room = await tx.room.findFirst({where:{id:roomId,locationId,organizationId,deletedAt:null}});
      if (!room) throw new Error(`Room not found or does not belong to location: ${roomId}`);
      if (room.status === "ARCHIVED") throw new Error(`Cannot book appointment in ARCHIVED room: ${roomId}`);
    }
  }

  private async validateRescheduleResources(
    tx: Prisma.TransactionClient,
    organizationId: string,
    locationId: string,
    resourceIds: string[],
  ) {
    const ids = [...new Set(resourceIds)].sort();
    if (ids.length === 0) return;
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM resources
        WHERE "organizationId"=${organizationId} AND id IN (${Prisma.join(ids)})
        ORDER BY id FOR SHARE`);
    }
    const resources = await tx.resource.findMany({
      where: { id: { in: ids }, organizationId, locationId, deletedAt: null },
    });
    const found = new Set(resources.map((resource) => resource.id));
    const missing = ids.find((id) => !found.has(id));
    if (missing) {
      throw new Error(`Resource not found in appointment location: ${missing}`);
    }
    const unavailable = resources.find((resource) => resource.status !== "ACTIVE");
    if (unavailable) {
      throw Object.assign(
        new Error(`Resource is not active: ${unavailable.id} (${unavailable.status})`),
        { code: "APPOINTMENT_RESOURCE_UNAVAILABLE", statusCode: 422 },
      );
    }
  }

  private async resolveRequestParticipants(
    tx: Prisma.TransactionClient,
    organizationId: string,
    input: RequestAppointmentInput,
  ) {
    if (
      input.customerProfileId !== undefined &&
      input.studentId !== undefined &&
      input.customerProfileId !== input.studentId
    ) {
      throw Object.assign(
        new Error("Appointment participant aliases do not match"),
        { code: "APPOINTMENT_PARTICIPANT_CONFLICT", statusCode: 422 },
      );
    }
    // customerId may identify a buyer/guardian distinct from the participant.
    // When it is the only legacy identifier, it also identifies the participant.
    const customerId = input.customerId ?? null;
    const customerProfileId =
      input.customerProfileId ?? input.studentId ?? customerId;
    const ids = [...new Set([customerId, customerProfileId].filter(
      (id): id is string => id !== null,
    ))].sort();
    if (ids.length === 0) return { customerId, customerProfileId };

    const unavailable = () => Object.assign(
      new Error("CUSTOMER_NOT_OPERATIONAL: Appointment participant or buyer is unavailable"),
      { code: "CUSTOMER_NOT_OPERATIONAL", statusCode: 422 },
    );
    if (ids.some((id) => id.trim().length === 0)) throw unavailable();
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM customer_profiles
        WHERE "organizationId"=${organizationId} AND id IN (${Prisma.join(ids)})
        ORDER BY id FOR SHARE`);
    }
    const profiles = await tx.customerProfile.findMany({
      where: {
        id: { in: ids }, organizationId, status: "ACTIVE",
        deletedAt: null, archivedAt: null,
      },
      select: { id: true },
    });
    if (profiles.length !== ids.length) throw unavailable();
    return { customerId, customerProfileId };
  }

  // ----------------------------------------------------------------
  // Query Operations
  // ----------------------------------------------------------------

  async getAppointment(ctx: TenantContext, id: string) {
    await AppointmentPolicies.canRead(ctx);

    const appointment = await this.withTransaction(ctx, (tx) =>
      tx.appointment.findFirst({
        where: {
          id,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: {
            include: {
              resource: true,
            },
          },
        },
      }),
    );

    if (!appointment) {
      const error = new Error(`Appointment not found: ${id}`);
      (error as unknown as { code: string }).code = "NOT_FOUND";
      throw error;
    }

    return appointment;
  }

  async listAppointments(ctx: TenantContext, filter: AppointmentFilter = {}) {
    await AppointmentPolicies.canRead(ctx);

    const where: Prisma.AppointmentWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    };

    if (filter.locationId) where.locationId = filter.locationId;
    if (filter.roomId) where.roomId = filter.roomId;
    const instructorFilter = filter.instructorProfileId ?? filter.teacherId;
    if (instructorFilter) {
      where.instructorProfileId = instructorFilter;
    }
    const resolvedProfileId = filter.customerProfileId || filter.studentId;
    if (resolvedProfileId) {
      where.customerProfileId = resolvedProfileId;
    }
    if (filter.customerId) where.customerId = filter.customerId;
    if (filter.offeringId) where.offeringId = filter.offeringId;
    if (filter.status)
      where.status = Array.isArray(filter.status)
        ? { in: filter.status }
        : filter.status;

    if (filter.startDate || filter.endDate) {
      where.startAt = {};
      if (filter.startDate) where.startAt.gte = new Date(filter.startDate);
      if (filter.endDate) where.startAt.lte = new Date(filter.endDate);
    }

    return this.withTransaction(ctx, (tx) =>
      tx.appointment.findMany({
        where,
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: {
            include: {
              resource: true,
            },
          },
        },
        orderBy: { startAt: "asc" },
      }),
    );
  }

  // ----------------------------------------------------------------
  // Lifecycle: REQUESTED
  // ----------------------------------------------------------------

  async requestAppointment(ctx: TenantContext, input: RequestAppointmentInput) {
    await AppointmentPolicies.canManage(ctx);

    await this.withTransaction(ctx,tx=>setAppointmentCatalogActor(tx,{...ctx,sessionId:ctx.sessionId??'',actorKind:'STAFF'},'appointment.manage'));
    const catalogIntentHash=createHash('sha256').update(JSON.stringify({version:1,organizationId:ctx.organizationId,actorUserId:ctx.userId,
      offeringId:input.offeringId,instructorId:input.instructorProfileId??input.teacherId??null,locationId:input.locationId??null,roomId:input.roomId??null,
      resourceIds:[...(input.resourceIds??[])].sort(),customerId:input.customerId??null,customerProfileId:input.customerProfileId??input.studentId??null,
      startAt:new Date(input.startAt).toISOString(),durationMinutes:input.durationMinutes??null,notes:input.notes??null,catalogQuoteId:input.catalogQuoteId??null,catalogQuoteHash:input.catalogQuoteHash??null})).digest('hex');
    // 1. Idempotency Check
    if (input.idempotencyKey) {
      const idempotencyKey = input.idempotencyKey;
      const existing = await this.withTransaction(ctx, (tx) =>
        tx.appointment.findFirst({
          where: {
            organizationId: ctx.organizationId,
            idempotencyKey,
            deletedAt: null,
          },
          include: {
            offering: true,
            instructorProfile: {
              include: {
                staffProfile: true,
              },
            },
            location: true,
            room: true,
            customerProfile: true,
            resources: {
              include: {
                resource: true,
              },
            },
          },
        }),
      );
      if (existing) {
        if(existing.catalogQuoteId){
          const snapshot=existing.serviceSnapshot,command=snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)?snapshot.catalogRequest:null;
          if(existing.catalogQuoteId!==input.catalogQuoteId||!command||typeof command!=='object'||Array.isArray(command)||command.actorUserId!==ctx.userId||command.intentHash!==catalogIntentHash)throw Object.assign(new Error('Mã yêu cầu không khớp nội dung đã ghi nhận.'),{code:'IDEMPOTENCY_CONFLICT',statusCode:409});
        }
        return existing;
      }
    }

    // 2. Validate Offering
    const offering = await this.withTransaction(ctx, (tx) =>
      tx.offering.findFirst({
        where: {
          id: input.offeringId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          prices: {
            where: { status: "ACTIVE", deletedAt: null },
          },
        },
      }),
    );
    if (!offering) {
      throw new Error(`Offering not found: ${input.offeringId}`);
    }
    if (offering.status === "ARCHIVED") {
      throw new Error(
        `Cannot book appointment for ARCHIVED offering: ${input.offeringId}`,
      );
    }

    // 3. Validate Instructor / Teacher (must be ACTIVE)
    const instructorId = input.instructorProfileId ?? input.teacherId!;
    const instructor = await this.withTransaction(ctx, (tx) =>
      tx.instructorProfile.findFirst({
        where: {
          id: instructorId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          staffProfile: true,
        },
      }),
    );
    if (!instructor) {
      throw new Error(`Teacher not found: ${instructorId}`);
    }
    if (
      instructor.status !== "ACTIVE" ||
      instructor.staffProfile?.status === "INACTIVE" ||
      instructor.staffProfile?.status === "ARCHIVED"
    ) {
      throw new Error(
        `Cannot book appointment with non-active teacher: ${instructorId} (${instructor.status})`,
      );
    }

    // 4. Validate Location (must not be ARCHIVED)
    const location = await this.withTransaction(ctx, (tx) =>
      tx.location.findFirst({
        where: {
          id: input.locationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      }),
    );
    if (!location) {
      throw new Error(`Location not found: ${input.locationId}`);
    }
    if (location.status === "ARCHIVED") {
      throw new Error(
        `Cannot book appointment at ARCHIVED location: ${input.locationId}`,
      );
    }

    // 5. Validate Room if provided (must not be ARCHIVED and belong to location)
    if (input.roomId) {
      const requestedRoomId = input.roomId;
      const room = await this.withTransaction(ctx, (tx) =>
        tx.room.findFirst({
          where: {
            id: requestedRoomId,
            locationId: input.locationId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        }),
      );
      if (!room) {
        throw new Error(
          `Room not found or does not belong to location: ${input.roomId}`,
        );
      }
      if (room.status === "ARCHIVED") {
        throw new Error(
          `Cannot book appointment in ARCHIVED room: ${input.roomId}`,
        );
      }
    }

    // 6. Validate Resources if provided (must be ACTIVE)
    if (input.resourceIds && input.resourceIds.length > 0) {
      const requestedResourceIds = input.resourceIds;
      const resources = await this.withTransaction(ctx, (tx) =>
        tx.resource.findMany({
          where: {
            id: { in: requestedResourceIds },
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        }),
      );
      const foundIds = new Set(resources.map((r) => r.id));
      const missingId = input.resourceIds.find((id) => !foundIds.has(id));
      if (missingId) {
        throw new Error(`Resource not found: ${missingId}`);
      }
      const invalidResource = resources.find((r) => r.status !== "ACTIVE");
      if (invalidResource) {
        throw Object.assign(
          new Error(`Resource is not active: ${invalidResource.id} (${invalidResource.status})`),
          { code: "APPOINTMENT_RESOURCE_UNAVAILABLE", statusCode: 422 },
        );
      }
    }


    // 7. Atomic Transaction with Database-Safe Advisory Locking & Overlap Validation
    return this.withTransaction(ctx, async (tx) => {
      if(!input.catalogQuoteId||!input.catalogQuoteHash)throw Object.assign(new Error('Cần báo giá hiện hành trước khi đặt lịch.'),{code:'APPOINTMENT_QUOTE_REQUIRED',statusCode:409});
      const quote=await readAppointmentQuoteForBooking(tx,{...ctx,sessionId:ctx.sessionId??'',actorKind:'STAFF'},input.catalogQuoteId,input.catalogQuoteHash,{
        offeringId:input.offeringId,instructorId,locationId:input.locationId,roomId:input.roomId??null,resourceIds:input.resourceIds??[],startAt:new Date(input.startAt)});
      const startAt=quote.startAt,endAt=quote.endAt;

      // Deterministic sorted lock keys to prevent deadlocks
      const lockKeys = [
        `org:${ctx.organizationId}:teacher:${instructorId}`,
        ...(input.roomId
          ? [`org:${ctx.organizationId}:room:${input.roomId}`]
          : []),
        ...(input.resourceIds
          ? input.resourceIds.map(
              (r) => `org:${ctx.organizationId}:resource:${r}`,
            )
          : []),
      ].sort();

      if ("$executeRaw" in tx && typeof tx.$executeRaw === "function") {
        for (const key of lockKeys) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
        }
      }

      const participants = await this.resolveRequestParticipants(
        tx,
        ctx.organizationId,
        input,
      );

      // Check overlaps inside serialized transaction
      const txValidator = new OverlapValidator(
        tx as unknown as TenantPrismaClient,
      );
      const overlapResult = await txValidator.checkOverlaps({
        organizationId: ctx.organizationId,
        startAt,
        endAt,
        instructorProfileId: instructorId,
        teacherId: instructorId,
        locationId: input.locationId,
        roomId: input.roomId ?? undefined,
        resourceIds: input.resourceIds ?? undefined,
      });

      if (overlapResult.hasOverlap) {
        const error = new Error(`Schedule Conflict: ${overlapResult.reason}`);
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).code = "SCHEDULE_CONFLICT";
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).conflictType = overlapResult.conflictType;
        throw error;
      }

      const appointment = await tx.appointment.create({
        data: {
          organizationId: ctx.organizationId,
          customerId: participants.customerId,
          customerProfileId: participants.customerProfileId,
          offeringId: input.offeringId,
          instructorProfileId: instructorId,
          locationId: input.locationId,
          roomId: input.roomId ?? null,
          status: "REQUESTED",
          startAt,
          endAt,
          durationMinutes: quote.durationMinutes,
          catalogQuoteId: quote.id,
          priceAmount: quote.amount,
          currency: quote.currency,
          serviceSnapshot: {catalogRequest:{version:1,actorUserId:ctx.userId,intentHash:catalogIntentHash},catalogQuote:{id:quote.id,hash:quote.hash,terms:quote.terms as unknown as Prisma.InputJsonValue}},
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          version: 1,
          ...(input.resourceIds && input.resourceIds.length > 0
            ? {
                resources: {
                  create: input.resourceIds.map((resourceId) => ({
                    organizationId: ctx.organizationId,
                    resourceId,
                  })),
                },
              }
            : {}),
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: {
            include: {
              resource: true,
            },
          },
        },
      });

      await bindAppointmentQuote(tx,ctx.organizationId,quote.id,appointment.id);
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.requested",
          idempotencyKey: `appointment:${appointment.id}:requested:${Date.now()}`,
          payload: {
            appointmentId: appointment.id,
            startAt: appointment.startAt.toISOString(),
            endAt: appointment.endAt.toISOString(),
            instructorProfileId: appointment.instructorProfileId,
            teacherId: appointment.instructorProfileId ?? undefined,
            locationId: appointment.locationId,
            roomId: appointment.roomId,
          },
        },
      });

      return appointment;
    });
  }

  // ----------------------------------------------------------------
  // Lifecycle: HELD
  // ----------------------------------------------------------------

  async holdAppointment(
    ctx: TenantContext,
    appointmentId: string,
    input?: HoldAppointmentInput,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (existing.status !== "REQUESTED") {
      throw new Error(`Cannot hold appointment in status: ${existing.status}`);
    }

    if (
      input?.expectedVersion !== undefined &&
      existing.version !== input.expectedVersion
    ) {
      const error = new Error(
        `OCC Conflict: Expected version ${input.expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    const holdMinutes = input?.holdDurationMinutes ?? 15;
    const holdExpiresAt = new Date(Date.now() + holdMinutes * 60000);

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "HELD",
          holdExpiresAt,
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.held",
          idempotencyKey: `appointment:${updated.id}:held:${Date.now()}`,
          payload: {
            appointmentId: updated.id,
            holdExpiresAt: holdExpiresAt.toISOString(),
          },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Lifecycle: CONFIRMED
  // ----------------------------------------------------------------

  async confirmAppointment(
    ctx: TenantContext,
    appointmentId: string,
    input?: ConfirmAppointmentInput,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (existing.status !== "REQUESTED" && existing.status !== "HELD") {
      throw new Error(
        `Cannot confirm appointment in status: ${existing.status}`,
      );
    }

    // Check if temporary hold expired
    if (
      existing.status === "HELD" &&
      existing.holdExpiresAt &&
      existing.holdExpiresAt.getTime() <= Date.now()
    ) {
      const error = new Error("Hold has expired and cannot be confirmed");
      (error as unknown as { code: string }).code = "HOLD_EXPIRED";
      throw error;
    }

    if (
      input?.expectedVersion !== undefined &&
      existing.version !== input.expectedVersion
    ) {
      const error = new Error(
        `OCC Conflict: Expected version ${input.expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    // Determine target room ID
    const targetRoomId =
      input?.roomId !== undefined ? input.roomId : existing.roomId;

    if (targetRoomId) {
      const room = await this.withTransaction(ctx, (tx) =>
        tx.room.findFirst({
          where: {
            id: targetRoomId,
            locationId: existing.locationId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        }),
      );
      if (!room) {
        throw new Error(`Room not found: ${targetRoomId}`);
      }
      if (room.status === "ARCHIVED") {
        throw new Error(
          `Cannot book appointment in ARCHIVED room: ${targetRoomId}`,
        );
      }
    }

    // Re-verify overlap on confirm inside transaction
    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      const effectiveInstructorId =
        input?.instructorProfileId ??
        input?.teacherId ??
        existing.instructorProfileId;
      const lockKeys = [
        `org:${ctx.organizationId}:teacher:${effectiveInstructorId}`,
        ...(targetRoomId
          ? [`org:${ctx.organizationId}:room:${targetRoomId}`]
          : []),
        ...(existing.resources
          ? existing.resources.map(
              (r) => `org:${ctx.organizationId}:resource:${r.resourceId}`,
            )
          : []),
      ].sort();

      if ("$executeRaw" in tx && typeof tx.$executeRaw === "function") {
        for (const key of lockKeys) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
        }
      }

      const effectiveInstructor = await this.readConfirmInstructor(
        tx,
        ctx.organizationId,
        effectiveInstructorId,
      );

      const txValidator = new OverlapValidator(
        tx as unknown as TenantPrismaClient,
      );
      const overlapResult = await txValidator.checkOverlaps({
        organizationId: ctx.organizationId,
        startAt: existing.startAt,
        endAt: existing.endAt,
        instructorProfileId: effectiveInstructorId ?? undefined,
        teacherId: effectiveInstructorId ?? undefined,
        locationId: existing.locationId,
        roomId: targetRoomId ?? undefined,
        resourceIds: existing.resources.map((r) => r.resourceId),
        excludeAppointmentId: existing.id,
      });

      if (overlapResult.hasOverlap) {
        const error = new Error(`Schedule Conflict: ${overlapResult.reason}`);
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).code = "SCHEDULE_CONFLICT";
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).conflictType = overlapResult.conflictType;
        throw error;
      }

      // Resolve price snapshot
      let priceAmount: Prisma.Decimal | null = null;
      let currency = "VND";

      if(existing.catalogQuoteId){
        if(input?.customPriceAmount!==undefined||effectiveInstructorId!==existing.instructorProfileId)throw Object.assign(new Error('Thay giá hoặc huấn luyện viên cần lệnh điều chỉnh báo giá.'),{code:'APPOINTMENT_QUOTE_AMENDMENT_REQUIRED',statusCode:409});
        const frozen=await readBoundAppointmentQuote(tx,{...ctx,sessionId:ctx.sessionId??'',actorKind:'STAFF'},existing);
        priceAmount=frozen.amount;currency=frozen.currency;
      } else if (input?.customPriceAmount !== undefined) {
        priceAmount = new Prisma.Decimal(input.customPriceAmount);
      } else {
        const activePrice = await tx.offeringPrice.findFirst({
          where: {
            offeringId: existing.offeringId,
            organizationId: ctx.organizationId,
            status: "ACTIVE",
            deletedAt: null,
          },
          orderBy: { effectiveFrom: "desc" },
        });
        if (activePrice) {
          priceAmount = activePrice.amount;
          currency = activePrice.currency;
        }
      }

      // Snapshot service details
      const roomRecord = targetRoomId
        ? await tx.room.findFirst({ where: { id: targetRoomId } })
        : null;
      const priorSnapshot = existing.serviceSnapshot;
      const serviceSnapshot = {
        ...(priorSnapshot && typeof priorSnapshot === "object" && !Array.isArray(priorSnapshot) ? priorSnapshot : {}),
        offeringName: existing.offering.name,
        offeringType: existing.offering.type,
        teacherName:
          effectiveInstructor?.staffProfile?.fullName ??
          effectiveInstructor?.fullName ??
          null,
        locationName: existing.location.name,
        roomName: roomRecord?.name ?? existing.room?.name ?? null,
        confirmedAt: new Date().toISOString(),
      };

      await lockAppointmentStaffMutation(tx, ctx, appointmentId, true);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "CONFIRMED",
          roomId: targetRoomId,
          instructorProfileId: effectiveInstructorId,
          confirmedAt: new Date(),
          holdExpiresAt: null,
          priceAmount,
          currency,
          serviceSnapshot,
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.confirmed",
          idempotencyKey: `appointment:${updated.id}:confirmed:${Date.now()}`,
          payload: {
            appointmentId: updated.id,
            priceAmount: priceAmount?.toString() ?? null,
            currency,
          },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Reschedule: Shifts [startAt, endAt)
  // ----------------------------------------------------------------

  async rescheduleAppointment(
    ctx: TenantContext,
    appointmentId: string,
    input: RescheduleAppointmentInput,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (
      existing.status !== "REQUESTED" &&
      existing.status !== "HELD" &&
      existing.status !== "CONFIRMED"
    ) {
      throw new Error(
        `Cannot reschedule appointment in status: ${existing.status}`,
      );
    }

    if (existing.version !== input.expectedVersion) {
      const error = new Error(
        `OCC Conflict: Expected version ${input.expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    const startAt = new Date(input.startAt);
    if(existing.catalogQuoteId&&((input.durationMinutes!==undefined&&input.durationMinutes!==existing.durationMinutes)||((input.instructorProfileId??input.teacherId??existing.instructorProfileId)!==existing.instructorProfileId)))throw Object.assign(new Error('Đổi thành phần giá hoặc thời lượng cần điều chỉnh báo giá.'),{code:'APPOINTMENT_QUOTE_AMENDMENT_REQUIRED',statusCode:409});
    const durationMinutes = input.durationMinutes ?? existing.durationMinutes;
    const endAt = new Date(startAt.getTime() + durationMinutes * 60000);
    const instructorId =
      input.instructorProfileId ??
      input.teacherId ??
      existing.instructorProfileId;
    const roomId = input.roomId !== undefined ? input.roomId : existing.roomId;
    const resourceIds =
      input.resourceIds !== undefined
        ? input.resourceIds
        : existing.resources.map((r) => r.resourceId);

    // Validate active entities if updated
    const currentInstructorId = existing.instructorProfileId;
    if (
      (input.instructorProfileId || input.teacherId) &&
      instructorId &&
      instructorId !== currentInstructorId
    ) {
      const instructor = await this.withTransaction(ctx, (tx) =>
        tx.instructorProfile.findFirst({
          where: {
            id: instructorId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
          include: { staffProfile: true },
        }),
      );
      if (
        !instructor ||
        instructor.status !== "ACTIVE" ||
        instructor.staffProfile?.status === "INACTIVE" ||
        instructor.staffProfile?.status === "ARCHIVED"
      ) {
        throw new Error("Teacher is inactive or not found");
      }
    }

    // Validate non-deleted active Location
    const location = await this.withTransaction(ctx, (tx) =>
      tx.location.findFirst({
        where: {
          id: existing.locationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      }),
    );
    if (!location) {
      throw new Error(`Location not found: ${existing.locationId}`);
    }
    if (location.status === "ARCHIVED") {
      throw new Error(
        `Cannot reschedule appointment at ARCHIVED location: ${existing.locationId}`,
      );
    }

    if (input.roomId) {
      const requestedRoomId = input.roomId;
      const room = await this.withTransaction(ctx, (tx) =>
        tx.room.findFirst({
          where: {
            id: requestedRoomId,
            locationId: existing.locationId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        }),
      );
      if (!room) {
        throw new Error(
          `Room not found or does not belong to location: ${input.roomId}`,
        );
      }
      if (room.status === "ARCHIVED") {
        throw new Error(
          `Cannot book appointment in ARCHIVED room: ${input.roomId}`,
        );
      }
    }

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      const lockKeys = [
        `org:${ctx.organizationId}:teacher:${instructorId}`,
        ...(roomId ? [`org:${ctx.organizationId}:room:${roomId}`] : []),
        ...(resourceIds
          ? resourceIds.map((r) => `org:${ctx.organizationId}:resource:${r}`)
          : []),
      ].sort();

      if ("$executeRaw" in tx && typeof tx.$executeRaw === "function") {
        for (const key of lockKeys) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
        }
      }

      await this.readConfirmInstructor(tx, ctx.organizationId, instructorId);
      await this.validateRescheduleVenue(tx, ctx.organizationId, existing.locationId, roomId);

      await this.validateRescheduleResources(
        tx,
        ctx.organizationId,
        existing.locationId,
        resourceIds,
      );

      const txValidator = new OverlapValidator(
        tx as unknown as TenantPrismaClient,
      );
      const overlapResult = await txValidator.checkOverlaps({
        organizationId: ctx.organizationId,
        startAt,
        endAt,
        instructorProfileId: instructorId ?? undefined,
        teacherId: instructorId ?? undefined,
        locationId: existing.locationId,
        roomId: roomId ?? undefined,
        resourceIds: resourceIds ?? undefined,
        excludeAppointmentId: existing.id,
      });

      if (overlapResult.hasOverlap) {
        const error = new Error(`Schedule Conflict: ${overlapResult.reason}`);
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).code = "SCHEDULE_CONFLICT";
        (
          error as unknown as {
            code: string;
            conflictType?: string | undefined;
          }
        ).conflictType = overlapResult.conflictType;
        throw error;
      }

      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      if (input.resourceIds !== undefined) {
        await tx.appointmentResource.deleteMany({
          where: { appointmentId: existing.id },
        });
        if (input.resourceIds.length > 0) {
          await tx.appointmentResource.createMany({
            data: input.resourceIds.map((resourceId) => ({
              organizationId: ctx.organizationId,
              appointmentId: existing.id,
              resourceId,
            })),
          });
        }
      }

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          startAt,
          endAt,
          durationMinutes,
          instructorProfileId: instructorId,
          roomId: roomId ?? null,
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.rescheduled",
          idempotencyKey: `appointment:${updated.id}:rescheduled:${Date.now()}`,
          payload: {
            appointmentId: updated.id,
            oldStartAt: existing.startAt.toISOString(),
            newStartAt: updated.startAt.toISOString(),
            instructorProfileId: updated.instructorProfileId,
            teacherId: updated.instructorProfileId ?? undefined,
          },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Lifecycle: COMPLETED
  // ----------------------------------------------------------------

  async completeAppointment(
    ctx: TenantContext,
    appointmentId: string,
    expectedVersion?: number,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (existing.status !== "CONFIRMED") {
      throw new Error(
        `Cannot complete appointment in status: ${existing.status}`,
      );
    }

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      const error = new Error(
        `OCC Conflict: Expected version ${expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.completed",
          idempotencyKey: `appointment:${updated.id}:completed:${Date.now()}`,
          payload: { appointmentId: updated.id },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Terminal Lifecycle: CANCELLED
  // ----------------------------------------------------------------

  async cancelAppointment(
    ctx: TenantContext,
    appointmentId: string,
    input?: CancelAppointmentInput,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    const terminalStatuses = [
      "CANCELLED",
      "DECLINED",
      "NO_SHOW",
      "EXPIRED",
      "COMPLETED",
    ];
    if (terminalStatuses.includes(existing.status)) {
      throw new Error(
        `Cannot cancel appointment already in terminal status: ${existing.status}`,
      );
    }

    if (
      input?.expectedVersion !== undefined &&
      existing.version !== input.expectedVersion
    ) {
      const error = new Error(
        `OCC Conflict: Expected version ${input.expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancellationReason: input?.cancellationReason ?? "Cancelled by user",
          holdExpiresAt: null,
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.cancelled",
          idempotencyKey: `appointment:${updated.id}:cancelled:${Date.now()}`,
          payload: {
            appointmentId: updated.id,
            reason: updated.cancellationReason,
          },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Terminal Lifecycle: DECLINED
  // ----------------------------------------------------------------

  async declineAppointment(
    ctx: TenantContext,
    appointmentId: string,
    reason?: string,
    expectedVersion?: number,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (existing.status !== "REQUESTED" && existing.status !== "HELD") {
      throw new Error(
        `Cannot decline appointment in status: ${existing.status}`,
      );
    }

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      const error = new Error(
        `OCC Conflict: Expected version ${expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "DECLINED",
          cancellationReason: reason ?? "Declined by provider",
          holdExpiresAt: null,
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.declined",
          idempotencyKey: `appointment:${updated.id}:declined:${Date.now()}`,
          payload: { appointmentId: updated.id, reason },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Terminal Lifecycle: NO_SHOW
  // ----------------------------------------------------------------

  async markNoShow(
    ctx: TenantContext,
    appointmentId: string,
    expectedVersion?: number,
  ) {
    await AppointmentPolicies.canManage(ctx);

    const existing = await this.getAppointment(ctx, appointmentId);

    if (existing.status !== "CONFIRMED") {
      throw new Error(
        `Cannot mark NO_SHOW on appointment in status: ${existing.status}`,
      );
    }

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      const error = new Error(
        `OCC Conflict: Expected version ${expectedVersion}, got ${existing.version}`,
      );
      (error as unknown as { code: string }).code = "OCC_CONFLICT";
      throw error;
    }

    return this.withTransaction(ctx, async (tx) => {
      await authorizeAppointmentStaffMutation(tx, ctx);
      await lockAppointmentStaffMutation(tx, ctx, appointmentId);

      const updated = await tx.appointment.update({
        where: {
          id: appointmentId,
          organizationId: ctx.organizationId,
          version: existing.version,
          status: existing.status,
          deletedAt: null,
        },
        data: {
          status: "NO_SHOW",
          version: { increment: 1 },
        },
        include: {
          offering: true,
          instructorProfile: {
            include: {
              staffProfile: true,
            },
          },
          location: true,
          room: true,
          customerProfile: true,
          resources: { include: { resource: true } },
        },
      });

      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "appointment.no_show",
          idempotencyKey: `appointment:${updated.id}:no_show:${Date.now()}`,
          payload: { appointmentId: updated.id },
        },
      });

      return updated;
    });
  }

  // ----------------------------------------------------------------
  // Hold Expiration Scanner (Idempotent)
  // ----------------------------------------------------------------

  async expireHolds(ctx: TenantContext): Promise<number> {
    await AppointmentPolicies.canManage(ctx);

    const now = new Date();
    const expiredAppointments = await this.withTransaction(ctx, (tx) =>
      tx.appointment.findMany({
        where: {
          organizationId: ctx.organizationId,
          status: "HELD",
          holdExpiresAt: { lte: now },
          deletedAt: null,
        },
      }),
    );

    let count = 0;
    for (const app of expiredAppointments) {
      const changed = await this.withTransaction(ctx, async (tx) => {
        try {
          await tx.appointment.update({
            where: {
              id: app.id,
              organizationId: ctx.organizationId,
              status: "HELD",
              version: app.version,
              holdExpiresAt: { lte: new Date() },
              deletedAt: null,
            },
            data: { status: "EXPIRED", version: { increment: 1 } },
          });
        } catch (error) {
          // Another transition won the row; expiry must not overwrite its result.
          if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "P2025"
          )
            return false;
          throw error;
        }
        await tx.outboxEvent.create({
          data: {
            organizationId: ctx.organizationId,
            eventType: "appointment.expired",
            idempotencyKey: `appointment:${app.id}:expired`,
            payload: { appointmentId: app.id },
          },
        });
        return true;
      });
      if (changed) count++;
    }

    return count;
  }

  /**
   * getAvailableRoomsForAppointment — Tìm các phòng khả dụng tại cơ sở cho khung giờ hẹn
   */
  async getAvailableRoomsForAppointment(
    ctx: TenantContext,
    appointmentId: string,
  ): Promise<ResolveRoomsForAppointmentResult> {
    await AppointmentPolicies.canRead(ctx);
    const existing = await this.getAppointment(ctx, appointmentId);

    return this.withTransaction(ctx, async (tx) => {
      const allRooms = await tx.room.findMany({
        where: {
          locationId: existing.locationId,
          organizationId: ctx.organizationId,
          status: "ACTIVE",
          deletedAt: null,
        },
        orderBy: { name: "asc" },
      });

      const validator = new OverlapValidator(
        tx as unknown as TenantPrismaClient,
      );
      const availableRooms: AvailableRoomOption[] = [];
      let conflictCount = 0;

      for (const room of allRooms) {
        const check = await validator.checkOverlaps({
          organizationId: ctx.organizationId,
          startAt: existing.startAt,
          endAt: existing.endAt,
          locationId: existing.locationId,
          roomId: room.id,
          excludeAppointmentId: existing.id,
        });

        if (check.hasOverlap) {
          conflictCount++;
          availableRooms.push({
            id: room.id,
            name: room.name,
            capacity: room.capacity ?? 1,
            locationId: room.locationId,
            isAvailable: false,
            conflictReason: check.reason,
          });
        } else {
          availableRooms.push({
            id: room.id,
            name: room.name,
            capacity: room.capacity ?? 1,
            locationId: room.locationId,
            isAvailable: true,
          });
        }
      }

      const freeRooms = availableRooms.filter((r) => r.isAvailable);
      const suggestedRoomId =
        freeRooms.length === 1 && freeRooms[0] ? freeRooms[0].id : null;

      return {
        appointmentId: existing.id,
        locationId: existing.locationId,
        startAt: existing.startAt,
        endAt: existing.endAt,
        availableRooms,
        suggestedRoomId,
        conflictCount,
      };
    });
  }
}
