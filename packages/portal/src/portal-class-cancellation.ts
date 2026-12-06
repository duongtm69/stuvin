import { createHash } from "node:crypto";
import { Prisma, withTenantContext, type Enrollment } from "@stuvin/db";
import {
  acquireSessionLock,
  CAPACITY_CONSUMING_BOOKING_STATES,
} from "@stuvin/class";
import { CreditService } from "@stuvin/credit";
import { selectBestEntitlementFEFO } from "@stuvin/entitlement";
import { WaiverService } from "@stuvin/customer";
import { z } from "zod";
import { resolveParticipantAuthority } from "./portal-participant-authority";
import { PortalAccessService } from "./portal-access.service";
import { assertCanAccessPortal, assertCanCancelBooking } from "./policies";
import {
  PortalAccessDeniedError,
  DependentUnauthorizedError,
  PortalDomainError,
  PortalNotFoundError,
  IdempotencyConflictError,
  type TenantContext,
} from "./types";

export const CancelPortalClassSchema = z.object({
  enrollmentId: z.string().trim().min(1).max(200),
  customerProfileId: z.string().trim().min(1).max(200).optional(),
  reason: z.string().trim().min(1).max(255).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});
type Input = z.infer<typeof CancelPortalClassSchema>;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cancelledStates = [
  "CANCELLED",
  "CANCELLED_EARLY",
  "CANCELLED_LATE",
  "CANCELLED_BY_STUDIO",
];

