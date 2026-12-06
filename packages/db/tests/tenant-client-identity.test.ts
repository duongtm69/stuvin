import { afterAll, describe, expect, it } from "vitest";
import {
  PrismaClient,
  createTenantDb,
  getTenantDatabaseIdentity,
} from "../src/index";

describe("Tenant client connection identity for coordinating identical work", () => {
  const first = new PrismaClient(),
    second = new PrismaClient();
  afterAll(async () => {
    await first.$disconnect();
    await second.$disconnect();
  });
  it("recognizes independent wrappers of the same connection while retaining their tenant scope", () => {
    const one = getTenantDatabaseIdentity(createTenantDb("studio-a", first));
    const two = getTenantDatabaseIdentity(createTenantDb("studio-a", first));
    expect(one.client).toBe(first);
    expect(two.client).toBe(first);
    expect(one.organizationId).toBe("studio-a");
    expect(two.organizationId).toBe("studio-a");
  });
  it("keeps different studio bindings and independent database clients distinguishable", () => {
    const one = getTenantDatabaseIdentity(createTenantDb("studio-a", first));
    const otherStudio = getTenantDatabaseIdentity(
      createTenantDb("studio-b", first),
    );
    const otherConnection = getTenantDatabaseIdentity(
      createTenantDb("studio-a", second),
    );
    expect(one.organizationId).not.toBe(otherStudio.organizationId);
    expect(one.client).not.toBe(otherConnection.client);
  });
  it("does not let consumers modify identity metadata or invent a tenant for an unbound client", () => {
    const identity = getTenantDatabaseIdentity(
      createTenantDb("studio-a", first),
    );
    expect(Object.isFrozen(identity)).toBe(true);
    expect(Reflect.set(identity, "organizationId", "studio-b")).toBe(false);
    expect(identity.organizationId).toBe("studio-a");
    expect(getTenantDatabaseIdentity(first).client).toBe(first);
    expect(getTenantDatabaseIdentity(first).organizationId).toBeNull();
  });
});
