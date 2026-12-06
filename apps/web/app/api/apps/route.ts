/**
 * apps/web/app/api/apps/route.ts
 *
 * GET /api/apps — list app activation statuses + planTier for this studio.
 * Returns: { activeApps: Record<string, boolean>, planTier: string, totalActive: number }
 *
 * Permission: active studio membership or verified global platform authority.
 */

import { type NextRequest } from "next/server";
import { auth, resolvePlatformPermissions } from "@stuvin/auth";
import { withTenantContext } from "@stuvin/db";
import { getTenantContext } from "@/lib/tenant";
import { resolveApplicationVisibility } from "@/lib/config/application-visibility";
import { handleApiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const headersList = request.headers;
    const session = await auth.api.getSession({ headers: headersList });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: privateHeaders });
    }

    const tenant = await getTenantContext();
    if (!tenant) {
      return Response.json({ error: "Tenant not found" }, { status: 404, headers: privateHeaders });
    }

    const organizationId = tenant.organizationId;

    // Verify user is a member of this org (lightweight check, withTenantContext for RLS)
    const membership = await withTenantContext(organizationId, async (tx) => {
      return tx.membership.findFirst({
        where: { userId: session.user.id, organizationId, deletedAt: null },
        select: { id: true },
      });
    });

    if (!membership) {
      const platformAuth = await resolvePlatformPermissions(session.user.id);
      if (!platformAuth?.permissions.includes("*")) {
        return Response.json({ error: "Forbidden" }, { status: 403, headers: privateHeaders });
      }
    }

    const { activations, org } = await withTenantContext(
      organizationId,
      async (tx) => {
        const [activations, org] = await Promise.all([
          tx.appActivation.findMany({
            where: { organizationId },
            select: { appId: true, deactivatedAt: true },
          }),
          tx.organization.findUnique({
            where: { id: organizationId },
            select: { planTier: true },
          }),
        ]);
        return { activations, org };
      },
    );
    if (!org)
      return Response.json({ error: "Tenant not found" }, { status: 404, headers: privateHeaders });
    const activeMap = resolveApplicationVisibility(activations);

    return Response.json({
      success: true,
      organizationId,
      viewerUserId: session.user.id,
      activeApps: activeMap,
      planTier: org.planTier,
      totalActive: Object.values(activeMap).filter(Boolean).length,
    }, { headers: privateHeaders });
  } catch (err) {
    const response = handleApiError(err);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
