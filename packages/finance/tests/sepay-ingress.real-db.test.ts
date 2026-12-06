import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { encrypt } from "@stuvin/crypto";
import { EventBus } from "@stuvin/events";
import {
  platformPrisma as db,
  withTenantContext,
  PrismaClient,
  type TenantPrismaClient,
} from "@stuvin/db";
import {
  FinanceService,
  InvoiceRepository,
  PaymentRepository,
  PaymentTransactionRepository,
  PaymentProviderAccountRepository,
  SepayAdapter,
  type TenantReconciliationRunner,
  readRecordedCashReport,
} from "../src/index.ts";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/assert-isolated-database.ts";

describe("Authenticated SePay ingress with real tenant roles and durable unmatched receipts", () => {
  const { it, track, drain } = drainedTest();
  const suffix = randomUUID().replaceAll("-", "");
  const org = `sepay_ingress_${suffix}`,
    foreign = `sepay_foreign_${suffix}`,
    accountId = `${org}_account`;
  const bankAccount =
    "88" +
    BigInt("0x" + suffix)
      .toString()
      .slice(0, 20);
  const secret = "STUVIN isolated ingress credential",
    key = Buffer.alloc(32, 9);
  const firstId = Number.parseInt(suffix.slice(0, 10), 16);
  const paymentCode =
    "STV" +
    [...suffix.slice(0, 10)]
      .map((value) => "23456789ABCDEFGH"[Number.parseInt(value, 16)])
      .join("");
  const roles: string[] = [];
  const routing = db as unknown as TenantPrismaClient;
  const runner: TenantReconciliationRunner = (organizationId, run) =>
    withTenantContext(organizationId, async (tx) => {
      const [identity] = await tx.$queryRaw<
        { role: string }[]
      >`SELECT current_user AS role`;
      roles.push(identity!.role);
      const tenant = tx as unknown as TenantPrismaClient;
      return run({
        invoiceRepo: new InvoiceRepository(tenant),
        paymentRepo: new PaymentRepository(tenant),
        transactionRepo: new PaymentTransactionRepository(tenant),
      });
    });
  const service = new FinanceService(
    new InvoiceRepository(routing),
    new PaymentRepository(routing),
    new PaymentProviderAccountRepository(routing),
    new SepayAdapter(),
    new EventBus(),
    key,
    new PaymentTransactionRepository(routing),
    runner,
  );
  beforeAll(() =>
    track(
      (async () => {
        assertIsolatedDatabase();
        expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /);
        expect(await db.$queryRaw`SELECT current_user AS role`).toEqual([
          { role: "stuvin_platform_admin" },
        ]);
        await db.$transaction([
          db.organization.createMany({
            data: [org, foreign].map((id) => ({
              id,
              slug: id,
              name: "STUVIN SePay ingress fixture",
            })),
          }),
          db.paymentProviderAccount.create({
            data: {
              id: accountId,
              organizationId: org,
              provider: "SEPAY",
              bankAccount,
              bankCode: "MB",
              isActive: true,
              encryptedSecret: encrypt(secret, key, "fixture-v1", {
                organizationId: org,
                providerAccountId: accountId,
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
    const owner = new PrismaClient();
    try {
      await owner.$transaction([
        owner.$executeRaw`SET LOCAL session_replication_role = replica`,
        owner.bankReceiptReview.deleteMany({ where: { organizationId: { in: [org, foreign] } } }),
        owner.bankReceipt.deleteMany({ where: { organizationId: { in: [org, foreign] } } }),
        owner.auditLogBusiness.deleteMany({ where: { organizationId: { in: [org, foreign] } } }),
        owner.outboxEvent.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        owner.payment.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        owner.paymentTransaction.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        owner.invoice.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        owner.paymentProviderAccount.deleteMany({
          where: { id: accountId, organizationId: org },
        }),
        owner.organization.deleteMany({
          where: { id: { in: [org, foreign] } },
        }),
      ]);
    } finally {
      await owner.$disconnect();
    }
  });
  function delivery(
    id: number,
    extra: Record<string, unknown> = {},
    signingSecret = secret,
  ) {
    const raw = Buffer.from(
      JSON.stringify({
        id,
        gateway: "MB",
        transactionDate: "2026-10-21T11:08:33+07:00",
        accountNumber: bankAccount,
        subAccount: "",
        code: null,
        content: "STUVIN declared unmatched receipt",
        transferType: "in",
        transferAmount: 500000,
        accumulated: 1000000,
        referenceCode: `${suffix}_${id}`,
        ...extra,
      }),
    );
    const timestamp = String(Math.floor(Date.now() / 1000));
    return {
      raw,
      headers: {
        "x-sepay-timestamp": timestamp,
        "x-sepay-signature":
          "sha256=" +
          createHmac("sha256", signingSecret)
            .update(timestamp + ".")
            .update(raw)
            .digest("hex"),
      },
    };
  }
  const cash = () => withTenantContext(org, tx => readRecordedCashReport(tx, { organizationId: org, currency: 'VND', from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-11-01T00:00:00Z') }))
  it("resolves official accountNumber server-side and commits unmatched money using the app role", async () => {
    const id = firstId + 1,
      { raw, headers } = delivery(id, { organizationId: foreign });
    expect((await service.handleSepayWebhook(raw, headers)).outcome).toBe(
      "not_found",
    );
    const row = await db.paymentTransaction.findUniqueOrThrow({
      where: {
        provider_externalTransactionId: {
          provider: "SEPAY",
          externalTransactionId: String(id),
        },
      },
    });
    expect(row.organizationId).toBe(org);
    expect(row.amount.toString()).toBe("500000");
    expect(row.currency).toBe("VND");
    expect(row.outcome).toBe("UNMATCHED");
    expect(roles).toContain("stuvin_app");
    expect((await cash()).gross.toString()).toBe("500000");
    expect(
      await withTenantContext(foreign, (tx) =>
        tx.paymentTransaction.findFirst({ where: { id: row.id } }),
      ),
    ).toBeNull();
  });
  it("replays an authenticated delivery without writing a second receipt", async () => {
    const id = firstId + 2,
      { raw, headers } = delivery(id);
    expect((await service.handleSepayWebhook(raw, headers)).outcome).toBe(
      "not_found",
    );
    expect((await service.handleSepayWebhook(raw, headers)).outcome).toBe(
      "duplicate",
    );
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(1);
  });
  it("does not turn an authenticated outgoing transfer into an incoming receipt", async () => {
    const id = firstId + 3,
      { raw, headers } = delivery(id, { transferType: "out" });
    expect((await service.handleSepayWebhook(raw, headers)).outcome).toBe(
      "ignored",
    );
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(0);
    expect(await db.payment.count({ where: { organizationId: org } })).toBe(0);
  });
  it("rejects a valid receiving account with a forged signature before tenant writes", async () => {
    const id = firstId + 4,
      { raw, headers } = delivery(id, {}, "another-isolated-credential");
    await expect(service.handleSepayWebhook(raw, headers)).rejects.toThrow();
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(0);
  });
  it("propagates a real non-unique PostgreSQL failure instead of acknowledging it as a duplicate receipt", async () => {
    const id = firstId + 5,
      { raw, headers } = delivery(id),
      name = `fixture_si_${suffix}`;
    const owner = new PrismaClient();
    try {
      await owner.$transaction([
        owner.$executeRawUnsafe(
          `CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."organizationId"='${org}' AND NEW."externalTransactionId"='${id}' THEN RAISE foreign_key_violation USING MESSAGE='STUVIN isolated receipt persistence fault'; END IF; RETURN NEW; END $fn$`,
        ),
        owner.$executeRawUnsafe(
          `CREATE TRIGGER ${name} BEFORE INSERT ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.${name}()`,
        ),
      ]);
      await expect(service.handleSepayWebhook(raw, headers)).rejects.toThrow();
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
  it("does not acknowledge an account whose credential cannot be resolved or authenticated", async () => {
    const id = firstId + 6,
      { raw, headers } = delivery(id, { accountNumber: bankAccount + "77" });
    await expect(service.handleSepayWebhook(raw, headers)).rejects.toThrow();
    expect(
      await db.paymentTransaction.count({
        where: { organizationId: org, externalTransactionId: String(id) },
      }),
    ).toBe(0);
  });
  it("fails closed when the receipt lookup repository is absent", async () => {
    const absent = new PaymentTransactionRepository(
      undefined as unknown as TenantPrismaClient,
    );
    await expect(
      absent.existsByProviderTxId("SEPAY", `${suffix}_absent`),
    ).rejects.toThrow();
  });
  it("cannot manufacture a receipt when the persistence repository is absent", async () => {
    const absent = new PaymentTransactionRepository(
      undefined as unknown as TenantPrismaClient,
    );
    await expect(
      absent.create({
        organizationId: org,
        provider: "SEPAY",
        externalTransactionId: `${suffix}_absent`,
        amount: 500000,
        currency: "VND",
        outcome: "UNMATCHED",
        receivedAt: new Date(),
      }),
    ).rejects.toThrow();
  });
  it("keeps VND as an unmatched receipt when its numeric amount equals a USD obligation", async () => {
    const invoiceId = `${org}_usd_invoice`;
    await db.invoice.create({
      data: {
        id: invoiceId,
        organizationId: org,
        sourceType: "MANUAL",
        sourceId: invoiceId,
        sourceKey: invoiceId,
        amount: "500000",
        currency: "USD",
        description: "STUVIN declared USD obligation",
        pricingSourceType: "MANUAL",
        pricingSourceId: invoiceId,
        paymentCode,
      },
    });
    const id = firstId + 7,
      { raw, headers } = delivery(id, {
        content: `STUVIN ${paymentCode}`,
        code: paymentCode,
      });
    expect((await service.handleSepayWebhook(raw, headers)).outcome).toBe(
      "currency_mismatch",
    );
    expect(
      (await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status,
    ).toBe("PENDING");
    expect(await db.payment.count({ where: { invoiceId } })).toBe(0);
    const receipt = await db.paymentTransaction.findUniqueOrThrow({
      where: {
        provider_externalTransactionId: {
          provider: "SEPAY",
          externalTransactionId: String(id),
        },
      },
    });
    expect(receipt.currency).toBe("VND");
    expect(receipt.amount.toString()).toBe("500000");
    expect(receipt.outcome).toBe("UNMATCHED");
  });
  for (const [kind, amount] of [['underpaid', 40000], ['overpaid', 150000]] as const) {
    it(`records the full authenticated ${kind} bank receipt without falsely settling the obligation`, async () => {
      const invoiceId = `${org}_${kind}`, code = paymentCode.slice(0, -1) + (kind === 'underpaid' ? 'Z' : 'Y')
      await db.invoice.create({ data: { id: invoiceId, organizationId: org, sourceType: 'MANUAL', sourceId: invoiceId, sourceKey: invoiceId,
        amount: '100000', currency: 'VND', description: 'STUVIN bank receipt obligation fixture', pricingSourceType: 'MANUAL', pricingSourceId: invoiceId, paymentCode: code } })
      const before = await cash(), id = firstId + (kind === 'underpaid' ? 8 : 9)
      const { raw, headers } = delivery(id, { transferAmount: amount, content: code })
      expect(await service.handleSepayWebhook(raw, headers)).toMatchObject({ outcome: kind, invoiceId })
      const after = await cash()
      expect(after.gross.sub(before.gross).toString()).toBe(String(amount))
      expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe('PENDING')
      expect(await db.payment.count({ where: { organizationId: org, invoiceId } })).toBe(0)
    })
  }

});
