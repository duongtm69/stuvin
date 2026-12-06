/**
 * apps/web/app/api/customer/memberships/[id]/cancellation-options/route.ts
 *
 * Membership Cancellation Retention Options — STUVIN Parity (Transfer & Freeze Offers)
 * Returns structured retention options (Freeze, Transfer to Friend) and survey reasons.
 */
import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { platformPrisma as prisma } from "@stuvin/db";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: entitlementId } = await params;
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orgId =
      searchParams.get("organizationId") ||
      req.headers.get("x-tenant-id") ||
      req.headers.get("x-organization-id");

    const entitlement = await prisma.entitlement.findUnique({
      where: { id: entitlementId },
      include: {
        offering: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        customer: {
          select: {
            id: true,
            userId: true,
            organizationId: true,
            fullName: true,
          },
        },
        freezes: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!entitlement || entitlement.deletedAt) {
      return Response.json(
        { error: "Membership not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }

    // Verify ownership
    if (entitlement.customer.userId !== session.user.id) {
      return Response.json(
        { error: "Access denied", code: "PERMISSION_DENIED" },
        { status: 403 },
      );
    }

    const targetOrgId = orgId || entitlement.organizationId;
    if (targetOrgId !== entitlement.organizationId) {
      return Response.json(
        { error: "Organization mismatch", code: "STUDIO_ACCESS_DENIED" },
        { status: 403 },
      );
    }

    const isCurrentlyFrozen = entitlement.status === "FROZEN";
    const isActive = entitlement.status === "ACTIVE";
    const hasRemainingCredits =
      entitlement.remainingCredits === null ||
      entitlement.remainingCredits > 0;
    const isExpired =
      entitlement.validUntil !== null &&
      entitlement.validUntil < new Date();

    return Response.json(
      {
        success: true,
        entitlement: {
          id: entitlement.id,
          name: entitlement.offering.name,
          type: entitlement.offering.type,
          status: entitlement.status,
          initialCredits: entitlement.initialCredits,
          remainingCredits: entitlement.remainingCredits,
          validFrom: entitlement.validFrom,
          validUntil: entitlement.validUntil,
          autoRenew: entitlement.autoRenew,
        },
        retentionOffers: {
          freeze: {
            eligible: isActive && !isCurrentlyFrozen && !isExpired,
            minDays: 7,
            maxDays: 90,
            title: "Tạm đóng băng thẻ tập (Freeze)",
            description:
              "Bảo lưu thẻ tập miễn phí tới 90 ngày khi bạn bận công việc hoặc đi xa, thời hạn thẻ sẽ tự động gia hạn tương ứng.",
          },
          transfer: {
            eligible: (isActive || isCurrentlyFrozen) && hasRemainingCredits,
            title: "Chuyển nhượng cho người thân hoặc bạn bè (Transfer to Friend)",
            description:
              "Chuyển toàn bộ số buổi còn lại cho bạn bè hoặc người thân cùng tập tại STUVIN Studio thay vì hủy bỏ lãng phí.",
          },
        },
        reasonCategories: [
          { code: "BUSY", label: "Bận công việc / Không có thời gian" },
          { code: "MOVING", label: "Chuyển nơi ở / Chuyển công tác" },
          { code: "INJURY", label: "Chấn thương / Lý do sức khỏe" },
          { code: "FINANCIAL", label: "Chi phí / Lý do tài chính" },
          { code: "SCHEDULE", label: "Lịch tập của studio không còn phù hợp" },
          { code: "DISSATISFIED", label: "Chất lượng dịch vụ chưa đáp ứng" },
          { code: "OTHER", label: "Lý do khác" },
        ],
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (err) {
    console.error("[CancellationOptionsAPI] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
