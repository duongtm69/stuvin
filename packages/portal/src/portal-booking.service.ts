import {
  prisma,
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type Enrollment,
  type Appointment,
} from "@stuvin/db";
import {
  type TenantContext,
  type BookClassDTO,
  type BookAppointmentDTO,
  type CancelBookingDTO,
  PortalNotFoundError,
  PortalDomainError,
  IdempotencyConflictError,
  PortalConcurrencyError,
} from "./types.ts";
import {
  assertCanAccessPortal,
  assertCanCreateBooking,
  assertCanCancelBooking,
} from "./policies.ts";
import { PortalAccessService } from "./portal-access.service.ts";
import { WaiverService } from "@stuvin/customer";
import { createPortalAppointment } from "./portal-appointment";
import { cancelPortalClass } from "./portal-class-cancellation";
import { cancelPortalAppointment } from "./portal-appointment-cancellation";
import {
  acquireSessionLock,
  getOccurrenceOccupancyAndCapacity,
  checkDuplicateBooking,
  CANONICAL_INITIAL_BOOKING_STATE,
} from "@stuvin/class";
import { CreditService } from "@stuvin/credit";
import { selectBestEntitlementFEFO } from "@stuvin/entitlement";

export class PortalBookingService {
  private portalAccessService: PortalAccessService;

  constructor(
    _tenantDb?: TenantPrismaClient,
    portalAccessService?: PortalAccessService,
  ) {
    this.portalAccessService =
      portalAccessService || new PortalAccessService(_tenantDb);
  }

  /**
   * Helper: Advisory lock on tenant resource
   */
  private async acquireAdvisoryLock(
    tx: Prisma.TransactionClient,
    key: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }

  /**
   * List memberships, active entitlements, and remaining credit balances.
   */
  async getMyMembershipsAndCredits(
    ctx: TenantContext,
    customerProfileId: string,
  ) {
    assertCanAccessPortal(ctx);

    return await withTenantContext(ctx.organizationId, async (tx) => {
      // Verify user owns/accesses this customer profile
      const access = await tx.customerPortalAccess.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId,
          status: "ACTIVE",
          deletedAt: null,
        },
        include: {
          customerProfile: {
            include: {
              relationships: {
                where: { status: "ACTIVE", deletedAt: null },
              },
            },
          },
        },
      });

      if (!access) {
        throw new PortalNotFoundError("Customer profile not found");
      }

      const participantCustomerIds: string[] = [customerProfileId];
      for (const rel of access.customerProfile.relationships) {
        if (!participantCustomerIds.includes(rel.relatedCustomerId)) {
          participantCustomerIds.push(rel.relatedCustomerId);
        }
      }

      // Get active entitlements for customer
      const entitlements = await tx.entitlement.findMany({
        where: {
          organizationId: ctx.organizationId,
          customerId: customerProfileId,
          status: "ACTIVE",
        },
        include: {
          offering: true,
        },
      });

      const creditSummary = entitlements.map((ent) => ({
        id: ent.id,
        offeringId: ent.offeringId,
        offeringName: ent.offering.name,
        offeringType: ent.offering.type,
        status: ent.status,
        remainingCredits: ent.remainingCredits || 0,
        initialCredits: ent.initialCredits || 0,
        validFrom: ent.validFrom,
        validUntil: ent.validUntil,
        customerId: ent.customerId,
      }));

