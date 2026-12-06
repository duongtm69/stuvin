import { afterAll, beforeAll, describe, expect } from "vitest";
import { platformPrisma, withTenantContext } from "@stuvin/db";
import { ClassRepository } from "../src/class.repository.ts";
import { ClassService } from "../src/class.service.ts";
import { drainedTest } from "./helpers/drained-test.ts";
import { requireIsolatedClassDatabase } from "./helpers/isolated-class-db.ts";

const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const organizationId = `org_schedule_atomic_${suffix}`;
const invalidName = `Invalid recurrence ${suffix}`;
const validName = `Private class ${suffix}`;
const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);

describe("class schedule creation transaction (real PostgreSQL)", () => {
  const { it, drain, track } = drainedTest();
  let instructorProfileId: string;

  beforeAll(() =>
    track(
      (async () => {
        requireIsolatedClassDatabase();
        await platformPrisma.organization.create({
          data: {
            id: organizationId,
            name: "Atomic Schedule Studio",
            slug: `schedule-atomic-${suffix}`,
          },
        });
        const instructor = await platformPrisma.instructorProfile.create({
          data: {
            organizationId,
            fullName: "Schedule Test Instructor",
            specialties: [],
          },
        });
        instructorProfileId = instructor.id;
      })(),
    ),
  );

  afterAll(async () => {
    await drain();
    await platformPrisma.$transaction([
      platformPrisma.classSession.deleteMany({ where: { organizationId } }),
      platformPrisma.classSchedule.deleteMany({ where: { organizationId } }),
      platformPrisma.instructorProfile.deleteMany({
        where: { organizationId },
      }),
      platformPrisma.organization.deleteMany({ where: { id: organizationId } }),
    ]);
  });

  async function create(input: {
    name: string;
    recurringRule?: string;
    classType?: "PRIVATE_CLASS";
    isPrivate?: boolean;
    maxCapacity?: number;
  }) {
    const ctx = {
      organizationId,
      userId: "schedule-test-admin",
      role: "ADMIN",
      permissions: ["class.write"],
    };
    return withTenantContext(
      organizationId,
      async (tx) => {
        const service = new ClassService(
          new ClassRepository(tx as any),
          { requireWrite: async () => undefined } as any,
          { publishScheduleCreated: async () => undefined } as any,
          { isInstructorAssignable: async () => ({ assignable: true }) },
        );
        return service.createClassSchedule(ctx, {
          name: input.name,
          instructorProfileId,
          startAt: startsAt,
          endAt: endsAt,
          ...(input.recurringRule !== undefined && {
            recurringRule: input.recurringRule,
          }),
          ...(input.classType !== undefined && { classType: input.classType }),
          ...(input.isPrivate !== undefined && { isPrivate: input.isPrivate }),
          ...(input.maxCapacity !== undefined && {
            maxCapacity: input.maxCapacity,
          }),
        });
      },
      undefined,
      { timeout: 60000 },
    );
  }

  it("rolls back the schedule when its recurrence cannot create sessions", async () => {
    await expect(
      create({ name: invalidName, recurringRule: "FREQ=NOT_A_FREQUENCY" }),
    ).rejects.toThrow("Invalid recurring rule");

    expect(
      await platformPrisma.classSchedule.count({
        where: { organizationId, name: invalidName },
      }),
    ).toBe(0);
    expect(
      await platformPrisma.classSession.count({ where: { organizationId } }),
    ).toBe(0);
  });

  it("commits a private class with its chosen capacity and a real session", async () => {
    const schedule = await create({
      name: validName,
      classType: "PRIVATE_CLASS",
      isPrivate: true,
      maxCapacity: 4,
    });

    expect(schedule.classType).toBe("PRIVATE_CLASS");
    expect(schedule.maxCapacity).toBe(4);
    const sessions = await platformPrisma.classSession.findMany({
      where: { organizationId, classScheduleId: schedule.id, deletedAt: null },
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.startsAt).toEqual(startsAt);
  });
});
