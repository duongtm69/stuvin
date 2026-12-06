import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect } from "vitest";
import {
  platformPrisma as db,
  prisma,
  withTenantContext,
  type Prisma,
} from "../src/index";

import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";

// These are fixed schema identifiers; all fixture values are bound parameters.
const relations = [
  ["leads", "convertedCustomerProfileId", "customer_profiles", "customer"],
  ["marketing_campaigns", "segmentId", "marketing_segments", "segment"],
  ["marketing_campaigns", "templateId", "marketing_templates", "template"],
  [
    "community_post_audiences",
    "accessTierId",
    "community_access_tiers",
    "tier",
  ],
  ["community_comments", "customerProfileId", "customer_profiles", "customer"],
  ["community_moderation_events", "postId", "community_posts", "post"],
  [
    "media_collection_audiences",
    "accessTierId",
    "community_access_tiers",
    "tier",
  ],
] as const;
type Relation = (typeof relations)[number];
type Fixture = Awaited<ReturnType<typeof fixture>>;
let owner: Fixture, other: Fixture;
let organizations: string[] = [];

function fixture(organizationId: string) {
  const entity = () => ({ id: randomUUID() });
  return {
    organizationId,
    customer: entity(),
    pipeline: entity(),
    stage: entity(),
    segment: entity(),
    template: entity(),
    tier: entity(),
    post: entity(),
    collection: entity(),
  };
}

/** Both tenant graphs commit atomically; RETURNING order is not used as identity. */
async function seed(fixtures: Fixture[]) {
  await db.$transaction([
    db.organization.createMany({
      data: fixtures.map((f) => ({
        id: f.organizationId,
        slug: f.organizationId,
        name: "STUVIN FK regression",
      })),
    }),
    db.customerProfile.createMany({
      data: fixtures.map((f) => ({
        ...f.customer,
        organizationId: f.organizationId,
        fullName: "STUVIN FK customer",
      })),
    }),
    db.leadPipeline.createMany({
      data: fixtures.map((f) => ({
        ...f.pipeline,
        organizationId: f.organizationId,
        name: "Conversion history",
      })),
    }),
    db.leadPipelineStage.createMany({
      data: fixtures.map((f) => ({
        ...f.stage,
        organizationId: f.organizationId,
        pipelineId: f.pipeline.id,
        name: "Converted",
        position: 0,
      })),
    }),
    db.lead.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        pipelineStageId: f.stage.id,
        displayName: "Converted lead",
        convertedCustomerProfileId: f.customer.id,
      })),
    }),
    db.marketingSegment.createMany({
      data: fixtures.map((f) => ({
        ...f.segment,
        organizationId: f.organizationId,
        name: "Customers",
        subjectType: "CUSTOMER" as const,
      })),
    }),
    db.marketingTemplate.createMany({
      data: fixtures.map((f) => ({
        ...f.template,
        organizationId: f.organizationId,
        name: "Welcome",
        subject: "Welcome",
        content: "STUVIN",
      })),
    }),
    db.marketingCampaign.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        name: "Historical campaign",
        segmentId: f.segment.id,
        templateId: f.template.id,
        segmentSnapshot: { subjectType: "CUSTOMER", filter: {} },
        templateSnapshot: { subject: "Welcome", content: "STUVIN" },
      })),
    }),
    db.communityAccessTier.createMany({
      data: fixtures.map((f) => ({
        ...f.tier,
        organizationId: f.organizationId,
        name: "Members",
      })),
    }),
    db.communityPost.createMany({
      data: fixtures.map((f) => ({
        ...f.post,
        organizationId: f.organizationId,
        authorStaffProfileId: `staff_${f.organizationId}`,
        status: "PUBLISHED" as const,
      })),
    }),
    db.communityPostAudience.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        postId: f.post.id,
        audienceType: "ACCESS_TIER" as const,
        accessTierId: f.tier.id,
      })),
    }),
    db.communityComment.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        postId: f.post.id,
        customerProfileId: f.customer.id,
        body: "Retain comment history",
      })),
    }),
    db.communityModerationEvent.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        postId: f.post.id,
        entityType: "POST" as const,
        entityId: f.post.id,
        action: "ARCHIVE" as const,
        reason: "Retain audit history",
        actorId: `staff_${f.organizationId}`,
        metadata: { originalPostId: f.post.id },
      })),
    }),
    db.mediaCollection.createMany({
      data: fixtures.map((f) => ({
        ...f.collection,
        organizationId: f.organizationId,
        title: "Members only",
        slug: f.organizationId,
        status: "PUBLISHED" as const,
      })),
    }),
    db.mediaCollectionAudience.createMany({
      data: fixtures.map((f) => ({
        organizationId: f.organizationId,
        collectionId: f.collection.id,
        audienceType: "ACCESS_TIER" as const,
        accessTierId: f.tier.id,
      })),
    }),
  ]);
}

