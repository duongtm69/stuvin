/**
 * apps/web/app/api/customer/cancel/route.ts
 *
 * STUVIN P1.5 — Cancellation Engine with Policy Window & Waitlist Auto-Promotion
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma } from "@stuvin/db";
import {
  cancelPortalAppointment,
  cancelPortalClass,
  PortalDomainError,
} from "@stuvin/portal";
import { z } from "zod";

export async function POST(req: NextRequest): Promise<Response> {
  const response = await cancel(req);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function cancel(req: NextRequest): Promise<Response> {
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
    )
      return Response.json(
        { error: "Origin is not allowed", code: "PERMISSION_DENIED" },
        { status: 403 },
      );
    const body = await req.json().catch(() => null);
    const parsed = z
      .object({
        enrollmentId: z.string().trim().min(1).max(200).optional(),
        appointmentId: z.string().trim().min(1).max(200).optional(),
        reason: z.string().trim().min(1).max(255).optional(),
      })
      .refine(
        (value) => Boolean(value.enrollmentId) !== Boolean(value.appointmentId),
        "Select exactly one booking",
      )
      .safeParse(body);
    if (!parsed.success)
      return Response.json(
        { error: "Invalid cancellation request", code: "INVALID_REQUEST" },
        { status: 400 },
      );
    const { enrollmentId, appointmentId, reason } = parsed.data;

    if (enrollmentId) {
      const key =
        req.headers.get("idempotency-key")?.trim() ?? body.idempotencyKey;
      if (
        typeof key !== "string" ||
        !key ||
        key.length > 200 ||
        (body.idempotencyKey != null && body.idempotencyKey !== key)
      )
        return Response.json(
          {
            error: "A consistent Idempotency-Key is required",
            code: "INVALID_REQUEST",
          },
          { status: 400 },
        );
      const pointer = await prisma.enrollment.findFirst({
        where: { id: enrollmentId, deletedAt: null },
        select: { organizationId: true },
      });
      if (!pointer)
        return Response.json(
          { error: "Enrollment not found" },
          { status: 404 },
        );
      const selectors = [
        body.organizationId,
        ...["x-tenant-id", "x-org-id", "x-organization-id"].map((name) =>
          req.headers.get(name),
        ),
      ].filter((value) => value != null);
      if (selectors.some((value) => value !== pointer.organizationId))
        return Response.json(
          {
            error: "Studio selection does not match",
            code: "INVALID_SELECTION",
          },
          { status: 400 },
        );
      const result = await cancelPortalClass(
        {
          organizationId: pointer.organizationId,
          userId: session.user.id,
          permissions: ["customer_portal.access", "customer_booking.cancel"],
        },
        { enrollmentId, reason, idempotencyKey: key },
      );
      return Response.json({
        success: true,
        message: result.creditRestored
          ? "Đã hủy lịch lớp và hoàn lại lượt đã trừ vào gói ban đầu."
          : "Lịch lớp đã được hủy.",
        status: result.enrollment.status,
        cancelledAt: result.enrollment.cancelledAt,
        creditRestored: result.creditRestored,
        waitlistPromoted: result.waitlistPromoted,
      });
    }

    // Appointment transitions use the same transaction as the Portal domain.
    if (appointmentId) {
      const key =
        req.headers.get("idempotency-key")?.trim() ?? body.idempotencyKey;
      if (
        typeof key !== "string" ||
        !key ||
        key.length > 200 ||
        (body.idempotencyKey != null && body.idempotencyKey !== key)
      )
        return Response.json(
          {
            error: "A consistent Idempotency-Key is required",
            code: "INVALID_REQUEST",
          },
          { status: 400 },
        );
      const pointer = await prisma.appointment.findFirst({
        where: { id: appointmentId, deletedAt: null },
        select: { organizationId: true },
      });
      if (!pointer)
        return Response.json(
          { error: "Appointment not found" },
          { status: 404 },
        );
      const selectors = [
        body.organizationId,
        ...["x-tenant-id", "x-org-id", "x-organization-id"].map((name) =>
          req.headers.get(name),
        ),
      ].filter((value) => value != null);
      if (selectors.some((value) => value !== pointer.organizationId))
        return Response.json(
          {
            error: "Studio selection does not match",
            code: "INVALID_SELECTION",
          },
          { status: 400 },
        );
      const result = await cancelPortalAppointment(
        {
          organizationId: pointer.organizationId,
          userId: session.user.id,
          permissions: ["customer_portal.access", "customer_booking.cancel"],
        },
        { appointmentId, reason, idempotencyKey: key },
      );
      return Response.json({
        success: true,
        message: "Lịch hẹn dịch vụ đã được hủy.",
        status: result.status,
        cancelledAt: result.cancelledAt,
        creditRestored: false,
      });
    }

    return Response.json(
      { error: "Missing enrollmentId or appointmentId" },
      { status: 400 },
    );
  } catch (err) {
    if (err instanceof PortalDomainError)
      return Response.json(
        { error: err.message, code: err.code },
        { status: err.statusCode },
      );
    const code =
      err && typeof err === "object" && "code" in err
        ? String(err.code)
        : "UNEXPECTED_ERROR";
    console.error("[Customer Cancel] Operation failed", { code });
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
