import { beforeAll, describe, expect } from "vitest";
import { platformPrisma } from "../src/index.ts";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";

const testId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

describe("customer profile organization foreign key (real PostgreSQL)", () => {
  const { it } = drainedTest();
  beforeAll(assertIsolatedDatabase);
  it("rejects a new customer profile whose organization does not exist", async () => {
    await expect(
      platformPrisma.customerProfile.create({
        data: {
          organizationId: `fk_missing_${testId}`,
          fullName: "Foreign key regression customer",
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("prevents deleting an organization that still owns a customer profile", async () => {
    const organizationId = `fk_org_${testId}`;
    let created = false;
    let customerId: string | undefined;
    try {
      await platformPrisma.organization.create({
        data: {
          id: organizationId,
          name: "Foreign key regression organization",
          slug: `fk-org-${testId}`,
        },
      });
      created = true;
      const customer = await platformPrisma.customerProfile.create({
        data: {
          organizationId,
          fullName: "Foreign key regression customer",
        },
      });
      customerId = customer.id;

      await expect(
        platformPrisma.organization.delete({
          where: { id: organizationId },
        }),
      ).rejects.toMatchObject({ code: "P2003" });

      expect(
        await platformPrisma.customerProfile.findUnique({
          where: { id: customer.id },
        }),
      ).not.toBeNull();
    } finally {
      if (customerId)
        await platformPrisma.customerProfile.delete({
          where: { id: customerId },
        });
      if (created)
        await platformPrisma.organization.delete({
          where: { id: organizationId },
        });
    }
  });
});
