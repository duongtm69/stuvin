import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { PrismaClient, type Prisma } from "@stuvin/db";
import { TuitionConfigurationService } from "../src/tuition-configuration.service.ts";
import {
  isolatedMemberDatabase,
  memberTestClients,
} from "./helpers/isolated-member-db.ts";
import { drainedTest } from "./helpers/drained-test.ts";

describe("Tuition configuration reconciliation after an independent repeatable-read collision", () => {
  const { it, track, drain } = drainedTest();
  const { admin, app } = memberTestClients();
  const independent = new PrismaClient({
    datasourceUrl: process.env.APP_DATABASE_URL!,
    transactionOptions: { isolationLevel: "RepeatableRead" },
  });
  const suffix = randomUUID().replaceAll("-", "");
  const org = `tuition_config_rr_${suffix}`,
    actor = `tuition_config_actor_rr_${suffix}`;
  const scope = { organizationId: org };

  async function authorize(tx: Prisma.TransactionClient) {
    const member = await tx.membership.findFirst({
      where: { ...scope, userId: actor, deletedAt: null },
    });
    if (member?.role !== "ADMIN")
      throw new Error("Current membership is required");
  }
  const service = new TuitionConfigurationService(app, authorize);
  beforeAll(() =>
    track(
      (async () => {
        if (!isolatedMemberDatabase)
          throw new Error("Use the guarded local clone and all three roles");
        expect(await independent.$queryRaw`SELECT current_user`).toEqual([
          { current_user: "stuvin_app" },
        ]);
        await admin.$transaction([
          admin.organization.create({
            data: {
              id: org,
              slug: org,
              name: "STUVIN Replay Isolation Fixture",
            },
          }),
          admin.user.create({
            data: {
              id: actor,
              name: "STUVIN Replay Operator",
              email: `${actor}@example.invalid`,
            },
          }),
          admin.membership.create({
            data: { ...scope, userId: actor, role: "ADMIN" },
          }),
        ]);
      })(),
    ),
  );
  afterAll(async () => {
    await drain();
    try {
      if (!isolatedMemberDatabase)
        throw new Error("Refusing cleanup outside the isolated clone");
      await admin.$transaction([
        admin.tuitionConfigurationRevision.deleteMany({ where: scope }),
        admin.tuitionLedger.deleteMany({ where: scope }),
        admin.auditLogBusiness.deleteMany({ where: scope }),
        admin.outboxEvent.deleteMany({ where: scope }),
        admin.membership.deleteMany({ where: { ...scope, userId: actor } }),
        admin.user.deleteMany({ where: { id: actor } }),
        admin.organization.deleteMany({ where: { id: org } }),
      ]);
    } finally {
      await Promise.all([
        independent.$disconnect(),
        app.$disconnect(),
        admin.$disconnect(),
      ]);
    }
  });

  it("keeps one committed revision when a competing stale snapshot fails, then reconciles using the original key", async () => {
    let ready!: () => void, release!: () => void;
    const snapshotReady = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const firstCommitted = new Promise<void>((resolve) => {
      release = resolve;
    });
    const contender = new TuitionConfigurationService(
      independent,
      async (tx) => {
        await authorize(tx);
        expect(
          await tx.$queryRaw`SELECT current_setting('transaction_isolation') AS isolation`,
        ).toEqual([{ isolation: "repeatable read" }]);
        ready();
        await firstCommitted;
      },
    );
    const input = {
      commandKey: randomUUID(),
      assignedClassScheduleIds: [],
      configuration: {
        name: "STUVIN Same Durable Command",
        description: null,
        currency: "USD",
        onlyAllowBookingsViaTuitionLedger: false,
        totalTuitionPriceCap: null,
        registrationFeePerChild: "0",
        maxRegistrationFeePerParent: "0",
        registrationFeeTiming: "AT_CHECKOUT",
        noRegistrationFeeIntervalDays: 0,
        installments: [],
        discounts: [],
      },
    };
    // Settle immediately so a failing barrier or timed-out case cannot leave an unhandled rejection.
    const settled = contender.create(org, actor, input).then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason) => ({ status: "rejected" as const, reason: reason as unknown }),
    );
    try {
      await Promise.race([
        snapshotReady,
        settled.then(() => {
          throw new Error(
            "Contender ended before reaching the snapshot barrier",
          );
        }),
      ]);
      const committed = await service.create(org, actor, input);
      release();
      const collision = await settled;
      expect(collision.status).toBe("rejected");
      if (collision.status === "rejected")
        expect(collision.reason).toMatchObject({
          code: "TUITION_CONCURRENT_CHANGE",
          status: 409,
        });
      expect(await admin.tuitionLedger.count({ where: scope })).toBe(1);
      expect(
        await admin.tuitionConfigurationRevision.count({ where: scope }),
      ).toBe(1);
      expect(await admin.auditLogBusiness.count({ where: scope })).toBe(1);
      expect(await admin.outboxEvent.count({ where: scope })).toBe(1);
      expect(await admin.invoice.count({ where: scope })).toBe(0);
      expect(await admin.payment.count({ where: scope })).toBe(0);
      expect(await contender.create(org, actor, input)).toMatchObject({
        id: committed.id,
        revisionId: committed.revisionId,
        replayed: true,
      });
    } finally {
      release();
      await settled;
    }
  });
});
