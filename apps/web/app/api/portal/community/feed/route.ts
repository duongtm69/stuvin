import {
  portalCommunityContext,
  portalCommunityResponse,
  portalCommunityError,
  PortalCommunityRequestError,
} from "@/lib/portal-community";
import { type NextRequest } from "next/server";
import { createCommunityFeedService } from "@/lib/service-factory";
import { FeedPaginationSchema, decodeCursor } from "@stuvin/community";

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const ctx = await portalCommunityContext(req);

    if (
      ["cursor", "limit"].some(
        (key) => req.nextUrl.searchParams.getAll(key).length > 1,
      )
    )
      throw new PortalCommunityRequestError("Invalid feed pagination", 400);
    const cursor = req.nextUrl.searchParams.get("cursor") ?? undefined;
    const limit = req.nextUrl.searchParams.has("limit")
      ? Number(req.nextUrl.searchParams.get("limit"))
      : 20;
    const pagination = FeedPaginationSchema.parse({ cursor, limit });
    if (pagination.cursor !== undefined && !decodeCursor(pagination.cursor))
      throw new PortalCommunityRequestError("Invalid feed cursor", 400);

    const service = createCommunityFeedService();
    const feed = await service.getFeed(ctx, pagination);
    return portalCommunityResponse({ data: feed }, 200);
  } catch (err) {
    return portalCommunityError(err);
  }
}
