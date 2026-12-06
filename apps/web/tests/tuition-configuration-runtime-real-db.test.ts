import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, describe, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";
import { drainedTest } from "./helpers/drained-test";
import { studioScopeHeaders } from "../lib/studio-scope-contract";
const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
// The framework request context is supplied here; auth, RBAC, RLS and financial services are real.
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
import { GET as assignable } from "../app/api/tuition-ledgers/assignable-classes/route";
import { GET as list, POST as create } from "../app/api/tuition-ledgers/route";
import {
  GET as get,
  PUT as update,
  DELETE as archive,
} from "../app/api/tuition-ledgers/[id]/route";

describe("Tuition configuration APIs with real sessions, current permissions and PostgreSQL", () => {
  const { it, track, drain, afterPending } = drainedTest();
  const fixture = customerFixture(),
    foreign = customerFixture(),
    f = fixture.state,
    db = f.db;
  const scope = { organizationId: f.organizationId },
    roleId = `tuition_configuration_role_${f.organizationId}`;
  let foreignLedger = "";
  const assignmentIds = new Set<string>();
  const configuration = {
    name: "STUVIN Tuition API",
    description: null,
    currency: "USD",
    onlyAllowBookingsViaTuitionLedger: false,
    totalTuitionPriceCap: null,
    registrationFeePerChild: "100.02",
    maxRegistrationFeePerParent: "200.04",
    registrationFeeTiming: "AT_CHECKOUT",
    noRegistrationFeeIntervalDays: 180,
    installments: [],
    discounts: [],
  };
  const command = () => ({
    commandKey: randomUUID(),
    configuration,
    assignedClassScheduleIds: [],
  });
  const role = async (permissions: string[]) =>
    db.organization.update({
      where: { id: f.organizationId },
      data: {
        settings: {
          customRoles: [
            {
              id: roleId,
              name: "STUVIN Tuition Configuration Role",
              permissions,
            },
          ],
        },
      },
    });
  async function clear() {
    if (!isolatedCustomerFixtureEnabled)
      throw new Error("Use an isolated local clone");
    await db.$transaction([
      db.tuitionConfigurationRevision.deleteMany({ where: scope }),
      db.tuitionLedger.deleteMany({ where: scope }),
      db.classSchedule.deleteMany({
        where: { ...scope, id: { in: [...assignmentIds] } },
      }),
      db.auditLogBusiness.deleteMany({ where: scope }),
      db.outboxEvent.deleteMany({ where: scope }),
      db.appActivation.deleteMany({
        where: { ...scope, appId: { in: ["app-classes", "app-tuitions"] } },
      }),
    ]);
  }
  beforeAll(() =>
    track(
      (async () => {
        if (!isolatedCustomerFixtureEnabled)
          throw new Error("Use an isolated local clone");
        await fixture.setup();
        await foreign.setup();
        await db.membership.create({
          data: {
            ...scope,
            userId: f.userId,
            role: "ADMIN",
            customRoleId: roleId,
          },
        });
        foreignLedger = (
          await db.tuitionLedger.create({
            data: {
              organizationId: foreign.state.organizationId,
              name: "STUVIN Foreign Tuition",
            },
          })
        ).id;
      })(),
    ),
  );
  beforeEach(() =>
    afterPending(async () => {
      await clear();
      await role(["class.read", "class.write"]);
      await db.appActivation.create({
        data: { ...scope, appId: "app-tuitions", activatedBy: f.userId },
      });
    }),
  );
  afterAll(async () => {
    await drain();
    await clear();
    await db.tuitionLedger.deleteMany({
      where: {
        id: foreignLedger,
        organizationId: foreign.state.organizationId,
      },
    });
    await fixture.cleanup();
    await foreign.cleanup();
  });
  async function call(
    method: "GET" | "POST" | "PUT" | "DELETE",
    input?: unknown,
    options: {
      assignable?: boolean;
      query?: Record<string, string>;
      id?: string;
      cookie?: string;
      origin?: string;
      raw?: string;
      expectedOrganizationId?: string;
      expectedViewerUserId?: string;
    } = {},
  ) {
    const headers = new Headers({
      cookie: options.cookie ?? f.cookie,
      "x-org-id": f.organizationId,
      origin: options.origin ?? "http://localhost:4000",
      "content-type": "application/json",
      ...studioScopeHeaders({
        organizationId: options.expectedOrganizationId ?? f.organizationId,
        viewerUserId: options.expectedViewerUserId ?? f.userId,
      }),
    });
    const req = new NextRequest(
      `http://localhost:4000/api/tuition-ledgers${options.assignable ? "/assignable-classes" : options.id ? `/${options.id}` : ""}?${new URLSearchParams(options.query)}`,
      {
        method,
        headers,
        ...(method === "GET"
          ? {}
          : { body: options.raw ?? JSON.stringify(input) }),
      },
    );
    return context.run(headers, () =>
      method === "GET"
        ? options.assignable
          ? assignable(req)
          : options.id
            ? get(req, { params: Promise.resolve({ id: options.id }) })
            : list(req)
        : method === "POST"
          ? create(req)
          : method === "PUT"
            ? update(req, { params: Promise.resolve({ id: options.id! }) })
            : archive(req, { params: Promise.resolve({ id: options.id! }) }),
    );
  }
  it("requires an actual session and current write permission and returns private responses", async () => {
    expect((await call("GET", undefined, { cookie: "" })).status).toBe(401);
    await role(["class.read"]);
    const denied = await call("POST", command());
    expect(denied.status).toBe(403);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      0,
    );
    expect((await call("GET")).status).toBe(200);
  });
  it("creates and replays the exact configuration once, then preserves omitted fields on update", async () => {
    const input = command(),
      first = await call("POST", input);
    expect(first.status).toBe(201);
    const ack = await first.json();
    expect(ack).toMatchObject({
      success: true,
      operation: "CREATE",
      commandKey: input.commandKey,
      configurationVersion: 1,
      replayed: false,
    });
    expect(await (await call("POST", input)).json()).toMatchObject({
      id: ack.id,
      revisionId: ack.revisionId,
      replayed: true,
    });
    const changed = await call(
      "PUT",
      {
        commandKey: randomUUID(),
        expectedVersion: 1,
        changes: { name: "STUVIN Renamed API" },
      },
      { id: ack.id },
    );
    expect(changed.status).toBe(200);
    const details = await (await call("GET", undefined, { id: ack.id })).json();
    expect(details.data).toMatchObject({
      name: "STUVIN Renamed API",
      registrationFeeTiming: "AT_CHECKOUT",
      registrationFeePerChild: "100.0200",
      configurationVersion: 2,
    });
    expect(details.data).not.toHaveProperty("entries");
    const stale = await call(
      "PUT",
      {
        commandKey: randomUUID(),
        expectedVersion: 1,
        changes: { name: "Stale" },
      },
      { id: ack.id },
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      code: "TUITION_CONFIGURATION_CHANGED",
      commandRejected: true,
    });
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      2,
    );
    expect(await db.invoice.count({ where: scope })).toBe(0);
    expect(await db.payment.count({ where: scope })).toBe(0);
  });
  it("rejects cross-origin requests, numeric money, malformed or oversized bodies without mutation", async () => {
    expect(
      (await call("POST", command(), { origin: "https://other.invalid" }))
        .status,
    ).toBe(403);
    expect(
      (
        await call("POST", {
          ...command(),
          configuration: { ...configuration, registrationFeePerChild: 100.02 },
        })
      ).status,
    ).toBe(400);
    expect((await call("POST", undefined, { raw: "{" })).status).toBe(400);
    const oversized = await call("POST", undefined, { raw: " ".repeat(65537) });
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({
      code: "TUITION_BODY_TOO_LARGE",
      commandRejected: true,
    });
    expect(await db.tuitionLedger.count({ where: scope })).toBe(0);
  });
  it("measures the wire limit in UTF-8 bytes and returns explicit non-commit evidence for a schema-valid oversized command", async () => {
    const input = command();
    const text = JSON.stringify({
      ...input,
      configuration: {
        ...input.configuration,
        description: "漢".repeat(10000),
      },
      assignedClassScheduleIds: Array.from(
        { length: 200 },
        (_, index) => String(index).padStart(4, "0") + "x".repeat(196),
      ),
    });
    expect(text.length).toBeLessThan(64 * 1024);
    expect(new TextEncoder().encode(text).byteLength).toBeGreaterThan(
      64 * 1024,
    );
    const response = await call("POST", undefined, { raw: text });
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      code: "TUITION_BODY_TOO_LARGE",
      commandRejected: true,
    });
    expect(await db.tuitionLedger.count({ where: scope })).toBe(0);
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      0,
    );
    expect(await db.auditLogBusiness.count({ where: scope })).toBe(0);
    expect(await db.outboxEvent.count({ where: scope })).toBe(0);
  });
  it("denies foreign configuration IDs and honors explicit Tuitions deactivation", async () => {
    expect((await call("GET", undefined, { id: foreignLedger })).status).toBe(
      404,
    );
    expect(
      (
        await call(
          "PUT",
          {
            commandKey: randomUUID(),
            expectedVersion: 0,
            changes: { name: "Forged" },
          },
          { id: foreignLedger },
        )
      ).status,
    ).toBe(404);
    await db.appActivation.update({
      where: { organizationId_appId: { ...scope, appId: "app-tuitions" } },
      data: {
        deactivatedAt: new Date(),
      },
    });
    expect((await call("POST", command())).status).toBe(403);
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      0,
    );
  });
  it("keeps Tuitions configuration available when the separate Classes app is disabled", async () => {
    await db.appActivation.create({
      data: {
        ...scope,
        appId: "app-classes",
        activatedBy: f.userId,
        deactivatedAt: new Date(),
      },
    });
    await role(["finance.read", "finance.write"]);
    expect((await call("GET")).status).toBe(200);
    expect((await call("POST", command())).status).toBe(201);
    expect(await db.invoice.count({ where: scope })).toBe(0);
    expect(await db.payment.count({ where: scope })).toBe(0);
  });
  it("does not create a configuration in the resolved studio after the client studio or actor changes", async () => {
    for (const options of [
      { expectedOrganizationId: foreign.state.organizationId },
      { expectedViewerUserId: f.outsiderId },
    ]) {
      const response = await call("POST", command(), options);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "STUDIO_CONTEXT_CHANGED",
        commandRejected: false,
      });
    }
    expect(await db.tuitionLedger.count({ where: scope })).toBe(0);
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      0,
    );
  });
  it("supports finance write access and archives only with a matching durable command", async () => {
    await role(["finance.read", "finance.write"]);
    const ack = await (await call("POST", command())).json();
    const input = { commandKey: randomUUID(), expectedVersion: 1 };
    const archived = await call("DELETE", input, { id: ack.id });
    expect(archived.status).toBe(200);
    expect(await archived.json()).toMatchObject({
      operation: "ARCHIVE",
      configurationVersion: 2,
    });
    expect(
      await (await call("DELETE", input, { id: ack.id })).json(),
    ).toMatchObject({
      operation: "ARCHIVE",
      configurationVersion: 2,
      replayed: true,
    });
    const result = await (await call("GET")).json();
    expect(result).toMatchObject({
      viewerUserId: f.userId,
      organizationId: f.organizationId,
      total: 0,
      data: [],
    });
  });
  it("pages only available Course/Semester rows in the current studio and enforces current read authority", async () => {
    const prefix = `tuition_assignment_api_${f.organizationId}_`;
    const data = Array.from({ length: 26 }, (_, index) => ({
      id: `${prefix}${String(index).padStart(3, "0")}`,
      organizationId: f.organizationId,
      name: `STUVIN Assignment Option ${index}`,
      classType: index % 2 ? "SEMESTER" : "COURSE",
      startAt: new Date("2027-01-01T00:00:00Z"),
      endAt: new Date("2027-01-01T01:00:00Z"),
      maxCapacity: 3,
    }));
    const otherLedgerResponse = await call("POST", command());
    expect(otherLedgerResponse.status).toBe(201);
    const otherLedgerId: string = (await otherLedgerResponse.json()).id;
    const hidden = [
      { ...data[0]!, id: `${prefix}private`, classType: "PRIVATE_CLASS" },
      { ...data[0]!, id: `${prefix}cancelled`, status: "CANCELLED" as const },
      { ...data[0]!, id: `${prefix}deleted`, deletedAt: new Date() },
      { ...data[0]!, id: `${prefix}assigned`, tuitionLedgerId: otherLedgerId },
    ];
    for (const row of [...data, ...hidden]) assignmentIds.add(row.id);
    await db.classSchedule.createMany({ data: [...data, ...hidden] });
    const foreignClass = await db.classSchedule.create({
      data: {
        ...data[0]!,
        id: `${prefix}foreign`,
        organizationId: foreign.state.organizationId,
      },
    });
    expect(foreignClass.organizationId).toBe(foreign.state.organizationId);
    const first = await call("GET", undefined, { assignable: true });
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const page = await first.json();
    expect(page).toMatchObject({
      organizationId: f.organizationId,
      viewerUserId: f.userId,
    });
    expect(page.data.map((row: { id: string }) => row.id)).toEqual(
      data.slice(0, 25).map((row) => row.id),
    );
    const next = await (
      await call("GET", undefined, {
        assignable: true,
        query: { cursor: page.nextCursor },
      })
    ).json();
    expect(next).toMatchObject({
      nextCursor: null,
      data: [{ id: data[25]!.id, classType: "SEMESTER" }],
    });
    const searched = await (
      await call("GET", undefined, {
        assignable: true,
        query: { search: "option 25" },
      })
    ).json();
    expect(searched.data).toEqual([
      { id: data[25]!.id, name: data[25]!.name, classType: "SEMESTER" },
    ]);
    const editing = await (
      await call("GET", undefined, {
        assignable: true,
        query: { ledgerId: otherLedgerId },
      })
    ).json();
    const editingNext = await (
      await call("GET", undefined, {
        assignable: true,
        query: { ledgerId: otherLedgerId, cursor: editing.nextCursor },
      })
    ).json();
    expect(
      [...editing.data, ...editingNext.data].map(
        (row: { id: string }) => row.id,
      ),
    ).toContain(hidden[3]!.id);
    expect(
      (
        await call("GET", undefined, {
          assignable: true,
          query: { ledgerId: foreignLedger },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call("GET", undefined, {
          assignable: true,
          query: { search: "x".repeat(101) },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call("GET", undefined, { assignable: true, cookie: "" })).status,
    ).toBe(401);
    await role([]);
    expect((await call("GET", undefined, { assignable: true })).status).toBe(
      403,
    );
    await role(["finance.read"]);
    expect((await call("GET", undefined, { assignable: true })).status).toBe(
      200,
    );
    await db.appActivation.update({
      where: { organizationId_appId: { ...scope, appId: "app-tuitions" } },
      data: { deactivatedAt: new Date() },
    });
    expect((await call("GET", undefined, { assignable: true })).status).toBe(
      403,
    );
  });
  it("rejects a new Private Class assignment without creating revisions or changing capacity", async () => {
    const row = {
      id: `tuition_assignment_api_${randomUUID()}`,
      ...scope,
      name: "STUVIN Private Three",
      classType: "PRIVATE_CLASS",
      maxCapacity: 3,
      startAt: new Date("2027-01-01T00:00:00Z"),
      endAt: new Date("2027-01-01T01:00:00Z"),
    };
    assignmentIds.add(row.id);
    await db.classSchedule.create({ data: row });
    const response = await call("POST", {
      ...command(),
      assignedClassScheduleIds: [row.id],
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "TUITION_CLASS_KIND_UNSUPPORTED",
      commandRejected: true,
    });
    expect(await db.tuitionLedger.count({ where: scope })).toBe(0);
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      0,
    );
    expect(await db.auditLogBusiness.count({ where: scope })).toBe(0);
    expect(
      await db.classSchedule.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({
      tuitionLedgerId: null,
      classType: "PRIVATE_CLASS",
      maxCapacity: 3,
    });
  });
  it("allows only one concurrent command to claim the same Course with one revision and no customer debt", async () => {
    const row = {
      id: `tuition_assignment_api_${randomUUID()}`,
      ...scope,
      name: "STUVIN Concurrent Course",
      classType: "COURSE",
      maxCapacity: 3,
      startAt: new Date("2027-01-01T00:00:00Z"),
      endAt: new Date("2027-01-01T01:00:00Z"),
    };
    assignmentIds.add(row.id);
    await db.classSchedule.create({ data: row });
    const responses = await Promise.all(
      [0, 1].map(() =>
        call("POST", { ...command(), assignedClassScheduleIds: [row.id] }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const rejected = responses.find((response) => response.status === 409)!;
    expect(await rejected.json()).toMatchObject({
      code: "TUITION_CLASS_ALREADY_ASSIGNED",
      commandRejected: true,
    });
    const ack = await responses
      .find((response) => response.status === 201)!
      .json();
    expect(
      await db.classSchedule.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({ tuitionLedgerId: ack.id });
    const revision = await db.tuitionConfigurationRevision.findUniqueOrThrow({
      where: { id: ack.revisionId },
    });
    expect(revision.snapshot).toMatchObject({
      assignedClassScheduleIds: [row.id],
    });
    expect(await db.tuitionLedger.count({ where: scope })).toBe(1);
    expect(await db.tuitionConfigurationRevision.count({ where: scope })).toBe(
      1,
    );
    expect(await db.auditLogBusiness.count({ where: scope })).toBe(1);
    expect(await db.outboxEvent.count({ where: scope })).toBe(1);
    expect(await db.invoice.count({ where: scope })).toBe(0);
    expect(await db.payment.count({ where: scope })).toBe(0);
  });
});
