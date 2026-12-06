import { randomUUID } from "node:crypto";
import { describe, expect } from "vitest";
import { PrismaClient } from "@stuvin/db";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";
import { drainedTest } from "./helpers/drained-test";

describe("Customer fixture setup rolls back its complete PostgreSQL graph", () => {
  const { it } = drainedTest();
  it("leaves no studio, account, booking or community row after a late seed failure", async () => {
    if (!isolatedCustomerFixtureEnabled)
      throw new Error(
        "This failure injection requires all roles on an isolated local clone",
      );
    const fixture = customerFixture(),
      f = fixture.state,
      db = f.db;
    const ownerUrl = new URL(process.env.DATABASE_URL!);
    if (
      ownerUrl.username !== "stuvin" ||
      ownerUrl.hostname !== "127.0.0.1" ||
      ownerUrl.port !== "5434" ||
      !/^\/stuvin_web_gate_[a-z0-9_]+$/.test(ownerUrl.pathname)
    )
      throw new Error("Schema-owner clone guard failed");
    const owner = new PrismaClient({ datasourceUrl: ownerUrl.toString() });
    const name = `fixture_seed_fault_${randomUUID().replaceAll("-", "")}`;
    if (
      !/^[a-z0-9_]+$/.test(name) ||
      !/^customer_fixture_[a-f0-9]{32}$/.test(f.organizationId)
    )
      throw new Error("Unexpected fault identifiers");
    try {
      // Fail after accounts and bookings have already been inserted in this transaction.
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"=TG_ARGV[0] THEN RAISE EXCEPTION 'STUVIN_FIXTURE_SEED_FAILURE' USING ERRCODE='23514'; END IF; RETURN NEW; END $$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${name} BEFORE INSERT ON public.community_post_revisions FOR EACH ROW EXECUTE FUNCTION public.${name}('${f.organizationId}')`,
      );
      await expect(fixture.setup()).rejects.toThrow(
        "STUVIN_FIXTURE_SEED_FAILURE",
      );
      const scope = { organizationId: f.organizationId };
      const counts = await db.$transaction([
        db.organization.count({ where: { id: f.organizationId } }),
        db.user.count({
          where: { id: { in: [f.userId, f.outsiderId, f.staffId] } },
        }),
        db.customerProfile.count({ where: scope }),
        db.staffProfile.count({ where: scope }),
        db.instructorProfile.count({ where: scope }),
        db.classSchedule.count({ where: scope }),
        db.classSession.count({ where: scope }),
        db.enrollment.count({ where: scope }),
        db.communityPost.count({ where: scope }),
        db.communityPostRevision.count({ where: scope }),
        db.communityPostAudience.count({ where: scope }),
      ]);
      expect(counts).toEqual(Array(11).fill(0));
    } finally {
      try {
        await owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON public.community_post_revisions`,
        );
        await owner.$executeRawUnsafe(
          `DROP FUNCTION IF EXISTS public.${name}()`,
        );
        await fixture.cleanup();
      } finally {
        await owner.$disconnect();
      }
    }
  });
});
