/**
 * notification.tenant-isolation.test.ts — Tenant Isolation Security Tests
 *
 * Layer 1: Mock-based — every repository query filters by organizationId.
 * Layer 2: Real DB (describeIfDb) — cross-tenant reads/writes must return null.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import { platformPrisma, prisma, withTenantContext } from "@stuvin/db";
import { NotificationRepository } from "../src/notification.repository.ts";
import type { TenantContext } from "../src/notification.types.ts";

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip;
const suffix = randomUUID().replaceAll("-", "");

const ctxA: TenantContext = {
  organizationId: `notification_iso_a_${suffix}`,
  userId: `notification_user_a_${suffix}`,
  role: "ADMIN",
  permissions: ["notification.read", "notification.send"],
};

const ctxB: TenantContext = {
  organizationId: `notification_iso_b_${suffix}`,
  userId: `notification_user_b_${suffix}`,
  role: "ADMIN",
  permissions: ["notification.read", "notification.send"],
};

describeIfDb("Notification Tenant Isolation (Layer 2 Real DB)", () => {
  let seedNotifId: string;
  let ownsFixtures = false;

  beforeAll(async () => {
    const urls = [
      "DATABASE_URL",
      "APP_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
    ].map((key) => new URL(process.env[key] ?? ""));
    if (
      process.env.TEST_USE_APP_ROLE !== "true" ||
      urls[1]?.username !== "stuvin_app" ||
      urls[2]?.username !== "stuvin_platform_admin" ||
      !urls.every(
        (url) =>
          ["localhost", "127.0.0.1"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
          url.pathname === urls[0]?.pathname,
      )
    )
      throw new Error(
        "Tenant isolation fixtures require an isolated local clone",
      );
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
      { current_user: "stuvin_app" },
    ]);
    await platformPrisma.organization.createMany({
      data: [ctxA, ctxB].map((ctx) => ({
        id: ctx.organizationId,
        slug: ctx.organizationId,
        name: "STUVIN Notification Isolation Fixture",
      })),
    });
    ownsFixtures = true;
    await platformPrisma.user.createMany({
      data: [ctxA, ctxB].map((ctx) => ({
        id: ctx.userId,
        email: `${ctx.userId}@example.invalid`,
        name: "STUVIN Notification Isolation Fixture",
      })),
    });
  });

  afterAll(async () => {
    if (!ownsFixtures) return;
    await platformPrisma.notification.deleteMany({
      where: {
        organizationId: { in: [ctxA.organizationId, ctxB.organizationId] },
      },
    });
    await platformPrisma.organization.deleteMany({
      where: { id: { in: [ctxA.organizationId, ctxB.organizationId] } },
    });
    await platformPrisma.user.deleteMany({
      where: { id: { in: [ctxA.userId, ctxB.userId] } },
    });
  });

  beforeEach(async () => {
    // Clean up test orgs via platformPrisma
    await platformPrisma.notification.deleteMany({
      where: {
        organizationId: { in: [ctxA.organizationId, ctxB.organizationId] },
      },
    });

    // Seed notification for Org A within Org A tenant context
    const seeded = await withTenantContext(ctxA.organizationId, async (tx) => {
      const repoA = new NotificationRepository(tx as never);
      return repoA.createNotification({
        organizationId: ctxA.organizationId,
        recipientUserId: ctxA.userId,
        type: "invoice_created",
        title: "Org A Notification",
        body: "Secret body for Org A",
      });
    });
    seedNotifId = seeded.id;
  });

  it("1. Org B cannot read Org A notification by ID", async () => {
    const fromA = await withTenantContext(ctxA.organizationId, async (tx) => {
      const repoA = new NotificationRepository(tx as never);
      return repoA.findNotificationById(ctxA, seedNotifId);
    });
    const fromB = await withTenantContext(ctxB.organizationId, async (tx) => {
      const repoB = new NotificationRepository(tx as never);
      return repoB.findNotificationById(ctxB, seedNotifId);
    });

    expect(fromA).not.toBeNull();
    expect(fromB).toBeNull(); // Cross-tenant read returns null
  });

  it("2. Org B cannot mark Org A notification as read", async () => {
    await expect(
      withTenantContext(ctxB.organizationId, async (tx) => {
        const repoB = new NotificationRepository(tx as never);
        return repoB.markNotificationAsRead(ctxB, seedNotifId);
      }),
    ).rejects.toThrow();
  });

  it("3. Org B cannot query Org A user notification list", async () => {
    const listA = await withTenantContext(ctxA.organizationId, async (tx) => {
      const repoA = new NotificationRepository(tx as never);
      return repoA.findUserNotifications(ctxA, ctxA.userId);
    });
    const listB = await withTenantContext(ctxB.organizationId, async (tx) => {
      const repoB = new NotificationRepository(tx as never);
      return repoB.findUserNotifications(ctxB, ctxA.userId);
    });

    expect(listA.length).toBeGreaterThan(0);
    expect(listB).toHaveLength(0); // Org B query returns empty list for Org A user
  });
});
