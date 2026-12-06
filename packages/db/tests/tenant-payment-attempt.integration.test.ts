import { afterAll, beforeAll, describe, expect } from "vitest";
import { platformPrisma, withTenantContext } from "../src/tenant-client";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";

const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const orgA = `tenant_attempt_a_${suffix}`;
const orgB = `tenant_attempt_b_${suffix}`;
const attemptId = `attempt_${suffix}`;

describe("PaymentAttempt tenant boundary with real Prisma queries", () => {
  const { it, drain, track } = drainedTest();
  beforeAll(assertIsolatedDatabase);
  beforeAll(() =>
    track(
      platformPrisma.organization.createMany({
        data: [
          { id: orgA, name: "Tenant Attempt A", slug: orgA },
          { id: orgB, name: "Tenant Attempt B", slug: orgB },
        ],
      }),
    ),
  );

  afterAll(async () => {
    assertIsolatedDatabase();
    await drain();
    await platformPrisma.paymentAttempt.deleteMany({
      where: { id: attemptId },
    });
    await platformPrisma.organization.deleteMany({
      where: { id: { in: [orgA, orgB] } },
    });
  });

  it("blocks cross-tenant findUnique and upsert, while permitting the owner to update", async () => {
    await withTenantContext(orgA, (tx) =>
      tx.paymentAttempt.create({
        data: {
          id: attemptId,
          organizationId: orgA,
          domain: "MEMBER_COMMERCE",
          provider: "MANUAL",
          amount: 100,
          currency: "VND",
          idempotencyKey: `tenant_attempt_${suffix}`,
        },
      }),
    );

    const hiddenFromTenantB = await withTenantContext(orgB, (tx) =>
      tx.paymentAttempt.findUnique({ where: { id: attemptId } }),
    );
    expect(hiddenFromTenantB).toBeNull();

    await expect(
      withTenantContext(orgB, (tx) =>
        tx.paymentAttempt.upsert({
          where: { id: attemptId },
          update: { amount: 999 },
          create: {
            id: attemptId,
            organizationId: orgA,
            domain: "MEMBER_COMMERCE",
            provider: "MANUAL",
            amount: 999,
            currency: "VND",
            idempotencyKey: `tenant_attempt_b_${suffix}`,
          },
        }),
      ),
    ).rejects.toThrow();

    const updated = await withTenantContext(orgA, (tx) =>
      tx.paymentAttempt.upsert({
        where: { id: attemptId },
        update: { amount: 200 },
        create: {
          id: attemptId,
          organizationId: orgA,
          domain: "MEMBER_COMMERCE",
          provider: "MANUAL",
          amount: 200,
          currency: "VND",
          idempotencyKey: `tenant_attempt_new_${suffix}`,
        },
      }),
    );

    expect(updated.organizationId).toBe(orgA);
    expect(updated.amount.toNumber()).toBe(200);
  });
});
