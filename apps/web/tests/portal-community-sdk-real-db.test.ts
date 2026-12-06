import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient, prisma } from "@stuvin/db";
import { createApiClient, type ApiClient } from "@stuvin/api-client";
import { DistributedRateLimiter } from "@stuvin/community";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
vi.mock("@/lib/tenant", () => ({
  requireTenant: async () => ({
    organizationId: context.getStore()?.get("x-tenant-id") ?? "",
  }),
}));
import { GET as feed } from "../app/api/portal/community/feed/route";
import { GET as detail } from "../app/api/portal/community/[postId]/route";
import {
  GET as comments,
  POST as comment,
} from "../app/api/portal/community/[postId]/comments/route";
import {
  GET as reactions,
  POST as react,
} from "../app/api/portal/community/[postId]/reactions/route";
import { GET as classes } from "../app/api/customer/classes/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Portal Community SDK through real HTTP, Better Auth and tenant PostgreSQL",
  () => {
    const fixture = customerFixture(),
      foreign = customerFixture(),
      state = fixture.state,
      db = state.db;
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL ?? "",
    });
    const suffix = randomUUID().replaceAll("-", ""),
      fault = `portal_comment_fault_${suffix}`;
    let setupPromise: Promise<void> | undefined,
      server: Server | undefined,
      base = "",
      client: ApiClient,
      peer: ApiClient;
    let selectedCookie = "",
      secondary = "",
      grant = "",
      tier = "",
      publicAsset = "";
    const post = (index = 0) => {
      const id = state.postIds[index];
      if (!id) throw new Error("STUVIN post fixture missing");
      return id;
    };
    const clientFor = (
      cookie: () => string,
      organizationId = state.organizationId,
    ) =>
      createApiClient({
        baseUrl: base,
        getHeaders: () => ({
          cookie: cookie(),
          Origin: "stuvin://",
          "x-tenant-id": organizationId,
        }),
      });
    async function clearFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON community_comments`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function setup() {
      await fixture.setup();
      await foreign.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      const organizationId = state.organizationId;
      const staff = await db.staffProfile.findFirstOrThrow({
        where: { organizationId },
      });
      await db.communityPostRevision.create({
        data: {
          organizationId,
          postId: post(),
          revisionNumber: 2,
          title: "STUVIN PRIVATE UNSELECTED REVISION",
          body: "UNPUBLISHED SDK SECRET",
          checksum: "b".repeat(64),
          createdByStaffProfileId: staff.id,
        },
      });
      const peerProfile = await db.customerProfile.create({
        data: {
          organizationId,
          userId: foreign.state.userId,
          fullName: "STUVIN Peer SDK",
        },
      });
      await db.customerPortalAccess.create({
        data: {
          organizationId,
          userId: foreign.state.userId,
          customerProfileId: peerProfile.id,
        },
      });
      secondary = (
        await db.customerProfile.create({
          data: {
            organizationId,
            userId: state.userId,
            fullName: "STUVIN Tier SDK",
          },
        })
      ).id;
      await db.customerPortalAccess.create({
        data: {
          organizationId,
          userId: state.userId,
          customerProfileId: secondary,
        },
      });
      tier = (
        await db.communityAccessTier.create({
          data: { organizationId, name: "STUVIN SDK Member Tier" },
        })
      ).id;
      grant = (
        await db.communityAccessGrant.create({
          data: {
            organizationId,
            customerProfileId: secondary,
            tierId: tier,
            source: "MANUAL",
          },
        })
      ).id;
      await db.communityPostAudience.updateMany({
        where: { organizationId, postId: post(4) },
        data: { audienceType: "ACCESS_TIER", accessTierId: tier },
      });
      publicAsset = (
        await db.mediaAsset.create({
          data: {
            organizationId,
            title: "STUVIN SDK Image",
            mediaType: "IMAGE",
            mimeType: "image/png",
            checksumSha256: "a".repeat(64),
            storageKey: "NEVER_SERIALIZE_THIS_STORAGE_KEY",
            storageProvider: "LOCAL_MOCK",
            status: "READY",
            uploadedByStaffProfileId: staff.id,
          },
        })
      ).id;
      const hiddenTier = await db.communityAccessTier.create({
        data: { organizationId, name: "STUVIN Restricted Asset Tier" },
      });
      const hidden = await db.mediaAsset.create({
        data: {
          organizationId,
          title: "STUVIN RESTRICTED ASSET",
          mediaType: "IMAGE",
          mimeType: "image/png",
          checksumSha256: "c".repeat(64),
          storageKey: "PRIVATE_TIER_STORAGE_KEY",
          storageProvider: "LOCAL_MOCK",
          accessTierId: hiddenTier.id,
          status: "READY",
          uploadedByStaffProfileId: staff.id,
        },
      });
      await db.communityPostMediaAttachment.createMany({
        data: [
          { organizationId, postId: post(), assetId: publicAsset },
          { organizationId, postId: post(), assetId: hidden.id },
        ],
      });
      server = createServer(async (request, response) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(request.headers))
          if (value)
            headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        try {
          await context.run(headers, async () => {
            const chunks: Buffer[] = [];
            for await (const chunk of request) chunks.push(Buffer.from(chunk));
            const req = new NextRequest(`${base}${request.url}`, {
              method: request.method ?? "GET",
              headers,
              ...(["POST", "PUT", "PATCH"].includes(request.method ?? "")
                ? { body: Buffer.concat(chunks).toString("utf8") }
                : {}),
            });
            const match = req.nextUrl.pathname.match(
              /^\/api\/portal\/community\/([^/]+)(?:\/(comments|reactions))?$/,
            );
            let result: Response;
            if (req.nextUrl.pathname === "/api/customer/classes")
              result = await classes(req);
            else if (req.nextUrl.pathname === "/api/portal/community/feed")
              result = await feed(req);
            else if (match?.[1]) {
              const props = { params: Promise.resolve({ postId: match[1] }) };
              result =
                match[2] === "comments"
                  ? await (request.method === "POST"
                      ? comment(req, props)
                      : comments(req, props))
                  : match[2] === "reactions"
                    ? await (request.method === "POST"
                        ? react(req, props)
                        : reactions(req, props))
                    : await detail(req, props);
            } else
              result = Response.json({ error: "Not found" }, { status: 404 });
            response.writeHead(
              result.status,
              Object.fromEntries(result.headers),
            );
            response.end(Buffer.from(await result.arrayBuffer()));
          });
        } catch {
          response.writeHead(500);
          response.end();
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("HTTP fixture missing");
      base = `http://127.0.0.1:${address.port}`;
      client = clientFor(() => selectedCookie);
      peer = clientFor(() => foreign.state.cookie);
    }
    beforeAll(() => {
      setupPromise = setup();
      return setupPromise;
    });
    beforeEach(() => {
      selectedCookie = state.cookie;
    });
    afterAll(async () => {
      await setupPromise?.catch(() => {});
      if (server?.listening)
        await new Promise<void>((resolve, reject) =>
          server!.close((error) => (error ? reject(error) : resolve())),
        );
      await clearFault();
      const where = { organizationId: state.organizationId };
      await db.communityPostMediaAttachment.deleteMany({ where });
      await db.mediaAsset.deleteMany({ where });
      await db.communityAccessGrant.deleteMany({ where });
      await db.communityPostAudience.deleteMany({ where });
      await db.communityAccessTier.deleteMany({ where });
      await foreign.cleanup();
      await fixture.cleanup();
      await owner.$disconnect();
    });
    it("returns the actual SDK wire page and stable cursor without unselected revision content", async () => {
      const first = await client.portal.communityFeed({ limit: 2 });
      expect(first.data.items.map((item) => item.id)).toEqual(
        state.postIds.slice(0, 2),
      );
      expect(first.data.hasMore).toBe(true);
      expect(first.data.items[0]).toMatchObject({
        title: "STUVIN Stored Post 0",
        body: "STUVIN stored content 0",
        commentCount: 0,
        reactionCount: 0,
      });
      const second = await client.portal.communityFeed({
        limit: 2,
        cursor: first.data.nextCursor!,
      });
      expect(second.data.items.map((item) => item.id)).toEqual(
        state.postIds.slice(2, 4),
      );
      expect(JSON.stringify(first)).not.toContain("UNPUBLISHED SDK SECRET");
      expect((await client.portal.communityPost(post())).data.body).toBe(
        "STUVIN stored content 0",
      );
    });
    it("excludes future/archived posts and rejects malformed cursors instead of resetting pagination", async () => {
      const original = await db.communityPost.findUniqueOrThrow({
        where: { id: post(1) },
      });
      await db.communityPost.update({
        where: { id: post(1) },
        data: { publishedAt: new Date(Date.now() + 3600000) },
      });
      try {
        expect(
          (await client.portal.communityFeed()).data.items.some(
            (item) => item.id === post(1),
          ),
        ).toBe(false);
        await expect(
          client.portal.communityPost(post(1)),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
          client.portal.setCommunityReaction(post(1), "LIKE"),
        ).rejects.toMatchObject({ status: 404 });
      } finally {
        await db.communityPost.update({
          where: { id: post(1) },
          data: { publishedAt: original.publishedAt },
        });
      }
      await db.communityPost.update({
        where: { id: post(2) },
        data: { archivedAt: new Date() },
      });
      try {
        expect(
          (await client.portal.communityFeed()).data.items.some(
            (item) => item.id === post(2),
          ),
        ).toBe(false);
        await expect(
          client.portal.communityPost(post(2)),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
          client.portal.addCommunityComment(post(2), "STUVIN archived write", {
            idempotencyKey: `archived_${suffix}`,
          }),
        ).rejects.toMatchObject({ status: 400 });
      } finally {
        await db.communityPost.update({
          where: { id: post(2) },
          data: { archivedAt: null },
        });
      }
      await expect(
        client.portal.communityFeed({ cursor: "bad-cursor" }),
      ).rejects.toMatchObject({ status: 400 });
      for (const query of [
        "cursor=",
        "cursor=a&cursor=b",
        "limit=",
        "limit=20&limit=30",
        "limit=51",
      ]) {
        const invalid = await fetch(
          `${base}/api/portal/community/feed?${query}`,
          {
            headers: {
              cookie: state.cookie,
              "x-tenant-id": state.organizationId,
            },
          },
        );
        expect(invalid.status).toBe(400);
        expect(invalid.headers.get("cache-control")).toContain("no-store");
      }
    });
    it("rejects reads and writes when a published post has no selected revision", async () => {
      const original = await db.communityPost.findUniqueOrThrow({
        where: { id: post(3) },
      });
      await db.communityPost.update({
        where: { id: post(3) },
        data: { currentRevisionId: null },
      });
      try {
        expect(
          (await client.portal.communityFeed()).data.items.map(
            (item) => item.id,
          ),
        ).not.toContain(post(3));
        await expect(
          client.portal.communityPost(post(3)),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
          client.portal.setCommunityReaction(post(3), "LOVE"),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
          client.portal.addCommunityComment(
            post(3),
            "STUVIN missing revision",
            { idempotencyKey: `revision_${suffix}` },
          ),
        ).rejects.toMatchObject({ status: 404 });
      } finally {
        await db.communityPost.update({
          where: { id: post(3) },
          data: { currentRevisionId: original.currentRevisionId },
        });
      }
    });
    it("uses the eligible secondary profile for tier content and filters attachment audience without storage keys", async () => {
      expect(
        (await client.portal.communityFeed()).data.items.map((item) => item.id),
      ).toContain(post(4));
      await client.portal.addCommunityComment(
        post(4),
        "STUVIN eligible tier comment",
        { idempotencyKey: `tier_${suffix}` },
      );
      expect(
        (
          await db.communityComment.findFirstOrThrow({
            where: {
              organizationId: state.organizationId,
              body: "STUVIN eligible tier comment",
            },
          })
        ).customerProfileId,
      ).toBe(secondary);
      const info = (await client.portal.communityPost(post())).data;
      expect(info.attachments.map((item) => item.assetId)).toEqual([
        publicAsset,
      ]);
      expect(JSON.stringify(info)).not.toContain("STUVIN RESTRICTED ASSET");
      expect(JSON.stringify(info)).not.toContain("STORAGE_KEY");
      await db.communityAccessGrant.update({
        where: { id: grant },
        data: { status: "REVOKED" },
      });
      try {
        await expect(
          client.portal.communityPost(post(4)),
        ).rejects.toMatchObject({ status: 404 });
      } finally {
        await db.communityAccessGrant.update({
          where: { id: grant },
          data: { status: "ACTIVE" },
        });
      }
    });
    it("rejects forged studio selection, foreign posts and cross-origin writes while supporting native origin", async () => {
      const response = await fetch(`${base}/api/portal/community/feed`, {
        headers: {
          cookie: state.cookie,
          "x-tenant-id": state.organizationId,
          "x-org-id": foreign.state.organizationId,
        },
      });
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toContain("no-store");
      await expect(
        client.portal.communityPost(foreign.state.postIds[0]!),
      ).rejects.toMatchObject({ status: 404 });
      const denied = await fetch(
        `${base}/api/portal/community/${post()}/reactions`,
        {
          method: "POST",
          headers: {
            cookie: state.cookie,
            "x-tenant-id": state.organizationId,
            Origin: "https://foreign.example.invalid",
            "content-type": "application/json",
          },
          body: JSON.stringify({ type: "LIKE" }),
        },
      );
      expect(denied.status).toBe(403);
      expect(
        (await client.portal.setCommunityReaction(post(), "LIKE")).data
          .activeReaction,
      ).toBe("LIKE");
      expect(
        (await client.portal.setCommunityReaction(post(), null)).data
          .activeReaction,
      ).toBeNull();
    });
    it("records concurrent identical comment retries once and never replays another actor or payload", async () => {
      const key = `sdk_comment_${suffix}`;
      const results = await Promise.all([
        client.portal.addCommunityComment(post(), "STUVIN saved SDK comment", {
          idempotencyKey: key,
        }),
        client.portal.addCommunityComment(post(), "STUVIN saved SDK comment", {
          idempotencyKey: key,
        }),
      ]);
      expect(results[0]!.data.id).toBe(results[1]!.data.id);
      expect(
        await db.communityComment.count({
          where: { organizationId: state.organizationId, idempotencyKey: key },
        }),
      ).toBe(1);
      await expect(
        client.portal.addCommunityComment(post(), "Changed", {
          idempotencyKey: key,
        }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        peer.portal.addCommunityComment(post(), "STUVIN saved SDK comment", {
          idempotencyKey: key,
        }),
      ).rejects.toMatchObject({ status: 409 });
      const rows = (await client.portal.communityComments(post())).data;
      expect(
        rows.find((item) => item.id === results[0]!.data.id),
      ).toMatchObject({
        body: "STUVIN saved SDK comment",
        authorName: "STUVIN Fixture Member",
      });
    });
    it("rolls comment rate hits back with a failed insert and applies the PostgreSQL rate limit", async () => {
      const key = new DistributedRateLimiter().buildKey({
        organizationId: state.organizationId,
        actorId: state.customerId,
        subjectId: post(),
        category: "CREATE_COMMENT",
      });
      const before = await db.communityRateLimitHit.count({
        where: { organizationId: state.organizationId, key },
      });
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${state.organizationId}' AND NEW.body='STUVIN rollback SDK comment' THEN RAISE EXCEPTION 'STUVIN isolated SDK comment failure'; END IF; RETURN NEW; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE INSERT ON community_comments FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      try {
        await expect(
          client.portal.addCommunityComment(
            post(),
            "STUVIN rollback SDK comment",
            { idempotencyKey: `rollback_${suffix}` },
          ),
        ).rejects.toMatchObject({ status: 500 });
      } finally {
        await clearFault();
      }
      expect(
        await db.communityRateLimitHit.count({
          where: { organizationId: state.organizationId, key },
        }),
      ).toBe(before);
      await db.communityRateLimitHit.createMany({
        data: Array.from({ length: 30 }, () => ({
          organizationId: state.organizationId,
          key,
        })),
      });
      try {
        await expect(
          client.portal.addCommunityComment(post(), "STUVIN rate rejected", {
            idempotencyKey: `rate_${suffix}`,
          }),
        ).rejects.toMatchObject({ status: 429 });
      } finally {
        await db.communityRateLimitHit.deleteMany({
          where: { organizationId: state.organizationId, key },
        });
      }
    });
    it("denies revoked portal, archived profiles and disabled users without restoring access", async () => {
      await db.customerProfile.updateMany({
        where: {
          organizationId: state.organizationId,
          id: { in: [state.customerId, secondary] },
        },
        data: { status: "ARCHIVED" },
      });
      try {
        await expect(client.portal.communityFeed()).rejects.toMatchObject({
          status: 403,
        });
        await expect(
          client.portal.setCommunityReaction(post(), "LIKE"),
        ).rejects.toMatchObject({ status: 403 });
      } finally {
        await db.customerProfile.updateMany({
          where: {
            organizationId: state.organizationId,
            id: { in: [state.customerId, secondary] },
          },
          data: { status: "ACTIVE" },
        });
      }
      await db.customerPortalAccess.updateMany({
        where: { organizationId: state.organizationId, userId: state.userId },
        data: { status: "REVOKED" },
      });
      try {
        await expect(client.portal.communityFeed()).rejects.toMatchObject({
          status: 403,
        });
        await expect(
          client.portal.addCommunityComment(post(), "Blocked", {
            idempotencyKey: `revoked_${suffix}`,
          }),
        ).rejects.toMatchObject({ status: 403 });
      } finally {
        await db.customerPortalAccess.updateMany({
          where: { organizationId: state.organizationId, userId: state.userId },
          data: { status: "ACTIVE" },
        });
      }
      await db.user.update({
        where: { id: state.userId },
        data: { disabledAt: new Date() },
      });
      try {
        await expect(client.portal.communityFeed()).rejects.toMatchObject({
          status: 401,
        });
      } finally {
        await db.user.update({
          where: { id: state.userId },
          data: { disabledAt: null },
        });
      }
    });
    it("uses the same typed class cursor wire format without conflating a schedule and occurrence", async () => {
      const page = await client.portal.classes({ limit: 1 });
      expect(page.classes[0]).toMatchObject({
        id: state.scheduleId,
        classSessionId: state.sessionId,
        maxCapacity: 6,
        bookedByMe: true,
      });
      expect(page.nextCursor).toBeNull();
    });
  },
);
