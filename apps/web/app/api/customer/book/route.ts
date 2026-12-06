/**
 * apps/web/app/api/customer/book/route.ts
 *
 * STUVIN P1.5 — 9-Stage Customer Booking Lifecycle Engine
 * Handles: Eligibility Check, Credit Deduction (CreditLedgerEntry), Drop-in Invoicing,
 * Capacity & Waitlisting, Booking Confirmation, and Notification Dispatch.
 */
import { AppointmentCatalogError } from '@stuvin/location/appointment-catalog-contract';
import { appointmentCatalogErrorResponse } from '@/lib/appointment-catalog-error';
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma } from "@stuvin/db";
import {
  createPortalAccessService,
  createPortalBookingService,
} from "@/lib/service-factory";
import {
  PortalDomainError,
  PortalConcurrencyError,
  IdempotencyConflictError,
  type TenantContext,
} from "@stuvin/portal";

export async function POST(req: NextRequest): Promise<Response> {
  const response = await bookRequest(req);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function bookRequest(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const origin = req.headers.get("origin"),
      site = req.headers.get("sec-fetch-site");
    if (
      (origin && origin !== req.nextUrl.origin && origin !== "stuvin://") ||
      (!origin && (site === "cross-site" || site === "same-site"))
    ) {
      return Response.json({ error: "Origin is not allowed" }, { status: 403 });
    }

    let body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return Response.json(
        { error: "Invalid booking request" },
        { status: 400 },
      );
    if (body.appointmentServiceId !== undefined) {
      const id = z.string().trim().min(1).max(200);
      const parsed = z
        .object({
          appointmentServiceId: id,
          classScheduleId: z.undefined(),
          instructorProfileId: id.optional(),
          teacherId: id.optional(),
          locationId: id.optional(),
          roomId: id.optional(),
          resourceIds: z.array(id).max(50).optional(),
          organizationId: id.optional(),
          customerProfileId: id.optional(),
          participantId: id.optional(),
          studentId: id.optional(),
          startAt: z.string().datetime({ offset: true }),
          endAt: z.string().datetime({ offset: true }).optional(),
          durationMinutes: z.number().int().min(1).max(1440).optional(),
          catalogQuoteId:id.optional(),
          catalogQuoteHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),
          notes: z.string().trim().max(1000).optional(),
          idempotencyKey: id.optional(),
        })
        .safeParse(body);
      if (!parsed.success)
        return Response.json(
          {
            error: "Invalid appointment request",
            details: parsed.error.flatten(),
          },
          { status: 400 },
        );
      body = parsed.data;
      if (
        (body.teacherId &&
          body.instructorProfileId &&
          body.teacherId !== body.instructorProfileId) ||
        new Set(
          [body.customerProfileId, body.participantId, body.studentId].filter(
            Boolean,
          ),
        ).size > 1
      )
        return Response.json(
          { error: "Booking selectors must match" },
          { status: 400 },
        );
      const key =
        req.headers.get("idempotency-key")?.trim() ?? body.idempotencyKey;
      if (
        !key ||
        key.length > 200 ||
        (body.idempotencyKey && body.idempotencyKey !== key)
      )
        return Response.json(
          { error: "A consistent Idempotency-Key is required" },
          { status: 400 },
        );
    }
    const {
      classScheduleId,
      appointmentServiceId,
      instructorProfileId,
      teacherId,
      startAt,
      endAt,
      locationId,
      roomId,
      paymentMode,
      notes,
      durationMinutes,
      organizationId: explicitOrgId,
      customerProfileId,
      participantId,
      studentId: requestedStudentId,
    } = body;
    const effectiveParticipantId =
      customerProfileId ?? participantId ?? requestedStudentId;

    // 1. Resolve Target Studio Organization ID
    let targetOrgId =
      typeof explicitOrgId === "string" ? explicitOrgId : undefined;
    if (!targetOrgId && classScheduleId) {
      const schedule = await prisma.classSchedule.findUnique({
        where: { id: classScheduleId },
        select: { organizationId: true },
      });
      if (schedule) targetOrgId = schedule.organizationId;
    }
    if (!targetOrgId && appointmentServiceId) {
      const offering = await prisma.offering.findUnique({
        where: { id: appointmentServiceId },
        select: { organizationId: true },
      });
      if (offering) targetOrgId = offering.organizationId;
    }
    if (!targetOrgId)
      return Response.json({ error: "Studio is required" }, { status: 400 });

    if (classScheduleId) {
      const schedule = await prisma.classSchedule.findUnique({
        where: { id: classScheduleId },
        select: { organizationId: true, deletedAt: true },
      });
      if (
        !schedule ||
        schedule.deletedAt ||
        schedule.organizationId !== targetOrgId
      ) {
        return Response.json(
          { error: "Class not found in studio" },
          { status: 404 },
        );
      }
    }
    if (appointmentServiceId) {
      const service = await prisma.offering.findUnique({
        where: { id: appointmentServiceId },
        select: { organizationId: true, deletedAt: true },
      });
      if (
        !service ||
        service.deletedAt ||
        service.organizationId !== targetOrgId
      ) {
        return Response.json(
          { error: "Service not found in studio" },
          { status: 404 },
        );
      }
    }

    // 2. Resolve or Create Studio-Scoped Customer Profile
    const customerProfile = await prisma.customerProfile.findFirst({
      where: {
        organizationId: targetOrgId,
        userId: session.user.id,
        deletedAt: null,
        status: "ACTIVE",
      },
    });

    if (!customerProfile)
      return Response.json(
        { error: "Bạn chưa có hồ sơ khách hàng tại studio này" },
        { status: 403 },
      );

    // 3. Resolve Attending CustomerProfile (Self vs Dependent)
    let attendingProfile = customerProfile;
    if (
      effectiveParticipantId &&
      effectiveParticipantId !== customerProfile.id
    ) {
      const relationship = await prisma.customerRelationship.findFirst({
        where: {
          organizationId: targetOrgId,
          customerId: customerProfile.id,
          relatedCustomerId: effectiveParticipantId,
          relationshipType: { in: ["PARENT", "GUARDIAN"] },
          status: "ACTIVE",
          deletedAt: null,
        },
        include: { relatedCustomer: true },
      });
      if (relationship?.relatedCustomer) {
        attendingProfile = relationship.relatedCustomer;
      } else {
        return Response.json(
          {
            error:
              "Người học không hợp lệ hoặc chưa được liên kết với hồ sơ gia đình của bạn.",
          },
          { status: 403 },
        );
      }
    }

    const tenantCtx: TenantContext = {
      organizationId: targetOrgId,
      userId: session.user.id,
      sessionId:session.session.id,
      permissions: ["customer_portal.access", "customer_booking.create"],
    };
    // Existing portal grants are authoritative; booking cannot reactivate a revoked grant.
    await createPortalAccessService(targetOrgId).assertDependentAuthorized(
      tenantCtx,
      customerProfile.id,
      attendingProfile.id,
    );

    // 4. Class Schedule Booking Flow (Delegated to canonical PortalBookingService — GAP-003 / R1-8)
    if (classScheduleId) {
      const bookingSchedule = await prisma.classSchedule.findFirst({
        where: {
          id: classScheduleId,
          organizationId: targetOrgId,
          deletedAt: null,
        },
        select: { enableWaitlist: true },
      });
      if (!bookingSchedule)
        return Response.json(
          { error: "Class not found in studio" },
          { status: 404 },
        );
      const bookingService = createPortalBookingService(targetOrgId);
      let enrollment;
      try {
        enrollment = await bookingService.bookClass(tenantCtx, {
          customerProfileId: customerProfile.id,
          participantCustomerProfileId: attendingProfile.id,
          studentId: attendingProfile.id,
          classScheduleId,
          classSessionId: body.classSessionId || body.sessionId,
          spotId: typeof body.spotId === "string" && body.spotId.trim() ? body.spotId.trim() : undefined,
          useCredit: paymentMode !== "DROP_IN",
          allowWaitlist: bookingSchedule.enableWaitlist,
          idempotencyKey:
            req.headers.get("idempotency-key") || body.idempotencyKey,
        });
      } catch (err: unknown) {
        if (err instanceof PortalConcurrencyError) {
          return Response.json(
            { error: err.message, code: "CAPACITY_FULL" },
            { status: 409 },
          );
        }
        if (err instanceof IdempotencyConflictError) {
          return Response.json(
            { error: err.message, code: "IDEMPOTENCY_CONFLICT" },
            { status: 409 },
          );
        }
        if (err instanceof PortalDomainError) {
          return Response.json(
            { error: err.message, code: err.code },
            { status: err.statusCode || 400 },
          );
        }
        throw err;
      }

      const isWaitlist = enrollment.status === "WAITLISTED";

      // Fetch schedule details for notification & receipt
      const schedule = await prisma.classSchedule.findUnique({
        where: { id: classScheduleId },
        include: {
          location: { select: { name: true } },
        },
      });
      const bookedSession = enrollment.classSessionId
        ? await prisma.classSession.findUnique({
            where: { id: enrollment.classSessionId },
            select: { startsAt: true, endsAt: true },
          })
        : null;
      const studioOrg = schedule
        ? await prisma.organization.findUnique({
            where: { id: schedule.organizationId },
            select: { id: true, name: true, slug: true },
          })
        : null;

      if (schedule) {
        const classStartAt = bookedSession?.startsAt || schedule.startAt;
        const classEndAt = bookedSession?.endsAt || schedule.endAt;
        // Dispatch in-app notification
        const notifTitle = isWaitlist
          ? "Đã vào danh sách chờ (Waitlist)"
          : "Xác nhận đặt lớp thành công!";
        const notifBody = isWaitlist
          ? `Lớp "${schedule.name}" hiện đã kín chỗ. Bạn đã được xếp vào danh sách chờ.`
          : `Bạn đã giữ chỗ thành công ca lớp "${schedule.name}" lúc ${new Date(classStartAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}.`;

        await prisma.notification
          .create({
            data: {
              organizationId: schedule.organizationId,
              recipientUserId: session.user.id,
              recipientCustomerProfileId: attendingProfile.id,
              type: isWaitlist
                ? "WAITLIST_CONFIRMATION"
                : "BOOKING_CONFIRMATION",
              title: notifTitle,
              body: notifBody,
              sourceEventId: enrollment.id,
              sourceEventType: "enrollment.created",
              idempotencyKey: `notif:${schedule.organizationId}:${enrollment.id}:created:${session.user.id}`,
            },
          })
          .catch(() => {});

        // Dispatch confirmation email
        try {
          const { sendStuvinEmail, emailCommandKey } =
            await import("@/lib/email-delivery-service");
          const studioName = studioOrg?.name || "Studio";
          const classDateStr = new Date(classStartAt).toLocaleString("vi-VN", {
            dateStyle: "full",
            timeStyle: "short",
          });
          const origin = req.nextUrl?.origin || "http://localhost:4000";
          const recipientEmail = customerProfile.email || session.user.email;

          if (recipientEmail) {
            if (!isWaitlist) {
              const startIso = new Date(classStartAt)
                .toISOString()
                .replace(/-|:|\.\d\d\d/g, "");
              const endIso = new Date(classEndAt)
                .toISOString()
                .replace(/-|:|\.\d\d\d/g, "");
              const gcalUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(schedule.name)}&dates=${startIso}/${endIso}&details=${encodeURIComponent("Buổi tập tại " + studioName)}`;

              await sendStuvinEmail({
                authority: { kind: "TENANT", organizationId: schedule.organizationId },
                commandKey: emailCommandKey("class-booking", enrollment.id),
                templateKey: "class_booking_confirmation",
                to: recipientEmail,
                variables: {
                  customerName: attendingProfile.fullName || "Học viên",
                  className: schedule.name,
                  classDateTime: classDateStr,
                  calendarUrl: gcalUrl,
                  studioName,
                  unsubscribeUrl: `${origin}/customer/settings`,
                },
              }).catch((err) =>
                console.warn("[BookAPI] Customer email dispatch warning:", err),
              );
            } else {
              await sendStuvinEmail({
                authority: { kind: "TENANT", organizationId: schedule.organizationId },
                commandKey: emailCommandKey("class-waitlist", enrollment.id),
                templateKey: "waitlist_joined_confirmation",
                to: recipientEmail,
                variables: {
                  customerName: attendingProfile.fullName || "Học viên",
                  className: schedule.name,
                  classDateTime: classDateStr,
                  studioName,
                  portalUrl: `${origin}/customer/classes`,
                  unsubscribeUrl: `${origin}/customer/settings`,
                },
              }).catch((err) =>
                console.warn(
                  "[BookAPI] Customer waitlist email dispatch warning:",
                  err,
                ),
              );
            }
          }
        } catch (emailErr) {
          console.warn("[BookAPI] Email pipeline warning:", emailErr);
        }
      }

      return Response.json({
        success: true,
        message: isWaitlist
          ? "Lớp đã đầy, bạn đã được xếp vào danh sách chờ!"
          : "Đặt chỗ thành công!",
        bookingId: enrollment.id,
        enrollmentId: enrollment.id,
        status: enrollment.status,
        isWaitlist,
        type: "CLASS",
      });
    }

    // 5. Customer requests share the canonical transaction with portal holds.
    if (appointmentServiceId) {
      const selectors = [
        explicitOrgId,
        ...["x-org-id", "x-organization-id", "x-tenant-id"].map((key) =>
          req.headers.get(key),
        ),
      ].filter((value) => value != null);
      if (selectors.some((value) => value !== targetOrgId))
        return Response.json(
          { error: "Studio selection does not match service" },
          { status: 400 },
        );
      const instructorId=instructorProfileId??teacherId;
      const selectedLocation=locationId;
      if(!instructorId||!selectedLocation)return Response.json({error:'Instructor and location are required'},{status:400});
      const start=new Date(startAt);
      // Client duration is selection evidence only; the booking transaction compares it to the quote.
      // Do not read a mutable quote before the canonical durable replay lookup.
      if(body.catalogQuoteId&&durationMinutes===undefined&&!endAt)return Response.json({error:'Quoted duration or end time is required'},{status:400});
      const end=endAt?new Date(endAt):new Date(start.getTime()+(durationMinutes??60)*60000);
      if((durationMinutes!==undefined&&(end.getTime()-start.getTime())/60000!==durationMinutes)||(endAt&&new Date(endAt).getTime()!==end.getTime()))return Response.json({error:'End time does not match quoted duration'},{status:400});
      const appt = await createPortalBookingService(
        targetOrgId,
      ).bookAppointment(
        tenantCtx,
        {
          customerProfileId: customerProfile.id,
          participantCustomerProfileId: attendingProfile.id,
          offeringId: appointmentServiceId,
          instructorId,
          locationId: selectedLocation,
          ...(roomId ? { roomId } : {}),
          ...(body.resourceIds ? { resourceIds: body.resourceIds } : {}),
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          ...(body.catalogQuoteId?{catalogQuoteId:body.catalogQuoteId,catalogQuoteHash:body.catalogQuoteHash}:{}),
          holdDurationSeconds: 900,
          ...(notes !== undefined ? { notes } : {}),
          idempotencyKey:
            req.headers.get("idempotency-key")?.trim() ?? body.idempotencyKey,
        },
        "REQUESTED",
      );
      return Response.json(
        {
          success: true,
          message:
            "Đã gửi yêu cầu đặt lịch dịch vụ. Vui lòng chờ studio xác nhận.",
          bookingId: appt.id,
          status: appt.status,
          type: "APPOINTMENT",
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    return Response.json(
      { error: "Missing classScheduleId or appointmentServiceId" },
      { status: 400 },
    );
  } catch (err) {
    if (err instanceof AppointmentCatalogError || (err && typeof err === 'object' && 'code' in err && err.code === 'P2010')) return appointmentCatalogErrorResponse(err);
    if (err instanceof z.ZodError)
      return Response.json(
        { error: "Invalid booking request" },
        { status: 400 },
      );
    if (err instanceof PortalDomainError)
      return Response.json(
        { error: err.message, code: err.code },
        { status: err.statusCode || 400 },
      );
    console.error(
      "[API /api/customer/book] Error:",
      err instanceof Error ? err.name : "Unknown",
    );
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
