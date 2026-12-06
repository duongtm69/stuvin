import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { requireTenant } from "@/lib/tenant";
import { handleApiError } from "@/lib/api-response";
import { auth } from "@stuvin/auth";
import { CancelBookingSchema, PortalDomainError } from "@stuvin/portal";
import { createPortalBookingService } from "@/lib/service-factory";
import { requireFeatureFlag } from "@/lib/feature-flags";

export async function POST(req: NextRequest): Promise<Response> {
  const response = await cancel(req);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
async function cancel(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user)
      return Response.json({ error: "Unauthorized" }, { status: 401 });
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
    const tenant = await requireTenant();
    await requireFeatureFlag(
      tenant.organizationId,
      "feature_customer_portal_enabled",
    );
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return Response.json(
        { error: "Invalid cancellation request" },
        { status: 400 },
      );
    const key =
      req.headers.get("idempotency-key")?.trim() ?? body.idempotencyKey;
    if (
      ((body.bookingType === "APPOINTMENT" ||
        body.bookingType === "CLASS_ENROLLMENT") &&
        (typeof key !== "string" || !key)) ||
      (key != null && (typeof key !== "string" || !key || key.length > 200)) ||
      (body.idempotencyKey != null && body.idempotencyKey !== key)
    )
      return Response.json(
        { error: "A consistent Idempotency-Key is required" },
        { status: 400 },
      );
    const selectors = [
      body.organizationId,
      ...["x-org-id", "x-organization-id", "x-tenant-id"].map((name) =>
        req.headers.get(name),
      ),
    ].filter((value) => value != null);
    if (selectors.some((value) => value !== tenant.organizationId))
      return Response.json(
        { error: "Studio selection does not match" },
        { status: 400 },
      );
    const dto = CancelBookingSchema.parse({
      ...body,
      ...(key ? { idempotencyKey: key } : {}),
    });
    const result = await createPortalBookingService(
      tenant.organizationId,
    ).cancelBooking(
      {
        organizationId: tenant.organizationId,
        userId: session.user.id,
        permissions: ["customer_portal.access", "customer_booking.cancel"],
      },
      dto,
    );
    return Response.json({ data: result });
  } catch (error) {
    return error instanceof PortalDomainError
      ? Response.json(
          { error: error.message, code: error.code },
          { status: error.statusCode },
        )
      : handleApiError(error);
  }
}
