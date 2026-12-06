/**
 * apps/web/app/api/customer/spotfiller/claim/route.ts
 *
 * Spotfiller One-Tap Claim API — STUVIN Parity
 * Claims a Spotfiller last-minute promotion offer and reserves the spot atomically.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma, withTenantContext } from "@stuvin/db";
import { createPortalBookingService } from "@/lib/service-factory";
import {
  PortalConcurrencyError,
  PortalDomainError,
  IdempotencyConflictError,
  type TenantContext,
} from "@stuvin/portal";

const ClaimOfferSchema = z.object({
  notificationId: z.string().trim().min(1),
  useCredit: z.boolean().default(true),
  spotId: z.string().trim().optional(),
});

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const origin = req.headers.get("origin");
    const site = req.headers.get("sec-fetch-site");
    if (
      (origin && origin !== req.nextUrl.origin && origin !== "stuvin://") ||
      (!origin && (site === "cross-site" || site === "same-site"))
    ) {
      return Response.json({ error: "Origin is not allowed" }, { status: 403 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = ClaimOfferSchema.safeParse(rawBody);
    if (!parsed.success) {
      return Response.json(
        { error: "Dữ liệu yêu cầu không hợp lệ", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const { notificationId, useCredit, spotId } = parsed.data;

    // 1. Fetch notification
    const notif = await prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (
      !notif ||
      notif.type !== "SPOTFILLER_OFFER" ||
      notif.deletedAt !== null
    ) {
      return Response.json(
        { error: "Ưu đãi không tồn tại hoặc đã hết hạn", code: "OFFER_NOT_FOUND" },
        { status: 404 },
      );
    }

    const data = (notif.data as Record<string, any>) || {};
    if (data.claimed === true) {
      return Response.json(
        { error: "Ưu đãi này đã được bạn nhận trước đó", code: "ALREADY_CLAIMED" },
        { status: 409 },
      );
    }

    // 2. Verify recipient profile belongs to session user
    const customerProfile = await prisma.customerProfile.findFirst({
      where: notif.recipientCustomerProfileId
        ? {
            id: notif.recipientCustomerProfileId,
            userId: session.user.id,
            organizationId: notif.organizationId,
            status: "ACTIVE",
            deletedAt: null,
          }
        : {
            userId: session.user.id,
            organizationId: notif.organizationId,
            status: "ACTIVE",
            deletedAt: null,
          },
    });

    if (!customerProfile) {
      return Response.json(
        { error: "Không tìm thấy hồ sơ hội viên hợp lệ", code: "PERMISSION_DENIED" },
        { status: 403 },
      );
    }

    const classSessionId = data.classSessionId || notif.sourceEventId;
    if (!classSessionId) {
      return Response.json(
        { error: "Thiếu thông tin buổi học trong ưu đãi", code: "INVALID_OFFER" },
        { status: 400 },
      );
    }

    const classSession = await prisma.classSession.findUnique({
      where: { id: classSessionId, deletedAt: null },
      select: {
        id: true,
        classScheduleId: true,
        startsAt: true,
        status: true,
      },
    });

    if (!classSession || classSession.status !== "SCHEDULED") {
      return Response.json(
        { error: "Buổi học không còn nhận đăng ký", code: "CLASS_UNAVAILABLE" },
        { status: 400 },
      );
    }

    const classSchedule = await prisma.classSchedule.findUnique({
      where: { id: classSession.classScheduleId },
      select: { name: true, maxCapacity: true },
    });

    if (classSession.startsAt <= new Date()) {
      return Response.json(
        { error: "Lớp học đã bắt đầu, ưu đãi đã hết hạn", code: "OFFER_EXPIRED" },
        { status: 410 },
      );
    }

    const targetOrgId = notif.organizationId;
    const tenantCtx: TenantContext = {
      organizationId: targetOrgId,
      userId: session.user.id,
      role: "CUSTOMER",
      permissions: ["customer_portal.access", "customer_booking.create"],
    };

    const bookingService = createPortalBookingService(targetOrgId);

    // 3. Execute atomic booking
    let enrollment;
    try {
      enrollment = await bookingService.bookClass(tenantCtx, {
        customerProfileId: customerProfile.id,
        classScheduleId: classSession.classScheduleId,
        classSessionId: classSession.id,
        spotId: spotId || undefined,
        useCredit,
        allowWaitlist: false,
        idempotencyKey: `spotfiller:claim:${notificationId}:${customerProfile.id}`,
      });
    } catch (err: unknown) {
      if (err instanceof PortalConcurrencyError) {
        return Response.json(
          { error: "Rất tiếc, các suất trống cuối cùng đã có người nhận hết", code: "CAPACITY_FULL" },
          { status: 409 },
        );
      }
      if (err instanceof IdempotencyConflictError) {
        return Response.json(
          { error: "Yêu cầu nhận ưu đãi đang được xử lý", code: "IDEMPOTENCY_CONFLICT" },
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

    // 4. Mark offer claimed in database
    await withTenantContext(targetOrgId, async (tx) => {
      await tx.notification.update({
        where: { id: notificationId },
        data: {
          readAt: new Date(),
          data: {
            ...data,
            claimed: true,
            claimedAt: new Date().toISOString(),
            enrollmentId: enrollment.id,
          },
        },
      });

      await tx.auditLogBusiness.create({
        data: {
          organizationId: targetOrgId,
          entity: "ClassSession",
          entityId: classSession.id,
          action: "spotfiller_offer_claimed",
          actorId: session.user.id,
          metadata: {
            notificationId,
            enrollmentId: enrollment.id,
            discountCode: data.discountCode,
            discountPercent: data.discountPercent,
          },
        },
      });
    });

    return Response.json(
      {
        success: true,
        message: `Đã nhận ưu đãi và giữ chỗ thành công lớp ${classSchedule?.name || 'học'}!`,
        enrollmentId: enrollment.id,
        status: enrollment.status,
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (err) {
    console.error("[ClaimSpotfillerAPI] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
