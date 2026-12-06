import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, expect } from "vitest";
import { platformPrisma as db, Prisma, PrismaClient } from "@stuvin/db";
import { StudioSubscriptionService } from "../src/studio-subscription.service";
import { drainedTest } from "./helpers/drained-test";
import { assertIsolatedDatabase } from "./helpers/isolated-database";

describe("Studio plan settlement with exact PostgreSQL money and entitlement evidence", () => {
  const { it, track, drain, afterPending } = drainedTest();
  const owner = new PrismaClient();
  const suffix = randomUUID().replaceAll("-", "");
  const orgs: string[] = [];
  let org: string, subscription: string, invoice: string;
  const start = new Date("2026-10-01T00:00:00Z");
  const end = new Date("2026-11-01T00:00:00Z");
  beforeAll(() =>
    track(
      (async () => {
        assertIsolatedDatabase();
        expect(await db.$queryRaw`SELECT current_user AS role`).toEqual([
          { role: "stuvin_platform_admin" },
        ]);
      })(),
    ),
  );
  beforeEach(() =>
    afterPending(async () => {
      org = `plan_settlement_${orgs.length}_${suffix}`;
      orgs.push(org);
      subscription = `${org}_sub`;
      invoice = `${org}_invoice`;
      await db.$transaction([
        db.organization.create({
          data: {
            id: org,
            slug: org,
            name: "STUVIN plan settlement fixture",
            planTier: "STARTER",
          },
        }),
        db.platformSubscription.create({
          data: {
            id: subscription,
            organizationId: org,
            planTier: "STARTER",
            status: "ACTIVE",
            currentPeriodStart: start,
            currentPeriodEnd: end,
          },
        }),
        db.platformInvoice.create({
          data: {
            id: invoice,
            organizationId: org,
            subscriptionId: subscription,
            amount: "100.02",
            currency: "USD",
            status: "PENDING",
            planTier: "PRO",
            periodStart: start,
            periodEnd: end,
            dueAt: end,
          },
        }),
        db.platformSubscription.update({
          where: { id: subscription },
          data: { pendingPlanTier: "PRO", pendingPlanInvoiceId: invoice },
        }),
      ]);
    }),
  );
  afterAll(async () => {
    await drain();
    assertIsolatedDatabase();
    await db.$transaction([
      db.auditLogBusiness.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.platformPayment.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.platformSubscription.updateMany({
        where: { organizationId: { in: orgs } },
        data: { pendingPlanInvoiceId: null },
      }),
      db.platformInvoice.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.platformSubscription.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.organization.deleteMany({ where: { id: { in: orgs } } }),
    ]);
    await owner.$disconnect();
  });
  const settle = (amount: string, ref = `${invoice}_ref`, target = invoice) =>
    StudioSubscriptionService.settlePlatformInvoice({
      invoiceId: target,
      currency: "USD",
      paidAmount: new Prisma.Decimal(amount),
      provider: "SEPAY",
      transactionRef: ref,
    });
  async function pendingPlan() {
    const [sub, studio] = await Promise.all([
      db.platformSubscription.findUniqueOrThrow({
        where: { id: subscription },
      }),
      db.organization.findUniqueOrThrow({ where: { id: org } }),
    ]);
    expect(sub.planTier).toBe("STARTER");
    expect(sub.pendingPlanTier).toBe("PRO");
    expect(sub.pendingPlanInvoiceId).toBe(invoice);
    expect(studio.planTier).toBe("STARTER");
  }
  it("records a partial payment without making the pending paid plan effective", async () => {
    const result = await settle("100.01");
    expect(result.invoice.status).toBe("PENDING");
    expect(result.invoice.paidAmount?.toString()).toBe("100.01");
    await pendingPlan();
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(1);
  });
  it("accumulates distinct transfers and activates the plan only after the missing cent arrives", async () => {
    await settle("100.01", `${invoice}_first`);
    const result = await settle("0.01", `${invoice}_second`);
    expect(result.invoice.status).toBe("PAID");
    expect(result.invoice.paidAmount?.toString()).toBe("100.02");
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(2);
    const sub = await db.platformSubscription.findUniqueOrThrow({
      where: { id: subscription },
    });
    expect(sub.planTier).toBe("PRO");
    expect(sub.pendingPlanInvoiceId).toBeNull();
    expect(
      (await db.organization.findUniqueOrThrow({ where: { id: org } }))
        .planTier,
    ).toBe("PRO");
  });
  it("keeps a large exact partial balance unpaid instead of rounding it into a plan activation", async () => {
    await db.platformInvoice.update({
      where: { id: invoice },
      data: { amount: "900719925474099.02" },
    });
    const result = await settle("900719925474099.01");
    expect(result.invoice.status).toBe("PENDING");
    expect(result.invoice.paidAmount?.toString()).toBe("900719925474099.01");
    await pendingPlan();
  });
  it("arbitrates twenty concurrent replays of one bank transaction as one payment and one audit", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => track(settle("100.02"))),
    );
    expect(new Set(results.map((result) => result.payment?.id)).size).toBe(1);
    expect(results.every((result) => result.payment?.id)).toBe(true);
    expect(results.filter((result) => !result.alreadySettled)).toHaveLength(1);
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(1);
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: org, entityId: invoice },
      }),
    ).toBe(1);
  });
  it("does not swallow a duplicate reference that belongs to another invoice as successful settlement", async () => {
    const other = `${invoice}_other`;
    await db.platformInvoice.create({
      data: {
        id: other,
        organizationId: org,
        subscriptionId: subscription,
        amount: "100.02",
        currency: "USD",
        periodStart: end,
        periodEnd: new Date("2026-12-01T00:00:00Z"),
        dueAt: end,
      },
    });
    await settle("100.02", `${invoice}_shared`);
    await expect(
      settle("100.02", `${invoice}_shared`, other),
    ).rejects.toThrow();
    const unchanged = await db.platformInvoice.findUniqueOrThrow({
      where: { id: other },
    });
    expect(unchanged.status).toBe("PENDING");
    expect(unchanged.paidAmount).toBeNull();
    expect(
      await db.platformPayment.count({ where: { invoiceId: other } }),
    ).toBe(0);
  });
  it("rejects a zero receipt without creating money or enabling a paid plan", async () => {
    await expect(settle("0")).rejects.toThrow();
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(0);
    await pendingPlan();
  });
  it("serializes two distinct partial transfers without losing the invoice balance", async () => {
    await Promise.all([
      track(settle("50.01", `${invoice}_a`)),
      track(settle("50.01", `${invoice}_b`)),
    ]);
    const row = await db.platformInvoice.findUniqueOrThrow({
      where: { id: invoice },
    });
    expect(row.paidAmount?.toString()).toBe("100.02");
    expect(row.status).toBe("PAID");
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(2);
  });
  it("records twenty genuinely distinct receipts instead of discarding them as retries", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        track(settle("100.02", `${invoice}_distinct_${index}`)),
      ),
    );
    expect(results.every((result) => !result.alreadySettled)).toBe(true);
    expect(new Set(results.map((result) => result.payment.id)).size).toBe(20);
    expect(
      results.filter((result) => result.reconciliationRequired),
    ).toHaveLength(19);
    const row = await db.platformInvoice.findUniqueOrThrow({
      where: { id: invoice },
    });
    expect(row.paidAmount?.toString()).toBe("2000.4");
    expect(row.status).toBe("PAID");
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(20);
  });
  it("retains a late receipt on a VOID obligation without activating or clearing a different pending plan", async () => {
    const next = `${invoice}_replacement`;
    await db.$transaction([
      db.platformInvoice.update({
        where: { id: invoice },
        data: { status: "VOID" },
      }),
      db.platformInvoice.create({
        data: {
          id: next,
          organizationId: org,
          subscriptionId: subscription,
          amount: "200.04",
          currency: "USD",
          status: "PENDING",
          planTier: "SCALE",
          periodStart: end,
          periodEnd: new Date("2026-12-01Z"),
          dueAt: end,
        },
      }),
      db.platformSubscription.update({
        where: { id: subscription },
        data: { pendingPlanInvoiceId: next, pendingPlanTier: "SCALE" },
      }),
    ]);
    const result = await settle("100.02");
    expect(result.invoice.status).toBe("VOID");
    expect(result.invoice.paidAmount?.toString()).toBe("100.02");
    expect(result.reconciliationRequired).toBe(true);
    expect(result.payment.amount.toString()).toBe("100.02");
    const sub = await db.platformSubscription.findUniqueOrThrow({
      where: { id: subscription },
    });
    expect(sub.planTier).toBe("STARTER");
    expect(sub.pendingPlanTier).toBe("SCALE");
    expect(sub.pendingPlanInvoiceId).toBe(next);
    expect(
      (await db.organization.findUniqueOrThrow({ where: { id: org } }))
        .planTier,
    ).toBe("STARTER");
  });
  it("rejects an explicit receipt currency mismatch without inventing conversion", async () => {
    await expect(
      StudioSubscriptionService.settlePlatformInvoice({
        invoiceId: invoice,
        paidAmount: "100.02",
        currency: "VND",
        provider: "SEPAY",
        transactionRef: `${invoice}_wrong_currency`,
      }),
    ).rejects.toThrow();
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(0);
    await pendingPlan();
  });
  it("rejects an invoice whose studio does not own the subscription", async () => {
    const foreign = `${org}_foreign`;
    orgs.push(foreign);
    await db.$transaction([
      db.organization.create({
        data: { id: foreign, slug: foreign, name: "STUVIN foreign fixture" },
      }),
      db.platformInvoice.update({
        where: { id: invoice },
        data: { organizationId: foreign },
      }),
    ]);
    await expect(settle("100.02")).rejects.toThrow();
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(0);
    await pendingPlan();
  });
  it("serializes cancellation against receipt settlement without resurrecting a cancelled plan", async () => {
    await Promise.all([
      track(StudioSubscriptionService.cancelPendingUpgrade(org)),
      track(settle("100.02")),
    ]);
    const [sub, row, studio] = await Promise.all([
      db.platformSubscription.findUniqueOrThrow({
        where: { id: subscription },
      }),
      db.platformInvoice.findUniqueOrThrow({ where: { id: invoice } }),
      db.organization.findUniqueOrThrow({ where: { id: org } }),
    ]);
    expect(["VOID", "PAID"]).toContain(row.status);
    expect(sub.planTier).toBe(row.status === "PAID" ? "PRO" : "STARTER");
    expect(studio.planTier).toBe(sub.planTier);
    expect(sub.pendingPlanInvoiceId).toBeNull();
    expect(row.paidAmount?.toString()).toBe("100.02");
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(1);
  });
  it("rejects fractional numeric input and excess database scale instead of silently rounding money", async () => {
    await expect(
      StudioSubscriptionService.settlePlatformInvoice({
        invoiceId: invoice,
        paidAmount: 100.02,
        currency: "USD",
        provider: "SEPAY",
        transactionRef: `${invoice}_number`,
      }),
    ).rejects.toThrow();
    await expect(settle("100.02001")).rejects.toThrow();
    expect(
      await db.platformPayment.count({ where: { invoiceId: invoice } }),
    ).toBe(0);
    await pendingPlan();
  });
  it("rolls payment, invoice, plan and studio projection back when durable audit fails", async () => {
    const name = `fixture_plan_audit_${suffix}`;
    await owner.$transaction([
      owner.$executeRawUnsafe(
        `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${org}' THEN RAISE EXCEPTION 'STUVIN isolated plan audit fault'; END IF; RETURN NEW; END $fn$`,
      ),
      owner.$executeRawUnsafe(
        `CREATE TRIGGER ${name} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${name}()`,
      ),
    ]);
    try {
      await expect(settle("100.02")).rejects.toThrow();
      expect(
        await db.platformPayment.count({ where: { invoiceId: invoice } }),
      ).toBe(0);
      const row = await db.platformInvoice.findUniqueOrThrow({
        where: { id: invoice },
      });
      expect(row.status).toBe("PENDING");
      expect(row.paidAmount).toBeNull();
      await pendingPlan();
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON public.audit_logs_business`,
        ),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`),
      ]);
    }
  });
});
