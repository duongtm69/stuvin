import { describe, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";

const isolatedDatabase = (() => {
  const urls = [process.env.DATABASE_URL, process.env.APP_DATABASE_URL];
  if (urls.some((url) => !url)) return false;
  try {
    const [admin, app] = urls.map((url) => new URL(url!));
    return (
      /^\/stuvin_web_gate_[a-z0-9_]+$/.test(admin.pathname) &&
      admin.pathname === app.pathname &&
      ["localhost", "127.0.0.1"].includes(admin.hostname) &&
      ["localhost", "127.0.0.1"].includes(app.hostname) &&
      decodeURIComponent(admin.username) === "stuvin" &&
      decodeURIComponent(app.username) === "stuvin_app"
    );
  } catch {
    return false;
  }
})();

/**
 * STUVIN RLS SPIKE (S0-3)
 * Prototyping Transaction-Local Row Level Security in PostgreSQL
 */
describe.skipIf(!isolatedDatabase)(
  "PostgreSQL Row Level Security (RLS) Spike — Transaction-Local Isolation",
  () => {
    const { it, drain, track } = drainedTest();
    // Prisma client connected as restricted app role (stuvin_app - NOBYPASSRLS)
    const appPrisma = new PrismaClient({
      datasourceUrl: process.env.APP_DATABASE_URL,
    });

    // Migration client (stuvin - superuser) to setup spike tables and policies
    const adminPrisma = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL,
    });

    const orgA = "rls_spike_org_a";
    const orgB = "rls_spike_org_b";

    beforeAll(() => {
      assertIsolatedDatabase();
      return track(
        (async () => {
          // Publish the table, RLS policy and grants in one commit.
          await adminPrisma.$transaction(async (setup) => {
            // 1. Create Spike Table with RLS enabled
            await setup.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public.spike_rls_records (
          id VARCHAR(50) PRIMARY KEY,
          "organizationId" VARCHAR(50) NOT NULL,
          name VARCHAR(100) NOT NULL,
          amount NUMERIC(12, 2) NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
            await setup.$executeRawUnsafe(
              `ALTER TABLE public.spike_rls_records ENABLE ROW LEVEL SECURITY;`,
            );
            await setup.$executeRawUnsafe(
              `ALTER TABLE public.spike_rls_records FORCE ROW LEVEL SECURITY;`,
            );
            await setup.$executeRawUnsafe(
              `DROP POLICY IF EXISTS spike_rls_tenant_policy ON public.spike_rls_records;`,
            );
            await setup.$executeRawUnsafe(`
        CREATE POLICY spike_rls_tenant_policy ON public.spike_rls_records
          FOR ALL
          TO stuvin_app
          USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
          WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
      `);
            await setup.$executeRawUnsafe(
              `GRANT USAGE ON SCHEMA public TO stuvin_app;`,
            );
            await setup.$executeRawUnsafe(
              `GRANT ALL ON public.spike_rls_records TO stuvin_app;`,
            );
          });

          // 2. Seed initial data for Org A and Org B
          await adminPrisma.$executeRawUnsafe(
            `DELETE FROM public.spike_rls_records WHERE "organizationId" IN ('${orgA}', '${orgB}');`,
          );
          await adminPrisma.$executeRawUnsafe(`
      INSERT INTO public.spike_rls_records (id, "organizationId", name, amount)
      VALUES 
        ('rec_a_1', '${orgA}', 'Org A Payroll 1', 1000.00),
        ('rec_a_2', '${orgA}', 'Org A Payroll 2', 2000.00),
        ('rec_b_1', '${orgB}', 'Org B Payroll 1', 5000.00),
        ('rec_b_2', '${orgB}', 'Org B Payroll 2', 7500.00);
    `);
        })(),
      );
    });

    afterAll(async () => {
      assertIsolatedDatabase();
      await drain();
      await adminPrisma.$executeRawUnsafe(
        `DROP TABLE IF EXISTS public.spike_rls_records;`,
      );
      await appPrisma.$disconnect();
      await adminPrisma.$disconnect();
    });

    it("1. Transaction-local context for Org A sees ONLY Org A rows (even with SELECT * without WHERE clause)", async () => {
      const rows = await appPrisma.$transaction(async (tx) => {
        // Set transaction-local tenant context (is_local = true)
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${orgA}, true);`;

        // Raw query without tenant filter in SQL
        return tx.$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT id, "organizationId" FROM public.spike_rls_records;
      `;
      });

      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.organizationId === orgA)).toBe(true);
      expect(rows.some((r) => r.id === "rec_b_1")).toBe(false);
    });

    it("2. Transaction-local context for Org B sees ONLY Org B rows", async () => {
      const rows = await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${orgB}, true);`;

        return tx.$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT id, "organizationId" FROM public.spike_rls_records;
      `;
      });

      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.organizationId === orgB)).toBe(true);
      expect(rows.some((r) => r.id === "rec_a_1")).toBe(false);
    });

    it("3. Missing tenant context returns ZERO rows (Default Deny)", async () => {
      const rows = await appPrisma.$transaction(async (tx) => {
        // Intentionally do NOT set app.current_organization_id
        return tx.$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT id, "organizationId" FROM public.spike_rls_records;
      `;
      });

      expect(rows.length).toBe(0);
    });

    it("4. Invalid or non-existent tenant context returns ZERO rows", async () => {
      const rows = await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', 'non_existent_tenant_xyz', true);`;

        return tx.$queryRaw<Array<{ id: string; organizationId: string }>>`
        SELECT id, "organizationId" FROM public.spike_rls_records;
      `;
      });

      expect(rows.length).toBe(0);
    });

    it("5. Cross-tenant write: Org A context cannot update or delete Org B rows", async () => {
      await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${orgA}, true);`;

        // Try to update Org B record
        const updateCount = await tx.$executeRaw`
        UPDATE public.spike_rls_records 
        SET amount = 999999 
        WHERE id = 'rec_b_1';
      `;
        expect(updateCount).toBe(0);
      });

      // Verify Org B record was not modified
      const [bRec] = await adminPrisma.$queryRaw<Array<{ amount: number }>>`
      SELECT amount FROM public.spike_rls_records WHERE id = 'rec_b_1';
    `;
      expect(Number(bRec.amount)).toBe(5000.0);
    });

    it("6. Connection Pooling Safety: Consecutive transactions on the same connection reset cleanly with is_local=true", async () => {
      // Transaction 1: Org A
      const resA = await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${orgA}, true);`;
        return tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM public.spike_rls_records;`;
      });
      expect(resA.length).toBe(2);

      // Transaction 2: No context immediately following on pooled connection
      const resEmpty = await appPrisma.$transaction(async (tx) => {
        return tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM public.spike_rls_records;`;
      });
      expect(resEmpty.length).toBe(0); // State did NOT leak from Transaction 1!

      // Transaction 3: Org B
      const resB = await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${orgB}, true);`;
        return tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM public.spike_rls_records;`;
      });
      expect(resB.length).toBe(2);
    });
  },
);
