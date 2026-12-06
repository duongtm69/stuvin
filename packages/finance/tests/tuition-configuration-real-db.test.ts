import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect } from "vitest";
import { PrismaClient, withTenantContext } from "@stuvin/db";
import { TuitionConfigurationService } from "../src/tuition-configuration.service.ts";
import {
  isolatedMemberDatabase,
  memberTestClients,
  memberTestSchemaClient,
} from "./helpers/isolated-member-db.ts";
import { drainedTest } from "./helpers/drained-test.ts";

const configuration = {
  name: "STUVIN Exact Tuition",
  description: null,
  currency: "USD",
  onlyAllowBookingsViaTuitionLedger: false,
  totalTuitionPriceCap: "999999999999999.99",
  registrationFeePerChild: "100.02",
  maxRegistrationFeePerParent: "200.04",
  registrationFeeTiming: "AT_CHECKOUT" as const,
  noRegistrationFeeIntervalDays: 180,
  installments: [
    {
      mode: "AMOUNT" as const,
      dueAt: "2027-01-01T02:15:00.000Z",
      amount: "100.02",
      percentage: null,
    },
  ],
  discounts: [
    {
      category: "NUMBER_OF_CHILDREN" as const,
      minValue: "3",
      discountType: "PERCENTAGE" as const,
      discountValue: "12.34",
    },
  ],
};
describe("Tuition configuration revisions on real PostgreSQL and app role", () => {
  const { it, track, drain, afterPending } = drainedTest();
  const { admin, app } = memberTestClients();
  const schemaOwner = memberTestSchemaClient();
  const independent = new PrismaClient({
    datasourceUrl: process.env.APP_DATABASE_URL!,
  });
  const suffix = randomUUID().replaceAll("-", "");
  const org = `tuition_config_${suffix}`,
    foreign = `${org}_other`,
    actor = `tuition_config_actor_${suffix}`,
    schedule = `tuition_config_class_${suffix}`;
  const authorize = async (
    tx: Parameters<
      ConstructorParameters<typeof TuitionConfigurationService>[1]
    >[0],
  ) => {
    const membership = await tx.membership.findFirst({
      where: { organizationId: org, userId: actor, deletedAt: null },
    });
    if (membership?.role !== "ADMIN")
      throw new Error("Current membership is required");
  };
  const service = new TuitionConfigurationService(app, authorize);
  const second = new TuitionConfigurationService(independent, authorize);
  const create = (assignedClassScheduleIds: string[] = []) =>
    service.create(org, actor, {
      commandKey: randomUUID(),
      configuration,
      assignedClassScheduleIds,
    });
  const count = () =>
    admin.tuitionConfigurationRevision.count({
      where: { organizationId: org },
    });
  async function clear() {
    if (!isolatedMemberDatabase)
      throw new Error("Refusing fixture writes outside the isolated clone");
    await admin.$transaction([
      admin.tuitionConfigurationRevision.deleteMany({
        where: { organizationId: org },
      }),
      admin.tuitionLedger.deleteMany({ where: { organizationId: org } }),
      admin.auditLogBusiness.deleteMany({ where: { organizationId: org } }),
      admin.outboxEvent.deleteMany({ where: { organizationId: org } }),
      admin.membership.updateMany({
        where: { organizationId: org, userId: actor },
        data: { deletedAt: null },
      }),
      admin.user.update({ where: { id: actor }, data: { disabledAt: null } }),
    ]);
  }
  beforeAll(() =>
    track(
      (async () => {
        if (!isolatedMemberDatabase)
          throw new Error(
            "Use a guarded local clone and all three database roles",
          );
        expect(await app.$queryRaw`SELECT current_user`).toEqual([
          { current_user: "stuvin_app" },
        ]);
        await admin.$transaction([
          admin.organization.createMany({
            data: [
              {
                id: org,
                slug: org,
                name: "STUVIN Tuition Fixture",
                currency: "USD",
                timezone: "Australia/Sydney",
              },
              { id: foreign, slug: foreign, name: "STUVIN Foreign Fixture" },
            ],
          }),
          admin.user.create({
            data: {
              id: actor,
              name: "STUVIN Tuition Operator",
              email: `${actor}@example.invalid`,
            },
          }),
          admin.membership.create({
            data: { organizationId: org, userId: actor, role: "ADMIN" },
          }),
          admin.classSchedule.create({
            data: {
              id: schedule,
              organizationId: org,
              name: "STUVIN Tuition Course",
              startAt: new Date("2027-01-01T00:00:00Z"),
              endAt: new Date("2027-01-01T01:00:00Z"),
              maxCapacity: 3,
              classType: "COURSE",
              isPrivate: true,
            },
          }),
        ]);
      })(),
    ),
  );
  beforeEach(() =>
    afterPending(async () => {
      await clear();
      await admin.classSchedule.update({
        where: { id: schedule },
        data: { classType: "COURSE", status: "SCHEDULED", deletedAt: null },
      });
    }),
  );
  afterAll(async () => {
    await drain();
    try {
      if (!isolatedMemberDatabase)
        throw new Error("Refusing cleanup outside isolated clone");
      await clear();
      await admin.$transaction([
        admin.classSchedule.deleteMany({
          where: { id: schedule, organizationId: org },
        }),
        admin.membership.deleteMany({
          where: { organizationId: org, userId: actor },
        }),
        admin.user.deleteMany({ where: { id: actor } }),
        admin.organization.deleteMany({
          where: { id: { in: [org, foreign] } },
        }),
      ]);
    } finally {
      await Promise.all([
        independent.$disconnect(),
        schemaOwner.$disconnect(),
        app.$disconnect(),
        admin.$disconnect(),
      ]);
    }
  });
  it("records exact currency terms, immutable revision, audit and outbox without creating customer debt", async () => {
    const ack = await create([schedule]);
    expect(ack).toMatchObject({
      operation: "CREATE",
      configurationVersion: 1,
      replayed: false,
    });
    const ledger = await service.get(org, actor, ack.id);
    expect(ledger).toMatchObject({
      totalTuitionPriceCap: "999999999999999.9900",
      registrationFeePerChild: "100.0200",
      registrationFeeTiming: "AT_CHECKOUT",
      configurationVersion: 1,
    });
    expect(ledger.installments[0]).toEqual({
      mode: "AMOUNT",
      amount: "100.0200",
      percentage: null,
      dueAt: "2027-01-01T02:15:00.000Z",
    });
    expect(ledger.classSchedules).toEqual([
      {
        id: schedule,
        name: "STUVIN Tuition Course",
        classType: "COURSE",
        status: "SCHEDULED",
        deletedAt: null,
      },
    ]);
    expect(await count()).toBe(1);
    expect(
      await admin.auditLogBusiness.count({ where: { organizationId: org } }),
    ).toBe(1);
    expect(
      await admin.outboxEvent.count({ where: { organizationId: org } }),
    ).toBe(1);
    expect(await admin.invoice.count({ where: { organizationId: org } })).toBe(
      0,
    );
    expect(await admin.payment.count({ where: { organizationId: org } })).toBe(
      0,
    );
    expect(await service.list(org, actor)).toMatchObject({
      organizationId: org,
      viewerUserId: actor,
      timezone: "Australia/Sydney",
      currency: "USD",
      total: 1,
    });
  });
  it("preserves omitted installments, discounts, timing and class assignments when renaming", async () => {
    const created = await create([schedule]);
    const before = await admin.tuitionLedger.findUniqueOrThrow({
      where: { id: created.id },
      include: { installments: true, discounts: true },
    });
    await service.update(org, actor, created.id, {
      commandKey: randomUUID(),
      expectedVersion: 1,
      changes: { name: "STUVIN Renamed Tuition" },
    });
    const after = await admin.tuitionLedger.findUniqueOrThrow({
      where: { id: created.id },
      include: { installments: true, discounts: true },
    });
    expect(after.installments).toEqual(before.installments);
    expect(after.discounts).toEqual(before.discounts);
    expect(after.registrationFeeTiming).toBe("AT_CHECKOUT");
    expect(
      (await service.get(org, actor, created.id)).classSchedules,
    ).toHaveLength(1);
    expect(after.configurationVersion).toBe(2);
  });
  it("clears collections only on explicit empty arrays and archives only after classes are unassigned", async () => {
    const created = await create([schedule]);
    await expect(
      service.archive(org, actor, created.id, {
        commandKey: randomUUID(),
        expectedVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "TUITION_CLASSES_STILL_ASSIGNED" });
    expect(await count()).toBe(1);
    await service.update(org, actor, created.id, {
      commandKey: randomUUID(),
      expectedVersion: 1,
      changes: { installments: [], discounts: [] },
      assignedClassScheduleIds: [],
    });
    const ack = await service.archive(org, actor, created.id, {
      commandKey: randomUUID(),
      expectedVersion: 2,
    });
    expect(ack).toMatchObject({
      operation: "ARCHIVE",
      configurationVersion: 3,
    });
    expect((await service.list(org, actor)).total).toBe(0);
    expect(await count()).toBe(3);
  });
  it("reconciles an identical create command across independent connections exactly once", async () => {
    const command = {
      commandKey: randomUUID(),
      configuration,
      assignedClassScheduleIds: [],
    };
    const results = await Promise.all([
      service.create(org, actor, command),
      second.create(org, actor, command),
    ]);
    expect(new Set(results.map((row) => row.id)).size).toBe(1);
    expect(results.map((row) => row.replayed).sort()).toEqual([false, true]);
    expect(await count()).toBe(1);
    await expect(
      service.create(org, actor, {
        ...command,
        configuration: { ...configuration, name: "Different intent" },
      }),
    ).rejects.toMatchObject({ code: "TUITION_COMMAND_CONFLICT" });
  });
  it("permits exactly one competing update and rejects stale revisions without losing data", async () => {
    const created = await create();
    const results = await Promise.allSettled(
      [service, second].map((writer, index) =>
        writer.update(org, actor, created.id, {
          commandKey: randomUUID(),
          expectedVersion: 1,
          changes: { name: `STUVIN Concurrent ${index}` },
        }),
      ),
    );
    expect(results.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    const failure = results.find((row) => row.status === "rejected");
    expect(failure?.status === "rejected" && failure.reason).toMatchObject({
      code: "TUITION_CONFIGURATION_CHANGED",
    });
    expect(await count()).toBe(2);
    expect(
      (await service.get(org, actor, created.id)).installments,
    ).toHaveLength(1);
  });
  it("rejects invalid precision, impossible dates, foreign classes and disabled actors atomically", async () => {
    for (const input of [
      { ...configuration, currency: "VND" },
      {
        ...configuration,
        installments: [
          { ...configuration.installments[0], dueAt: "2027-02-30T00:00:00Z" },
        ],
      },
    ])
      await expect(
        service.create(org, actor, {
          commandKey: randomUUID(),
          configuration: input,
          assignedClassScheduleIds: [],
        }),
      ).rejects.toThrow();
    await expect(create(["foreign-class"])).rejects.toMatchObject({
      code: "TUITION_CLASS_UNAVAILABLE",
    });
    expect(await count()).toBe(0);
    expect(
      await admin.tuitionLedger.count({ where: { organizationId: org } }),
    ).toBe(0);
    await admin.user.update({
      where: { id: actor },
      data: { disabledAt: new Date() },
    });
    await expect(create()).rejects.toMatchObject({
      code: "TUITION_ACTOR_UNAVAILABLE",
    });
    expect(await count()).toBe(0);
  });
  it("requires current membership even when replaying an already committed command", async () => {
    const command = {
      commandKey: randomUUID(),
      configuration,
      assignedClassScheduleIds: [],
    };
    await service.create(org, actor, command);
    await admin.membership.updateMany({
      where: { organizationId: org, userId: actor },
      data: { deletedAt: new Date() },
    });
    await expect(service.create(org, actor, command)).rejects.toThrow(
      "Current membership",
    );
    expect(await count()).toBe(1);
  });
  it("enforces tenant RLS, composite child ownership and immutable revisions at the native database layer", async () => {
    const created = await create();
    expect(
      await app.tuitionConfigurationRevision.findMany({
        where: { tuitionLedgerId: created.id },
      }),
    ).toEqual([]);
    expect(
      await withTenantContext(
        foreign,
        (tx) =>
          tx.tuitionConfigurationRevision.findMany({
            where: { tuitionLedgerId: created.id },
          }),
        app,
      ),
    ).toEqual([]);
    await expect(
      admin.tuitionConfigurationRevision.update({
        where: { id: created.revisionId },
        data: { payloadHash: "a".repeat(64) },
      }),
    ).rejects.toThrow();
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.tuitionConfigurationRevision.update({
            where: { id: created.revisionId },
            data: { payloadHash: "a".repeat(64) },
          }),
        app,
      ),
    ).rejects.toThrow();
    await expect(
      admin.tuitionLedgerInstallment.create({
        data: {
          organizationId: foreign,
          tuitionLedgerId: created.id,
          installmentNumber: 2,
          dueAt: new Date("2027-02-01T00:00:00Z"),
        },
      }),
    ).rejects.toThrow();
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.tuitionLedgerInstallment.updateMany({
            where: { tuitionLedgerId: created.id },
            data: { amount: "999" },
          }),
        app,
      ),
    ).rejects.toThrow();
    expect(
      (await service.get(org, actor, created.id)).installments[0]?.amount,
    ).toBe("100.0200");
  });
  it("rejects a matching but financially invalid revision constructed by a native writer", async () => {
    const legacy = await admin.tuitionLedger.create({
      data: {
        organizationId: org,
        name: "STUVIN Native Invalid",
        currency: "USD",
        installments: {
          create: {
            installmentNumber: 1,
            allocationMode: "AMOUNT",
            amount: "0.001",
            dueAt: new Date("2027-01-01T00:00:00Z"),
          },
        },
      },
    });
    await expect(
      withTenantContext(
        org,
        async (tx) => {
          await tx.tuitionLedger.update({
            where: { id: legacy.id },
            data: { configurationVersion: 1 },
          });
          await tx.$executeRaw`INSERT INTO public.tuition_configuration_revisions(id,"organizationId","tuitionLedgerId",version,"expectedVersion",operation,"commandKey","payloadHash","intentHash","recordedByUserId",snapshot)
        SELECT ${randomUUID()},${org},${legacy.id},1,0,'UPDATE',${randomUUID()},${"a".repeat(64)},${"b".repeat(64)},${actor},
        jsonb_build_object('schemaVersion',1,'organizationId',${org}::text,'tuitionLedgerId',${legacy.id}::text,'configurationVersion',1,'state','ACTIVE','configuration',public.tuition_config_current(${legacy.id},${org}))`;
        },
        app,
      ),
    ).rejects.toThrow(/Tuition installment allocation/);
    expect(
      (
        await admin.tuitionLedger.findUniqueOrThrow({
          where: { id: legacy.id },
        })
      ).configurationVersion,
    ).toBe(0);
    expect(await count()).toBe(0);
  });
  it("keeps ambiguous legacy allocations unchanged until explicitly corrected and allows faithful archival", async () => {
    const legacy = await admin.tuitionLedger.create({
      data: {
        organizationId: org,
        name: "STUVIN Legacy Terms",
        currency: "USD",
        installments: {
          create: {
            installmentNumber: 1,
            dueAt: new Date("2027-01-01T00:00:00Z"),
          },
        },
      },
    });
    expect(
      (await service.get(org, actor, legacy.id)).installments[0]?.mode,
    ).toBeNull();
    await expect(
      service.update(org, actor, legacy.id, {
        commandKey: randomUUID(),
        expectedVersion: 0,
        changes: { name: "STUVIN Renamed" },
      }),
    ).rejects.toMatchObject({ code: "TUITION_CONFIGURATION_INVALID" });
    expect(await count()).toBe(0);
    const command = { commandKey: randomUUID(), expectedVersion: 0 };
    const archived = await service.archive(org, actor, legacy.id, command);
    expect(archived.configurationVersion).toBe(1);
    expect(await service.archive(org, actor, legacy.id, command)).toMatchObject(
      { replayed: true, revisionId: archived.revisionId },
    );
    const revision = await admin.tuitionConfigurationRevision.findUniqueOrThrow(
      { where: { id: archived.revisionId } },
    );
    expect(revision.snapshot).toMatchObject({
      state: "ARCHIVED",
      configuration: {
        installments: [{ mode: null, amount: null, percentage: null }],
      },
    });
  });
  it("rejects new Private Class assignments atomically and keeps configurable capacity", async () => {
    await admin.classSchedule.update({
      where: { id: schedule },
      data: { classType: "PRIVATE_CLASS" },
    });
    await expect(create([schedule])).rejects.toMatchObject({
      code: "TUITION_CLASS_KIND_UNSUPPORTED",
    });
    expect(await count()).toBe(0);
    expect(
      await admin.tuitionLedger.count({ where: { organizationId: org } }),
    ).toBe(0);
    expect(
      await admin.classSchedule.findUniqueOrThrow({ where: { id: schedule } }),
    ).toMatchObject({
      classType: "PRIVATE_CLASS",
      maxCapacity: 3,
      tuitionLedgerId: null,
    });
  });
  it("preserves an existing legacy assignment when explicitly retaining it in a new immutable configuration revision", async () => {
    const created = await create([schedule]);
    await schemaOwner.$transaction(async (tx) => {
      // Session-local legacy fixture; no global trigger or runtime authorization is bypassed.
      await tx.$executeRawUnsafe(
        "SET LOCAL session_replication_role = 'replica'",
      );
      await tx.classSchedule.update({
        where: { id: schedule },
        data: { classType: "PRIVATE_CLASS" },
      });
    });
    const updated = await service.update(org, actor, created.id, {
      commandKey: randomUUID(),
      expectedVersion: 1,
      changes: { name: "STUVIN Legacy Assignment Review" },
      assignedClassScheduleIds: [schedule],
    });
    expect(updated.configurationVersion).toBe(2);
    expect((await service.get(org, actor, created.id)).classSchedules).toEqual([
      {
        id: schedule,
        name: "STUVIN Tuition Course",
        classType: "PRIVATE_CLASS",
        status: "SCHEDULED",
        deletedAt: null,
      },
    ]);
    expect(
      (
        await admin.tuitionConfigurationRevision.findUniqueOrThrow({
          where: { id: updated.revisionId },
        })
      ).snapshot,
    ).toMatchObject({ assignedClassScheduleIds: [schedule] });
    await service.update(org, actor, created.id, {
      commandKey: randomUUID(),
      expectedVersion: 2,
      changes: { name: "STUVIN Legacy Unassigned" },
      assignedClassScheduleIds: [],
    });
    await expect(
      service.update(org, actor, created.id, {
        commandKey: randomUUID(),
        expectedVersion: 3,
        changes: { name: "STUVIN Rejected Reassignment" },
        assignedClassScheduleIds: [schedule],
      }),
    ).rejects.toMatchObject({ code: "TUITION_CLASS_KIND_UNSUPPORTED" });
    expect(await count()).toBe(3);
  });
  it("keeps a deleted or cancelled assignment visible and retained until explicitly removed", async () => {
    const created = await create([schedule]);
    const deletedAt = new Date("2026-10-20T00:00:00Z");
    await admin.classSchedule.update({
      where: { id: schedule },
      data: { deletedAt, status: "CANCELLED" },
    });
    const semesterId = `${schedule}_semester`;
    try {
      await admin.classSchedule.create({
        data: {
          id: semesterId,
          organizationId: org,
          name: "STUVIN Added Semester",
          classType: "SEMESTER",
          startAt: new Date("2027-01-01T00:00:00Z"),
          endAt: new Date("2027-01-01T01:00:00Z"),
          maxCapacity: 3,
        },
      });
      expect(
        (await service.get(org, actor, created.id)).classSchedules,
      ).toEqual([
        {
          id: schedule,
          name: "STUVIN Tuition Course",
          classType: "COURSE",
          status: "CANCELLED",
          deletedAt,
        },
      ]);
      await service.update(org, actor, created.id, {
        commandKey: randomUUID(),
        expectedVersion: 1,
        changes: { name: "STUVIN Preserve Archived Link" },
        assignedClassScheduleIds: [schedule, semesterId],
      });
      expect(
        await admin.classSchedule.findUniqueOrThrow({
          where: { id: schedule },
        }),
      ).toMatchObject({
        deletedAt,
        status: "CANCELLED",
        tuitionLedgerId: created.id,
      });
      await expect(
        service.archive(org, actor, created.id, {
          commandKey: randomUUID(),
          expectedVersion: 2,
        }),
      ).rejects.toMatchObject({ code: "TUITION_CLASSES_STILL_ASSIGNED" });
      await service.update(org, actor, created.id, {
        commandKey: randomUUID(),
        expectedVersion: 2,
        changes: { name: "STUVIN Remove Archived Link" },
        assignedClassScheduleIds: [semesterId],
      });
      expect(
        await admin.classSchedule.findUniqueOrThrow({
          where: { id: schedule },
        }),
      ).toMatchObject({
        deletedAt,
        status: "CANCELLED",
        tuitionLedgerId: null,
      });
      await expect(
        service.update(org, actor, created.id, {
          commandKey: randomUUID(),
          expectedVersion: 3,
          changes: { name: "STUVIN Reject Deleted Assignment" },
          assignedClassScheduleIds: [schedule, semesterId],
        }),
      ).rejects.toMatchObject({ code: "TUITION_CLASS_UNAVAILABLE" });
      expect(
        (await service.get(org, actor, created.id)).configurationVersion,
      ).toBe(3);
      expect(await count()).toBe(3);
    } finally {
      await admin.classSchedule.deleteMany({
        where: { id: semesterId, organizationId: org },
      });
    }
  });
});