async function rows(
  tx: Prisma.TransactionClient,
  relation: Relation,
  organizationId: string,
) {
  return (
    await tx.$queryRawUnsafe<{ row: Record<string, unknown> }[]>(
      `SELECT to_jsonb(t) AS row FROM "${relation[0]}" t WHERE "organizationId" = $1 ORDER BY id`,
      organizationId,
    )
  ).map(({ row }) => row);
}

describe("composite SET NULL preserves required tenant ownership (real PostgreSQL)", () => {
  const { it, afterPending } = drainedTest();
  beforeAll(async () => {
    assertIsolatedDatabase();
    const urls = [
      "DATABASE_URL",
      "APP_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
    ].map((key) => new URL(process.env[key] ?? ""));
    expect(process.env.TEST_USE_APP_ROLE).toBe("true");
    expect(urls[1]?.username).toBe("stuvin_app");
    expect(urls[2]?.username).toBe("stuvin_platform_admin");
    for (const url of urls) {
      expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
      expect(url.pathname).toMatch(/^\/stuvin_web_gate_[a-z0-9_]+$/);
      expect(url.pathname).toBe(urls[0]?.pathname);
    }
    const [role] = await prisma.$queryRaw<{ safe: boolean }[]>`
      SELECT current_user = 'stuvin_app' AND NOT rolsuper AND NOT rolbypassrls AS safe
      FROM pg_roles WHERE rolname = current_user`;
    expect(role?.safe).toBe(true);
  });

  beforeEach(() =>
    afterPending(async () => {
      organizations = [`fk_a_${randomUUID()}`, `fk_b_${randomUUID()}`];
      owner = fixture(organizations[0]!);
      other = fixture(organizations[1]!);
      await seed([owner, other]);
    }),
  );

  afterEach(() =>
    afterPending(async () => {
      const where = { organizationId: { in: organizations } };
      await db.$transaction([
        db.communityModerationEvent.deleteMany({ where }),
        db.communityComment.deleteMany({ where }),
        db.communityPostAudience.deleteMany({ where }),
        db.mediaCollectionAudience.deleteMany({ where }),
        db.lead.deleteMany({ where }),
        db.marketingCampaign.deleteMany({ where }),
        db.communityPost.deleteMany({ where }),
        db.mediaCollection.deleteMany({ where }),
        db.communityAccessTier.deleteMany({ where }),
        db.marketingSegment.deleteMany({ where }),
        db.marketingTemplate.deleteMany({ where }),
        db.leadPipelineStage.deleteMany({ where }),
        db.leadPipeline.deleteMany({ where }),
        db.customerProfile.deleteMany({ where }),
        db.organization.deleteMany({ where: { id: { in: organizations } } }),
      ]);
    }),
  );

  for (const relation of relations) {
    const [table, column, parent, key] = relation;
    it(`${table}.${column}: deleting parent retains tenant and all other child fields`, async () => {
      const before = await withTenantContext(owner.organizationId, (tx) =>
        rows(tx, relation, owner.organizationId),
      );
      const foreignBefore = await withTenantContext(
        other.organizationId,
        (tx) => rows(tx, relation, other.organizationId),
      );
      expect(before).toHaveLength(1);
      // An unrelated studio can neither see the child nor delete the referenced parent.
      expect(
        await withTenantContext(other.organizationId, (tx) =>
          rows(tx, relation, owner.organizationId),
        ),
      ).toEqual([]);
      expect(
        await withTenantContext(other.organizationId, (tx) =>
          tx.$executeRawUnsafe(
            `DELETE FROM "${parent}" WHERE id = $1`,
            owner[key].id,
          ),
        ),
      ).toBe(0);
      expect(
        await withTenantContext(owner.organizationId, (tx) =>
          tx.$executeRawUnsafe(
            `DELETE FROM "${parent}" WHERE id = $1`,
            owner[key].id,
          ),
        ),
      ).toBe(1);
      expect(
        await withTenantContext(owner.organizationId, (tx) =>
          rows(tx, relation, owner.organizationId),
        ),
      ).toEqual(before.map((row) => ({ ...row, [column]: null })));
      expect(
        await withTenantContext(other.organizationId, (tx) =>
          rows(tx, relation, other.organizationId),
        ),
      ).toEqual(foreignBefore);
      expect(
        await withTenantContext(other.organizationId, (tx) =>
          rows(tx, relation, owner.organizationId),
        ),
      ).toEqual([]);
    });

    it(`${table}.${column}: rejects linking a parent from another studio even with RLS bypass`, async () => {
      const before = await rows(db, relation, owner.organizationId);
      for (const execute of [
        () =>
          db.$executeRawUnsafe(
            `UPDATE "${table}" SET "${column}" = $1 WHERE "organizationId" = $2`,
            other[key].id,
            owner.organizationId,
          ),
        () =>
          withTenantContext(owner.organizationId, (tx) =>
            tx.$executeRawUnsafe(
              `UPDATE "${table}" SET "${column}" = $1 WHERE "organizationId" = $2`,
              other[key].id,
              owner.organizationId,
            ),
          ),
        () =>
          db.$executeRawUnsafe(
            `INSERT INTO "${table}" SELECT (jsonb_populate_record(NULL::"${table}",
            to_jsonb(t) || jsonb_build_object('id', $1::text, '${column}', $2::text))).*
            FROM "${table}" t WHERE "organizationId" = $3`,
            randomUUID(),
            other[key].id,
            owner.organizationId,
          ),
      ]) {
        await expect(execute()).rejects.toMatchObject({
          code: "P2010",
          meta: { code: "23503" },
        });
        expect(await rows(db, relation, owner.organizationId)).toEqual(before);
      }
    });
  }

  it("rolls back parent deletion and all cleared links when a later RESTRICT constraint fails", async () => {
    const before = await Promise.all(
      relations.map((relation) => rows(db, relation, owner.organizationId)),
    );
    await expect(
      withTenantContext(owner.organizationId, async (tx) => {
        await tx.customerProfile.delete({ where: { id: owner.customer.id } });
        await tx.leadPipelineStage.delete({ where: { id: owner.stage.id } });
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    expect(
      await db.customerProfile.findUnique({ where: { id: owner.customer.id } }),
    ).not.toBeNull();
    expect(
      await Promise.all(
        relations.map((relation) => rows(db, relation, owner.organizationId)),
      ),
    ).toEqual(before);
  });

  it("catalog retains composite tenant FKs, scoped SET NULL, UPDATE CASCADE and forced RLS", async () => {
    const catalog = await db.$queryRaw<
      {
        table: string;
        column: string;
        del: string;
        upd: string;
        nullable: boolean;
        forced: boolean;
        validated: boolean;
      }[]
    >`
      SELECT c.conrelid::regclass::text AS table, a.attname AS column, c.confdeltype::text AS del,
        c.confupdtype::text AS upd, NOT a.attnotnull AS nullable, t.relrowsecurity AND t.relforcerowsecurity AS forced, c.convalidated AS validated
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.confdelsetcols[1]
      JOIN pg_attribute tenant ON tenant.attrelid = c.conrelid AND tenant.attname = 'organizationId'
      WHERE c.contype = 'f' AND c.confdeltype = 'n' AND cardinality(c.conkey) = 2
        AND cardinality(c.confdelsetcols) = 1 AND tenant.attnotnull
        AND tenant.attnum = ANY(c.conkey) AND NOT tenant.attnum = ANY(c.confdelsetcols)`;
    for (const [table, column] of relations) {
      expect(catalog).toContainEqual({
        table,
        column,
        del: "n",
        upd: "c",
        nullable: true,
        forced: true,
        validated: true,
      });
    }
  });
});