export async function cancelPortalClass(
  ctx: TenantContext,
  input: Input,
  access = new PortalAccessService(),
) {
  assertCanAccessPortal(ctx);
  assertCanCancelBooking(ctx);
  const dto = CancelPortalClassSchema.parse(input);
  const commandKey = dto.idempotencyKey
    ? `class-cancel-intent:${digest([ctx.organizationId, ctx.userId, dto.idempotencyKey])}`
    : null;
  const intentHash = digest({
    enrollmentId: dto.enrollmentId,
    customerProfileId: dto.customerProfileId ?? null,
    reason: dto.reason ?? null,
  });
  return withTenantContext(
    ctx.organizationId,
    async (tx) => {
      if (commandKey)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${commandKey}))`;
      const pointer = await tx.enrollment.findFirst({
        where: {
          id: dto.enrollmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        select: {
          classScheduleId: true,
          classSessionId: true,
          customerProfileId: true,
        },
      });
      if (!pointer) throw new PortalNotFoundError("Enrollment not found");
      // Match booking's authority-before-occurrence lock order, including queued revocations.
      const base = await resolveParticipantAuthority(
        tx,
        ctx,
        pointer.customerProfileId,
        dto.customerProfileId,
        access,
      );
      // Use the same occurrence/schedule lock as booking and checkout before touching a seat.
      if (pointer.classSessionId)
        await acquireSessionLock(
          tx,
          ctx.organizationId,
          pointer.classSessionId,
        );
      else
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${ctx.organizationId}:schedule:${pointer.classScheduleId}`}))`;
      await tx.$queryRaw`SELECT id FROM enrollments WHERE id=${dto.enrollmentId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM class_schedules WHERE id=${pointer.classScheduleId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      if (pointer.classSessionId)
        await tx.$queryRaw`SELECT id FROM class_sessions WHERE id=${pointer.classSessionId} AND "organizationId"=${ctx.organizationId} FOR SHARE`;
      const enrollment = await tx.enrollment.findFirst({
        where: {
          id: dto.enrollmentId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      });
      if (
        !enrollment ||
        enrollment.classScheduleId !== pointer.classScheduleId ||
        enrollment.classSessionId !== pointer.classSessionId ||
        enrollment.customerProfileId !== pointer.customerProfileId
      )
        throw new PortalDomainError(
          "Booking occurrence changed; retry cancellation",
          "CONCURRENCY_CONFLICT",
          409,
        );
      await access.assertDependentAuthorized(
        ctx,
        base,
        enrollment.customerProfileId,
        tx,
      );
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
      const previous = commandKey
        ? await tx.outboxEvent.findFirst({
            where: {
              organizationId: ctx.organizationId,
              idempotencyKey: commandKey,
            },
            select: { payload: true },
          })
        : null;
      if (
        previous &&
        (previous.payload as { intentHash?: string } | null)?.intentHash !==
          intentHash
      )
        throw new IdempotencyConflictError();
      const recordCommand = async () => {
        if (commandKey && !previous)
          await tx.outboxEvent.create({
            data: {
              organizationId: ctx.organizationId,
              eventType: "portal.class_cancel_command",
              idempotencyKey: commandKey,
              payload: {
                intentHash,
                enrollmentId: enrollment.id,
                actorUserId: ctx.userId,
                customerProfileId: base,
                participantCustomerProfileId: enrollment.customerProfileId,
              },
            },
          });
      };
      if (cancelledStates.includes(enrollment.status)) {
        await recordCommand();
        return {
          enrollment,
          creditRestored: enrollment.refundedCredit,
          waitlistPromoted: false,
        };
      }
      if (!["BOOKED", "ACTIVE", "WAITLISTED"].includes(enrollment.status))
        throw new PortalDomainError(
          "Only a booked or waitlisted place can be cancelled",
          "INVALID_BOOKING_STATE",
          409,
        );
      const [schedule, session, studio] = await Promise.all([
        tx.classSchedule.findFirst({
          where: {
            id: enrollment.classScheduleId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        }),
        enrollment.classSessionId
          ? tx.classSession.findFirst({
              where: {
                id: enrollment.classSessionId,
                organizationId: ctx.organizationId,
                classScheduleId: enrollment.classScheduleId,
                deletedAt: null,
              },
            })
          : null,
        tx.organization.findFirstOrThrow({
          where: { id: ctx.organizationId, deletedAt: null },
          select: { timezone: true, settings: true },
        }),
      ]);
      if (!schedule || (enrollment.classSessionId && !session))
        throw new PortalNotFoundError("Class occurrence not found");
      if (
        !["SCHEDULED", "ONGOING"].includes(schedule.status) ||
        (session && !["SCHEDULED", "ONGOING"].includes(session.status))
      )
        throw new PortalDomainError(
          "Class occurrence is not active",
          "INVALID_BOOKING_STATE",
          409,
        );
      const start = session?.startsAt ?? schedule.startAt,
        end = session?.endsAt ?? schedule.endAt;
      let now = new Date();
      if (start <= now)
        throw new PortalDomainError(
          "A class that has started cannot be cancelled by the customer",
          "CLASS_ALREADY_STARTED",
          409,
        );
      const settings = studio.settings as {
        cancellationPolicy?: { lateCancellationWindowHours?: unknown };
        waivers?: {
          required?: boolean;
          GENERAL?: { version?: string };
          version?: string;
        };
      } | null;
      const cutoff =
        schedule.cancellationCutoffHours ??
        settings?.cancellationPolicy?.lateCancellationWindowHours;
      if (typeof cutoff !== "number" || !Number.isFinite(cutoff) || cutoff < 0)
        throw new PortalDomainError(
          "Class cancellation policy is not configured",
          "CANCELLATION_POLICY_NOT_CONFIGURED",
          409,
        );
      let early = start.getTime() - now.getTime() >= cutoff * 3600000;
      const freedSeat =
        enrollment.status === "BOOKED" || enrollment.status === "ACTIVE";
      const scope = {
        organizationId: ctx.organizationId,
        classScheduleId: schedule.id,
        classSessionId: enrollment.classSessionId,
        deletedAt: null,
      };
      const waiting =
        freedSeat && schedule.enableWaitlist
          ? await tx.enrollment.findMany({
              where: { ...scope, status: "WAITLISTED" },
              orderBy: [
                { waitlistPosition: { sort: "asc", nulls: "last" } },
                { createdAt: "asc" },
                { id: "asc" },
              ],
            })
          : [];
      const relationships = waiting.length
        ? await tx.customerRelationship.findMany({
            where: {
              organizationId: ctx.organizationId,
              relatedCustomerId: {
                in: waiting.map((row) => row.customerProfileId),
              },
              relationshipType: { in: ["PARENT", "GUARDIAN"] },
              status: "ACTIVE",
              deletedAt: null,
              effectiveDate: { lte: now },
              OR: [{ endDate: null }, { endDate: { gt: now } }],
              customer: {
                organizationId: ctx.organizationId,
                status: "ACTIVE",
                deletedAt: null,
              },
            },
            select: { customerId: true, relatedCustomerId: true },
          })
        : [];
      const owners = [
        ...new Set([
          ...waiting.map((row) => row.customerProfileId),
          ...relationships.map((row) => row.customerId),
        ]),
      ];
      const debits = await tx.creditLedgerEntry.findMany({
        where: {
          organizationId: ctx.organizationId,
          sourceType: "CLASS_BOOKING",
          sourceId: enrollment.id,
          type: "CREDIT_CONSUMED",
        },
      });
      if (debits.length > 1)
        throw new PortalDomainError(
          "Booking credit lineage requires reconciliation",
          "CREDIT_LINEAGE_CONFLICT",
          409,
        );
      const debit = debits[0];
      // Lock all balances involved in sorted order so two occurrences sharing family credit cannot deadlock.
      const entitlements = await tx.entitlement.findMany({
        where: {
          organizationId: ctx.organizationId,
          OR: [
            { customerId: { in: owners }, status: "ACTIVE", deletedAt: null },
            ...(debit ? [{ id: debit.entitlementId }] : []),
          ],
        },
        select: { id: true },
      });
      if (entitlements.length)
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM entitlements WHERE "organizationId"=${ctx.organizationId} AND id IN (${Prisma.join(entitlements.map((row) => row.id))}) ORDER BY id FOR UPDATE`,
        );
      let creditRestored = false;
      now = new Date();
      if (start <= now)
        throw new PortalDomainError(
          "A class that has started cannot be cancelled by the customer",
          "CLASS_ALREADY_STARTED",
          409,
        );
      early = start.getTime() - now.getTime() >= cutoff * 3600000;
      await access.assertDependentAuthorized(
        ctx,
        base,
        enrollment.customerProfileId,
        tx,
      );
      if (early && freedSeat && debit) {
        const source = await tx.entitlement.findFirst({
          where: {
            id: debit.entitlementId,
            organizationId: ctx.organizationId,
            customerId: debit.customerId,
          },
        });
        if (!source || source.remainingCredits === null || debit.amount >= 0)
          throw new PortalDomainError(
            "Booking credit lineage requires reconciliation",
            "CREDIT_LINEAGE_CONFLICT",
            409,
          );
        // A legacy restore for this booking is evidence of an existing refund, never infer one from schedule ID.
        const legacy = await tx.creditLedgerEntry.findFirst({
          where: {
            organizationId: ctx.organizationId,
            sourceType: "BOOKING_CANCELLATION",
            sourceId: enrollment.id,
            type: "CREDIT_RESTORED",
          },
        });
        if (legacy) {
          if (
            legacy.entitlementId !== debit.entitlementId ||
            legacy.customerId !== debit.customerId ||
            legacy.amount !== Math.abs(debit.amount)
          )
            throw new PortalDomainError(
              "Booking credit refund requires reconciliation",
              "CREDIT_LINEAGE_CONFLICT",
              409,
            );
          creditRestored = true;
        } else
          creditRestored = (
            await CreditService.restoreCreditForBooking(tx, {
              organizationId: ctx.organizationId,
              customerId: debit.customerId,
              bookingId: enrollment.id,
              reason: dto.reason ?? "Customer cancellation before cutoff",
              cancellationType: "EARLY",
            })
          ).restored;
      }
      const cancelled = await tx.enrollment.update({
        where: {
          id: enrollment.id,
          organizationId: ctx.organizationId,
          status: enrollment.status,
          deletedAt: null,
        },
        data: {
          status: early ? "CANCELLED_EARLY" : "CANCELLED_LATE",
          cancelledAt: now,
          cancelledBy: ctx.userId,
          cancelReason: dto.reason ?? "Khách hàng hủy lớp",
          hoursUntilClassAtCancellation:
            (start.getTime() - now.getTime()) / 3600000,
          refundedCredit: creditRestored,
          waitlistPosition: null,
        },
      });
      let promoted: Enrollment | null = null;
      const maxCapacity = schedule.maxCapacity;
      const validCapacity =
        !(schedule.isPrivate || schedule.classType === "PRIVATE_CLASS") ||
        (maxCapacity !== null &&
          Number.isInteger(maxCapacity) &&
          maxCapacity >= 1);
      const [occupied, holds] = await Promise.all([
        tx.enrollment.count({
          where: {
            ...scope,
            status: { in: [...CAPACITY_CONSUMING_BOOKING_STATES] },
          },
        }),
        tx.onlineCheckoutSession.count({
          where: {
            organizationId: ctx.organizationId,
            classScheduleId: schedule.id,
            classSessionId: enrollment.classSessionId,
            status: "HELD",
            holdExpiresAt: { gt: new Date() },
          },
        }),
      ]);
      if (
        validCapacity &&
        (maxCapacity === null || occupied + holds < maxCapacity)
      ) {
        for (const candidate of waiting) {
          const ownerIds = [
            candidate.customerProfileId,
            ...relationships
              .filter(
                (row) => row.relatedCustomerId === candidate.customerProfileId,
              )
              .map((row) => row.customerId),
          ];
          const grants = await tx.customerPortalAccess.findMany({
            where: {
              organizationId: ctx.organizationId,
              customerProfileId: { in: ownerIds },
              status: "ACTIVE",
              deletedAt: null,
              user: { disabledAt: null },
              customerProfile: {
                organizationId: ctx.organizationId,
                status: "ACTIVE",
                deletedAt: null,
              },
            },
            orderBy: [{ customerProfileId: "asc" }, { userId: "asc" }],
            select: { userId: true, customerProfileId: true },
          });
          const authorized: Array<{ userId: string; profileId: string }> = [];
          for (const grant of grants) {
            try {
              await resolveParticipantAuthority(
                tx,
                { ...ctx, userId: grant.userId },
                candidate.customerProfileId,
                grant.customerProfileId,
                access,
              );
              authorized.push({
                userId: grant.userId,
                profileId: grant.customerProfileId,
              });
            } catch (error) {
              if (
                !(error instanceof PortalAccessDeniedError) &&
                !(error instanceof DependentUnauthorizedError)
              )
                throw error;
            }
          }
          if (!authorized.length) continue;
          if (
            settings?.waivers?.required &&
            !(await WaiverService.isWaiverValid(
              ctx.organizationId,
              candidate.customerProfileId,
              "GENERAL",
              tx,
              settings.waivers.GENERAL?.version ??
                settings.waivers.version ??
                "v1.0",
            ))
          )
            continue;
          const creditOwners = [
            ...new Set([
              candidate.customerProfileId,
              ...authorized.map((row) => row.profileId),
            ]),
          ];
          const candidates = await tx.entitlement.findMany({
            where: {
              organizationId: ctx.organizationId,
              id: { in: entitlements.map((row) => row.id) },
              customerId: { in: creditOwners },
              status: "ACTIVE",
              deletedAt: null,
            },
          });
          const free =
            schedule.enrollmentFeeAmount !== null &&
            Number(schedule.enrollmentFeeAmount) === 0 &&
            /^[A-Z]{3}$/.test(schedule.enrollmentFeeCurrency ?? "");
          const entitlement = free
            ? null
            : selectBestEntitlementFEFO(candidates, start, end, {
                offeringId: schedule.offeringId,
              });
          if (!entitlement && !free) continue;
          if (entitlement)
            await CreditService.consumeCreditForBooking(tx, {
              organizationId: ctx.organizationId,
              customerId: entitlement.customerId,
              bookingId: candidate.id,
              entitlementId: entitlement.id,
              idempotencyKey: `cle_waitlist_promoted_${candidate.id}`,
              sessionStartTime: start,
              sessionEndTime: end,
              scope: { offeringId: schedule.offeringId },
            });
          promoted = await tx.enrollment.update({
            where: {
              id: candidate.id,
              organizationId: ctx.organizationId,
              status: "WAITLISTED",
              deletedAt: null,
            },
            data: {
              status: "BOOKED",
              entitlementId: entitlement?.id ?? null,
              waitlistPosition: null,
              activatedAt: new Date(),
              enrollmentFeeAmountSnapshot: entitlement
                ? null
                : schedule.enrollmentFeeAmount,
              enrollmentFeeCurrencySnapshot: entitlement
                ? null
                : schedule.enrollmentFeeCurrency,
              pricingSourceType: entitlement ? "ENTITLEMENT" : "CLASS_SCHEDULE",
              pricingSourceId: entitlement?.id ?? schedule.id,
            },
          });
          await classNotifications(
            tx,
            ctx.organizationId,
            candidate.id,
            candidate.customerProfileId,
            [...new Set(authorized.map((row) => row.userId))],
            "WAITLIST_PROMOTED",
            `Bạn đã có chỗ trong lớp ${schedule.name}.`,
            start,
            studio.timezone,
          );
          await tx.outboxEvent.create({
            data: {
              organizationId: ctx.organizationId,
              eventType: "waitlist.promoted",
              idempotencyKey: `enrollment:${candidate.id}:promoted`,
              payload: {
                enrollmentId: candidate.id,
                classScheduleId: schedule.id,
                classSessionId: enrollment.classSessionId,
                customerProfileId: candidate.customerProfileId,
                entitlementId: entitlement?.id ?? null,
              },
            },
          });
          break;
        }
      }
      const remaining = await tx.enrollment.findMany({
        where: { ...scope, status: "WAITLISTED" },
        orderBy: [
          { waitlistPosition: { sort: "asc", nulls: "last" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        select: { id: true, waitlistPosition: true },
      });
      for (let index = 0; index < remaining.length; index++)
        if (remaining[index]!.waitlistPosition !== index + 1)
          await tx.enrollment.update({
            where: { id: remaining[index]!.id },
            data: { waitlistPosition: index + 1 },
          });
      await classNotifications(
        tx,
        ctx.organizationId,
        cancelled.id,
        cancelled.customerProfileId,
        [ctx.userId],
        "CANCELLATION_CONFIRMED",
        `Bạn đã hủy lớp ${schedule.name}.${creditRestored ? " Lượt đã trừ được hoàn về gói ban đầu." : ""}`,
        start,
        studio.timezone,
      );
      await tx.outboxEvent.create({
        data: {
          organizationId: ctx.organizationId,
          eventType: "enrollment.cancelled",
          idempotencyKey: `enrollment:${enrollment.id}:cancelled`,
          payload: {
            enrollmentId: enrollment.id,
            actorUserId: ctx.userId,
            customerProfileId: base,
            participantCustomerProfileId: enrollment.customerProfileId,
            classScheduleId: schedule.id,
            classSessionId: enrollment.classSessionId,
            status: cancelled.status,
            creditRestored,
            promotedEnrollmentId: promoted?.id ?? null,
          },
        },
      });
      await recordCommand();
      return {
        enrollment: cancelled,
        creditRestored,
        waitlistPromoted: Boolean(promoted),
      };
    },
    undefined,
    { maxWait: 5000, timeout: 5000 },
  );
}

async function classNotifications(
  tx: Prisma.TransactionClient,
  organizationId: string,
  enrollmentId: string,
  participantId: string,
  userIds: string[],
  type: "WAITLIST_PROMOTED" | "CANCELLATION_CONFIRMED",
  message: string,
  start: Date,
  timezone: string,
) {
  const users = await tx.user.findMany({
    where: { id: { in: userIds }, disabledAt: null },
    select: { id: true, email: true },
  });
  for (const user of users) {
    const notification = await tx.notification.create({
      data: {
        organizationId,
        recipientUserId: user.id,
        recipientCustomerProfileId: participantId,
        type,
        title:
          type === "WAITLIST_PROMOTED"
            ? "Đã có chỗ trong lớp"
            : "Đã hủy lịch lớp",
        body: `${message} ${new Intl.DateTimeFormat("vi-VN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(start)} (${timezone}).`,
        sourceEventId: enrollmentId,
        sourceEventType:
          type === "WAITLIST_PROMOTED"
            ? "waitlist.promoted"
            : "enrollment.cancelled",
        idempotencyKey: `enrollment:${enrollmentId}:${type}:${user.id}`,
        data: { bodyFormat: "TEXT", enrollmentId },
      },
    });
    await tx.notificationDelivery.create({
      data: {
        organizationId,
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
          organizationId,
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
