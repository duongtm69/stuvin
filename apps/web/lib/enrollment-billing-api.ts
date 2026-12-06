import { hasSameRequestOrigin } from './request-origin'
import { type NextRequest } from "next/server";
import { z, ZodError } from "zod";
import { auth, requirePermission } from "@stuvin/auth";
import { prisma, withTenantContext } from "@stuvin/db";
import {
  EnrollmentBillingError,
  EnrollmentBillingService,
  enrollmentBillingSelectionSchema,
  enrollmentBillingCommandSchema,
} from "@stuvin/finance";
import { handleApiError } from "@/lib/api-response";
import { requireTenant } from "@/lib/tenant";
import { resolveApplicationVisibility } from "@/lib/config/application-visibility";

type Params = { params: Promise<{ id: string }> };
const privateHeaders = { "Cache-Control": "private, no-store" };
const billing = new EnrollmentBillingService();

async function body(req: NextRequest): Promise<unknown> {
  const reader = req.body?.getReader();
  if (!reader)
    throw new EnrollmentBillingError(
      "BILLING_INPUT_INVALID",
      400,
      "Thiếu thông tin lập hóa đơn.",
    );
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 12 * 1024) {
        await reader.cancel();
        throw new EnrollmentBillingError(
          "BILLING_BODY_TOO_LARGE",
          413,
          "Thông tin lập hóa đơn vượt giới hạn cho phép.",
        );
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new EnrollmentBillingError(
      "BILLING_INPUT_INVALID",
      400,
      "Thông tin lập hóa đơn không hợp lệ.",
    );
  }
}

/** All billing previews and mutations require the real financial write grant. */
export async function handleEnrollmentBilling(
  req: NextRequest,
  { params }: Params,
  operation: "OPTIONS" | "QUOTE" | "ISSUE",
) {
  try {
    if (
      operation !== "OPTIONS" &&
      !hasSameRequestOrigin(req)
    ) {
      return Response.json(
        { error: "Yêu cầu không hợp lệ.", code: "ORIGIN_FORBIDDEN" },
        { status: 403, headers: privateHeaders },
      );
    }
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user)
      return Response.json(
        { error: "Unauthorized", code: "UNAUTHORIZED" },
        { status: 401, headers: privateHeaders },
      );
    const tenant = await requireTenant();
    await requirePermission(
      session.user.id,
      tenant.organizationId,
      "finance.write",
    );
    const activation = await withTenantContext(
      tenant.organizationId,
      (tx) =>
        tx.appActivation.findUnique({
          where: {
            organizationId_appId: {
              organizationId: tenant.organizationId,
              appId: "app-classes",
            },
          },
          select: { appId: true, deactivatedAt: true },
        }),
      prisma,
    );
    if (
      !resolveApplicationVisibility(activation ? [activation] : [])[
        "app-classes"
      ]
    ) {
      throw new EnrollmentBillingError(
        "APP_CLASSES_DISABLED",
        403,
        "Ứng dụng Classes đang tắt trong studio này.",
      );
    }
    const { id } = z
      .object({ id: z.string().min(1).max(200) })
      .parse(await params);
    const result =
      operation === "OPTIONS"
        ? await billing.options(tenant.organizationId, id)
        : operation === "QUOTE"
          ? await billing.quote(
              tenant.organizationId,
              session.user.id,
              id,
              enrollmentBillingSelectionSchema.parse(await body(req)),
            )
          : await billing.issue(
              tenant.organizationId,
              session.user.id,
              id,
              enrollmentBillingCommandSchema.parse(await body(req)),
            );
    return Response.json(result, { headers: privateHeaders });
  } catch (caught) {
    if (caught instanceof EnrollmentBillingError)
      return Response.json(
        { error: caught.message, code: caught.code },
        { status: caught.status, headers: privateHeaders },
      );
    if (caught instanceof ZodError)
      return Response.json(
        {
          error:
            "Kiểm tra lại người thanh toán, thời hạn và nội dung xác nhận.",
          code: "BILLING_INPUT_INVALID",
        },
        { status: 400, headers: privateHeaders },
      );
    const response = handleApiError(caught);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
