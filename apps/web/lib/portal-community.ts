import { headers } from "next/headers";
import { type NextRequest } from "next/server";
import { auth } from "@stuvin/auth";
import { withTenantContext } from "@stuvin/db";
import {
  type TenantContext,
  CommunityAccessEvaluatorService,
  CommunityAccessDeniedError,
} from "@stuvin/community";
import { canReadMediaAsset, mediaAssetAudienceInclude } from "@stuvin/media";
import { requireTenant } from "@/lib/tenant";
import { requireFeatureFlag } from "@/lib/feature-flags";
import { handleApiError } from "@/lib/api-response";

export class PortalCommunityRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function portalCommunityResponse(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export function portalCommunityError(error: unknown) {
  if (error instanceof PortalCommunityRequestError)
    return portalCommunityResponse({ error: error.message }, error.status);
  const response = handleApiError(error);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export async function visiblePortalAttachments<T extends { assetId: string }>(
  ctx: TenantContext,
  postId: string,
  attachments: T[],
): Promise<T[]> {
  return withTenantContext(ctx.organizationId, async (tx) => {
    const evaluator = new CommunityAccessEvaluatorService();
    await evaluator.requirePostAccess(ctx, postId, undefined, tx);
    if (!ctx.customerProfileId) return [];
    const tiers = new Set(
      (await evaluator.evaluateCustomerTiers(ctx, ctx.customerProfileId, tx))
        .matchedTierIds,
    );
    const assets = await tx.mediaAsset.findMany({
      where: {
        organizationId: ctx.organizationId,
        id: { in: attachments.map((item) => item.assetId) },
      },
      include: mediaAssetAudienceInclude,
    });
    const allowed = new Set(
      assets
        .filter((asset) => canReadMediaAsset(asset, tiers))
        .map((asset) => asset.id),
    );
    return attachments.filter((item) => allowed.has(item.assetId));
  });
}
export async function portalCommunityContext(
  request: NextRequest,
  mutation = false,
  postId?: string,
): Promise<TenantContext> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user)
    throw new PortalCommunityRequestError("Unauthorized", 401);
  if (mutation) {
    const origin = request.headers.get("origin"),
      site = request.headers.get("sec-fetch-site");
    if (
      (origin && origin !== request.nextUrl.origin && origin !== "stuvin://") ||
      (!origin && (site === "cross-site" || site === "same-site"))
    )
      throw new PortalCommunityRequestError("Origin is not allowed", 403);
  }
  const tenant = await requireTenant();
  const selectors = [
    ...request.nextUrl.searchParams.getAll("organizationId"),
    ...["x-org-id", "x-organization-id", "x-tenant-id"]
      .map((key) => request.headers.get(key))
      .filter((value): value is string => value !== null),
  ];
  if (
    selectors.some((value) => !value.trim() || value.length > 200) ||
    new Set(selectors).size > 1
  )
    throw new PortalCommunityRequestError("Studio selection is invalid", 400);
  if (selectors.some((value) => value !== tenant.organizationId))
    throw new PortalCommunityRequestError("Studio selection is invalid", 403);
  await requireFeatureFlag(tenant.organizationId, "feature_community_enabled");
  return withTenantContext(tenant.organizationId, async (tx) => {
    const [user, studio, accesses] = await Promise.all([
      tx.user.findFirst({
        where: { id: session.user.id, disabledAt: null },
        select: { id: true },
      }),
      tx.organization.findFirst({
        where: { id: tenant.organizationId, deletedAt: null },
        select: { id: true },
      }),
      tx.customerPortalAccess.findMany({
        where: {
          organizationId: tenant.organizationId,
          userId: session.user.id,
          status: "ACTIVE",
          deletedAt: null,
          customerProfile: { status: "ACTIVE", deletedAt: null },
        },
        select: { customerProfileId: true, accessRole: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    if (!user) throw new PortalCommunityRequestError("Unauthorized", 401);
    if (!studio || !accesses.length)
      throw new PortalCommunityRequestError(
        "Customer portal access is not active",
        403,
      );
    const ordered = [...accesses].sort(
      (a, b) =>
        Number(b.accessRole === "SELF") - Number(a.accessRole === "SELF"),
    );
    if (postId) {
      const evaluator = new CommunityAccessEvaluatorService();
      for (const access of ordered) {
        const ctx = {
          organizationId: tenant.organizationId,
          userId: session.user.id,
          customerProfileId: access.customerProfileId,
          isStaff: false,
        };
        try {
          await evaluator.requirePostAccess(
            ctx,
            postId,
            { allowArchived: mutation },
            tx,
          );
          return ctx;
        } catch (error) {
          if (!(error instanceof CommunityAccessDeniedError)) throw error;
        }
      }
      throw new CommunityAccessDeniedError();
    }
    return {
      organizationId: tenant.organizationId,
      userId: session.user.id,
      customerProfileId: ordered[0]!.customerProfileId,
      customerProfileIds: ordered.map((access) => access.customerProfileId),
      isStaff: false,
    };
  });
}
