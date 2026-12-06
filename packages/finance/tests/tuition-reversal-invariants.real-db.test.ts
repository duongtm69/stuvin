/** Declared PostgreSQL financial fixtures. This does not certify a refund transfer or staff login. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { Prisma, withTenantContext, type PrismaClient } from "@stuvin/db";
import {
  TuitionLedgerRepository,
  type AppendTuitionLedgerEntryInput,
} from "../src/tuition-ledger.repository.ts";
import {
  isolatedMemberDatabase,
  memberTestClients,
  memberTestSchemaClient,
} from "./helpers/isolated-member-db.ts";
import { drainedTest } from "./helpers/drained-test.ts";

describe("Tuition reversal references, limits and replay on owned PostgreSQL", () => {
  const { it, drain } = drainedTest(),
    { admin, app } = memberTestClients();
  const prefix = `tuition_reversal_${randomUUID().replaceAll("-", "")}`;
  const organizations: string[] = [];
  let owner: PrismaClient,
    allowed = false,
    sequence = 0;

  beforeAll(async () => {
    expect(isolatedMemberDatabase).toBe(true);
    const url = new URL(process.env.APP_DATABASE_URL!);
    const match =
      /^\/stuvin_web_gate_tuition_reversal_20261117_24$/.exec(
        url.pathname,
      );
    expect(match).not.toBeNull();
    if (!match) throw new Error("Use the owned tuition reversal schema143 clone24");
    expect(url.port).toBe("5434");
    owner = memberTestSchemaClient();
    const database = url.pathname.slice(1);
    const ownership = "STUVIN isolated tuition reversal 2026-11-17; clone24 from owned appointment_catalog_boards_20261102_22; baseline schema142";
    await owner.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      expect(
        await tx.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`,
      ).toEqual([{ database, ownership }]);
      expect(
        await tx.$queryRaw`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
      ).toEqual([{ count: 143 }]);
      expect(
        await tx.$queryRaw`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND migration_name LIKE '20261117010000_%'`,
      ).toEqual([{ count: 1 }]);
    });
    expect(
      await app.$queryRaw`SELECT current_user role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`,
    ).toEqual([{ role: "stuvin_app", rolsuper: false, rolbypassrls: false }]);
    allowed = true;
  });

  afterAll(async () => {
    await drain();
    try {
      if (allowed) {
        const where = { organizationId: { in: organizations } };
        // Only this declared fixture namespace is removed, after all actual work drains.
        expect(organizations.every((id) => id.startsWith(`${prefix}_`))).toBe(true);
        await owner.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
          await tx.tuitionLedgerEntry.deleteMany({ where });
          await tx.paymentAllocation.deleteMany({ where });
          await tx.refundReturn.deleteMany({ where });
          await tx.refund.deleteMany({ where });
          await tx.payment.deleteMany({ where });
          await tx.paymentPlanInstallment.deleteMany({ where });
          await tx.paymentPlan.deleteMany({ where });
          await tx.invoice.deleteMany({ where });
          await tx.organization.deleteMany({ where: { id: { in: organizations } } });
        });
      }
    } finally {
      await Promise.all([
        owner?.$disconnect(),
        admin.$disconnect(),
        app.$disconnect(),
      ]);
    }
  });

  async function graph(
    existingOrganizationId?: string,
    options: { withInstallment?: boolean; stripe?: boolean; creditAmount?: string; refundAmount?: string; captureAmount?: string } = {},
  ) {
    if (!allowed)
      throw new Error(
        "Owned clone preflight must pass before creating fixtures",
      );
    const key = `${prefix}_${sequence++}`,
      org = existingOrganizationId ?? key;
    if (!existingOrganizationId) organizations.push(org);
    return admin.$transaction(async (tx) => {
      if (!existingOrganizationId)
        await tx.organization.create({
          data: {
            id: org,
            slug: org,
            name: "STUVIN tuition reversal fixture",
            currency: "BHD",
          },
        });
      const invoice = await tx.invoice.create({
        data: {
          id: `${key}_invoice`,
          organizationId: org,
          sourceType: "MANUAL",
          sourceId: key,
          sourceKey: key,
          pricingSourceType: "MANUAL",
          pricingSourceId: key,
          paymentCode: key,
          description: "STUVIN declared tuition capture",
          amount: options.captureAmount ?? "100.125",
          currency: "BHD",
          status: "PAID",
          paidAt: new Date(),
        },
      });
      const plan = options.withInstallment
        ? await tx.paymentPlan.create({ data: {
            organizationId: org, invoiceId: invoice.id, status: "ACTIVE", totalAmount: "100.125",
          } }) : null;
      const installment = plan
        ? await tx.paymentPlanInstallment.create({ data: {
            organizationId: org, planId: plan.id, installmentNumber: 1,
            amount: "100.125", remainingAmount: "0", dueAt: new Date(), status: "PAID",
          } }) : null;
      const provider = options.stripe ? "STRIPE" as const : "MANUAL" as const;
      const stripeAccountId = `acct_${key.replaceAll("_", "")}`;
      const providerPaymentIntentId = `pi_${key}`;
      const creditAmount = options.creditAmount ?? "100.125";
      const payment = await tx.payment.create({
        data: {
          organizationId: org,
          invoiceId: invoice.id,
          provider,
          amount: options.captureAmount ?? "100.125",
          status: "COMPLETED",
          externalTransactionId: key,
          receivedAt: new Date(Date.now() - 1000),
          metadata: options.stripe ? { declaredFixture: true, stripeAccountId, providerPaymentIntentId } : { declaredFixture: true },
        },
      });
      const allocation = await tx.paymentAllocation.create({
        data: {
          organizationId: org,
          invoiceId: invoice.id,
          paymentId: payment.id,
          installmentId: installment?.id ?? null,
          amount: creditAmount,
          idempotencyKey: `${key}_allocation`,
        },
      });
      const original = await tx.tuitionLedgerEntry.create({
        data: {
          organizationId: org,
          invoiceId: invoice.id,
          paymentId: payment.id,
          installmentId: installment?.id ?? null,
          type: "CREDIT_PAYMENT",
          amount: `-${creditAmount}`,
          balanceAfter: "0",
          sourceType: "PAYMENT_ALLOCATION",
          sourceId: payment.id,
          idempotencyKey: `${key}_credit`,
          metadata: { declaredFixture: true, allocationId: allocation.id },
        },
      });
      const refund = await tx.refund.create({
        data: {
          organizationId: org,
          paymentId: payment.id,
          provider,
          amount: options.refundAmount ?? "100.125",
          currency: "BHD",
          status: "SUCCEEDED",
          idempotencyKey: `${key}_refund`,
          reason: "STUVIN declared recorded refund fixture",
          providerRefundId: options.stripe ? `re_${key}` : null,
          metadata: options.stripe ? { declaredFixture: true, stripeAccountId } : { declaredFixture: true },
        },
      });
      return { org, invoice, payment, allocation, original, refund, plan, installment };
    });
  }
  type Graph = Awaited<ReturnType<typeof graph>>;
  function input(
    g: Graph,
    amount: string,
    patch: Partial<AppendTuitionLedgerEntryInput> = {},
  ): AppendTuitionLedgerEntryInput {
    return {
      organizationId: g.org,
      invoiceId: g.invoice.id,
      paymentId: g.payment.id,
      installmentId: g.installment?.id ?? null,
      type: "DEBIT_REFUND",
      amount: new Prisma.Decimal(amount),
      balanceAfter: new Prisma.Decimal(amount),
      sourceType: "REFUND",
      sourceId: g.refund.id,
      reversalOfId: g.original.id,
      idempotencyKey: randomUUID(),
      ...patch,
    };
  }
  const append = (org: string, value: AppendTuitionLedgerEntryInput) =>
    withTenantContext(
      org,
      (tx) =>
        new TuitionLedgerRepository(
          tx as unknown as ConstructorParameters<
            typeof TuitionLedgerRepository
          >[0],
        ).appendEntry(value),
      app,
    );
  const rows = (g: Graph) =>
    admin.tuitionLedgerEntry.findMany({
      where: { organizationId: g.org, invoiceId: g.invoice.id },
      orderBy: { id: "asc" },
    });
  function rejected(result: PromiseSettledResult<unknown>) {
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected")
      throw new Error("Invalid reversal unexpectedly committed");
    const error = result.reason as { code?: string; meta?: { code?: string } };
    expect([
      "P1001",
      "P1002",
      "P1017",
      "P2024",
      "P2028",
      "P2034",
      "ECONNREFUSED",
      "ETIMEDOUT",
    ]).not.toContain(error?.code);
    if (error?.code === "P2010")
      expect(["23503", "23514", "P0001"]).toContain(error.meta?.code);
  }
  async function rejectsWithoutWrites(
    g: Graph,
    value: AppendTuitionLedgerEntryInput,
  ) {
    const before = await rows(g);
    rejected((await Promise.allSettled([append(g.org, value)]))[0]!);
    expect(await rows(g)).toEqual(before);
  }

  it("appends an exact partial reversal linked to the original credit without changing captured money", async () => {
    const g = await graph(),
      value = input(g, "40.025");
    const receipt = await append(g.org, value);
    expect(receipt.reversalOfId).toBe(g.original.id);
    expect(receipt.amount.toFixed(3)).toBe("40.025");
    expect(receipt.sourceId).toBe(g.refund.id);
    expect(
      await admin.tuitionLedgerEntry.findUniqueOrThrow({
        where: { id: g.original.id },
      }),
    ).toEqual(g.original);
    expect(
      await admin.payment.findUniqueOrThrow({ where: { id: g.payment.id } }),
    ).toEqual(g.payment);
  });
  it("rejects an orphan reversal reference before any ledger mutation", async () => {
    const g = await graph();
    await rejectsWithoutWrites(
      g,
      input(g, "40.025", { reversalOfId: `${prefix}_missing_credit` }),
    );
  });
  it("rejects a foreign tenant credit while the caller can only see its own ledger", async () => {
    const g = await graph(),
      foreign = await graph();
    expect(
      await withTenantContext(
        g.org,
        (tx) =>
          tx.tuitionLedgerEntry.findUnique({
            where: { id: foreign.original.id },
          }),
        app,
      ),
    ).toBeNull();
    const foreignBefore = await rows(foreign);
    await rejectsWithoutWrites(
      g,
      input(g, "40.025", { reversalOfId: foreign.original.id }),
    );
    expect(await rows(foreign)).toEqual(foreignBefore);
  });
  it("rejects a credit from another invoice in the same studio", async () => {
    const g = await graph(),
      other = await graph(g.org);
    await rejectsWithoutWrites(
      g,
      input(g, "40.025", { reversalOfId: other.original.id }),
    );
  });
  it("rejects an orphan reference through direct app-role SQL as well as the repository", async () => {
    const g = await graph(),
      value = input(g, "40.025", { reversalOfId: `${prefix}_direct_missing` }),
      before = await rows(g);
    const result = await Promise.allSettled([
      withTenantContext(
        g.org,
        (tx) =>
          tx.tuitionLedgerEntry.create({
            data: {
              organizationId: value.organizationId,
              invoiceId: value.invoiceId ?? null,
              paymentId: value.paymentId ?? null,
              type: value.type,
              amount: value.amount,
              balanceAfter: value.balanceAfter,
              sourceType: value.sourceType,
              sourceId: value.sourceId,
              idempotencyKey: value.idempotencyKey,
              reversalOfId: value.reversalOfId ?? null,
            },
          }),
        app,
      ),
    ]);
    rejected(result[0]!);
    expect(await rows(g)).toEqual(before);
  });
  it("caps exact cumulative reversals at the original credit while allowing its exact remaining balance", async () => {
    const g = await graph();
    await append(g.org, input(g, "40.025"));
    await rejectsWithoutWrites(
      g,
      input(g, "60.101", { balanceAfter: new Prisma.Decimal("100.126") }),
    );
    await append(
      g.org,
      input(g, "60.100", { balanceAfter: new Prisma.Decimal("100.125") }),
    );
    const reversed = (await rows(g)).filter(
      (row) => row.reversalOfId === g.original.id,
    );
    expect(
      reversed
        .reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0))
        .toFixed(3),
    ).toBe("100.125");
  });
  it("serializes concurrent different commands against the same refundable credit", async () => {
    const g = await graph();
    const results = await Promise.allSettled([
      append(g.org, input(g, "60.075")),
      append(g.org, input(g, "60.075")),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    for (const result of results)
      if (result.status === "rejected") rejected(result);
    const reversed = (await rows(g)).filter(
      (row) => row.reversalOfId === g.original.id,
    );
    expect(reversed).toHaveLength(1);
    expect(reversed[0]!.amount.toFixed(3)).toBe("60.075");
  });
  it("returns the same receipt for concurrent exact retries instead of applying a second reversal", async () => {
    const g = await graph(),
      value = input(g, "40.025");
    const results = await Promise.allSettled([
      append(g.org, value),
      append(g.org, value),
    ]);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const receipts = results.map((result) => {
      if (result.status !== "fulfilled") throw result.reason;
      return result.value;
    });
    expect(receipts[1]).toEqual(receipts[0]);
    expect(
      (await rows(g)).filter((row) => row.reversalOfId === g.original.id),
    ).toHaveLength(1);
  });
  it("rejects another intent on a previously recorded key and leaves the first receipt unchanged", async () => {
    const g = await graph(),
      value = input(g, "40.025"),
      first = await append(g.org, value);
    await rejectsWithoutWrites(g, {
      ...value,
      amount: new Prisma.Decimal("30.025"),
      balanceAfter: new Prisma.Decimal("30.025"),
    });
    expect(
      await admin.tuitionLedgerEntry.findUniqueOrThrow({
        where: { id: first.id },
      }),
    ).toEqual(first);
  });

  /** Reject infrastructure, constraint accidents and serialization as proof of a business guard. */
  function guarded(result: PromiseSettledResult<unknown>) {
    rejected(result);
    if (result.status !== "rejected") throw new Error("Guard unexpectedly allowed a mutation");
    const error = result.reason as { code?: string; message?: string; meta?: unknown };
    expect(["P2002", "P2003", "P2025", "23505", "23503", "40001", "40P01"])
      .not.toContain(error?.code);
    const evidence = `${error?.code ?? ""} ${error?.message ?? ""} ${JSON.stringify(error?.meta ?? {})}`;
    expect(evidence).toMatch(/TUITION_REVERSAL_[A-Z_]+/);
    expect(evidence).not.toMatch(/SQLSTATE.?40001|could not serialize access|deadlock detected|connection refused|timed out/i);
    return evidence;
  }
  const tenant = <T>(g: Graph, run: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withTenantContext(g.org, run, app);
  async function facts(g: Graph) {
    const where = { organizationId: g.org };
    return Promise.all([
      admin.tuitionLedgerEntry.findMany({ where, orderBy: { id: "asc" } }),
      admin.paymentAllocation.findMany({ where, orderBy: { id: "asc" } }),
      admin.payment.findMany({ where, orderBy: { id: "asc" } }),
      admin.invoice.findMany({ where, orderBy: { id: "asc" } }),
      admin.refund.findMany({ where, orderBy: { id: "asc" } }),
      admin.refundReturn.findMany({ where, orderBy: { id: "asc" } }),
      admin.paymentPlan.findMany({ where, orderBy: { id: "asc" } }),
      admin.paymentPlanInstallment.findMany({ where, orderBy: { id: "asc" } }),
    ]);
  }
  async function guardedWithoutWrites(g: Graph, run: () => Promise<unknown>) {
    const before = await facts(g);
    guarded((await Promise.allSettled([run()]))[0]!);
    expect(await facts(g)).toEqual(before);
  }
  const directInsert = (g: Graph, value: AppendTuitionLedgerEntryInput) =>
    tenant(g, (tx) => tx.$executeRaw`
      INSERT INTO public.tuition_ledger_entries
        (id,"organizationId","invoiceId","installmentId","paymentId",type,amount,"balanceAfter","sourceType","sourceId","idempotencyKey","reversalOfId")
      VALUES (${randomUUID()},${g.org},${value.invoiceId ?? null},${value.installmentId ?? null},${value.paymentId ?? null},
        ${value.type}::public."TuitionLedgerEntryType",${new Prisma.Decimal(value.amount.toString())},
        ${new Prisma.Decimal(value.balanceAfter.toString())},${value.sourceType},${value.sourceId},${value.idempotencyKey},${value.reversalOfId ?? null})
    `);
  function parents(g: Graph) {
    if (!g.plan || !g.installment) throw new Error("This declared fixture requires an installment");
    return { plan: g.plan, installment: g.installment };
  }
  async function emptyPlan(g: Graph) {
    const other = await graph(g.org);
    const plan = await admin.paymentPlan.create({ data: {
      organizationId: g.org, invoiceId: other.invoice.id, status: "ACTIVE", totalAmount: "100.125",
    } });
    return { other, plan };
  }

  it("requires a canonical existing refund source before writing a linked reversal", async () => {
    const g = await graph();
    for (const patch of [
      { sourceId: `${prefix}_missing_refund` },
      { sourceType: "PAYMENT", sourceId: g.refund.id },
    ]) await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", patch)));
  });
  it("requires a succeeded database-recognized refund rather than a requested refund", async () => {
    const g = await graph();
    const requested = await admin.refund.create({ data: {
      organizationId: g.org, paymentId: g.payment.id, provider: "MANUAL",
      amount: "100.125", currency: "BHD", status: "REQUESTED", idempotencyKey: randomUUID(),
      metadata: { declaredFixture: true },
    } });
    expect(requested.recognizedAt).toBeNull();
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { sourceId: requested.id })));
  });
  it("requires positive DEBIT_REFUND amounts with exact Decimal4 input", async () => {
    const g = await graph();
    for (const value of [
      input(g, "-1.0000"), input(g, "0"), input(g, "1.00001"),
      input(g, "1.0000", { type: "CREDIT_ADJUSTMENT" }),
    ]) await guardedWithoutWrites(g, () => append(g.org, value));
  });
  it("enforces the cumulative original-credit cap through direct app-role SQL", async () => {
    const g = await graph();
    await directInsert(g, input(g, "60.075"));
    await guardedWithoutWrites(g, () => directInsert(g, input(g, "60.075")));
    expect((await rows(g)).filter((row) => row.reversalOfId === g.original.id))
      .toHaveLength(1);
  });
  it("rejects payment, installment and customer identities that differ from the original captured credit", async () => {
    const g = await graph(undefined, { withInstallment: true });
    const other = await graph(g.org, { withInstallment: true });
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { paymentId: other.payment.id })));
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { installmentId: other.installment!.id })));
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { installmentId: null })));
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { customerId: `${prefix}_other_customer` })));
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1.0000", { customerProfileId: `${prefix}_other_profile` })));
  });
  it("caps a refund budget across separate valid allocation credits on the same payment", async () => {
    const g = await graph(undefined, { creditAmount: "50.125", refundAmount: "60" });
    const second = await admin.$transaction(async (tx) => {
      const allocation = await tx.paymentAllocation.create({ data: {
        organizationId: g.org, invoiceId: g.invoice.id, paymentId: g.payment.id,
        amount: "50", idempotencyKey: randomUUID(),
      } });
      return tx.tuitionLedgerEntry.create({ data: {
        organizationId: g.org, invoiceId: g.invoice.id, paymentId: g.payment.id,
        type: "CREDIT_PAYMENT", amount: "-50", balanceAfter: "0", sourceType: "PAYMENT_ALLOCATION",
        sourceId: g.payment.id, idempotencyKey: randomUUID(),
        metadata: { declaredFixture: true, allocationId: allocation.id },
      } });
    });
    await append(g.org, input(g, "40"));
    await guardedWithoutWrites(g, () => append(g.org, input(g, "40", { reversalOfId: second.id })));
    await append(g.org, input(g, "20", { reversalOfId: second.id }));
    const reversals = (await rows(g)).filter((row) => row.reversalOfId !== null);
    expect(reversals.reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0)).toFixed(4)).toBe("60.0000");
  });
  it("preserves reversal, original credit and supporting capture evidence against updates and deletes", async () => {
    const g = await graph(undefined, { withInstallment: true });
    const receipt = await append(g.org, input(g, "40.025"));
    const mutations: ((tx: Prisma.TransactionClient) => Promise<unknown>)[] = [
      (tx) => tx.tuitionLedgerEntry.update({ where: { id: receipt.id }, data: { amount: "39" } }),
      (tx) => tx.tuitionLedgerEntry.delete({ where: { id: receipt.id } }),
      (tx) => tx.tuitionLedgerEntry.update({ where: { id: g.original.id }, data: { amount: "-99" } }),
      (tx) => tx.tuitionLedgerEntry.delete({ where: { id: g.original.id } }),
      (tx) => tx.paymentAllocation.update({ where: { id: g.allocation.id }, data: { amount: "99" } }),
      (tx) => tx.paymentAllocation.delete({ where: { id: g.allocation.id } }),
      (tx) => tx.payment.update({ where: { id: g.payment.id }, data: { amount: "99" } }),
      (tx) => tx.payment.delete({ where: { id: g.payment.id } }),
      (tx) => tx.invoice.update({ where: { id: g.invoice.id }, data: { currency: "USD" } }),
      (tx) => tx.invoice.delete({ where: { id: g.invoice.id } }),
      (tx) => tx.refund.delete({ where: { id: g.refund.id } }),
    ];
    for (const mutate of mutations) await guardedWithoutWrites(g, () => tenant(g, mutate));
  });
  it("preserves the payment-plan to invoice binding after a linked reversal", async () => {
    const g = await graph(undefined, { withInstallment: true });
    const other = await graph(g.org);
    await append(g.org, input(g, "40.025"));
    await guardedWithoutWrites(g, () => tenant(g, (tx) => tx.paymentPlan.update({
      where: { id: parents(g).plan.id }, data: { invoiceId: other.invoice.id },
    })));
  });
  it("preserves the installment to plan binding after a linked reversal", async () => {
    const g = await graph(undefined, { withInstallment: true });
    const target = await emptyPlan(g);
    await append(g.org, input(g, "40.025"));
    await guardedWithoutWrites(g, () => tenant(g, (tx) => tx.paymentPlanInstallment.update({
      where: { id: parents(g).installment.id }, data: { planId: target.plan.id },
    })));
  });
  it("continues to allow status, remaining balance and version projections after a linked reversal", async () => {
    const g = await graph(undefined, { withInstallment: true });
    const receipt = await append(g.org, input(g, "40.025"));
    const { plan, installment } = parents(g);
    await tenant(g, async (tx) => {
      await tx.invoice.update({ where: { id: g.invoice.id }, data: { status: "PENDING" } });
      await tx.payment.update({ where: { id: g.payment.id }, data: { status: "REFUNDED" } });
      await tx.paymentPlan.update({ where: { id: plan.id }, data: { status: "COMPLETED", version: { increment: 1 } } });
      await tx.paymentPlanInstallment.update({ where: { id: installment.id }, data: {
        remainingAmount: "40.025", status: "PARTIALLY_PAID", version: { increment: 1 },
      } });
    });
    expect(await admin.paymentPlanInstallment.findUniqueOrThrow({ where: { id: installment.id } }))
      .toMatchObject({ status: "PARTIALLY_PAID", version: 2, remainingAmount: new Prisma.Decimal("40.025") });
    expect(await admin.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } }))
      .toMatchObject({ status: "COMPLETED", version: 2 });
    expect(await admin.tuitionLedgerEntry.findUniqueOrThrow({ where: { id: receipt.id } })).toEqual(receipt);
    expect(await admin.tuitionLedgerEntry.findUniqueOrThrow({ where: { id: g.original.id } })).toEqual(g.original);
    expect(await admin.payment.findUniqueOrThrow({ where: { id: g.payment.id } }))
      .toMatchObject({ status: "REFUNDED", amount: g.payment.amount, invoiceId: g.invoice.id });
    expect(await admin.invoice.findUniqueOrThrow({ where: { id: g.invoice.id } }))
      .toMatchObject({ status: "PENDING", amount: g.invoice.amount, currency: g.invoice.currency });
  });
  it("rejects a new repeatable-read insert while allowing an exact existing receipt replay", async () => {
    const g = await graph();
    const value = input(g, "40.025");
    const receipt = await append(g.org, value);
    const repeatable = (next: AppendTuitionLedgerEntryInput) => withTenantContext(g.org,
      (tx) => new TuitionLedgerRepository(tx as unknown as ConstructorParameters<typeof TuitionLedgerRepository>[0]).appendEntry(next),
      app, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    expect(await repeatable(value)).toEqual(receipt);
    await guardedWithoutWrites(g, () => repeatable(input(g, "1")));
  });
  it("retains a declared malformed historical row and requires review before another linked write", async () => {
    const g = await graph();
    // This one explicit replica fixture represents pre-existing malformed data.
    // It is not evidence that a migration was run over an actual historical database.
    const historical = await owner.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
      return tx.tuitionLedgerEntry.create({ data: {
        organizationId: g.org, invoiceId: g.invoice.id, paymentId: g.payment.id,
        type: "DEBIT_REFUND", amount: "1", balanceAfter: "1", sourceType: "REFUND",
        sourceId: `${prefix}_historical_missing_refund`, idempotencyKey: randomUUID(),
        reversalOfId: g.original.id, metadata: { declaredHistoricalMalformedFixture: true },
      } });
    });
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1")));
    expect(await admin.tuitionLedgerEntry.findUniqueOrThrow({ where: { id: historical.id } })).toEqual(historical);
  });

  const staleMutationKinds = ["credit", "allocation", "payment", "invoice", "refund-delete", "plan-invoice", "installment-plan"] as const;
  type StaleMutation = typeof staleMutationKinds[number];
  async function prepareStaleMutation(g: Graph, kind: StaleMutation) {
    const binding = kind === "plan-invoice" ? await graph(g.org) : null;
    const target = kind === "installment-plan" ? await emptyPlan(g) : null;
    return (tx: Prisma.TransactionClient): Promise<unknown> => {
      switch (kind) {
        case "credit": return tx.tuitionLedgerEntry.update({ where: { id: g.original.id }, data: { amount: "-99" } });
        case "allocation": return tx.paymentAllocation.update({ where: { id: g.allocation.id }, data: { amount: "99" } });
        case "payment": return tx.payment.update({ where: { id: g.payment.id }, data: { amount: "99" } });
        case "invoice": return tx.invoice.update({ where: { id: g.invoice.id }, data: { currency: "USD" } });
        case "refund-delete": return tx.refund.delete({ where: { id: g.refund.id } });
        case "plan-invoice": return tx.paymentPlan.update({ where: { id: parents(g).plan.id }, data: { invoiceId: binding!.invoice.id } });
        case "installment-plan": return tx.paymentPlanInstallment.update({ where: { id: parents(g).installment.id }, data: { planId: target!.plan.id } });
      }
    };
  }
  for (const kind of staleMutationKinds) {
    it(`rejects stale repeatable-read ${kind} mutation after a concurrent committed reversal`, async () => {
      const g = await graph(undefined, { withInstallment: true });
      const mutate = await prepareStaleMutation(g, kind);
      let readyResolve!: () => void, readyReject!: (error: unknown) => void, release!: () => void;
      const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
      const committed = new Promise<void>((resolve) => { release = resolve; });
      const txA = withTenantContext(g.org, async (tx) => {
        expect(await tx.$queryRaw`SHOW transaction_isolation`).toEqual([{ transaction_isolation: "repeatable read" }]);
        const where = { organizationId: g.org, reversalOfId: g.original.id };
        expect(await tx.tuitionLedgerEntry.count({ where })).toBe(0);
        readyResolve();
        await committed;
        // This proves the mutation uses a snapshot that still cannot see TxB's receipt.
        expect(await tx.tuitionLedgerEntry.count({ where })).toBe(0);
        await mutate(tx);
      }, app, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      const observedA = txA.then(
        (value): PromiseSettledResult<unknown> => ({ status: "fulfilled", value }),
        (reason): PromiseSettledResult<unknown> => { readyReject(reason); return { status: "rejected", reason }; },
      );
      try {
        await ready;
        const receipt = await append(g.org, input(g, "40.025"));
        expect(receipt.reversalOfId).toBe(g.original.id);
        expect(await admin.tuitionLedgerEntry.count({ where: { organizationId: g.org, reversalOfId: g.original.id } })).toBe(1);
        const afterB = await facts(g);
        release();
        guarded(await observedA);
        expect(await facts(g)).toEqual(afterB);
      } finally {
        release();
        // Drain the original operation even if either branch or an assertion fails.
        await Promise.allSettled([observedA]);
      }
    });
  }
  it("deducts a recognized returned refund from the available source budget", async () => {
    const g = await graph(undefined, { stripe: true });
    const metadata = g.payment.metadata as { stripeAccountId: string; providerPaymentIntentId: string };
    const token = randomUUID().replaceAll("-", "");
    const originalBalance = `txn_original_${token}`, returnedBalance = `txn_return_${token}`;
    const returned = await tenant(g, (tx) => tx.refundReturn.create({ data: {
      organizationId: g.org, refundId: g.refund.id, amount: g.refund.amount, currency: "BHD", provider: "STRIPE",
      providerAccountId: metadata.stripeAccountId, livemode: false, providerRefundId: g.refund.providerRefundId!,
      providerEventId: `evt_${token}`, providerOriginalBalanceTransactionId: originalBalance,
      providerBalanceTransactionId: returnedBalance, balanceAmount: "100125", balanceCurrency: "BHD",
      providerCreatedAt: new Date(), proofHash: "a".repeat(64), evidence: {
        kind: "STRIPE_REFUND_RETURN_V1", paymentIntentId: metadata.providerPaymentIntentId,
        refundStatus: "failed", returnBalanceTransactionId: returnedBalance, originalBalanceTransactionId: originalBalance,
      },
    } }));
    expect(returned.recognizedAt).toBeInstanceOf(Date);
    await guardedWithoutWrites(g, () => append(g.org, input(g, "1")));
    expect(await admin.refundReturn.findUniqueOrThrow({ where: { id: returned.id } })).toEqual(returned);
  });

  it("requires review when two legacy credits ambiguously claim one allocation by tuple fallback", async () => {
    const g = await graph(undefined, { captureAmount: "100", creditAmount: "40", refundAmount: "80" });
    // These declared legacy-shaped credits have neither an explicit allocationId
    // nor the writer's canonical ledger_<allocation-key> idempotency key.
    await admin.tuitionLedgerEntry.update({ where: { id: g.original.id }, data: {
      metadata: { declaredLegacyAmbiguousCreditFixture: true },
    } });
    await admin.tuitionLedgerEntry.create({ data: {
      organizationId: g.org, invoiceId: g.invoice.id, paymentId: g.payment.id,
      type: "CREDIT_PAYMENT", amount: "-40", balanceAfter: "0", sourceType: "PAYMENT_ALLOCATION",
      sourceId: g.payment.id, idempotencyKey: `${prefix}_legacy_duplicate_${randomUUID()}`,
      metadata: { declaredLegacyAmbiguousCreditFixture: true },
    } });
    expect(await admin.paymentAllocation.count({ where: { organizationId: g.org } })).toBe(1);
    expect((await rows(g)).filter((row) => row.type === "CREDIT_PAYMENT")).toHaveLength(2);
    // The first append must fail already: a second legacy credit cannot turn an
    // allocation of40 into an independently refundable entitlement of80.
    await guardedWithoutWrites(g, () => append(g.org, input(g, "40")));
  });
});
