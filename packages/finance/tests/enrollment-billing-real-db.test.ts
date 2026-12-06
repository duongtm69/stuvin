import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, describe, expect } from "vitest";
import {
  withTenantContext,
  createTenantDb,
  PrismaClient,
  type Prisma,
} from "@stuvin/db";
import {
  EnrollmentBillingService,
  type EnrollmentBillingSelection,
  type EnrollmentBillingCommand,
} from "../src/enrollment-billing.service.ts";
import {
  isolatedMemberDatabase,
  memberTestClients,
  memberTestSchemaClient,
} from "./helpers/isolated-member-db.ts";
import { drainedTest } from "./helpers/drained-test.ts";

describe("Enrollment invoice issuance with explicit payer, immutable terms and PostgreSQL app role", () => {
  const { it, drain, afterPending } = drainedTest();
  const { admin, app } = memberTestClients();
  const owner = memberTestSchemaClient();
  const independentApp = new PrismaClient({
    datasourceUrl: process.env.APP_DATABASE_URL!,
  });
  const suffix = randomUUID().replaceAll("-", "");
  const org = `billing_agreement_${suffix}`,
    foreign = `${org}_foreign`;
  const actor = `billing_actor_${suffix}`,
    otherActor = `billing_other_actor_${suffix}`;
  const student = `billing_student_${suffix}`,
    parent = `billing_parent_${suffix}`,
    outsider = `billing_outsider_${suffix}`;
  const schedule = `billing_schedule_${suffix}`,
    enrollment = `billing_enrollment_${suffix}`;
  const relationship = `billing_relationship_${suffix}`;
  const fault = `billing_fault_${suffix}`;
  const service = new EnrollmentBillingService(app);
  const initialAmount = "100.02";
  let setup: Promise<void> | undefined;

  async function dropFault() {
    await owner.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`,
    );
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
  }
  async function clearMoney() {
    await admin.$transaction([
      admin.enrollmentBillingAgreement.deleteMany({
        where: { organizationId: org },
      }),
      admin.invoiceLine.deleteMany({
        where: { invoice: { organizationId: org } },
      }),
      admin.invoice.deleteMany({ where: { organizationId: org } }),
      admin.outboxEvent.deleteMany({ where: { organizationId: org } }),
      admin.auditLogBusiness.deleteMany({ where: { organizationId: org } }),
    ]);
  }
  async function seed() {
    if (!isolatedMemberDatabase)
      throw new Error(
        "Billing tests require an isolated local database and all three roles",
      );
    expect(await app.$queryRaw`SELECT current_user`).toEqual([
      { current_user: "stuvin_app" },
    ]);
    expect(await independentApp.$queryRaw`SELECT current_user`).toEqual([
      { current_user: "stuvin_app" },
    ]);
    await admin.$transaction([
      admin.organization.createMany({
        data: [
          { id: org, name: "STUVIN Billing Fixture", slug: org },
          { id: foreign, name: "STUVIN Other Billing Fixture", slug: foreign },
        ],
      }),
      admin.user.createMany({
        data: [actor, otherActor].map((id) => ({
          id,
          name: "STUVIN Billing Operator",
          email: `${id}@example.invalid`,
        })),
      }),
      admin.membership.createMany({
        data: [actor, otherActor].map((userId) => ({
          organizationId: org,
          userId,
          role: "ADMIN" as const,
        })),
      }),
      admin.customerProfile.createMany({
        data: [
          {
            id: student,
            organizationId: org,
            fullName: "STUVIN Billing Student",
          },
          {
            id: parent,
            organizationId: org,
            fullName: "STUVIN Billing Parent",
          },
          {
            id: outsider,
            organizationId: foreign,
            fullName: "STUVIN Foreign Payer",
          },
        ],
      }),
      admin.customerRelationship.create({
        data: {
          id: relationship,
          organizationId: org,
          customerId: parent,
          relatedCustomerId: student,
          relationshipType: "PARENT",
          isFinancialContact: true,
          effectiveDate: new Date("2020-01-01"),
        },
      }),
      admin.classSchedule.create({
        data: {
          id: schedule,
          organizationId: org,
          name: "STUVIN Frozen Price Class",
          startAt: new Date("2030-01-01T00:00:00Z"),
          endAt: new Date("2030-01-01T01:00:00Z"),
          maxCapacity: 4,
          classType: "PRIVATE_CLASS",
          isPrivate: true,
          enrollmentFeeAmount: "9999",
          enrollmentFeeCurrency: "VND",
        },
      }),
      admin.enrollment.create({
        data: {
          id: enrollment,
          organizationId: org,
          classScheduleId: schedule,
          customerProfileId: student,
          status: "ATTENDED",
          enrollmentFeeAmountSnapshot: initialAmount,
          enrollmentFeeCurrencySnapshot: "USD",
          pricingSourceType: "CLASS_SCHEDULE",
          pricingSourceId: schedule,
        },
      }),
    ]);
  }
  beforeAll(() => {
    setup = seed();
    return setup;
  });
  async function resetFixture() {
    await dropFault();
    await clearMoney();
    await admin.$transaction([
      admin.enrollment.update({
        where: { id: enrollment },
        data: {
          status: "ATTENDED",
          enrollmentFeeAmountSnapshot: initialAmount,
          enrollmentFeeCurrencySnapshot: "USD",
          pricingSourceType: "CLASS_SCHEDULE",
          pricingSourceId: schedule,
          entitlementId: null,
        },
      }),
      admin.customerRelationship.update({
        where: { id: relationship },
        data: {
          status: "ACTIVE",
          isFinancialContact: true,
          deletedAt: null,
          effectiveDate: new Date("2020-01-01"),
          endDate: null,
        },
      }),
      admin.customerProfile.updateMany({
        where: { id: { in: [student, parent] } },
        data: { status: "ACTIVE", archivedAt: null, deletedAt: null },
      }),
    ]);
  }
  beforeEach(() => afterPending(resetFixture));
  afterAll(async () => {
    if (setup) await Promise.allSettled([setup]);
    await drain();
    await dropFault();
    await clearMoney();
    await admin.$transaction([
      admin.enrollment.deleteMany({ where: { organizationId: org } }),
      admin.classSchedule.deleteMany({ where: { organizationId: org } }),
      admin.customerRelationship.deleteMany({ where: { organizationId: org } }),
      admin.customerProfile.deleteMany({
        where: { organizationId: { in: [org, foreign] } },
      }),
      admin.membership.deleteMany({ where: { organizationId: org } }),
      admin.user.deleteMany({ where: { id: { in: [actor, otherActor] } } }),
      admin.organization.deleteMany({ where: { id: { in: [org, foreign] } } }),
    ]);
    await owner.$disconnect();
    await independentApp.$disconnect();
  });
  function selection(
    overrides: Partial<EnrollmentBillingSelection> = {},
  ): EnrollmentBillingSelection {
    return {
      payerCustomerProfileId: parent,
      financialRelationshipId: relationship,
      dueAt: null,
      confirmationSource: "STAFF_RECORDED",
      confirmationNote: "The studio recorded the payer billing instructions.",
      ...overrides,
    };
  }
  async function command(
    overrides: Partial<EnrollmentBillingSelection> = {},
  ): Promise<EnrollmentBillingCommand> {
    const chosen = selection(overrides);
    const quote = await service.quote(org, actor, enrollment, chosen);
    return {
      ...chosen,
      amount: quote.amount,
      currency: quote.currency,
      quoteHash: quote.quoteHash,
      commandKey: randomUUID(),
      confirmed: true,
    };
  }
  async function assertNoMoney() {
    const counts = await Promise.all([
      admin.invoice.count({ where: { organizationId: org } }),
      admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
      admin.outboxEvent.count({ where: { organizationId: org } }),
      admin.payment.count({ where: { organizationId: org } }),
    ]);
    expect(counts).toEqual([0, 0, 0, 0]);
  }

  it("lists explicit eligible payers and does not create an invoice from a preview", async () => {
    const options = await service.options(org, enrollment);
    expect(options).toMatchObject({
      amount: "100.0200",
      currency: "USD",
      payers: [
        {
          customerProfileId: student,
          financialRelationshipId: null,
          relationshipType: "SELF",
        },
        {
          customerProfileId: parent,
          financialRelationshipId: relationship,
          relationshipType: "PARENT",
        },
      ],
    });
    await assertNoMoney();
  });
  it("records the chosen parent, frozen price and no invented due date without changing attendance or recording money", async () => {
    const input = await command();
    const result = await service.issue(org, actor, enrollment, input);
    const [invoice, agreement, booking, audit, outbox, payments] =
      await Promise.all([
        admin.invoice.findUniqueOrThrow({
          where: { id: result.invoiceId },
          include: { lines: true },
        }),
        admin.enrollmentBillingAgreement.findUniqueOrThrow({
          where: { id: result.agreementId },
        }),
        admin.enrollment.findUniqueOrThrow({ where: { id: enrollment } }),
        admin.auditLogBusiness.findMany({ where: { organizationId: org } }),
        admin.outboxEvent.findMany({ where: { organizationId: org } }),
        admin.payment.count({ where: { organizationId: org } }),
      ]);
    expect(invoice).toMatchObject({
      customerProfileId: parent,
      sourceType: "ENROLLMENT",
      sourceId: enrollment,
      sourceKey: `enrollment:${enrollment}:activation`,
      status: "PENDING",
      dueAt: null,
      paidAt: null,
      currency: "USD",
    });
    expect(invoice.amount.toString()).toBe(initialAmount);
    expect(invoice.lines).toHaveLength(1);
    expect(invoice.lines[0]!.lineTotal.toString()).toBe(initialAmount);
    expect(agreement).toMatchObject({
      studentCustomerProfileId: student,
      payerCustomerProfileId: parent,
      financialRelationshipId: relationship,
      recordedByUserId: actor,
      confirmationSource: "STAFF_RECORDED",
      dueAt: null,
      quoteHash: input.quoteHash,
    });
    expect(agreement.snapshot).toMatchObject({
      amount: "100.0200",
      currency: "USD",
      payerName: "STUVIN Billing Parent",
      confirmationSource: "STAFF_RECORDED",
    });
    expect(booking.status).toBe("ATTENDED");
    expect(payments).toBe(0);
    expect(audit).toHaveLength(1);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.payload).toMatchObject({
      amount: "100.0200",
      currency: "USD",
      invoiceId: invoice.id,
    });
  });
  it("requires an explicit self payer and preserves the chosen overdue date", async () => {
    const input = await command({
      payerCustomerProfileId: student,
      financialRelationshipId: null,
      dueAt: "2025-01-02T03:04:05.123456Z",
    });
    const result = await service.issue(org, actor, enrollment, input);
    const invoice = await admin.invoice.findUniqueOrThrow({
      where: { id: result.invoiceId },
    });
    expect(invoice.customerProfileId).toBe(student);
    expect(invoice.dueAt?.toISOString()).toBe("2025-01-02T03:04:05.123Z");
  });
  it("uses one durable command under eight concurrent retries and across separate client connections", async () => {
    const input = await command();
    const services = [service, new EnrollmentBillingService(independentApp)];
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        services[index % 2]!.issue(org, actor, enrollment, input),
      ),
    );
    const results = outcomes.map((outcome) => {
      if (outcome.status === "rejected") throw outcome.reason;
      return outcome.value;
    });
    expect(new Set(results.map((result) => result.invoiceId)).size).toBe(1);
    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(await admin.invoice.count({ where: { organizationId: org } })).toBe(
      1,
    );
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(1);
    expect(
      await admin.auditLogBusiness.count({ where: { organizationId: org } }),
    ).toBe(1);
  });
  it("rejects a changed intent or actor but returns the original confirmation after the relationship ends", async () => {
    const input = await command();
    const result = await service.issue(org, actor, enrollment, input);
    await expect(
      service.issue(org, actor, enrollment, {
        ...input,
        confirmationNote: "Different payer instructions were recorded.",
      }),
    ).rejects.toMatchObject({ code: "BILLING_COMMAND_CONFLICT", status: 409 });
    await expect(
      service.issue(org, otherActor, enrollment, input),
    ).rejects.toMatchObject({ code: "BILLING_COMMAND_CONFLICT", status: 409 });
    await admin.customerRelationship.update({
      where: { id: relationship },
      data: { status: "ENDED", endDate: new Date() },
    });
    expect(await service.issue(org, actor, enrollment, input)).toMatchObject({
      invoiceId: result.invoiceId,
      replayed: true,
    });
  });
  it("rejects a stale pricing quote atomically", async () => {
    const input = await command();
    await admin.enrollment.update({
      where: { id: enrollment },
      data: { enrollmentFeeAmountSnapshot: "200.03" },
    });
    await expect(
      service.issue(org, actor, enrollment, input),
    ).rejects.toMatchObject({ code: "BILLING_QUOTE_CHANGED" });
    await assertNoMoney();
  });
  it("rejects an expired, non-financial or cross-tenant payer without assuming the student pays", async () => {
    await admin.customerRelationship.update({
      where: { id: relationship },
      data: { endDate: new Date("2020-01-02") },
    });
    await expect(
      service.quote(org, actor, enrollment, selection()),
    ).rejects.toMatchObject({ code: "BILLING_PAYER_INVALID" });
    await admin.customerRelationship.update({
      where: { id: relationship },
      data: { endDate: null, isFinancialContact: false },
    });
    await expect(
      service.quote(org, actor, enrollment, selection()),
    ).rejects.toMatchObject({ code: "BILLING_PAYER_INVALID" });
    await expect(
      service.quote(
        org,
        actor,
        enrollment,
        selection({ payerCustomerProfileId: outsider }),
      ),
    ).rejects.toMatchObject({ code: "BILLING_PAYER_INVALID" });
    await expect(service.options(foreign, enrollment)).rejects.toMatchObject({
      code: "ENROLLMENT_NOT_FOUND",
      status: 404,
    });
    await assertNoMoney();
  });
  it("rejects unknown pricing lineage and missing snapshots instead of using live class pricing", async () => {
    await admin.enrollment.update({
      where: { id: enrollment },
      data: { pricingSourceId: null },
    });
    await expect(service.options(org, enrollment)).rejects.toMatchObject({
      code: "BILLING_PRICING_SOURCE_UNPROVEN",
    });
    await admin.enrollment.update({
      where: { id: enrollment },
      data: { enrollmentFeeAmountSnapshot: null },
    });
    await expect(service.options(org, enrollment)).rejects.toMatchObject({
      code: "BILLING_REVIEW_REQUIRED",
    });
    await assertNoMoney();
  });
  it("refuses new precision-invalid amounts before opening the payment transaction", async () => {
    const input = await command();
    await expect(
      service.issue(org, actor, enrollment, { ...input, amount: "0.0001" }),
    ).rejects.toMatchObject({ code: "BILLING_PRICE_INVALID", status: 400 });
    await assertNoMoney();
  });
  it("rolls back invoice, lines, agreement and outbox when the audit fails, then safely retries the same command", async () => {
    const input = await command();
    await owner.$executeRawUnsafe(
      `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${org}' AND NEW.action='ENROLLMENT_BILLING_RECORDED' THEN RAISE EXCEPTION 'Declared billing audit fault'; END IF; RETURN NEW; END $$`,
    );
    await owner.$executeRawUnsafe(
      `CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
    );
    try {
      await expect(
        service.issue(org, actor, enrollment, input),
      ).rejects.toThrow("Declared billing audit fault");
    } finally {
      await dropFault();
    }
    await assertNoMoney();
    const result = await service.issue(org, actor, enrollment, input);
    expect(result.replayed).toBe(false);
    expect(
      await admin.invoiceLine.count({ where: { invoiceId: result.invoiceId } }),
    ).toBe(1);
  });
  it("keeps recorded terms and invoice payer/price immutable under actual database grants and triggers", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.enrollmentBillingAgreement.update({
            where: { id: result.agreementId },
            data: {
              confirmationNote: "Attempt to rewrite the recorded instructions.",
            },
          }),
        app,
      ),
    ).rejects.toThrow();
    await expect(
      owner.enrollmentBillingAgreement.update({
        where: { id: result.agreementId },
        data: { snapshot: { replaced: true } },
      }),
    ).rejects.toThrow("Recorded enrollment billing instructions are immutable");
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.enrollmentBillingAgreement.delete({
            where: { id: result.agreementId },
          }),
        app,
      ),
    ).rejects.toThrow();
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.invoice.update({
            where: { id: result.invoiceId },
            data: { amount: "1" },
          }),
        app,
      ),
    ).rejects.toThrow(
      "Agreed invoice identity, payer and pricing are immutable",
    );
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.invoice.update({
            where: { id: result.invoiceId },
            data: { customerProfileId: student },
          }),
        app,
      ),
    ).rejects.toThrow(
      "Agreed invoice identity, payer and pricing are immutable",
    );
    const own = await createTenantDb(
      org,
      admin,
    ).enrollmentBillingAgreement.findMany();
    expect(own.map((row) => row.id)).toEqual([result.agreementId]);
    expect(
      await withTenantContext(
        foreign,
        (tx) => tx.enrollmentBillingAgreement.findMany(),
        app,
      ),
    ).toEqual([]);
    expect(
      (
        await admin.invoice.findUniqueOrThrow({
          where: { id: result.invoiceId },
        })
      ).amount.toString(),
    ).toBe(initialAmount);
  });
  it("enforces billing field constraints on direct database inserts", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const stored = await admin.enrollmentBillingAgreement.findUniqueOrThrow({
      where: { id: result.agreementId },
    });
    await admin.enrollmentBillingAgreement.delete({ where: { id: stored.id } });
    const data = {
      ...stored,
      snapshot: stored.snapshot as Prisma.InputJsonObject,
    };
    await expect(
      owner.enrollmentBillingAgreement.create({
        data: { ...data, quoteHash: "not-a-hash" },
      }),
    ).rejects.toThrow("enrollment_billing_fields");
    await expect(
      owner.enrollmentBillingAgreement.create({
        data: { ...data, confirmationSource: "CUSTOMER_SIGNED" },
      }),
    ).rejects.toThrow("enrollment_billing_fields");
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(0);
    await owner.enrollmentBillingAgreement.create({ data });
  });
  it("rejects mismatched or incomplete immutable snapshots at the database boundary", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const stored = await admin.enrollmentBillingAgreement.findUniqueOrThrow({
      where: { id: result.agreementId },
    });
    await admin.enrollmentBillingAgreement.delete({ where: { id: stored.id } });
    const snapshot = stored.snapshot as Prisma.InputJsonObject;
    const missingDeadline = { ...snapshot };
    delete missingDeadline.dueAt;
    for (const invalid of [
      { ...snapshot, amount: "100.0300" },
      missingDeadline,
    ]) {
      await expect(
        owner.enrollmentBillingAgreement.create({
          data: { ...stored, snapshot: invalid },
        }),
      ).rejects.toThrow("enrollment_billing_snapshot");
    }
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(0);
    await owner.enrollmentBillingAgreement.create({
      data: { ...stored, snapshot },
    });
  });
  it("prevents app and schema-owner writers from adding, rewriting or deleting agreed invoice lines", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const line = await admin.invoiceLine.findFirstOrThrow({
      where: { invoiceId: result.invoiceId },
    });
    const results = await Promise.allSettled([
      withTenantContext(
        org,
        (tx) =>
          tx.invoiceLine.update({
            where: { id: line.id },
            data: { lineTotal: "1" },
          }),
        app,
      ),
      withTenantContext(
        org,
        (tx) => tx.invoiceLine.delete({ where: { id: line.id } }),
        app,
      ),
      withTenantContext(
        org,
        (tx) => tx.invoiceLine.create({ data: { ...line, id: randomUUID() } }),
        app,
      ),
      owner.invoiceLine.update({
        where: { id: line.id },
        data: { description: "Attempt to rewrite agreed line" },
      }),
    ]);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      if (result.status === "rejected")
        expect(String(result.reason)).toContain(
          "Agreed invoice lines are immutable",
        );
    }
    expect(
      await admin.invoiceLine.findMany({
        where: { invoiceId: result.invoiceId },
      }),
    ).toEqual([line]);
  });
  it("rejects agreement insertion when the invoice line does not match its exact frozen total", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const agreement = await admin.enrollmentBillingAgreement.findUniqueOrThrow({
      where: { id: result.agreementId },
    });
    const line = await admin.invoiceLine.findFirstOrThrow({
      where: { invoiceId: result.invoiceId },
    });
    await admin.enrollmentBillingAgreement.delete({
      where: { id: agreement.id },
    });
    await owner.invoiceLine.update({
      where: { id: line.id },
      data: { lineTotal: "99" },
    });
    const data = {
      ...agreement,
      snapshot: agreement.snapshot as Prisma.InputJsonObject,
    };
    await expect(
      owner.enrollmentBillingAgreement.create({ data }),
    ).rejects.toThrow(
      "Billing agreement requires one exact enrollment invoice line",
    );
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(0);
    await owner.invoiceLine.update({
      where: { id: line.id },
      data: { lineTotal: line.lineTotal },
    });
    await owner.enrollmentBillingAgreement.create({ data });
  });
  it("still permits the normal invoice-line cascade after the recorded agreement has been removed by platform teardown", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    await admin.enrollmentBillingAgreement.delete({
      where: { id: result.agreementId },
    });
    await admin.invoice.delete({ where: { id: result.invoiceId } });
    expect(
      await admin.invoiceLine.count({ where: { invoiceId: result.invoiceId } }),
    ).toBe(0);
  });
  it("fences a stale Repeatable Read agreement against a concurrent invoice-line rewrite", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const agreement = await admin.enrollmentBillingAgreement.findUniqueOrThrow({
      where: { id: result.agreementId },
    });
    const line = await admin.invoiceLine.findFirstOrThrow({
      where: { invoiceId: result.invoiceId },
    });
    await admin.enrollmentBillingAgreement.delete({
      where: { id: agreement.id },
    });
    let snapshotReady!: () => void, release!: () => void;
    const ready = new Promise<void>((resolve) => {
      snapshotReady = resolve;
    });
    const rewritten = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = independentApp.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${org}, true)`;
        await tx.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } });
        snapshotReady();
        await rewritten;
        return tx.enrollmentBillingAgreement.create({
          data: {
            ...agreement,
            snapshot: agreement.snapshot as Prisma.InputJsonObject,
          },
        });
      },
      { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 20000 },
    );
    const settled = pending.then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
    try {
      await Promise.race([ready, pending]);
      await owner.invoiceLine.update({
        where: { id: line.id },
        data: { lineTotal: "99" },
      });
    } finally {
      release();
      await settled;
    }
    const outcome = await settled;
    expect(outcome.value).toBeNull();
    expect(outcome.error).toMatchObject({ code: "P2034" });
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(0);
    expect(
      (
        await admin.invoiceLine.findUniqueOrThrow({ where: { id: line.id } })
      ).lineTotal.toString(),
    ).toBe("99");
  });
  it("fences a stale Repeatable Read line writer after another connection records the agreement", async () => {
    const result = await service.issue(org, actor, enrollment, await command());
    const agreement = await admin.enrollmentBillingAgreement.findUniqueOrThrow({
      where: { id: result.agreementId },
    });
    const line = await admin.invoiceLine.findFirstOrThrow({
      where: { invoiceId: result.invoiceId },
    });
    await admin.enrollmentBillingAgreement.delete({
      where: { id: agreement.id },
    });
    let snapshotReady!: () => void, release!: () => void;
    const ready = new Promise<void>((resolve) => {
      snapshotReady = resolve;
    });
    const recorded = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = independentApp.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${org}, true)`;
        await tx.invoice.findUniqueOrThrow({ where: { id: result.invoiceId } });
        snapshotReady();
        await recorded;
        return tx.invoiceLine.update({
          where: { id: line.id },
          data: { lineTotal: "99" },
        });
      },
      { isolationLevel: "RepeatableRead", maxWait: 10000, timeout: 20000 },
    );
    const settled = pending.then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
    try {
      await Promise.race([ready, pending]);
      await owner.enrollmentBillingAgreement.create({
        data: {
          ...agreement,
          snapshot: agreement.snapshot as Prisma.InputJsonObject,
        },
      });
    } finally {
      release();
      await settled;
    }
    const outcome = await settled;
    expect(outcome.value).toBeNull();
    expect(outcome.error).toMatchObject({ code: "P2034" });
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(1);
    expect(
      (
        await admin.invoiceLine.findUniqueOrThrow({ where: { id: line.id } })
      ).lineTotal.toString(),
    ).toBe("100.02");
  });
  it("preserves an exact invoice beyond the JavaScript integer precision range", async () => {
    await admin.enrollment.update({
      where: { id: enrollment },
      data: { enrollmentFeeAmountSnapshot: "900719925474099.12" },
    });
    const input = await command();
    expect(input.amount).toBe("900719925474099.1200");
    const result = await service.issue(org, actor, enrollment, input);
    expect(result.amount).toBe("900719925474099.1200");
    expect(
      (
        await admin.invoice.findUniqueOrThrow({
          where: { id: result.invoiceId },
        })
      ).amount.toString(),
    ).toBe("900719925474099.12");
  });
  it("creates one obligation when two staff members confirm different commands for the same enrollment", async () => {
    const first = await command();
    const chosen = selection();
    const quote = await service.quote(org, otherActor, enrollment, chosen);
    const second = {
      ...chosen,
      amount: quote.amount,
      currency: quote.currency,
      quoteHash: quote.quoteHash,
      commandKey: randomUUID(),
      confirmed: true as const,
    };
    const outcomes = await Promise.allSettled([
      service.issue(org, actor, enrollment, first),
      new EnrollmentBillingService(independentApp).issue(
        org,
        otherActor,
        enrollment,
        second,
      ),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      outcomes.filter((outcome) => outcome.status === "rejected"),
    ).toHaveLength(1);
    expect(await admin.invoice.count({ where: { organizationId: org } })).toBe(
      1,
    );
    expect(
      await admin.enrollmentBillingAgreement.count({
        where: { organizationId: org },
      }),
    ).toBe(1);
  });
});