      return {
        customerProfileId,
        entitlements: creditSummary,
      };
    });
  }

  /**
   * List invoices and payments.
   */
  async getMyInvoices(ctx: TenantContext, customerProfileId: string) {
    assertCanAccessPortal(ctx);

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const access = await tx.customerPortalAccess.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId,
          status: "ACTIVE",
          deletedAt: null,
        },
        include: {
          customerProfile: {
            include: {
              relationships: {
                where: { status: "ACTIVE", deletedAt: null },
              },
            },
          },
        },
      });

      if (!access) {
        throw new PortalNotFoundError("Customer profile not found");
      }

      const participantCustomerIds: string[] = [customerProfileId];
      for (const rel of access.customerProfile.relationships) {
        if (!participantCustomerIds.includes(rel.relatedCustomerId)) {
          participantCustomerIds.push(rel.relatedCustomerId);
        }
      }

      interface InvoiceWithPayments {
        id: string;
        paymentCode: string;
        description: string;
        status: string;
        amount: unknown;
        currency: string;
        dueAt: Date | null;
        createdAt: Date;
        payments: Array<{
          id: string;
          amount: unknown;
          provider: string;
          status: string;
          receivedAt: Date;
        }>;
      }

      const invoices = (await tx.invoice.findMany({
        where: {
          organizationId: ctx.organizationId,
          customerProfileId: { in: participantCustomerIds },
        },
        include: {
          payments: true,
        },
        orderBy: { createdAt: "desc" },
      })) as unknown as InvoiceWithPayments[];

      return invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.paymentCode,
        description: inv.description,
        status: inv.status,
        totalAmount: Number(inv.amount),
        paidAmount: inv.status === "PAID" ? Number(inv.amount) : 0,
        currency: inv.currency,
        dueDate: inv.dueAt,
        createdAt: inv.createdAt,
        payments: (inv.payments || []).map((p) => ({
          id: p.id,
          amount: Number(p.amount),
          provider: p.provider,
          status: p.status,
          paidAt: p.receivedAt,
        })),
      }));
    });
  }

  /**
   * List bookings (classes and appointments) for customer and authorized dependents.
   */
  async getMyBookings(ctx: TenantContext, customerProfileId: string) {
    assertCanAccessPortal(ctx);

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const access = await tx.customerPortalAccess.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId,
          status: "ACTIVE",
          deletedAt: null,
        },
        include: {
          customerProfile: {
            include: {
              relationships: {
                where: { status: "ACTIVE", deletedAt: null },
              },
            },
          },
        },
      });

      if (!access) {
        throw new PortalNotFoundError("Customer profile not found");
      }

      const participantCustomerIds: string[] = [customerProfileId];
      for (const rel of access.customerProfile.relationships) {
        if (!participantCustomerIds.includes(rel.relatedCustomerId)) {
          participantCustomerIds.push(rel.relatedCustomerId);
        }
      }

      const [enrollments, appointments] = await Promise.all([
        tx.enrollment.findMany({
          where: {
            organizationId: ctx.organizationId,
            customerProfileId: { in: participantCustomerIds },
            deletedAt: null,
          },
          include: {
            classSchedule: {
              include: {
                room: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        }),
        tx.appointment.findMany({
          where: {
            organizationId: ctx.organizationId,
            customerId: customerProfileId,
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
          },
          orderBy: { startAt: "desc" },
        }),
      ]);

      return {
        classEnrollments: enrollments.map((e) => ({
          id: e.id,
          studentId: e.customerProfileId,
          customerProfileId: e.customerProfileId,
          scheduleId: e.classScheduleId,
          className: e.classSchedule.name,
          roomName: e.classSchedule.room?.name,
          startAt: e.classSchedule.startAt,
          endAt: e.classSchedule.endAt,
          status: e.status,
          createdAt: e.createdAt,
        })),
        appointments: appointments.map((a) => ({
          id: a.id,
          offeringId: a.offeringId,
          offeringName:
            a.offering?.name ?? (a.serviceSnapshot as any)?.offeringName,
          teacherName:
            a.instructorProfile?.staffProfile?.fullName ??
            (a.serviceSnapshot as any)?.teacherName,
          locationName:
            a.location?.name ?? (a.serviceSnapshot as any)?.locationName,
          roomName: a.room?.name ?? (a.serviceSnapshot as any)?.roomName,
          startAt: a.startAt,
          endAt: a.endAt,
          status: a.status,
          holdExpiresAt: a.holdExpiresAt,
          priceAmount: Number(a.priceAmount),
          currency: a.currency,
          createdAt: a.createdAt,
        })),
      };
    });
  }

  /**
   * Self-book or Dependent-book a class.
   */
  async bookClass(ctx: TenantContext, dto: BookClassDTO): Promise<Enrollment> {
    assertCanAccessPortal(ctx);
    assertCanCreateBooking(ctx);

    const participantCustomerId =
      dto.participantCustomerProfileId ||
      dto.studentId ||
      dto.customerProfileId;

    return await prisma.$transaction(
      async (tx) => {
        // 0. Enforce transaction-local PostgreSQL RLS context
        await tx.$executeRawUnsafe(
          "SELECT set_config('app.current_organization_id', $1, true)",
          ctx.organizationId,
        );

        // 1. Authorize dependent relationship
        await this.portalAccessService.assertDependentAuthorized(
          ctx,
          dto.customerProfileId,
          participantCustomerId,
          tx,
        );

        // 1b. Enforce Waiver Policy fail-closed
        const org = await tx.organization.findUnique({
          where: { id: ctx.organizationId },
          select: { settings: true },
        });
        const orgSettings = (org?.settings as Record<string, any>) || {};
        const waiverSettings = orgSettings.waivers || {};
        const policiesSettings = orgSettings.policies || {};
        if (waiverSettings.required === true || policiesSettings.waiverRequired === true) {
          const requiredVersion =
            waiverSettings.GENERAL?.version || waiverSettings.version || "v1.0";
          const isSigned = await WaiverService.isWaiverValid(
            ctx.organizationId,
            participantCustomerId,
            "GENERAL",
            tx,
            requiredVersion,
          );
          if (!isSigned) {
            throw new PortalDomainError(
              "WAIVER_REQUIRED: Vui lòng ký bản cam kết miễn trừ trách nhiệm trước khi đặt lớp",
              "WAIVER_REQUIRED",
              400,
            );
          }
        }

        // 2. Check Idempotency
        if (dto.idempotencyKey) {
          const existingOutbox = await tx.outboxEvent.findFirst({
            where: {
              organizationId: ctx.organizationId,
              idempotencyKey: dto.idempotencyKey,
            },
          });
          if (existingOutbox) {
            const payload = existingOutbox.payload as Record<
              string,
              unknown
            > | null;
            if (
              (payload?.participantCustomerId &&
                payload.participantCustomerId !== participantCustomerId) ||
              payload?.classScheduleId !== dto.classScheduleId
            ) {
              throw new IdempotencyConflictError(
                "Idempotency conflict for class booking",
              );
            }
            return payload.enrollment as Enrollment;
          }
        }

        // 3. Resolve session occurrence and check capacity under lock
        let targetSessionId = dto.classSessionId;
        if (!targetSessionId) {
          const candidateSessions = await tx.classSession.findMany({
            where: {
              classScheduleId: dto.classScheduleId,
              organizationId: ctx.organizationId,
              deletedAt: null,
            },
          });
          if (candidateSessions.length === 1 && candidateSessions[0]) {
            targetSessionId = candidateSessions[0].id;
          }
        }

        let isCapacityFull = false;
        let schedule: any = null;

        if (targetSessionId) {
          await acquireSessionLock(tx, ctx.organizationId, targetSessionId);
          const capInfo = await getOccurrenceOccupancyAndCapacity(
            tx,
            ctx.organizationId,
            targetSessionId,
            dto.classScheduleId,
          );
          schedule = capInfo.schedule;
          isCapacityFull = capInfo.isCapacityFull;

          const duplicate = await checkDuplicateBooking(
            tx,
            ctx.organizationId,
            targetSessionId,
            participantCustomerId,
          );
          if (duplicate) {
            throw new PortalDomainError(
              "Student is already enrolled in this class",
              "ALREADY_ENROLLED",
              400,
            );
          }
        } else {
          await this.acquireAdvisoryLock(
            tx,
            `org:${ctx.organizationId}:schedule:${dto.classScheduleId}`,
          );
          schedule = await tx.classSchedule.findFirst({
            where: {
              id: dto.classScheduleId,
              organizationId: ctx.organizationId,
              deletedAt: null,
            },
          });

          if (!schedule) {
            throw new PortalNotFoundError("Class schedule not found");
          }

          const activeCount = await tx.enrollment.count({
            where: {
              organizationId: ctx.organizationId,
              classScheduleId: dto.classScheduleId,
              status: { in: ["ACTIVE", "BOOKED"] },
              deletedAt: null,
            },
          });

          isCapacityFull =
            schedule.maxCapacity !== null &&
            activeCount >= schedule.maxCapacity;

          const existingEnrollment = await tx.enrollment.findFirst({
            where: {
              organizationId: ctx.organizationId,
              classScheduleId: dto.classScheduleId,
              customerProfileId: participantCustomerId,
              status: { in: ["ACTIVE", "BOOKED", "WAITLISTED"] },
              deletedAt: null,
            },
          });

          if (existingEnrollment) {
            throw new PortalDomainError(
              "Student is already enrolled in this class",
              "ALREADY_ENROLLED",
              400,
            );
          }
        }

        if (
          (schedule.classType === "PRIVATE_CLASS" || schedule.isPrivate) &&
          (!Number.isInteger(schedule.maxCapacity) || schedule.maxCapacity < 1)
        ) {
          throw new PortalDomainError(
            "Lớp riêng tư chưa được thiết lập sĩ số hợp lệ",
            "PRIVATE_CLASS_CAPACITY_REQUIRED",
            400,
          );
        }

        if (isCapacityFull && !dto.allowWaitlist) {
          throw new PortalConcurrencyError("Class is already full");
        }

        let creditConsumedId: string | null = null;
        let eligibleEntitlement: any = null;
        let spotInfo: { spotId: string; spotLabel: string } | null = null;

        if (dto.spotId && targetSessionId) {
          const spot = await tx.spot.findFirst({
            where: {
              id: dto.spotId,
              organizationId: ctx.organizationId,
              deletedAt: null,
              status: "ACTIVE",
            },
            include: { spotLayout: true },
          });
          if (!spot) {
            throw new PortalNotFoundError("Spot not found or unavailable");
          }

          const sessionObj = await tx.classSession.findFirst({
            where: {
              id: targetSessionId,
              organizationId: ctx.organizationId,
              deletedAt: null,
            },
            select: { overrideRoomId: true },
          });
          const effectiveRoomId = sessionObj?.overrideRoomId || schedule?.roomId;
          if (!effectiveRoomId || spot.spotLayout.roomId !== effectiveRoomId) {
            throw new PortalDomainError(
              "Spot does not belong to the room for this session",
              "INVALID_SPOT",
              400,
            );
          }

          const existingEnrollments = await tx.enrollment.findMany({
            where: {
              organizationId: ctx.organizationId,
              classSessionId: targetSessionId,
              status: { in: ["ACTIVE", "BOOKED"] },
              deletedAt: null,
            },
            select: { notes: true },
          });

          for (const enr of existingEnrollments) {
            if (enr.notes) {
              try {
                const parsed = JSON.parse(enr.notes);
                if (parsed?.spotId === dto.spotId || parsed?.spot?.id === dto.spotId) {
                  throw new PortalDomainError(
                    "Vị trí này đã có người đặt, vui lòng chọn vị trí khác",
                    "SPOT_ALREADY_TAKEN",
                    409,
                  );
                }
              } catch (e) {
                if (e instanceof PortalDomainError) throw e;
              }
            }
          }

          spotInfo = { spotId: spot.id, spotLabel: spot.label };
        }

        // If full and waitlist allowed, place into WAITLISTED without debiting credits
        if (isCapacityFull && dto.allowWaitlist) {
          const waitlistCount = await tx.enrollment.count({
            where: {
              organizationId: ctx.organizationId,
              status: "WAITLISTED",
              deletedAt: null,
              ...(targetSessionId
                ? { classSessionId: targetSessionId }
                : { classScheduleId: dto.classScheduleId }),
            },
          });

          const waitlistEnrollment = await tx.enrollment.create({
            data: {
              organizationId: ctx.organizationId,
              classScheduleId: dto.classScheduleId,
              classSessionId: targetSessionId || null,
              customerProfileId: participantCustomerId,
              status: "WAITLISTED",
              waitlistPosition: waitlistCount + 1,
              enrolledAt: new Date(),
            },
          });

          if (dto.idempotencyKey) {
            await tx.outboxEvent.create({
              data: {
                organizationId: ctx.organizationId,
                eventType: "portal.class_waitlisted",
                idempotencyKey: dto.idempotencyKey,
                payload: {
                  customerProfileId: participantCustomerId,
                  classScheduleId: dto.classScheduleId,
                  classSessionId: targetSessionId || null,
                  enrollment: waitlistEnrollment,
                },
              },
            });
          }

          return waitlistEnrollment;
        }

        // A direct booking without credit is only valid for an explicitly free class.
        // Paid enrollment must settle through the checkout/payment workflow.
        if (!dto.useCredit) {
          const price =
            schedule.enrollmentFeeAmount === null
              ? null
              : Number(schedule.enrollmentFeeAmount);
          if (price === null || !Number.isFinite(price) || price < 0) {
            throw new PortalDomainError(
              "Studio chưa cấu hình giá đặt lẻ cho lớp này.",
              "PRICING_NOT_CONFIGURED",
              409,
            );
          }
          if (price > 0) {
            throw new PortalDomainError(
              "Vui lòng thanh toán đặt lẻ hoặc sử dụng gói còn hiệu lực.",
              "CHECKOUT_REQUIRED",
              409,
            );
          }
        }

        // 4. Resolve session bounds for clock-based entitlement eligibility
        let sessionStartTime = new Date();
        let sessionEndTime = new Date();
        if (targetSessionId) {
          const sess = await tx.classSession.findFirst({
            where: { id: targetSessionId, organizationId: ctx.organizationId },
          });
          if (sess) {
            sessionStartTime = sess.startsAt;
            sessionEndTime = sess.endsAt;
          }
        } else if (schedule?.startDate) {
          sessionStartTime = schedule.startDate;
          sessionEndTime = schedule.endDate || schedule.startDate;
        }

        if (dto.useCredit) {
          const candidates = await tx.entitlement.findMany({
            where: {
              organizationId: ctx.organizationId,
              customerId: {
                in: [dto.customerProfileId, participantCustomerId],
              },
              status: "ACTIVE",
            },
          });

          const bestCandidate = selectBestEntitlementFEFO(
            candidates,
            sessionStartTime,
            sessionEndTime,
          );

          if (!bestCandidate) {
            throw new PortalDomainError(
              "No valid credit available to book this class",
              "INSUFFICIENT_CREDIT",
              400,
            );
          }

          eligibleEntitlement = bestCandidate;
        }

        // 5. Create confirmed enrollment
        const enrollment = await tx.enrollment.create({
          data: {
            organizationId: ctx.organizationId,
            classScheduleId: dto.classScheduleId,
            classSessionId: targetSessionId || null,
            customerProfileId: participantCustomerId,
            status: CANONICAL_INITIAL_BOOKING_STATE,
            enrolledAt: new Date(),
            entitlementId: eligibleEntitlement?.id || null,
            notes: spotInfo ? JSON.stringify(spotInfo) : null,
          },
        });

        // 5.5 If using credit, atomically consume credit using canonical CreditService
        if (dto.useCredit && eligibleEntitlement) {
          let consumeRes;
          try {
            consumeRes = await CreditService.consumeCreditForBooking(tx, {
              organizationId: ctx.organizationId,
              customerId: eligibleEntitlement.customerId,
              bookingId: enrollment.id,
              entitlementId: eligibleEntitlement.id,
              idempotencyKey: dto.idempotencyKey
                ? `cle_bk_${dto.idempotencyKey}`
                : `cle_bk_${enrollment.id}`,
              sessionStartTime,
              sessionEndTime,
            });
          } catch (error) {
            if (
              error instanceof Error &&
              error.message.startsWith("CONCURRENCY_CONFLICT:")
            ) {
              throw new PortalConcurrencyError(
                "Credit was modified concurrently; please retry",
              );
            }
            throw error;
          }
          creditConsumedId = consumeRes.ledgerEntryId || null;
        }

        // 6. Record outbox event with idempotencyKey
        if (dto.idempotencyKey) {
          await tx.outboxEvent.create({
            data: {
              organizationId: ctx.organizationId,
              eventType: "portal.class_booked",
              idempotencyKey: dto.idempotencyKey,
              payload: {
                customerProfileId: participantCustomerId,
                classScheduleId: dto.classScheduleId,
                classSessionId: targetSessionId || null,
                enrollment,
                creditConsumedId,
              },
            },
          });
        }

        return enrollment;
      },
      { maxWait: 5000, timeout: 15000 },
    );
  }

  /**
   * Self-book or Dependent-book an appointment with availability hold.
   */
  async bookAppointment(
    ctx: TenantContext,
    dto: BookAppointmentDTO,
    mode: "REQUESTED" | "HELD" = "HELD",
  ): Promise<Appointment> {
    assertCanAccessPortal(ctx);
    assertCanCreateBooking(ctx);
    return createPortalAppointment(ctx, dto, this.portalAccessService, mode);
  }

  /**
   * Cancel an existing booking (class enrollment or appointment).
   */
  async cancelBooking(ctx: TenantContext, dto: CancelBookingDTO) {
    assertCanAccessPortal(ctx);
    assertCanCancelBooking(ctx);

    if (dto.bookingType === "CLASS_ENROLLMENT") {
      return (
        await cancelPortalClass(
          ctx,
          {
            enrollmentId: dto.bookingId,
            customerProfileId: dto.customerProfileId,
            reason: dto.reason,
            idempotencyKey: dto.idempotencyKey,
          },
          this.portalAccessService,
        )
      ).enrollment;
    } else {
      return cancelPortalAppointment(
        ctx,
        {
          appointmentId: dto.bookingId,
          customerProfileId: dto.customerProfileId,
          reason: dto.reason,
          idempotencyKey: dto.idempotencyKey,
        },
        this.portalAccessService,
      );
    }
  }
}
