import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { encrypt } from "@stuvin/crypto";
import { platformPrisma as db, PrismaClient } from "@stuvin/db";
import { POST } from "../app/webhooks/sepay/route";
import { drainedTest } from "./helpers/drained-test";
import { assertIsolatedDatabase } from "./helpers/isolated-database";

describe("Member SePay HTTP ACK follows real authenticated receipt persistence", () => {
  const { it, track, drain } = drainedTest();
  const suffix = randomUUID().replaceAll("-", ""),
    org = `sepay_http_${suffix}`,
    account = `${org}_account`;
  const bankAccount =
    "99" +
    BigInt("0x" + suffix)
      .toString()
      .slice(0, 20);
  const first = Number.parseInt(suffix.slice(0, 10), 16),
    key = Buffer.alloc(32, 11);
  const secret = "STUVIN isolated HTTP ingress credential";
  beforeAll(() =>
    track(
      (async () => {
        assertIsolatedDatabase();
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", key.toString("hex"));
        await db.$transaction([
          db.organization.create({
            data: { id: org, slug: org, name: "STUVIN SePay HTTP fixture" },
          }),
          db.paymentProviderAccount.create({
            data: {
              id: account,
              organizationId: org,
              provider: "SEPAY",
              bankCode: "MB",
              bankAccount,
              encryptedSecret: encrypt(secret, key, "fixture-http", {
                organizationId: org,
                providerAccountId: account,
                provider: "SEPAY",
              }),
            },
          }),
        ]);
      })(),
    ),
  );
  afterAll(async () => {
    await drain();
    assertIsolatedDatabase();
    const owner = new PrismaClient()
    try {
      await owner.$transaction([
        owner.$executeRaw`SET LOCAL session_replication_role = replica`,
        owner.bankReceiptReview.deleteMany({ where: { organizationId: org } }),
        owner.bankReceipt.deleteMany({ where: { organizationId: org } }),
        owner.auditLogBusiness.deleteMany({ where: { organizationId: org } }),
        owner.outboxEvent.deleteMany({ where: { organizationId: org } }),
        owner.paymentTransaction.deleteMany({ where: { organizationId: org } }),
        owner.paymentProviderAccount.deleteMany({
          where: { id: account, organizationId: org },
        }),
        owner.organization.deleteMany({ where: { id: org } }),
      ]);
    } finally {
      vi.unstubAllEnvs();
      await owner.$disconnect();
    }
  });
  function request(id: number, direction = "in", signingSecret = secret) {
    const body = JSON.stringify({
      id,
      gateway: "MB",
      accountNumber: bankAccount,
      content: "STUVIN HTTP unmatched fixture",
      code: null,
      transferType: direction,
      transferAmount: 500000,
      transactionDate: "2026-10-21T11:08:33+07:00",
      referenceCode: `${suffix}_${id}`,
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    return new NextRequest("http://localhost:4000/webhooks/sepay", {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-sepay-timestamp": timestamp,
        "x-sepay-signature":
          "sha256=" +
          createHmac("sha256", signingSecret)
            .update(timestamp + "." + body)
            .digest("hex"),
      },
    });
  }
  it("returns success:true after an incoming unmatched receipt is committed", async () => {
    const id = first + 1,
      response = await POST(request(id));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      outcome: "not_found",
    });
    expect(
      await db.paymentTransaction.count({
        where: {
          organizationId: org,
          externalTransactionId: String(id),
          outcome: "UNMATCHED",
        },
      }),
    ).toBe(1);
  });
  it("acknowledges a redelivery and keeps exactly one durable receipt", async () => {
    const id = first + 2;
    expect((await POST(request(id))).status).toBe(200);
    const repeat = await POST(request(id));
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toMatchObject({
      success: true,
      outcome: "duplicate",
    });
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(1);
  });
  it("acknowledges an authenticated outgoing event without creating received money", async () => {
    const id = first + 3,
      response = await POST(request(id, "out"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      outcome: "ignored",
    });
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(0);
    expect(await db.payment.count({ where: { organizationId: org } })).toBe(0);
  });
  it("never returns a successful ACK for a forged signature", async () => {
    const id = first + 4,
      response = await POST(request(id, "in", "another-fixture-key"));
    expect(response.status).toBe(400);
    expect((await response.json()).success).not.toBe(true);
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(0);
  });
  for (const value of ["", "invalid-key-configuration"])
    it(`returns 503 when the encryption key is unavailable (${value || "empty"})`, async () => {
      const id = first + 6;
      vi.stubEnv("PAYMENT_ENCRYPTION_KEY", value);
      try {
        const response = await POST(request(id));
        expect(response.status).toBe(503);
        expect((await response.json()).success).not.toBe(true);
        expect(
          await db.paymentTransaction.count({
            where: { organizationId: org, externalTransactionId: String(id) },
          }),
        ).toBe(0);
      } finally {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", key.toString("hex"));
      }
    });
  it("keeps a real PostgreSQL insert failure retryable and does not claim success", async () => {
    const id = first + 5,
      name = `fixture_sh_${suffix}`,
      owner = new PrismaClient();
    try {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${org}' AND NEW."externalTransactionId"='${id}' THEN RAISE foreign_key_violation USING MESSAGE='STUVIN isolated webhook receipt fault'; END IF; RETURN NEW; END $fn$`,
        ),
        owner.$executeRawUnsafe(
          `CREATE TRIGGER ${name} BEFORE INSERT ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.${name}()`,
        ),
      ]);
      const response = await POST(request(id));
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).not.toContain(suffix);
      expect(text).not.toContain("Prisma");
      expect(
        await db.paymentTransaction.count({
          where: { organizationId: org, externalTransactionId: String(id) },
        }),
      ).toBe(0);
    } finally {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${name} ON public.payment_transactions`,
        ),
        owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`),
      ]);
      await owner.$disconnect();
    }
  });
});
