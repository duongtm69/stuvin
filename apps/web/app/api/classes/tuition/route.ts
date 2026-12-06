import { type NextRequest } from "next/server";
import { z } from "zod";
import { auth, requirePermission } from "@stuvin/auth";
import { TuitionRosterService, tuitionStatuses } from "@stuvin/finance";
import { handleApiError } from "@/lib/api-response";
import { requireTenant } from "@/lib/tenant";

const querySchema = z
  .object({
    search: z.string().trim().max(200).default(""),
    status: z.enum(tuitionStatuses).optional(),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export async function GET(req: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user)
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    const tenant = await requireTenant();
    await requirePermission(
      session.user.id,
      tenant.organizationId,
      "finance.read",
    );
    const query = querySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    const result = await new TuitionRosterService().list(
      tenant.organizationId,
      query,
    );
    return Response.json(
      { ...result, viewerUserId: session.user.id },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    const response = handleApiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
