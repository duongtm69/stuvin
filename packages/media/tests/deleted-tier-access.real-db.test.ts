import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformPrisma as db, withTenantContext } from "@stuvin/db";
import {
  CommunityAccessEvaluatorService,
  CommunityAccessDeniedError,
} from "@stuvin/community";
import {
  canReadMediaAsset,
  mediaAssetAudienceInclude,
} from "../src/media-access-policy";

let organizationId: string, userId: string;
const evaluator = new CommunityAccessEvaluatorService();

describe("deleted tiers keep Community and Media restricted (real PostgreSQL)", () => {
  beforeAll(() => {
    expect(process.env.TEST_USE_APP_ROLE).toBe("true");
    const urls = [
      "DATABASE_URL",
      "APP_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
    ].map((key) => new URL(process.env[key] ?? ""));
    expect(urls[1]?.username).toBe("stuvin_app");
    expect(urls[2]?.username).toBe("stuvin_platform_admin");
    for (const url of urls) {
      expect(["127.0.0.1", "localhost"]).toContain(url.hostname);
      expect(url.pathname).toMatch(/^\/stuvin_web_gate_[a-z0-9_]+$/);
      expect(url.pathname).toBe(urls[0]?.pathname);
    }
  });
  beforeEach(async () => {
    organizationId = `tier_access_${randomUUID()}`;
    userId = `tier_customer_${randomUUID()}`;
    await db.organization.create({
      data: {
        id: organizationId,
        slug: organizationId,
        name: "STUVIN tier access regression",
      },
    });
    await db.user.create({
      data: {
        id: userId,
        name: "STUVIN customer",
        email: `${userId}@example.invalid`,
      },
    });
  });
  afterEach(async () => {
    const where = { organizationId };
    await db.communityPost.deleteMany({ where });
    await db.mediaCollection.deleteMany({ where });
    await db.mediaAsset.deleteMany({ where });
    await db.communityAccessTier.deleteMany({ where });
    await db.customerPortalAccess.deleteMany({ where });
    await db.customerProfile.deleteMany({ where });
    await db.user.deleteMany({ where: { id: userId } });
    await db.organization.deleteMany({ where: { id: organizationId } });
  });

  for (const attachment of ["collection", "post"] as const) {
    it(`retains a denied ACCESS_TIER rule for ${attachment} media after deleting the tier`, async () => {
      const customer = await db.customerProfile.create({
        data: { organizationId, userId, fullName: "STUVIN customer" },
      });
      await db.customerPortalAccess.create({
        data: { organizationId, userId, customerProfileId: customer.id },
      });
      const tier = await db.communityAccessTier.create({
        data: { organizationId, name: "Paid members" },
      });
      await db.communityAccessGrant.create({
        data: {
          organizationId,
          tierId: tier.id,
          customerProfileId: customer.id,
        },
      });
      const post = await db.communityPost.create({
        data: {
          organizationId,
          authorStaffProfileId: "fixture_staff",
          status: "PUBLISHED",
          publishedAt: new Date(),
        },
      });
      const revision = await db.communityPostRevision.create({
        data: {
          organizationId,
          postId: post.id,
          revisionNumber: 1,
          title: "Members only",
          body: "Restricted lesson",
          checksum: "fixture_metadata_only",
          createdByStaffProfileId: "fixture_staff",
        },
      });
      await db.communityPost.update({
        where: { id: post.id },
        data: { currentRevisionId: revision.id },
      });
      const postAudience = await db.communityPostAudience.create({
        data: {
          organizationId,
          postId: post.id,
          audienceType: "ACCESS_TIER",
          accessTierId: tier.id,
        },
      });
      const collection = await db.mediaCollection.create({
        data: {
          organizationId,
          slug: "members",
          title: "Members only",
          status: "PUBLISHED",
        },
      });
      const mediaAudience = await db.mediaCollectionAudience.create({
        data: {
          organizationId,
          collectionId: collection.id,
          audienceType: "ACCESS_TIER",
          accessTierId: tier.id,
        },
      });
      // This test exercises persisted authorization metadata; it never requests or fabricates storage delivery.
      const asset = await db.mediaAsset.create({
        data: {
          organizationId,
          title: "Restricted video",
          mediaType: "VIDEO",
          mimeType: "video/mp4",
          checksumSha256: "a".repeat(64),
          storageKey: `${organizationId}/authorization-only.mp4`,
          storageProvider: "S3",
          status: "READY",
          uploadedByStaffProfileId: "fixture_staff",
        },
      });
      if (attachment === "collection") {
        await db.mediaCollectionItem.create({
          data: {
            organizationId,
            collectionId: collection.id,
            assetId: asset.id,
            sortOrder: 0,
          },
        });
      } else {
        await db.communityPostMediaAttachment.create({
          data: {
            organizationId,
            postId: post.id,
            assetId: asset.id,
            sortOrder: 0,
          },
        });
      }
      const ctx = {
        organizationId,
        userId,
        customerProfileId: customer.id,
        isStaff: false,
      };
      await expect(
        evaluator.requirePostAccess(ctx, post.id),
      ).resolves.toMatchObject({ isStaff: false });
      const loadAsset = () =>
        withTenantContext(organizationId, (tx) =>
          tx.mediaAsset.findUniqueOrThrow({
            where: { id: asset.id },
            include: mediaAssetAudienceInclude,
          }),
        );
      expect(canReadMediaAsset(await loadAsset(), new Set([tier.id]))).toBe(
        true,
      );

      await withTenantContext(organizationId, (tx) =>
        tx.communityAccessTier.delete({ where: { id: tier.id } }),
      );

      expect(
        await withTenantContext(organizationId, (tx) =>
          tx.communityPostAudience.findUnique({
            where: { id: postAudience.id },
          }),
        ),
      ).toEqual({ ...postAudience, accessTierId: null });
      expect(
        await withTenantContext(organizationId, (tx) =>
          tx.mediaCollectionAudience.findUnique({
            where: { id: mediaAudience.id },
          }),
        ),
      ).toEqual({ ...mediaAudience, accessTierId: null });
      await expect(
        evaluator.requirePostAccess(ctx, post.id),
      ).rejects.toBeInstanceOf(CommunityAccessDeniedError);
      // Even a stale eligibility set containing the deleted tier must not reopen access.
      expect(canReadMediaAsset(await loadAsset(), new Set([tier.id]))).toBe(
        false,
      );
      expect(canReadMediaAsset(await loadAsset(), new Set())).toBe(false);
    });
  }
});
