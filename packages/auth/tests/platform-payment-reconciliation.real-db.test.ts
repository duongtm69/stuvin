import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, expect } from "vitest";
import { PrismaClient, platformPrisma as db, Prisma } from "@stuvin/db";
import { PaymentEventConsoleService } from "../src/platform-operations";
import { drainedTest } from "./helpers/drained-test.ts";

const assertIsolated = () => {
  const urls = [
    "DATABASE_URL",
    "APP_DATABASE_URL",
    "PLATFORM_DATABASE_URL",
  ].map((key) => new URL(process.env[key] ?? ""));
  const roles = ["stuvin", "stuvin_app", "stuvin_platform_admin"];
  if (
    process.env.TEST_USE_APP_ROLE !== "true" ||
    !urls.every(
      (url, i) =>
        url.username === roles[i] &&
        url.port === "5434" &&
        ["127.0.0.1", "localhost"].includes(url.hostname) &&
        /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
        url.pathname === urls[0]!.pathname,
    )
  ) {
    throw new Error(
      "Reconciliation fixtures require matching local5434 isolated clone URLs and real runtime roles",
    );
  }
};

describe("Platform reconciliation with exact PostgreSQL facts, concurrency and atomic audit", () => {
  const { it, track, drain, afterPending } = drainedTest();
  const owner = new PrismaClient();
  const suffix = randomUUID().replaceAll("-", "");
  const orgs: string[] = [];
  const actorId = `reconcile_operator_${suffix}`;
  const reason = "STUVIN verified bank transfer reconciliation";
  let fixture: {
    org: string;
    foreign: string;
    subscription: string;
    invoice: string;
    event: string;
    ref: string;
  };
  beforeAll(() =>
    track(
      (async () => {
        assertIsolated();
        expect(await db.$queryRaw`SELECT current_user AS role`).toEqual([
          { role: "stuvin_platform_admin" },
        ]);
      })(),
    ),
  );
  beforeEach(() =>
    afterPending(async () => {
      const id = `${orgs.length}_${suffix}`;
      fixture = {
        org: `reconcile_org_${id}`,
        foreign: `reconcile_foreign_${id}`,
        subscription: `reconcile_sub_${id}`,
        invoice: `reconcile_invoice_${id}`,
        event: `reconcile_event_${id}`,
        ref: `RECONCILE_${id}`,
      };
      orgs.push(fixture.org, fixture.foreign);
      await db.$transaction([
        db.organization.createMany({
          data: [fixture.org, fixture.foreign].map((id) => ({
            id,
            slug: id,
            name: "STUVIN Reconciliation Fixture",
          })),
        }),
        db.platformSubscription.create({
          data: {
            id: fixture.subscription,
            organizationId: fixture.org,
            planTier: "STARTER",
            status: "ACTIVE",
            currentPeriodStart: new Date("2026-10-01Z"),
            currentPeriodEnd: new Date("2026-11-01Z"),
          },
        }),
        db.platformInvoice.create({
          data: {
            id: fixture.invoice,
            subscriptionId: fixture.subscription,
            organizationId: fixture.org,
            amount: "100.02",
            currency: "USD",
            status: "PENDING",
            periodStart: new Date("2026-10-01Z"),
            periodEnd: new Date("2026-11-01Z"),
            dueAt: new Date("2026-11-08Z"),
          },
        }),
        db.platformPaymentEvent.create({
          data: {
            id: fixture.event,
            provider: "SEPAY",
            providerEventId: fixture.event,
            transactionRef: fixture.ref,
            organizationId: fixture.org,
            amount: "100.02",
            currency: "USD",
            rawPayload: { declaredFixture: true },
          },
        }),
      ]);
    }),
  );
  afterAll(async () => {
    await drain();
    assertIsolated();
    await db.$transaction([
      db.auditLogBusiness.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.platformPaymentEvent.deleteMany({
        where: { organizationId: { in: orgs } },
      }),
      db.platformPayment.deleteMany({
        where: { organizationId: { in: orgs } },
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
  const match = (eventId = fixture.event, invoiceId = fixture.invoice) =>
    PaymentEventConsoleService.matchToInvoice({
      eventId,
      invoiceId,
      reason,
      actorId,
    });
  async function expectUnsettled() {
    const [invoice, event, payments, audits] = await Promise.all([
      db.platformInvoice.findUniqueOrThrow({ where: { id: fixture.invoice } }),
      db.platformPaymentEvent.findUniqueOrThrow({
        where: { id: fixture.event },
      }),
      db.platformPayment.count({
        where: { organizationId: { in: [fixture.org, fixture.foreign] } },
      }),
      db.auditLogBusiness.count({
        where: {
          organizationId: { in: [fixture.org, fixture.foreign] },
          action: "PAYMENT_MANUAL_MATCH",
        },
      }),
    ]);
    expect(payments).toBe(0);
    expect(audits).toBe(0);
    expect(invoice.paidAmount).toBeNull();
    expect(invoice.paidAt).toBeNull();
    expect(event.matchedPaymentId).toBeNull();
    expect(event.processingStatus).toBe("PENDING");
  }
  async function withAuditFailure(
    action: string,
    entityId: string,
    run: () => Promise<void>,
  ) {
    const name = `fixture_pm_${suffix}`;
    expect(action).toMatch(/^[A-Z_]+$/);
    expect(entityId).toMatch(/^[a-z0-9_]+$/);
    await owner.$transaction([
      owner.$executeRawUnsafe(
        `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW.action='${action}' AND NEW."entityId"='${entityId}' THEN RAISE EXCEPTION 'STUVIN isolated reconciliation audit failure'; END IF; RETURN NEW; END $fn$`,
      ),
      owner.$executeRawUnsafe(
        `CREATE TRIGGER ${name} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${name}()`,
      ),
    ]);
    try {
      await run();
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON public.audit_logs_business`,
        ),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`),
      ]);
    }
  }

  it("keeps a large exact partial payment unpaid and settles only after the missing cent arrives", async () => {
    await db.$transaction([
      db.platformInvoice.update({
        where: { id: fixture.invoice },
        data: { amount: "900719925474099.02" },
      }),
      db.platformPaymentEvent.update({
        where: { id: fixture.event },
        data: { amount: "900719925474099.01" },
      }),
    ]);
    const first = await match();
    expect(first.invoice.status).toBe("PENDING");
    expect(first.invoice.paidAmount?.toString()).toBe("900719925474099.01");
    const second = await db.platformPaymentEvent.create({
      data: {
        provider: "SEPAY",
        providerEventId: `${fixture.event}_cent`,
        transactionRef: `${fixture.ref}_cent`,
        organizationId: fixture.org,
        amount: "0.01",
        currency: "USD",
        rawPayload: { declaredFixture: true },
      },
    });
    const final = await match(second.id);
    expect(final.invoice.status).toBe("PAID");
    expect(final.invoice.paidAmount?.toString()).toBe("900719925474099.02");
    const sum = await db.platformPayment.aggregate({
      where: { invoiceId: fixture.invoice },
      _sum: { amount: true },
    });
    expect(sum._sum.amount?.toString()).toBe("900719925474099.02");
  });
  it("rejects a transfer in another currency without inventing conversion or payment evidence", async () => {
    await db.platformPaymentEvent.update({
      where: { id: fixture.event },
      data: { currency: "VND" },
    });
    await expect(match()).rejects.toThrow();
    await expectUnsettled();
  });
  it("rejects an invoice whose studio disagrees with its subscription owner", async () => {
    await db.platformInvoice.update({
      where: { id: fixture.invoice },
      data: { organizationId: fixture.foreign },
    });
    await expect(match()).rejects.toThrow();
    await expectUnsettled();
  });
  it("rejects zero and negative transfers without turning them into settlement facts", async () => {
    for (const amount of ["0", "-10"]) {
      await db.platformPaymentEvent.update({
        where: { id: fixture.event },
        data: { amount },
      });
      await expect(match()).rejects.toThrow();
      await expectUnsettled();
    }
  });
  it("makes six concurrent retries of the same event return one canonical payment and one audit", async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, () => track(match())),
    );
    expect(results).toHaveLength(6);
    expect(new Set(results.map((r) => r.payment.id)).size).toBe(1);
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(1);
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: fixture.org, action: "PAYMENT_MANUAL_MATCH" },
      }),
    ).toBe(1);
    const paidAt = results[0]!.invoice.paidAt;
    const replay = await match();
    expect(replay.invoice.paidAt).toEqual(paidAt);
    expect(replay.payment.id).toBe(results[0]!.payment.id);
  });
  it("sums two concurrent distinct transfers to the same invoice without losing a payment", async () => {
    await db.platformPaymentEvent.update({
      where: { id: fixture.event },
      data: { amount: "60.01" },
    });
    const second = await db.platformPaymentEvent.create({
      data: {
        provider: "SEPAY",
        providerEventId: `${fixture.event}_second`,
        transactionRef: `${fixture.ref}_second`,
        organizationId: fixture.org,
        amount: "40.01",
        currency: "USD",
        rawPayload: { declaredFixture: true },
      },
    });
    const results = await Promise.all([
      track(match()),
      track(match(second.id)),
    ]);
    expect(results).toHaveLength(2);
    const invoice = await db.platformInvoice.findUniqueOrThrow({
      where: { id: fixture.invoice },
    });
    expect(invoice.status).toBe("PAID");
    expect(invoice.paidAmount?.toString()).toBe("100.02");
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(2);
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: fixture.org, action: "PAYMENT_MANUAL_MATCH" },
      }),
    ).toBe(2);
  });
  it("allocates a processed SePay review receipt without treating webhook ingestion as a completed settlement", async () => {
    await db.$transaction([
      db.platformInvoice.update({
        where: { id: fixture.invoice },
        data: { amount: "100000", currency: "VND" },
      }),
      db.platformPaymentEvent.update({
        where: { id: fixture.event },
        data: {
          invoiceId: fixture.invoice,
          amount: "40000",
          currency: "VND",
          expectedAmount: "100000",
          receivedAmount: "40000",
          processingStatus: "PROCESSED",
          reconciliationStatus: "REVIEW_REQUIRED",
          discrepancyReason: "UNDERPAID: expected 100000, received 40000",
        },
      }),
    ]);
    const result = await match();
    expect(result.invoice.status).toBe("PENDING");
    expect(result.invoice.paidAmount?.toString()).toBe("40000");
    expect(result.payment.amount.toString()).toBe("40000");
    expect(result.event.matchedPaymentId).toBe(result.payment.id);
    expect((await match()).payment.id).toBe(result.payment.id);
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(1);
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: fixture.org, action: "PAYMENT_MANUAL_MATCH" },
      }),
    ).toBe(1);
  });
  for (const status of ["VOID", "REFUNDED"] as const)
    it(`does not settle an invoice in terminal ${status} state`, async () => {
      await db.platformInvoice.update({
        where: { id: fixture.invoice },
        data: { status },
      });
      await expect(match()).rejects.toThrow();
      await expectUnsettled();
    });
  it("cannot resurrect an ignored event into a new settlement", async () => {
    await PaymentEventConsoleService.ignoreEvent({
      eventId: fixture.event,
      reason,
      actorId,
    });
    await expect(match()).rejects.toThrow();
    await expectUnsettled();
    expect(
      (
        await db.platformPaymentEvent.findUniqueOrThrow({
          where: { id: fixture.event },
        })
      ).reconciliationStatus,
    ).toBe("IGNORED");
  });
  it("cannot ignore a settled event and erase its reconciliation status", async () => {
    const settled = await match();
    await expect(
      PaymentEventConsoleService.ignoreEvent({
        eventId: fixture.event,
        reason,
        actorId,
      }),
    ).rejects.toThrow();
    const event = await db.platformPaymentEvent.findUniqueOrThrow({
      where: { id: fixture.event },
    });
    expect(event.reconciliationStatus).toBe("MATCHED");
    expect(event.matchedPaymentId).toBe(settled.payment.id);
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(1);
  });
  it("rolls payment, invoice and event back when immutable audit persistence fails", async () => {
    await withAuditFailure(
      "PAYMENT_MANUAL_MATCH",
      fixture.invoice,
      async () => {
        await expect(match()).rejects.toThrow();
        await expectUnsettled();
      },
    );
  });
  it("rolls ignore state back when its audit persistence fails", async () => {
    await withAuditFailure("PAYMENT_EVENT_IGNORE", fixture.event, async () => {
      await expect(
        PaymentEventConsoleService.ignoreEvent({
          eventId: fixture.event,
          reason,
          actorId,
        }),
      ).rejects.toThrow();
      const event = await db.platformPaymentEvent.findUniqueOrThrow({
        where: { id: fixture.event },
      });
      expect(event.reconciliationStatus).toBe("UNMATCHED");
      expect(event.processingStatus).toBe("PENDING");
    });
  });
  it("links duplicate bank-reference events to one payment without creating money twice", async () => {
    const other = await db.platformPaymentEvent.create({
      data: {
        provider: "SEPAY",
        providerEventId: `${fixture.event}_duplicate`,
        transactionRef: fixture.ref,
        organizationId: fixture.org,
        amount: "100.02",
        currency: "USD",
        rawPayload: { declaredFixture: true },
      },
    });
    const results = await Promise.all([track(match()), track(match(other.id))]);
    expect(new Set(results.map((result) => result.payment.id)).size).toBe(1);
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(1);
    expect(
      (
        await db.platformInvoice.findUniqueOrThrow({
          where: { id: fixture.invoice },
        })
      ).paidAmount?.toString(),
    ).toBe("100.02");
    expect(
      await db.platformPaymentEvent.count({
        where: {
          organizationId: fixture.org,
          matchedPaymentId: results[0]!.payment.id,
        },
      }),
    ).toBe(2);
  });
  it("arbitrates the same bank reference claimed concurrently by two different invoices", async () => {
    const otherInvoice = await db.platformInvoice.create({
      data: {
        subscriptionId: fixture.subscription,
        organizationId: fixture.org,
        amount: "100.02",
        currency: "USD",
        status: "PENDING",
        periodStart: new Date("2026-11-01Z"),
        periodEnd: new Date("2026-12-01Z"),
        dueAt: new Date("2026-12-08Z"),
      },
    });
    const other = await db.platformPaymentEvent.create({
      data: {
        provider: "SEPAY",
        providerEventId: `${fixture.event}_different_invoice`,
        transactionRef: fixture.ref,
        organizationId: fixture.org,
        amount: "100.02",
        currency: "USD",
        rawPayload: { declaredFixture: true },
      },
    });
    const outcomes = await Promise.allSettled([
      track(match()),
      track(match(other.id, otherInvoice.id)),
    ]);
    expect(
      outcomes.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect(
      await db.platformPayment.count({
        where: { organizationId: fixture.org },
      }),
    ).toBe(1);
    const invoices = await db.platformInvoice.findMany({
      where: { organizationId: fixture.org },
    });
    expect(invoices.map((invoice) => invoice.status).sort()).toEqual([
      "PAID",
      "PENDING",
    ]);
    expect(
      invoices
        .filter((invoice) => invoice.status === "PAID")[0]!
        .paidAmount?.toString(),
    ).toBe("100.02");
    expect(
      invoices.filter((invoice) => invoice.status === "PENDING")[0]!.paidAmount,
    ).toBeNull();
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: fixture.org, action: "PAYMENT_MANUAL_MATCH" },
      }),
    ).toBe(1);
  });
  it("serializes matching against ignoring the same unresolved event so exactly one command wins", async () => {
    const outcomes = await Promise.allSettled([
      track(match()),
      track(
        PaymentEventConsoleService.ignoreEvent({
          eventId: fixture.event,
          reason,
          actorId,
        }),
      ),
    ]);
    expect(
      outcomes.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const event = await db.platformPaymentEvent.findUniqueOrThrow({
      where: { id: fixture.event },
    });
    const payments = await db.platformPayment.count({
      where: { invoiceId: fixture.invoice },
    });
    expect(["IGNORED", "MATCHED"]).toContain(event.reconciliationStatus);
    expect(payments).toBe(event.reconciliationStatus === "MATCHED" ? 1 : 0);
    expect(
      await db.auditLogBusiness.count({
        where: { organizationId: fixture.org },
      }),
    ).toBe(1);
  });
  it("does not mix incompatible existing payment evidence into the invoice balance", async () => {
    await db.platformPayment.create({
      data: {
        invoiceId: fixture.invoice,
        organizationId: fixture.foreign,
        amount: new Prisma.Decimal("1"),
        currency: "VND",
        provider: "MANUAL",
        transactionRef: `${fixture.ref}_bad_legacy`,
      },
    });
    await expect(match()).rejects.toThrow();
    expect(
      await db.platformPayment.count({ where: { invoiceId: fixture.invoice } }),
    ).toBe(1);
    expect(
      (
        await db.platformInvoice.findUniqueOrThrow({
          where: { id: fixture.invoice },
        })
      ).paidAmount,
    ).toBeNull();
  });
});
