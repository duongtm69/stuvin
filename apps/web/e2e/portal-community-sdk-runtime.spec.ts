import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import { createApiClient, type ApiClient } from "@stuvin/api-client";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "../tests/helpers/customer-fixture";

test.skip(
  !isolatedCustomerFixtureEnabled ||
    process.env.STUVIN_TEST_SERVER_ENV !== "production",
  "Requires isolated PostgreSQL roles and production standalone HTTP",
);

test.describe("STUVIN Portal Community SDK on production HTTP and actual tenant middleware", () => {
  const fixture = customerFixture(),
    state = fixture.state,
    db = state.db;
  const port = process.env.STUVIN_TEST_SERVER_PORT || "4127";
  let client: ApiClient, setupPromise: Promise<void> | undefined;
  const post = () => {
    if (!state.postIds[0]) throw new Error("STUVIN Community fixture missing");
    return state.postIds[0];
  };
  async function setup() {
    await fixture.setup();
    const staff = await db.staffProfile.findFirstOrThrow({
      where: { organizationId: state.organizationId },
    });
    const secret = "STUVIN UNSELECTED PRODUCTION REVISION";
    await db.communityPostRevision.create({
      data: {
        organizationId: state.organizationId,
        postId: post(),
        revisionNumber: 2,
        title: secret,
        body: secret,
        checksum: createHash("sha256").update(secret).digest("hex"),
        createdByStaffProfileId: staff.id,
      },
    });
    client = createApiClient({
      baseUrl: `http://localhost:${port}`,
      getHeaders: () => ({
        Cookie: state.cookie,
        Origin: "stuvin://",
        "x-tenant-id": state.organizationId,
        "x-tenant-slug": state.organizationId,
      }),
    });
  }
  test.beforeAll(() => {
    setupPromise = setup();
    return setupPromise;
  });
  test.afterAll(async () => {
    await setupPromise?.catch(() => {});
    await db.featureFlag.deleteMany({
      where: { organizationId: state.organizationId },
    });
    await fixture.cleanup();
  });

  test("uses the published revision and a stable cursor through actual middleware", async () => {
    const first = await client.portal.communityFeed({ limit: 2 });
    expect(first.data.items.map((item) => item.id)).toEqual(
      state.postIds.slice(0, 2),
    );
    const next = await client.portal.communityFeed({
      limit: 2,
      cursor: first.data.nextCursor!,
    });
    expect(next.data.items.map((item) => item.id)).toEqual(
      state.postIds.slice(2, 4),
    );
    expect(JSON.stringify(first)).not.toContain(
      "UNSELECTED PRODUCTION REVISION",
    );
    expect((await client.portal.communityPost(post())).data.body).toBe(
      "STUVIN stored content 0",
    );
    await expect(
      client.portal.communityFeed({ cursor: "malformed-cursor" }),
    ).rejects.toMatchObject({ status: 400 });
  });
  test("commits one comment per intent and uses desired reaction state over production HTTP", async () => {
    const key = `production_comment_${state.organizationId}`;
    const replies = await Promise.all([
      client.portal.addCommunityComment(
        post(),
        "STUVIN Production SDK comment",
        { idempotencyKey: key },
      ),
      client.portal.addCommunityComment(
        post(),
        "STUVIN Production SDK comment",
        { idempotencyKey: key },
      ),
    ]);
    expect(replies[0].data.id).toBe(replies[1].data.id);
    expect(
      await db.communityComment.count({
        where: { organizationId: state.organizationId, idempotencyKey: key },
      }),
    ).toBe(1);
    expect((await client.portal.communityComments(post())).data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          body: "STUVIN Production SDK comment",
          authorName: "STUVIN Fixture Member",
          replies: [],
        }),
      ]),
    );
    await client.portal.setCommunityReaction(post(), "LIKE");
    await client.portal.setCommunityReaction(post(), "LIKE");
    expect(
      await db.communityReaction.count({
        where: { organizationId: state.organizationId, postId: post() },
      }),
    ).toBe(1);
    await client.portal.setCommunityReaction(post(), null);
    expect(
      await db.communityReaction.count({
        where: { organizationId: state.organizationId, postId: post() },
      }),
    ).toBe(0);
    await expect(
      client.portal.addCommunityComment(post(), "STUVIN Changed payload", {
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  test("enforces feature gates and revoked portal access without restoring the grant", async () => {
    await db.featureFlag.create({
      data: {
        organizationId: state.organizationId,
        key: "feature_community_enabled",
        enabled: false,
      },
    });
    try {
      await expect(client.portal.communityFeed()).rejects.toMatchObject({
        status: 403,
      });
    } finally {
      await db.featureFlag.deleteMany({
        where: { organizationId: state.organizationId },
      });
    }
    await db.customerPortalAccess.updateMany({
      where: { organizationId: state.organizationId },
      data: { status: "REVOKED" },
    });
    await expect(client.portal.communityFeed()).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      client.portal.addCommunityComment(post(), "STUVIN Revoked write", {
        idempotencyKey: `revoked_${state.organizationId}`,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await db.customerPortalAccess.count({
        where: { organizationId: state.organizationId, status: "ACTIVE" },
      }),
    ).toBe(0);
  });
});
