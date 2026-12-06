/**
 * apps/web/app/api/customer/memberships/[id]/cancel/route.ts
 *
 * Membership Cancellation & Retention Execution API — STUVIN Parity
 * Implements:
 * 1. FREEZE: Freezes entitlement, creates MembershipFreeze, extends validity period.
 * 2. TRANSFER: Transfers remaining credits/entitlement to a friend or relative.
 * 3. CANCEL: Disables autoRenew, records cancellation reason, cancels at period end.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma, withTenantContext } from "@stuvin/db";

const CancellationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("FREEZE"),
    freezeDays: z.number().int().min(7).max(90),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("TRANSFER"),
    recipientEmail: z.string().trim().email(),
    recipientName: z.string().trim().min(1).max(200),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("CANCEL"),
    reasonCategory: z.enum([
      "BUSY",
      "MOVING",
      "INJURY",
      "FINANCIAL",
      "SCHEDULE",
      "DISSATISFIED",
      "OTHER",
    ]),
    reasonDetails: z.string().trim().max(1000).optional(),
  }),
]);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: entitlementId } = await params;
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
    const parsed = CancellationActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return Response.json(
        { error: "Dữ liệu yêu cầu không hợp lệ", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const payload = parsed.data;

    const entitlement = await prisma.entitlement.findUnique({
      where: { id: entitlementId },
      include: {
        offering: { select: { id: true, name: true, type: true } },
        customer: { select: { id: true, userId: true, organizationId: true, fullName: true } },
      },
    });

    if (!entitlement || entitlement.deletedAt) {
      return Response.json(
        { error: "Không tìm thấy gói tập", code: "NOT_FOUND" },
        { status: 404 },
      );
    }

    if (entitlement.customer.userId !== session.user.id) {
      return Response.json(
        { error: "Bạn không có quyền thực hiện trên gói này", code: "PERMISSION_DENIED" },
        { status: 403 },
      );
    }

    const targetOrgId = entitlement.organizationId;
    const now = new Date();

    return await withTenantContext(targetOrgId, async (tx) => {
      // 1. FREEZE ACTION
      if (payload.action === "FREEZE") {
        if (entitlement.status !== "ACTIVE") {
          return Response.json(
            { error: "Chỉ gói tập đang hoạt động mới có thể đóng băng", code: "INVALID_STATUS" },
            { status: 400 },
          );
        }

        const startDate = now;
        const endDate = new Date(now.getTime() + payload.freezeDays * 86_400_000);

        const freeze = await tx.membershipFreeze.create({
          data: {
            organizationId: targetOrgId,
            membershipId: entitlement.id,
            startDate,
            endDate,
            status: "ACTIVE",
            reason: payload.reason || "Khách hàng yêu cầu đóng băng giữ chỗ",
          },
        });

        // Extend validUntil if applicable
        let updatedValidUntil = entitlement.validUntil;
        if (entitlement.validUntil) {
          updatedValidUntil = new Date(
            entitlement.validUntil.getTime() + payload.freezeDays * 86_400_000,
          );
        }

        await tx.entitlement.update({
          where: { id: entitlement.id },
          data: {
            status: "FROZEN",
            validUntil: updatedValidUntil,
          },
        });

        await tx.auditLogBusiness.create({
          data: {
            organizationId: targetOrgId,
            entity: "Entitlement",
            entityId: entitlement.id,
            action: "membership_retention_freeze_applied",
            actorId: session.user.id,
            metadata: {
              freezeId: freeze.id,
              freezeDays: payload.freezeDays,
              startDate: startDate.toISOString(),
              endDate: endDate.toISOString(),
              reason: payload.reason,
            },
          },
        });

        await tx.notification.create({
          data: {
            organizationId: targetOrgId,
            recipientUserId: session.user.id,
            recipientCustomerProfileId: entitlement.customer.id,
            type: "MEMBERSHIP_FROZEN",
            title: "Bảo lưu thẻ tập thành công",
            body: `Gói tập "${entitlement.offering.name}" của bạn đã được bảo lưu ${payload.freezeDays} ngày, thời hạn mới đến ${endDate.toLocaleDateString("vi-VN")}.`,
            sourceEventId: freeze.id,
            sourceEventType: "membership_freeze",
            idempotencyKey: `notif:freeze:${freeze.id}`,
          },
        }).catch(() => {});

        return Response.json({
          success: true,
          action: "FREEZE",
          message: `Đã bảo lưu thẻ tập thành công ${payload.freezeDays} ngày!`,
          freezeId: freeze.id,
          status: "FROZEN",
          validUntil: updatedValidUntil,
        });
      }

      // 2. TRANSFER ACTION
      if (payload.action === "TRANSFER") {
        if (!["ACTIVE", "FROZEN"].includes(entitlement.status)) {
          return Response.json(
            { error: "Chỉ gói tập đang hiệu lực mới có thể chuyển nhượng", code: "INVALID_STATUS" },
            { status: 400 },
          );
        }

        const remainingCredits = entitlement.remainingCredits;
        if (remainingCredits !== null && remainingCredits <= 0) {
          return Response.json(
            { error: "Gói tập đã hết buổi, không thể chuyển nhượng", code: "NO_CREDITS_LEFT" },
            { status: 400 },
          );
        }

        const normalizedEmail = payload.recipientEmail.toLowerCase().trim();
        if (normalizedEmail === session.user.email?.toLowerCase().trim()) {
          return Response.json(
            { error: "Không thể chuyển nhượng cho chính tài khoản của bạn", code: "SELF_TRANSFER_DISALLOWED" },
            { status: 400 },
          );
        }

        // Find or create recipient profile in this studio
        let recipientProfile = await tx.customerProfile.findFirst({
          where: {
            organizationId: targetOrgId,
            email: normalizedEmail,
            deletedAt: null,
          },
        });

        if (!recipientProfile) {
          recipientProfile = await tx.customerProfile.create({
            data: {
              organizationId: targetOrgId,
              fullName: payload.recipientName,
              email: normalizedEmail,
              status: "ACTIVE",
            },
          });
        }

        // Create new transferred entitlement for recipient
        const transferredEntitlement = await tx.entitlement.create({
          data: {
            organizationId: targetOrgId,
            customerId: recipientProfile.id,
            offeringId: entitlement.offeringId,
            status: "ACTIVE",
            initialCredits: entitlement.initialCredits,
            remainingCredits: entitlement.remainingCredits,
            validFrom: now,
            validUntil: entitlement.validUntil,
            autoRenew: false,
          },
        });

        // Mark original entitlement cancelled & transferred
        await tx.entitlement.update({
          where: { id: entitlement.id },
          data: {
            status: "CANCELLED",
            remainingCredits: 0,
            autoRenew: false,
            deletedAt: now,
            deletedBy: `TRANSFERRED_TO:${recipientProfile.id}`,
          },
        });

        await tx.auditLogBusiness.create({
          data: {
            organizationId: targetOrgId,
            entity: "Entitlement",
            entityId: entitlement.id,
            action: "membership_retention_transferred",
            actorId: session.user.id,
            metadata: {
              fromCustomerId: entitlement.customer.id,
              toCustomerId: recipientProfile.id,
              recipientEmail: normalizedEmail,
              recipientName: payload.recipientName,
              transferredEntitlementId: transferredEntitlement.id,
              remainingCredits,
            },
          },
        });

        // Notify recipient if user exists
        await tx.notification.create({
          data: {
            organizationId: targetOrgId,
            recipientCustomerProfileId: recipientProfile.id,
            type: "MEMBERSHIP_RECEIVED_TRANSFER",
            title: "Bạn nhận được chuyển nhượng gói tập!",
            body: `${entitlement.customer.fullName || "Một người bạn"} đã chuyển nhượng gói tập "${entitlement.offering.name}" cho bạn tại STUVIN Studio.`,
            sourceEventId: transferredEntitlement.id,
            sourceEventType: "entitlement_transfer",
            idempotencyKey: `notif:transfer:${transferredEntitlement.id}:recipient`,
          },
        }).catch(() => {});

        return Response.json({
          success: true,
          action: "TRANSFER",
          message: `Đã chuyển nhượng gói tập thành công cho ${payload.recipientName} (${normalizedEmail})!`,
          transferredEntitlementId: transferredEntitlement.id,
          status: "TRANSFERRED",
        });
      }

      // 3. CANCEL ACTION
      if (payload.action === "CANCEL") {
        await tx.entitlement.update({
          where: { id: entitlement.id },
          data: {
            autoRenew: false,
            deletedBy: `CANCELLED:${payload.reasonCategory}`,
          },
        });

        await tx.auditLogBusiness.create({
          data: {
            organizationId: targetOrgId,
            entity: "Entitlement",
            entityId: entitlement.id,
            action: "membership_cancelled_by_member",
            actorId: session.user.id,
            metadata: {
              reasonCategory: payload.reasonCategory,
              reasonDetails: payload.reasonDetails,
              cancelledAt: now.toISOString(),
            },
          },
        });

        return Response.json({
          success: true,
          action: "CANCEL",
          message: "Đã hủy gia hạn gói tập thành công. Quyền lợi còn lại vẫn có hiệu lực đến hết chu kỳ.",
          autoRenew: false,
        });
      }

      return Response.json({ error: "Thao tác không được hỗ trợ" }, { status: 400 });
    });
  } catch (err) {
    console.error("[CancelMembershipAPI] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
