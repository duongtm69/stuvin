import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, describe, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";
import { drainedTest } from "./helpers/drained-test";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
import {
  GET as options,
  POST as issue,
} from "../app/api/classes/tuition/[id]/invoice/route";
import { POST as quote } from "../app/api/classes/tuition/[id]/invoice/quote/route";
import { GET as roster } from "../app/api/classes/tuition/route";

describe("Enrollment billing routes through actual cookies, permissions, tenant RLS and invoice persistence", () => {
  const { it, track, drain } = drainedTest();
  const fixture = customerFixture(),
    foreign = customerFixture(),
    f = fixture.state,
    db = f.db;
  const roleId = `billing_role_${f.organizationId}`;
  let enrollmentId = "",
    foreignEnrollmentId = "",
    payerId = "",
    relationshipId = "";
  let setup: Promise<void> | undefined;
  const scope = { organizationId: f.organizationId };
  async function role(permissions: string[]) {
    await db.organization.update({
      where: { id: f.organizationId },
      data: {
        settings: {
          customRoles: [
            { id: roleId, name: "STUVIN Billing Role", permissions },
          ],
        },
      },
    });
  }
  async function clear() {
    await db.$transaction([
      db.enrollmentBillingAgreement.deleteMany({ where: scope }),
      db.invoiceLine.deleteMany({ where: { invoice: scope } }),
      db.invoice.deleteMany({ where: scope }),
      db.outboxEvent.deleteMany({ where: scope }),
      db.auditLogBusiness.deleteMany({ where: scope }),
    ]);
  }
  async function seed() {
    if (!isolatedCustomerFixtureEnabled)
      throw new Error(
        "Billing route fixtures require isolated local PostgreSQL roles",
      );
    await fixture.setup();
    await foreign.setup();
    foreignEnrollmentId = (
      await db.enrollment.findFirstOrThrow({
        where: {
          organizationId: foreign.state.organizationId,
          customerProfileId: foreign.state.customerId,
          classScheduleId: foreign.state.scheduleId,
          classSessionId: foreign.state.sessionId,
        },
      })
    ).id;
    await role(["finance.read", "finance.write"]);
    await db.membership.create({
      data: {
        organizationId: f.organizationId,
        userId: f.userId,
        role: "ADMIN",
        customRoleId: roleId,
      },
    });
    payerId = (
      await db.customerProfile.create({
        data: {
          organizationId: f.organizationId,
          fullName: "STUVIN Route Payer",
        },
      })
    ).id;
    relationshipId = (
      await db.customerRelationship.create({
        data: {
          organizationId: f.organizationId,
          customerId: payerId,
          relatedCustomerId: f.customerId,
          relationshipType: "GUARDIAN",
          isFinancialContact: true,
          effectiveDate: new Date("2020-01-01"),
        },
      })
    ).id;
    enrollmentId = (
      await db.enrollment.findFirstOrThrow({
        where: {
          organizationId: f.organizationId,
          customerProfileId: f.customerId,
          classScheduleId: f.scheduleId,
          classSessionId: f.sessionId,
        },
      })
    ).id;
    await db.enrollment.update({
      where: { id: enrollmentId },
      data: {
        enrollmentFeeAmountSnapshot: "100.02",
        enrollmentFeeCurrencySnapshot: "USD",
        pricingSourceType: "CLASS_SCHEDULE",
        pricingSourceId: f.scheduleId,
      },
    });
  }
  beforeAll(() => {
    setup = seed();
    return setup;
  });
  beforeEach(async () => {
    await drain();
    return track(
      (async () => {
        await clear();
        await role(["finance.read", "finance.write"]);
        await db.appActivation.deleteMany({
          where: { ...scope, appId: "app-classes" },
        });
      })(),
    );
  });
  afterAll(async () => {
    if (setup) await Promise.allSettled([setup]);
    await drain();
    await clear();
    await db.customerRelationship.deleteMany({ where: scope });
    await db.customerProfile.deleteMany({ where: { id: payerId } });
    await fixture.cleanup();
    await foreign.cleanup();
  });
  type Route = typeof options;
  async function call(
    handler: Route,
    body?: unknown,
    overrides: {
      cookie?: string;
      org?: string;
      origin?: string;
      id?: string;
      raw?: string;
    } = {},
  ) {
    const headers = new Headers({
      cookie: overrides.cookie ?? f.cookie,
      "x-org-id": overrides.org ?? f.organizationId,
      origin: overrides.origin ?? "http://localhost:4000",
      "content-type": "application/json",
    });
    const id = overrides.id ?? enrollmentId;
    const request = new NextRequest(
      `http://localhost:4000/api/classes/tuition/${id}/invoice`,
      {
        headers,
        ...(body === undefined && overrides.raw === undefined
          ? {}
          : { method: "POST", body: overrides.raw ?? JSON.stringify(body) }),
      },
    );
    return context.run(headers, () =>
      handler(request, { params: Promise.resolve({ id }) }),
    );
  }
  const selection = () => ({
    payerCustomerProfileId: payerId,
    financialRelationshipId: relationshipId,
    dueAt: null,
    confirmationSource: "STAFF_RECORDED",
    confirmationNote: "The guardian billing instructions have been recorded.",
  });
  async function command() {
    const response = await call(quote, selection());
    expect(response.status).toBe(200);
    const preview = await response.json();
    return {
      ...selection(),
      amount: preview.amount,
      currency: preview.currency,
      quoteHash: preview.quoteHash,
      commandKey: randomUUID(),
      confirmed: true,
    };
  }
  async function none() {
    expect(await db.invoice.count({ where: scope })).toBe(0);
    expect(await db.enrollmentBillingAgreement.count({ where: scope })).toBe(0);
  }

  it("requires actual sign-in and finance.write for options, quote and issuance", async () => {
    expect((await call(options, undefined, { cookie: "" })).status).toBe(401);
    await role(["finance.read"]);
    const responses = await Promise.all([
      call(options),
      call(quote, selection()),
      call(issue, {}),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    await none();
  });
  it("returns only actual billing options, then persists the invoice, payer, audit and same-command replay", async () => {
    const loaded = await call(options);
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({
      enrollmentId,
      amount: "100.0200",
      currency: "USD",
      payers: expect.arrayContaining([
        {
          customerProfileId: payerId,
          fullName: "STUVIN Route Payer",
          financialRelationshipId: relationshipId,
          relationshipType: "GUARDIAN",
        },
      ]),
    });
    const input = await command();
    const first = await call(issue, input);
    expect(first.status).toBe(200);
    const result = await first.json();
    expect(result).toMatchObject({
      enrollmentId,
      payerCustomerProfileId: payerId,
      amount: "100.0200",
      currency: "USD",
      commandKey: input.commandKey,
      quoteHash: input.quoteHash,
      replayed: false,
    });
    const replay = await call(issue, input);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      invoiceId: result.invoiceId,
      agreementId: result.agreementId,
      replayed: true,
    });
    expect(await db.invoice.count({ where: scope })).toBe(1);
    expect(
      await db.auditLogBusiness.count({
        where: { ...scope, action: "ENROLLMENT_BILLING_RECORDED" },
      }),
    ).toBe(1);
    expect(await db.payment.count({ where: scope })).toBe(0);
    expect(
      (await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } }))
        .status,
    ).toBe("BOOKED");
  });
  it("rejects cross-origin, malformed, oversized and forged-field commands before creating an obligation", async () => {
    const responses = await Promise.all([
      call(quote, selection(), { origin: "https://attacker.invalid" }),
      call(issue, {}, { origin: "https://attacker.invalid" }),
      call(issue, undefined, { raw: "{" }),
      call(issue, undefined, { raw: "x".repeat(12 * 1024 + 1) }),
      call(quote, { ...selection(), actorId: foreign.state.userId }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([
      403, 403, 400, 413, 400,
    ]);
    await none();
  });
  it("does not authorize a forged studio header or a payer from another studio", async () => {
    expect(
      (await call(options, undefined, { org: foreign.state.organizationId }))
        .status,
    ).toBe(403);
    const forged = await call(quote, {
      ...selection(),
      payerCustomerProfileId: foreign.state.customerId,
    });
    expect(forged.status).toBe(409);
    expect(await forged.json()).toMatchObject({
      code: "BILLING_PAYER_INVALID",
    });
    expect(
      (await call(options, undefined, { id: foreignEnrollmentId })).status,
    ).toBe(404);
    await none();
  });
  it("honors an explicit Classes app deactivation for every billing operation", async () => {
    await db.appActivation.create({
      data: {
        organizationId: f.organizationId,
        appId: "app-classes",
        activatedBy: f.userId,
        deactivatedAt: new Date(),
      },
    });
    const responses = await Promise.all([
      call(options),
      call(quote, selection()),
      call(issue, {}),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "APP_CLASSES_DISABLED",
      });
    }
    await none();
  });
  it("returns actual viewer identity and billable eligibility in the finance roster", async () => {
    const headers = new Headers({
      cookie: f.cookie,
      "x-org-id": f.organizationId,
    });
    const response = await context.run(headers, () =>
      roster(
        new NextRequest("http://localhost:4000/api/classes/tuition", {
          headers,
        }),
      ),
    );
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.viewerUserId).toBe(f.userId);
    expect(
      result.data.find(
        (row: { enrollmentId: string }) => row.enrollmentId === enrollmentId,
      ),
    ).toMatchObject({
      status: "UNBILLED",
      canIssueInvoice: true,
      canCollect: false,
    });
  });
});
