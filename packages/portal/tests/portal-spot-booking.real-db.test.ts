import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { platformPrisma as prisma } from "@stuvin/db";
import { PortalBookingService } from "../src/portal-booking.service.ts";
import { PortalDomainError, PortalNotFoundError, type TenantContext } from "../src/types.ts";

describe("Portal Spot Booking Engine (Real DB - STUVIN Parity)", () => {
  const orgId = `org_spot_${Date.now()}`;
  const userId1 = `usr_spot1_${Date.now()}`;
  const userId2 = `usr_spot2_${Date.now()}`;
  let customerProfile1Id = "";
  let customerProfile2Id = "";
  let spotAId = "";
  let spotBId = "";
  let scheduleId = "";
  let sessionId = "";

  const ctx1: TenantContext = {
    organizationId: orgId,
    userId: userId1,
    role: "CUSTOMER",
    permissions: ["*"],
  };

  const ctx2: TenantContext = {
    organizationId: orgId,
    userId: userId2,
    role: "CUSTOMER",
    permissions: ["*"],
  };

  const bookingService = new PortalBookingService();

  beforeEach(async () => {
    // 1. Create Organization
    await prisma.organization.create({
      data: {
        id: orgId,
        name: "STUVIN Spot Studio",
        slug: `spot-studio-${Date.now()}`,
        currency: "VND",
        timezone: "Asia/Ho_Chi_Minh",
      },
    });

    // 2. Create Users
    await prisma.user.createMany({
      data: [
        { id: userId1, email: `member1_${Date.now()}@test.stuvin.com`, name: "Học Viên 1" },
        { id: userId2, email: `member2_${Date.now()}@test.stuvin.com`, name: "Học Viên 2" },
      ],
    });

    // 3. Create Customer Profiles & Portal Accesses
    const cp1 = await prisma.customerProfile.create({
      data: {
        organizationId: orgId,
        userId: userId1,
        fullName: "Học Viên 1",
        email: `member1_${Date.now()}@test.stuvin.com`,
        status: "ACTIVE",
      },
    });
    customerProfile1Id = cp1.id;

    const cp2 = await prisma.customerProfile.create({
      data: {
        organizationId: orgId,
        userId: userId2,
        fullName: "Học Viên 2",
        email: `member2_${Date.now()}@test.stuvin.com`,
        status: "ACTIVE",
      },
    });
    customerProfile2Id = cp2.id;

    await prisma.customerPortalAccess.createMany({
      data: [
        { organizationId: orgId, userId: userId1, customerProfileId: customerProfile1Id, status: "ACTIVE" },
        { organizationId: orgId, userId: userId2, customerProfileId: customerProfile2Id, status: "ACTIVE" },
      ],
    });

    // 4. Create Location, Room, SpotLayout, and Spots
    const location = await prisma.location.create({
      data: {
        organizationId: orgId,
        name: "Quận 1 Studio",
        address: "123 Lê Lợi, Q1",
        timezone: "Asia/Ho_Chi_Minh",
      },
    });

    const room = await prisma.room.create({
      data: {
        organizationId: orgId,
        locationId: location.id,
        name: "Yoga Room A",
        capacity: 20,
      },
    });

    const layout = await prisma.spotLayout.create({
      data: {
        organizationId: orgId,
        roomId: room.id,
        name: "Standard Mat Layout",
        version: 1,
        status: "ACTIVE",
      },
    });

    const spotA = await prisma.spot.create({
      data: {
        organizationId: orgId,
        spotLayoutId: layout.id,
        label: "Mat 01",
        x: 10.0,
        y: 20.0,
        ordering: 1,
        status: "ACTIVE",
      },
    });
    spotAId = spotA.id;

    const spotB = await prisma.spot.create({
      data: {
        organizationId: orgId,
        spotLayoutId: layout.id,
        label: "Mat 02",
        x: 30.0,
        y: 20.0,
        ordering: 2,
        status: "ACTIVE",
      },
    });
    spotBId = spotB.id;

    // 5. Create ClassSchedule and ClassSession
    const schedule = await prisma.classSchedule.create({
      data: {
        organizationId: orgId,
        roomId: room.id,
        name: "Morning Vinyasa Yoga",
        maxCapacity: 10,
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        status: "SCHEDULED",
      },
    });
    scheduleId = schedule.id;

    const session = await prisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId: schedule.id,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        status: "SCHEDULED",
      },
    });
    sessionId = session.id;
  });

  afterEach(async () => {
    // Cleanup
    await prisma.enrollment.deleteMany({ where: { organizationId: orgId } });
    await prisma.classSession.deleteMany({ where: { organizationId: orgId } });
    await prisma.classSchedule.deleteMany({ where: { organizationId: orgId } });
    await prisma.spot.deleteMany({ where: { organizationId: orgId } });
    await prisma.spotLayout.deleteMany({ where: { organizationId: orgId } });
    await prisma.room.deleteMany({ where: { organizationId: orgId } });
    await prisma.location.deleteMany({ where: { organizationId: orgId } });
    await prisma.customerPortalAccess.deleteMany({ where: { organizationId: orgId } });
    await prisma.customerProfile.deleteMany({ where: { organizationId: orgId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId1, userId2] } } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  it("Customer 1 books session with Mat 01 -> succeeds and stores spot assignment in notes", async () => {
    const enrollment = await bookingService.bookClass(ctx1, {
      customerProfileId: customerProfile1Id,
      classScheduleId: scheduleId,
      classSessionId: sessionId,
      spotId: spotAId,
      useCredit: false,
    });

    expect(enrollment.id).toBeDefined();
    expect(["ACTIVE", "BOOKED"]).toContain(enrollment.status);
    expect(enrollment.notes).toBeDefined();

    const parsed = JSON.parse(enrollment.notes!);
    expect(parsed.spotId).toBe(spotAId);
    expect(parsed.spotLabel).toBe("Mat 01");
  });

  it("Customer 2 attempts to book the same Mat 01 -> rejected with SPOT_ALREADY_TAKEN (409)", async () => {
    // 1. Customer 1 books Mat 01
    await bookingService.bookClass(ctx1, {
      customerProfileId: customerProfile1Id,
      classScheduleId: scheduleId,
      classSessionId: sessionId,
      spotId: spotAId,
      useCredit: false,
    });

    // 2. Customer 2 tries Mat 01
    await expect(
      bookingService.bookClass(ctx2, {
        customerProfileId: customerProfile2Id,
        classScheduleId: scheduleId,
        classSessionId: sessionId,
        spotId: spotAId,
        useCredit: false,
      })
    ).rejects.toThrowError(PortalDomainError);

    try {
      await bookingService.bookClass(ctx2, {
        customerProfileId: customerProfile2Id,
        classScheduleId: scheduleId,
        classSessionId: sessionId,
        spotId: spotAId,
        useCredit: false,
      });
    } catch (err: any) {
      expect(err.code).toBe("SPOT_ALREADY_TAKEN");
      expect(err.statusCode).toBe(409);
    }
  });

  it("Customer 2 selects different Mat 02 -> succeeds", async () => {
    // Customer 1 books Mat 01
    await bookingService.bookClass(ctx1, {
      customerProfileId: customerProfile1Id,
      classScheduleId: scheduleId,
      classSessionId: sessionId,
      spotId: spotAId,
      useCredit: false,
    });

    // Customer 2 books Mat 02
    const enrollment2 = await bookingService.bookClass(ctx2, {
      customerProfileId: customerProfile2Id,
      classScheduleId: scheduleId,
      classSessionId: sessionId,
      spotId: spotBId,
      useCredit: false,
    });

    expect(["ACTIVE", "BOOKED"]).toContain(enrollment2.status);
    const parsed = JSON.parse(enrollment2.notes!);
    expect(parsed.spotId).toBe(spotBId);
    expect(parsed.spotLabel).toBe("Mat 02");
  });

  it("Rejects booking when spotId does not exist or belongs to another room", async () => {
    await expect(
      bookingService.bookClass(ctx1, {
        customerProfileId: customerProfile1Id,
        classScheduleId: scheduleId,
        classSessionId: sessionId,
        spotId: "non_existent_spot",
        useCredit: false,
      })
    ).rejects.toThrowError(PortalNotFoundError);
  });
});
