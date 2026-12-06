import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect } from "vitest";
import {
  platformPrisma as db,
  prisma,
  withTenantContext,
} from "../src/index.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";
import { drainedTest } from "./helpers/drained-test.ts";

describe("bootstrap tenant isolation and restricted evidence privileges on real PostgreSQL", () => {
  const { it, track, drain } = drainedTest();
  const suffix = randomUUID().replaceAll("-", "");
  const org = `bootstrap_security_${suffix}`,
    foreign = `${org}_foreign`;
  const network = `${org}_network`,
    spareNetwork = `${org}_spare`;
  const member = `${org}_member`,
    foreignMember = `${org}_foreign_member`;
  const attempt = `${org}_attempt`,
    foreignAttempt = `${org}_foreign_attempt`;
  beforeAll(() =>
    track(
      (async () => {
        assertIsolatedDatabase();
        await db.$transaction([
          db.organization.createMany({
            data: [org, foreign].map((id) => ({
              id,
              slug: id,
              name: "STUVIN Bootstrap Isolation",
            })),
          }),
          db.networkMembershipNetwork.createMany({
            data: [network, spareNetwork].map((id) => ({
              id,
              ownerOrgId: org,
              name: "STUVIN Bootstrap Network",
            })),
          }),
          db.networkStudioMember.createMany({
            data: [
              { id: member, organizationId: org, networkId: network },
              {
                id: foreignMember,
                organizationId: foreign,
                networkId: network,
              },
            ],
          }),
          db.$executeRaw`INSERT INTO public.notification_provider_attempts(id,"organizationId",provider,status)
        VALUES (${attempt},${org},'RESEND','PENDING'),(${foreignAttempt},${foreign},'RESEND','PENDING')`,
        ]);
      })(),
    ),
  );
  afterAll(async () => {
    await drain();
    assertIsolatedDatabase();
    await db.$transaction([
      db.$executeRaw`DELETE FROM public.notification_provider_attempts WHERE "organizationId" IN (${org},${foreign})`,
      db.networkMembershipNetwork.deleteMany({
        where: { id: { in: [network, spareNetwork] } },
      }),
      db.organization.deleteMany({ where: { id: { in: [org, foreign] } } }),
    ]);
  });
  it("protects every organizationId table and keeps the business role unable to bypass RLS", async () => {
    const flags = await db.$queryRaw<{ total: number; unprotected: number; unprotectedTables: string[] }[]>`
      SELECT count(*)::int total,count(*) FILTER(WHERE NOT c.relrowsecurity OR NOT c.relforcerowsecurity)::int unprotected,
      COALESCE(array_agg(c.relname::text) FILTER(WHERE NOT c.relrowsecurity OR NOT c.relforcerowsecurity),ARRAY[]::text[]) AS "unprotectedTables"
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`;
    expect(flags[0]!.total).toBeGreaterThanOrEqual(160);
    expect(flags[0]!.unprotectedTables).toEqual([]);
    expect(flags[0]!.unprotected).toBe(0);
    expect(
      await prisma.$queryRaw`SELECT current_user='stuvin_app' AND NOT rolsuper AND NOT rolbypassrls
      AND NOT pg_has_role(current_user,'stuvin_platform_admin','MEMBER')
      AND NOT pg_has_role(current_user,'stuvin','MEMBER') AS safe FROM pg_roles WHERE rolname=current_user`,
    ).toEqual([{ safe: true }]);
  });
  it('keeps migration history immutable to runtime roles after bootstrap', async () => {
    expect(await prisma.$queryRaw`SELECT has_table_privilege(current_user,'public._prisma_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(current_user,'public._prisma_migrations','SELECT,INSERT,UPDATE,REFERENCES') AS unsafe`).toEqual([{ unsafe: false }])
    expect(await db.$queryRaw`SELECT has_table_privilege(current_user,'public._prisma_migrations','SELECT') AS readable,
      has_table_privilege(current_user,'public._prisma_migrations','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(current_user,'public._prisma_migrations','INSERT,UPDATE,REFERENCES') AS unsafe`).toEqual([{ readable: true,unsafe: false }])
  })
  it("isolates network membership and retained provider attempts even for raw SQL without ORM filters", async () => {
    expect(
      await prisma.$queryRaw`SELECT id FROM public.network_studio_members WHERE id IN (${member},${foreignMember})`,
    ).toEqual([]);
    expect(
      await prisma.$queryRaw`SELECT id FROM public.notification_provider_attempts WHERE id IN (${attempt},${foreignAttempt})`,
    ).toEqual([]);
    expect(
      await withTenantContext(
        org,
        (tx) =>
          tx.$queryRaw`SELECT id FROM public.network_studio_members WHERE id IN (${member},${foreignMember})`,
        prisma,
      ),
    ).toEqual([{ id: member }]);
    expect(
      await withTenantContext(
        foreign,
        (tx) =>
          tx.$queryRaw`SELECT id FROM public.network_studio_members WHERE id IN (${member},${foreignMember})`,
        prisma,
      ),
    ).toEqual([{ id: foreignMember }]);
    expect(
      await withTenantContext(
        org,
        (tx) =>
          tx.$queryRaw`SELECT id FROM public.notification_provider_attempts WHERE id IN (${attempt},${foreignAttempt})`,
        prisma,
      ),
    ).toEqual([{ id: attempt }]);
    expect(
      await withTenantContext(
        foreign,
        (tx) =>
          tx.$queryRaw`SELECT id FROM public.notification_provider_attempts WHERE id IN (${attempt},${foreignAttempt})`,
        prisma,
      ),
    ).toEqual([{ id: foreignAttempt }]);
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.$executeRaw`INSERT INTO public.network_studio_members(id,"networkId","organizationId") VALUES (${`${org}_wrong_member`},${spareNetwork},${foreign})`,
        prisma,
      ),
    ).rejects.toMatchObject({ code: "P2010", meta: { code: "42501" } });
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.$executeRaw`INSERT INTO public.notification_provider_attempts(id,"organizationId",provider,status) VALUES (${`${org}_wrong_attempt`},${foreign},'RESEND','PENDING')`,
        prisma,
      ),
    ).rejects.toMatchObject({ code: "P2010", meta: { code: "42501" } });
    expect(
      await withTenantContext(
        org,
        (tx) =>
          tx.$executeRaw`UPDATE public.network_studio_members SET status='REVOKED' WHERE id=${foreignMember}`,
        prisma,
      ),
    ).toBe(0);
    expect(
      await withTenantContext(
        org,
        (tx) =>
          tx.$executeRaw`UPDATE public.notification_provider_attempts SET error='Wrong tenant' WHERE id=${foreignAttempt}`,
        prisma,
      ),
    ).toBe(0);
    expect(
      await db.networkStudioMember.findUniqueOrThrow({
        where: { id: foreignMember },
      }),
    ).toMatchObject({ status: "ACTIVE" });
    expect(
      await db.$queryRaw`SELECT error FROM public.notification_provider_attempts WHERE id=${foreignAttempt}`,
    ).toEqual([{ error: null }]);
  });
  it("preserves immutable agreement/revision grants, platform-only referrals and restricted verification columns", async () => {
    for (const table of ['public.refund_returns', 'public.bank_receipts', 'public.bank_receipt_reviews']) {
      expect(await db.$queryRaw`SELECT role,
        has_table_privilege(role,${table},'SELECT') AND has_table_privilege(role,${table},'INSERT') AS allowed,
        has_table_privilege(role,${table},'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(role,${table},'UPDATE,REFERENCES') AS unsafe
        FROM unnest(ARRAY['stuvin_app','stuvin_platform_admin']) role ORDER BY role`).toEqual([
        { role: 'stuvin_app', allowed: true, unsafe: false },
        { role: 'stuvin_platform_admin', allowed: true, unsafe: false },
      ])
    }
    for (const name of [
      "enrollment_billing_agreements",
      "tuition_configuration_revisions",
    ]) {
      const table = `public.${name}`;
      expect(
        await db.$queryRaw`SELECT
        has_table_privilege('stuvin_app',${table},'SELECT') AND has_table_privilege('stuvin_app',${table},'INSERT') AS app_write,
        has_table_privilege('stuvin_app',${table},'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('stuvin_app',${table},'UPDATE,REFERENCES') AS app_unsafe,
        has_table_privilege('stuvin_platform_admin',${table},'SELECT') AND has_table_privilege('stuvin_platform_admin',${table},'INSERT') AND has_table_privilege('stuvin_platform_admin',${table},'DELETE') AS platform_fixture_access,
        has_table_privilege('stuvin_platform_admin',${table},'UPDATE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('stuvin_platform_admin',${table},'UPDATE,REFERENCES') AS platform_unsafe`,
      ).toEqual([
        {
          app_write: true,
          app_unsafe: false,
          platform_fixture_access: true,
          platform_unsafe: false,
        },
      ]);
    }
    expect(
      await prisma.$queryRaw`SELECT has_table_privilege(current_user,'public.platform_studio_referrals','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(current_user,'public.platform_studio_referrals','SELECT,INSERT,UPDATE,REFERENCES') AS unsafe`,
    ).toEqual([{ unsafe: false }]);
    expect(
      await prisma.$queryRaw`SELECT
      has_column_privilege(current_user,'public.email_dispatch_verifications','outcome','INSERT') OR
      has_column_privilege(current_user,'public.email_dispatch_verifications','outcome','UPDATE') OR
      has_any_column_privilege(current_user,'public.email_dispatch_provider_receipts','INSERT') AS unsafe`,
    ).toEqual([{ unsafe: false }]);
  });
});
