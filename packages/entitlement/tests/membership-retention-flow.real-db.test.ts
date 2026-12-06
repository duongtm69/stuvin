import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { platformPrisma as prisma, withTenantContext } from "@stuvin/db";

describe("Membership Retention & Cancellation Engine (Real DB - STUVIN Parity)", () => {
  const orgId = `org_ret_${Date.now()}`;
  const userId1 = `usr_ret1_${Date.now()}`;
  const userId2 = `usr_ret2_${Date.now()}`;
  let customerProfile1Id = "";
  let entitlementId = "";

  beforeEach(async () => {
    // 1. Create Organization
    await prisma.organization.create({
      data: {
        id: orgId,
        name: "STUVIN Retention Studio",
        slug: `retention-studio-${Date.now()}`,
        currency: "VND",
        timezone: "Asia/Ho_Chi_Minh",
      },
    });

    // 2. Create Users
    await prisma.user.createMany({
      data: [
        { id: userId1, email: `member1_${Date.now()}@retention.stuvin.com`, name: "Học Viên A" },
        { id: userId2, email: `member2_${Date.now()}@retention.stuvin.com`, name: "Học Viên B" },
      ],
    });

    // 3. Create CustomerProfile
    const cp1 = await prisma.customerProfile.create({
      data: {
        organizationId: orgId,
        userId: userId1,
        fullName: "Học Viên A",
        email: `member1_${Date.now()}@retention.stuvin.com`,
        status: "ACTIVE",
      },
    });
    customerProfile1Id = cp1.id;

    // 4. Create Offering & Entitlement
    const offering = await prisma.offering.create({
      data: {
        organizationId: orgId,
        name: "10-Class Pack Vinyasa",
        type: "CREDIT_PACK",
        status: "ACTIVE",
      },
    });

    const entitlement = await prisma.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customerProfile1Id,
        offeringId: offering.id,
        status: "ACTIVE",
        initialCredits: 10,
        remainingCredits: 8,
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 30 * 86_400_000),
        autoRenew: true,
      },
    });
    entitlementId = entitlement.id;
  });

  afterEach(async () => {
    await prisma.membershipFreeze.deleteMany({ where: { organizationId: orgId } });
    await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: orgId } });
    await prisma.entitlement.deleteMany({ where: { organizationId: orgId } });
    await prisma.offering.deleteMany({ where: { organizationId: orgId } });
    await prisma.customerProfile.deleteMany({ where: { organizationId: orgId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId1, userId2] } } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  it("Retention Action FREEZE: freezes entitlement, creates MembershipFreeze and extends validUntil", async () => {
    const freezeDays = 30;
    const now = new Date();

    const originalEntitlement = await prisma.entitlement.findUniqueOrThrow({
      where: { id: entitlementId },
    });
    const originalValidUntil = originalEntitlement.validUntil!.getTime();

    await withTenantContext(orgId, async (tx) => {
      const freeze = await tx.membershipFreeze.create({
        data: {
          organizationId: orgId,
          membershipId: entitlementId,
          startDate: now,
          endDate: new Date(now.getTime() + freezeDays * 86_400_000),
          status: "ACTIVE",
          reason: "Đi công tác xa",
        },
      });

      const updatedValidUntil = new Date(originalValidUntil + freezeDays * 86_400_000);

      await tx.entitlement.update({
        where: { id: entitlementId },
        data: {
          status: "FROZEN",
          validUntil: updatedValidUntil,
        },
      });

      expect(freeze.id).toBeDefined();
      expect(freeze.status).toBe("ACTIVE");
    });

    const updated = await prisma.entitlement.findUniqueOrThrow({
      where: { id: entitlementId },
      include: { freezes: true },
    });

    expect(updated.status).toBe("FROZEN");
    expect(updated.freezes.length).toBe(1);
    expect(updated.freezes[0]?.reason).toBe("Đi công tác xa");
    expect(updated.validUntil!.getTime()).toBe(originalValidUntil + freezeDays * 86_400_000);
  });

  it("Retention Action TRANSFER: transfers remaining credits to friend and closes original", async () => {
    const friendEmail = `friend_${Date.now()}@retention.stuvin.com`;
    const friendName = "Người Bạn Mới";

    let transferredId = "";

    await withTenantContext(orgId, async (tx) => {
      const original = await tx.entitlement.findUniqueOrThrow({
        where: { id: entitlementId },
      });

      // Find or create friend customer profile
      const friendProfile = await tx.customerProfile.create({
        data: {
          organizationId: orgId,
          fullName: friendName,
          email: friendEmail,
          status: "ACTIVE",
        },
      });

      // Create new entitlement for friend
      const transferred = await tx.entitlement.create({
        data: {
          organizationId: orgId,
          customerId: friendProfile.id,
          offeringId: original.offeringId,
          status: "ACTIVE",
          initialCredits: original.initialCredits,
          remainingCredits: original.remainingCredits, // 8 credits
          validFrom: new Date(),
          validUntil: original.validUntil,
          autoRenew: false,
        },
      });
      transferredId = transferred.id;

      // Close original entitlement
      await tx.entitlement.update({
        where: { id: original.id },
        data: {
          status: "CANCELLED",
          remainingCredits: 0,
          autoRenew: false,
          deletedAt: new Date(),
          deletedBy: `TRANSFERRED_TO:${friendProfile.id}`,
        },
      });
    });

    // Verify recipient entitlement
    const friendEntitlement = await prisma.entitlement.findUniqueOrThrow({
      where: { id: transferredId },
      include: { customer: true },
    });
    expect(friendEntitlement.status).toBe("ACTIVE");
    expect(friendEntitlement.remainingCredits).toBe(8);
    expect(friendEntitlement.customer.email).toBe(friendEmail);

    // Verify original entitlement cancelled
    const oldEntitlement = await prisma.entitlement.findUniqueOrThrow({
      where: { id: entitlementId },
    });
    expect(oldEntitlement.status).toBe("CANCELLED");
    expect(oldEntitlement.remainingCredits).toBe(0);
    expect(oldEntitlement.deletedBy).toContain("TRANSFERRED_TO:");
  });

  it("Retention Action CANCEL: disables autoRenew and records reason", async () => {
    await withTenantContext(orgId, async (tx) => {
      await tx.entitlement.update({
        where: { id: entitlementId },
        data: {
          autoRenew: false,
          deletedBy: "CANCELLED:SCHEDULE",
        },
      });
    });

    const cancelled = await prisma.entitlement.findUniqueOrThrow({
      where: { id: entitlementId },
    });
    expect(cancelled.autoRenew).toBe(false);
    expect(cancelled.deletedBy).toBe("CANCELLED:SCHEDULE");
    // Remaining credits still usable until validUntil expires (STUVIN standard)
    expect(cancelled.remainingCredits).toBe(8);
  });
});
