import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { BookAppointmentSchema, PortalDomainError } from "@stuvin/portal";
import { requireTenant } from "@/lib/tenant";
import { appointmentCatalogErrorResponse } from "@/lib/appointment-catalog-error";
import { createPortalBookingService } from "@/lib/service-factory";
import { requireFeatureFlag } from "@/lib/feature-flags";

export async function POST(req: NextRequest): Promise<Response> {
  let response: Response;
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user)
      return Response.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    const origin = req.headers.get("origin"),
      site = req.headers.get("sec-fetch-site");
    if (
      (origin && origin !== req.nextUrl.origin && origin !== "stuvin://") ||
      (!origin && (site === "cross-site" || site === "same-site"))
    )
      throw Object.assign(new Error("Origin is not allowed"), {
        statusCode: 403,
        code: "PERMISSION_DENIED",
      });
    const tenant = await requireTenant();
    await requireFeatureFlag(
      tenant.organizationId,
      "feature_appointments_enabled",
    );
    const body = await req.json().catch(() => null);
    const key =
      req.headers.get("idempotency-key")?.trim() ?? body?.idempotencyKey;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      typeof key !== "string" ||
      !key ||
      key.length > 200 ||
      (body.idempotencyKey && body.idempotencyKey !== key)
    )
      return Response.json(
        { error: "A consistent Idempotency-Key is required" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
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
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    const dto = BookAppointmentSchema.parse({ ...body, idempotencyKey: key });
    const appointment = await createPortalBookingService(
      tenant.organizationId,
    ).bookAppointment(
      {
        organizationId: tenant.organizationId,
        userId: session.user.id,
        sessionId: session.session.id,
        permissions: ["customer_portal.access", "customer_booking.create"],
      },
      dto,
    );
    response = Response.json({ data: appointment }, { status: 201 });
  } catch (error) {
    response =
      error instanceof PortalDomainError
        ? Response.json(
            { error: error.message, code: error.code },
            { status: error.statusCode },
          )
        : appointmentCatalogErrorResponse(error);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
