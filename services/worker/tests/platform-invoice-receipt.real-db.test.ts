import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import {
  platformPrisma as db,
  PrismaClient,
  type ClaimedOutboxEvent,
} from "@stuvin/db";
import { processPlatformInvoiceReceipt } from "../src/platform-invoice-receipt";
import { requireIsolatedWorkerDatabase } from "./helpers/isolated-worker-db";
import { drainedTest } from "./helpers/drained-test";

describe("Platform paid-invoice outbox to encrypted email journal on PostgreSQL", () => {
  const { it, track, drain } = drainedTest(),
    suffix = randomUUID().replaceAll("-", "");
  const org = `platform_mail_${suffix}`,
    user = `${org}_user`,
    sub = `${org}_sub`,
    invoice = `${org}_invoice`,
    payment = `${org}_payment`;
  let event: ClaimedOutboxEvent;
  beforeAll(() =>
    track(
      (async () => {
        requireIsolatedWorkerDatabase();
        vi.stubEnv("EMAIL_PAYLOAD_ENCRYPTION_KEY_ID", "platform-fixture-v1");
        vi.stubEnv(
          "EMAIL_PAYLOAD_ENCRYPTION_KEY",
          randomBytes(32).toString("hex"),
        );
        const start = new Date("2026-10-01Z"),
          end = new Date("2026-11-01Z");
        const rows = await db.$transaction([
          db.organization.create({
            data: {
              id: org,
              slug: org,
              name: "STUVIN paid invoice email fixture",
            },
          }),
          db.user.create({
            data: {
              id: user,
              email: `${user}@example.invalid`,
              name: "STUVIN isolated owner",
            },
          }),
          db.membership.create({
            data: { organizationId: org, userId: user, role: "ADMIN" },
          }),
          db.platformSubscription.create({
            data: {
              id: sub,
              organizationId: org,
              planTier: "PRO",
              status: "ACTIVE",
              currentPeriodStart: start,
              currentPeriodEnd: end,
            },
          }),
          db.platformInvoice.create({
            data: {
              id: invoice,
              subscriptionId: sub,
              organizationId: org,
              amount: "100000",
              currency: "VND",
              status: "PAID",
              paidAmount: "100000",
              paidAt: start,
              periodStart: start,
              periodEnd: end,
              dueAt: end,
            },
          }),
          db.platformPayment.create({
            data: {
              id: payment,
              organizationId: org,
              invoiceId: invoice,
              amount: "100000",
              currency: "VND",
              provider: "SEPAY",
              transactionRef: `${suffix}_bank_ref`,
            },
          }),
          db.outboxEvent.create({
            data: {
              organizationId: org,
              eventType: "platform.billing.invoice_paid",
              aggregateType: "PLATFORM_INVOICE_RECEIPT",
              aggregateId: invoice,
              idempotencyKey: `platform-invoice-paid:${invoice}`,
              payload: { invoiceId: invoice, paymentId: payment },
            },
          }),
        ]);
        event = rows[6];
      })(),
    ),
  );
  afterAll(async () => {
    await drain();
    requireIsolatedWorkerDatabase();
    const owner = new PrismaClient();
    try {
      await owner.$transaction([
        owner.emailDispatch.deleteMany({ where: { organizationId: org } }),
        owner.outboxEvent.deleteMany({ where: { organizationId: org } }),
        owner.platformPayment.deleteMany({ where: { organizationId: org } }),
        owner.platformInvoice.deleteMany({ where: { organizationId: org } }),
        owner.platformSubscription.deleteMany({
          where: { organizationId: org },
        }),
        owner.organization.deleteMany({ where: { id: org } }),
        owner.user.deleteMany({ where: { id: user } }),
      ]);
    } finally {
      await owner.$disconnect();
      vi.unstubAllEnvs();
    }
  });
  it("rejects a forged studio envelope before creating an email command", async () => {
    await expect(
      processPlatformInvoiceReceipt({
        ...event,
        organizationId: `${org}_foreign`,
      }),
    ).rejects.toThrow();
    expect(
      await db.emailDispatch.count({ where: { organizationId: org } }),
    ).toBe(0);
  });
  it("leaves a configuration failure retryable without claiming an email exists", async () => {
    const original = process.env.EMAIL_PAYLOAD_ENCRYPTION_KEY!;
    vi.stubEnv("EMAIL_PAYLOAD_ENCRYPTION_KEY", "");
    try {
      await expect(processPlatformInvoiceReceipt(event)).rejects.toThrow();
    } finally {
      vi.stubEnv("EMAIL_PAYLOAD_ENCRYPTION_KEY", original);
    }
    expect(
      await db.emailDispatch.count({ where: { organizationId: org } }),
    ).toBe(0);
  });
  it("leaves a missing recipient retryable without dropping the financial receipt", async () => {
    await db.membership.updateMany({
      where: { organizationId: org },
      data: { deletedAt: new Date() },
    });
    try {
      await expect(processPlatformInvoiceReceipt(event)).rejects.toThrow();
      expect(
        await db.emailDispatch.count({ where: { organizationId: org } }),
      ).toBe(0);
      expect(
        await db.outboxEvent.count({
          where: { id: event.id, status: "PENDING" },
        }),
      ).toBe(1);
    } finally {
      await db.membership.updateMany({
        where: { organizationId: org },
        data: { deletedAt: null },
      });
    }
  });
  it("propagates journal persistence failure and permits a later retry", async () => {
    const owner = new PrismaClient(),
      name = `fixture_pe_${suffix}`;
    try {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${org}' THEN RAISE EXCEPTION 'STUVIN isolated journal failure'; END IF; RETURN NEW; END $fn$`,
        ),
        owner.$executeRawUnsafe(
          `CREATE TRIGGER ${name} BEFORE INSERT ON public.email_dispatches FOR EACH ROW EXECUTE FUNCTION public.${name}()`,
        ),
      ]);
      await expect(processPlatformInvoiceReceipt(event)).rejects.toThrow();
      expect(
        await db.emailDispatch.count({ where: { organizationId: org } }),
      ).toBe(0);
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON public.email_dispatches`,
        ),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`),
      ]);
      await owner.$disconnect();
    }
  });
  it("journals one encrypted command for twenty concurrent redeliveries without sending email", async () => {
    await Promise.all(
      Array.from({ length: 20 }, () =>
        track(processPlatformInvoiceReceipt(event)),
      ),
    );
    const rows = await db.emailDispatch.findMany({
      where: { organizationId: org },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.purpose).toBe("platform-invoice-paid");
    expect(rows[0]!.payloadCiphertext).toBeTruthy();
    expect(rows[0]!.payloadCiphertext).not.toContain(`${user}@example.invalid`);
    expect(
      await db.emailDispatchAttempt.count({
        where: { dispatchId: rows[0]!.id },
      }),
    ).toBe(0);
  });
  it("returns the same persisted command after recipient details change", async () => {
    await db.user.update({
      where: { id: user },
      data: { email: `${user}_changed@example.invalid` },
    });
    await processPlatformInvoiceReceipt(event);
    expect(
      await db.emailDispatch.count({ where: { organizationId: org } }),
    ).toBe(1);
  });
});
