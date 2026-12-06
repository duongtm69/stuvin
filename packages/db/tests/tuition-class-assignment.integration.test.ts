import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect } from "vitest";
import {
  platformPrisma as db,
  prisma,
  PrismaClient,
  withTenantContext,
} from "../src/index.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";
import { drainedTest } from "./helpers/drained-test.ts";

describe("Tuition course assignments with native PostgreSQL ownership and kind guards", () => {
  const { it, track, drain, afterPending } = drainedTest();
  const suffix = randomUUID().replaceAll("-", "");
  const org = `tuition_assignment_${suffix}`,
    foreign = `${org}_foreign`;
  const ledger = `tuition_assignment_ledger_${suffix}`,
    foreignLedger = `${ledger}_foreign`;
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! });
  const schedule = (classType = "COURSE", organizationId = org) => ({
    id: `tuition_assignment_class_${randomUUID()}`,
    organizationId,
    name: "STUVIN Tuition Assignment",
    classType,
    maxCapacity: 3,
    startAt: new Date("2027-01-01T00:00:00Z"),
    endAt: new Date("2027-01-01T01:00:00Z"),
  });
  beforeAll(() =>
    track(
      (async () => {
        assertIsolatedDatabase();
        await db.$transaction([
          db.organization.createMany({
            data: [org, foreign].map((id) => ({
              id,
              slug: id,
              name: "STUVIN Assignment Fixture",
            })),
          }),
          db.tuitionLedger.createMany({
            data: [
              {
                id: ledger,
                organizationId: org,
                name: "STUVIN Course Tuition",
              },
              {
                id: foreignLedger,
                organizationId: foreign,
                name: "STUVIN Foreign Tuition",
              },
            ],
          }),
        ]);
      })(),
    ),
  );
  beforeEach(() =>
    afterPending(() =>
      db.classSchedule.deleteMany({
        where: { organizationId: { in: [org, foreign] } },
      }),
    ),
  );
  afterAll(async () => {
    await drain();
    try {
      assertIsolatedDatabase();
      await db.$transaction([
        db.classSchedule.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        db.tuitionLedger.deleteMany({
          where: { organizationId: { in: [org, foreign] } },
        }),
        db.organization.deleteMany({ where: { id: { in: [org, foreign] } } }),
      ]);
    } finally {
      await owner.$disconnect();
    }
  });
  it("accepts Course and Semester while Private Class keeps configurable capacity without a tuition assignment", async () => {
    for (const classType of ["COURSE", "SEMESTER"]) {
      const row = await withTenantContext(
        org,
        (tx) =>
          tx.classSchedule.create({
            data: { ...schedule(classType), tuitionLedgerId: ledger },
          }),
        prisma,
      );
      expect(row).toMatchObject({
        organizationId: org,
        tuitionLedgerId: ledger,
        classType,
        maxCapacity: 3,
      });
    }
    const privateClass = await withTenantContext(
      org,
      (tx) => tx.classSchedule.create({ data: schedule("PRIVATE_CLASS") }),
      prisma,
    );
    expect(privateClass).toMatchObject({
      classType: "PRIVATE_CLASS",
      maxCapacity: 3,
      tuitionLedgerId: null,
    });
    for (const classType of ["CLASS", "WORKSHOP", "PRIVATE_CLASS"])
      await expect(
        withTenantContext(
          org,
          (tx) =>
            tx.classSchedule.create({
              data: { ...schedule(classType), tuitionLedgerId: ledger },
            }),
          prisma,
        ),
      ).rejects.toThrow(/Course or Semester/);
  });
  it("rejects cross-tenant and dangling pointers even from a privileged writer and prevents ownership changes", async () => {
    for (const tuitionLedgerId of [foreignLedger, `missing_${suffix}`])
      await expect(
        db.classSchedule.create({ data: { ...schedule(), tuitionLedgerId } }),
      ).rejects.toMatchObject({ code: "P2003" });
    const row = await db.classSchedule.create({
      data: { ...schedule(), tuitionLedgerId: ledger },
    });
    await expect(
      db.classSchedule.update({
        where: { id: row.id },
        data: { organizationId: foreign },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    expect(
      await withTenantContext(
        foreign,
        (tx) => tx.classSchedule.findMany({ where: { id: row.id } }),
        prisma,
      ),
    ).toEqual([]);
    expect(
      await withTenantContext(
        foreign,
        (tx) =>
          tx.classSchedule.updateMany({
            where: { id: row.id },
            data: { name: "Wrong tenant" },
          }),
        prisma,
      ),
    ).toEqual({ count: 0 });
    expect(
      await db.classSchedule.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({
      organizationId: org,
      tuitionLedgerId: ledger,
      name: "STUVIN Tuition Assignment",
    });
  });
  it("blocks changing an assigned Course into Private Class, allows explicit removal, and rejects reattachment", async () => {
    const row = await db.classSchedule.create({
      data: { ...schedule(), tuitionLedgerId: ledger },
    });
    await expect(
      db.classSchedule.update({
        where: { id: row.id },
        data: { classType: "PRIVATE_CLASS" },
      }),
    ).rejects.toThrow(/Course or Semester/);
    await db.classSchedule.update({
      where: { id: row.id },
      data: { tuitionLedgerId: null, classType: "PRIVATE_CLASS" },
    });
    await expect(
      db.classSchedule.update({
        where: { id: row.id },
        data: { tuitionLedgerId: ledger },
      }),
    ).rejects.toThrow(/Course or Semester/);
    expect(
      await db.classSchedule.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({
      classType: "PRIVATE_CLASS",
      tuitionLedgerId: null,
      maxCapacity: 3,
    });
  });
  it("preserves an explicitly injected pre-policy legacy assignment for review and permits removal", async () => {
    const row = await db.classSchedule.create({
      data: { ...schedule(), tuitionLedgerId: ledger },
    });
    // Session-local schema-owner fault fixture emulates a row that existed before migration121.
    // No trigger is disabled globally, and all runtime writes below use the real app role.
    await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SET LOCAL session_replication_role = 'replica'",
      );
      await tx.classSchedule.update({
        where: { id: row.id },
        data: { classType: "PRIVATE_CLASS" },
      });
    });
    await withTenantContext(
      org,
      (tx) =>
        tx.classSchedule.update({
          where: { id: row.id },
          data: { tuitionLedgerId: ledger, name: "STUVIN Legacy Reviewed" },
        }),
      prisma,
    );
    expect(
      await db.classSchedule.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({
      tuitionLedgerId: ledger,
      classType: "PRIVATE_CLASS",
      name: "STUVIN Legacy Reviewed",
    });
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.classSchedule.update({
            where: { id: row.id },
            data: { classType: "WORKSHOP" },
          }),
        prisma,
      ),
    ).rejects.toThrow(/Course or Semester/);
    await withTenantContext(
      org,
      (tx) =>
        tx.classSchedule.update({
          where: { id: row.id },
          data: { tuitionLedgerId: null },
        }),
      prisma,
    );
    await expect(
      withTenantContext(
        org,
        (tx) =>
          tx.classSchedule.update({
            where: { id: row.id },
            data: { tuitionLedgerId: ledger },
          }),
        prisma,
      ),
    ).rejects.toThrow(/Course or Semester/);
  });
  it("sets only the nullable pointer to null when deleting an unversioned ledger", async () => {
    const disposable = await db.tuitionLedger.create({
      data: { organizationId: org, name: "STUVIN Disposable Tuition" },
    });
    try {
      const before = await db.classSchedule.create({
        data: { ...schedule("SEMESTER"), tuitionLedgerId: disposable.id },
      });
      await db.tuitionLedger.delete({ where: { id: disposable.id } });
      const after = await db.classSchedule.findUniqueOrThrow({
        where: { id: before.id },
      });
      expect(after).toEqual({ ...before, tuitionLedgerId: null });
    } finally {
      await db.tuitionLedger.deleteMany({
        where: { id: disposable.id, organizationId: org },
      });
    }
  });
  it("catalog requires a validated composite foreign key, scoped SET NULL, active trigger, tenant index and forced RLS", async () => {
    const rows = await db.$queryRaw<
      {
        definition: string;
        validated: boolean;
        column: string;
        forced: boolean;
        trigger: boolean;
        indexed: boolean;
      }[]
    >`
      SELECT pg_get_constraintdef(c.oid) AS definition,c.convalidated AS validated,a.attname AS column,
        t.relrowsecurity AND t.relforcerowsecurity AS forced,
        EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=t.oid AND tgname='tuition_class_assignment_kind' AND tgenabled='O') AS trigger,
        EXISTS(SELECT 1 FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid WHERE i.indrelid=t.oid AND idx.relname='class_schedules_tuition_tenant_idx' AND i.indisvalid AND i.indisready) AS indexed
      FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
      JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=c.confdelsetcols[1]
      WHERE c.conname='tuition_class_ledger_tenant_fkey' AND cardinality(c.conkey)=2 AND cardinality(c.confdelsetcols)=1`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      validated: true,
      column: "tuitionLedgerId",
      forced: true,
      trigger: true,
      indexed: true,
    });
    expect(rows[0]!.definition).toContain(
      'ON DELETE SET NULL ("tuitionLedgerId")',
    );
    expect(rows[0]!.definition).toContain("ON UPDATE CASCADE");
  });
});
