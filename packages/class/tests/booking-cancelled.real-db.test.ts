import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { createTenantDb, platformPrisma, prisma } from "@stuvin/db";
import type { BookingCancelledEvent, EventBus } from "@stuvin/events";
import { BookingCancelledHandler } from "../src/booking-cancelled.handler.ts";
import { ClassRepository } from "../src/class.repository.ts";
import { ClassService } from "../src/class.service.ts";
import { drainedTest } from "./helpers/drained-test.ts";
import { requireIsolatedClassDatabase } from "./helpers/isolated-class-db.ts";

const testId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const organizationId = `org_waitlist_${testId}`;
const startAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);

describe("waitlist promotion transaction (real PostgreSQL)", () => {
  const { it, drain } = drainedTest();
  let scheduleId: string;
  let sessionId: string;
  let cancelledId: string;
  let waitingId: string;
  let entitlementId: string;
  let offeringId: string;
  let manualWaitingId: string;
  let manualEntitlementId: string;
  let sessionWaitingId: string;
  let sessionEntitlementId: string;
  let noCreditWaitingId: string;

  let seedWork: Promise<void> | undefined;
  async function seedFixture() {
    requireIsolatedClassDatabase();
    // Establish and verify the runtime role during fixture setup, before testing
    // transactions. The business cases keep their normal admission/deadline limits.
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
      { current_user: "stuvin_app" },
    ]);
    scheduleId = `waitlist_schedule_${testId}`;
    sessionId = `waitlist_session_${testId}`;
    offeringId = `waitlist_offering_${testId}`;
    const customerIds = [
      "cancelled",
      "waiting",
      "manual",
      "session",
      "no_credit",
    ].map((kind) => `waitlist_customer_${kind}_${testId}`);
    const [
      cancelledCustomer,
      waitingCustomer,
      manualCustomer,
      sessionCustomer,
      noCreditCustomer,
    ] = customerIds as [string, string, string, string, string];
    cancelledId = `waitlist_cancelled_${testId}`;
    waitingId = `waitlist_waiting_${testId}`;
    manualWaitingId = `waitlist_manual_${testId}`;
    sessionWaitingId = `waitlist_occurrence_${testId}`;
    noCreditWaitingId = `waitlist_no_credit_${testId}`;
    entitlementId = `waitlist_entitlement_${testId}`;
    manualEntitlementId = `waitlist_manual_entitlement_${testId}`;
    sessionEntitlementId = `waitlist_session_entitlement_${testId}`;
    // Fixed fixture IDs allow bulk inserts in one atomic transaction. A timed-out
    // setup cannot leave half a graph or race cleanup with late enrollment writes.
    await platformPrisma.$transaction([
      platformPrisma.organization.create({
        data: {
          id: organizationId,
          name: "Waitlist Integration Studio",
          slug: `waitlist-test-${testId}`,
        },
      }),
      platformPrisma.customerProfile.createMany({
        data: customerIds.map((id, index) => ({
          organizationId,
          id,
          fullName: [
            "Cancelled customer",
            "Waiting customer",
            "Manual promotion customer",
            "Session promotion customer",
            "No-credit customer",
          ][index]!,
        })),
      }),
      platformPrisma.classSchedule.create({
        data: {
          id: scheduleId,
          organizationId,
          name: "Private Class with four places",
          classType: "PRIVATE_CLASS",
          isPrivate: true,
          enableWaitlist: true,
          maxCapacity: 4,
          startAt,
          endAt,
        },
      }),
      platformPrisma.classSession.create({
        data: {
          id: sessionId,
          organizationId,
          classScheduleId: scheduleId,
          startsAt: startAt,
          endsAt: endAt,
        },
      }),
      platformPrisma.offering.create({
        data: {
          id: offeringId,
          organizationId,
          name: "Three-class credit pack",
          type: "CREDIT_PACK",
          status: "ACTIVE",
        },
      }),
      platformPrisma.entitlement.createMany({
        data: [
          {
            id: entitlementId,
            customerId: waitingCustomer,
            initialCredits: 3,
            remainingCredits: 3,
          },
          {
            id: manualEntitlementId,
            customerId: manualCustomer,
            initialCredits: 2,
            remainingCredits: 2,
          },
          {
            id: sessionEntitlementId,
            customerId: sessionCustomer,
            initialCredits: 2,
            remainingCredits: 2,
          },
        ].map((entry) => ({
          ...entry,
          organizationId,
          offeringId,
          status: "ACTIVE" as const,
          validUntil: new Date(endAt.getTime() + 24 * 60 * 60 * 1000),
        })),
      }),
      platformPrisma.enrollment.createMany({
        data: [
          {
            id: cancelledId,
            customerProfileId: cancelledCustomer,
            status: "CANCELLED_EARLY" as const,
            cancelledAt: new Date(),
            waitlistPosition: null,
          },
          ...[
            waitingCustomer,
            manualCustomer,
            sessionCustomer,
            noCreditCustomer,
          ].map((customerProfileId, index) => ({
            id: [
              waitingId,
              manualWaitingId,
              sessionWaitingId,
              noCreditWaitingId,
            ][index]!,
            customerProfileId,
            status: "WAITLISTED" as const,
            waitlistPosition: index + 1,
          })),
        ].map((entry) => ({
          ...entry,
          organizationId,
          classScheduleId: scheduleId,
          classSessionId: sessionId,
        })),
      }),
    ]);
  }
  beforeAll(() => {
    seedWork = seedFixture();
    return seedWork;
  });

  afterAll(async () => {
    if (seedWork) await Promise.allSettled([seedWork]);
    await drain();
    await platformPrisma.$transaction([
      platformPrisma.notification.deleteMany({ where: { organizationId } }),
      platformPrisma.outboxEvent.deleteMany({ where: { organizationId } }),
      platformPrisma.auditLogBusiness.deleteMany({ where: { organizationId } }),
      platformPrisma.creditLedgerEntry.deleteMany({
        where: { organizationId },
      }),
      platformPrisma.enrollment.deleteMany({ where: { organizationId } }),
      platformPrisma.entitlement.deleteMany({ where: { organizationId } }),
      platformPrisma.offering.deleteMany({ where: { organizationId } }),
      platformPrisma.classSession.deleteMany({ where: { organizationId } }),
      platformPrisma.classSchedule.deleteMany({ where: { organizationId } }),
      platformPrisma.customerProfile.deleteMany({ where: { organizationId } }),
      platformPrisma.organization.deleteMany({ where: { id: organizationId } }),
    ]);
  });

  it("confirms one seat and debits exactly one credit under concurrent replay", async () => {
    const bus = { publish: vi.fn(), subscribe: vi.fn() } as unknown as EventBus;
    const handler = new BookingCancelledHandler(bus);
    const event: BookingCancelledEvent = {
      type: "class.booking_cancelled",
      organizationId,
      actorId: "staff_test",
      timestamp: new Date(),
      payload: {
        bookingId: cancelledId,
        enrollmentId: cancelledId,
        classScheduleId: scheduleId,
        classSessionId: sessionId,
        studentId: "cancelled_customer",
        organizationId,
        cancellationType: "CANCELLED_EARLY",
        hoursUntilClass: 48,
        creditRefunded: false,
        cancelledBy: "staff_test",
      },
    };

    const results = await Promise.all([
      handler.handleBookingCancelled(event),
      handler.handleBookingCancelled(event),
    ]);
    expect(results.filter((result) => result.promoted)).toHaveLength(1);
    expect(
      results.filter((result) => result.reason === "ALREADY_PROCESSED"),
    ).toHaveLength(1);

    const [enrollment, entitlement, debits, events] = await Promise.all([
      platformPrisma.enrollment.findUnique({ where: { id: waitingId } }),
      platformPrisma.entitlement.findUnique({ where: { id: entitlementId } }),
      platformPrisma.creditLedgerEntry.findMany({
        where: {
          organizationId,
          sourceType: "CLASS_BOOKING",
          sourceId: waitingId,
          type: "CREDIT_CONSUMED",
        },
      }),
      platformPrisma.outboxEvent.findMany({
        where: { organizationId, eventType: "class.waitlist_promoted" },
      }),
    ]);
    expect(enrollment?.status).toBe("BOOKED");
    expect(enrollment?.entitlementId).toBe(entitlementId);
    expect(entitlement?.remainingCredits).toBe(2);
    expect(debits).toHaveLength(1);
    expect(events).toHaveLength(1);
  });

  it("manual repository promotion debits a credit and stores its entitlement", async () => {
    const repo = new ClassRepository(createTenantDb(organizationId));
    const result = await repo.promoteWaitlistedEnrollment(
      {
        organizationId,
        userId: "staff_test",
        role: "ADMIN",
        permissions: ["classes.write"],
      },
      manualWaitingId,
    );

    const [entitlement, debits, outbox] = await Promise.all([
      platformPrisma.entitlement.findUnique({
        where: { id: manualEntitlementId },
      }),
      platformPrisma.creditLedgerEntry.findMany({
        where: {
          organizationId,
          sourceType: "CLASS_BOOKING",
          sourceId: manualWaitingId,
          type: "CREDIT_CONSUMED",
        },
      }),
      platformPrisma.outboxEvent.findMany({
        where: {
          organizationId,
          eventType: "class.waitlist_promoted",
          aggregateId: manualWaitingId,
        },
      }),
    ]);
    expect(result.status).toBe("ACTIVE");
    expect(result.entitlementId).toBe(manualEntitlementId);
    expect(entitlement?.remainingCredits).toBe(1);
    expect(debits).toHaveLength(1);
    expect(outbox).toHaveLength(1);
  });

  it("session promotion debits a credit and commits a notification event", async () => {
    const events = {
      publishWaitlistPromoted: vi.fn().mockResolvedValue(undefined),
    };
    const service = new ClassService(
      new ClassRepository(createTenantDb(organizationId)),
      { requireWrite: vi.fn().mockResolvedValue(undefined) } as never,
      events as never,
      {} as never,
    );
    const result = await service.promoteWaitlistStudent(
      {
        organizationId,
        userId: "staff_test",
        role: "ADMIN",
        permissions: ["classes.write"],
      },
      { enrollmentId: sessionWaitingId },
    );

    const [enrollment, entitlement, debits, outbox] = await Promise.all([
      platformPrisma.enrollment.findUnique({ where: { id: sessionWaitingId } }),
      platformPrisma.entitlement.findUnique({
        where: { id: sessionEntitlementId },
      }),
      platformPrisma.creditLedgerEntry.findMany({
        where: {
          organizationId,
          sourceType: "CLASS_BOOKING",
          sourceId: sessionWaitingId,
          type: "CREDIT_CONSUMED",
        },
      }),
      platformPrisma.outboxEvent.findMany({
        where: {
          organizationId,
          eventType: "class.waitlist_promoted",
          aggregateId: sessionWaitingId,
        },
      }),
    ]);
    expect(result.status).toBe("ACTIVE");
    expect(enrollment?.entitlementId).toBe(sessionEntitlementId);
    expect(entitlement?.remainingCredits).toBe(1);
    expect(debits).toHaveLength(1);
    expect(outbox).toHaveLength(1);
    expect(events.publishWaitlistPromoted).toHaveBeenCalledOnce();
  });

  it("does not promote a waiting customer without a valid credit", async () => {
    const repo = new ClassRepository(createTenantDb(organizationId));
    await expect(
      repo.promoteWaitlistedEnrollment(
        {
          organizationId,
          userId: "staff_test",
          role: "ADMIN",
          permissions: ["classes.write"],
        },
        noCreditWaitingId,
      ),
    ).rejects.toThrow("NO_VALID_CREDIT");

    const [enrollment, debits] = await Promise.all([
      platformPrisma.enrollment.findUnique({
        where: { id: noCreditWaitingId },
      }),
      platformPrisma.creditLedgerEntry.findMany({
        where: {
          organizationId,
          sourceType: "CLASS_BOOKING",
          sourceId: noCreditWaitingId,
        },
      }),
    ]);
    expect(enrollment?.status).toBe("WAITLISTED");
    expect(debits).toHaveLength(0);
  });

  it("keeps a class session with a BOOKED enrollment for historical integrity", async () => {
    const bookedCustomer = await platformPrisma.customerProfile.create({
      data: { organizationId, fullName: "Booked customer" },
    });
    const bookedSession = await platformPrisma.classSession.create({
      data: {
        organizationId,
        classScheduleId: scheduleId,
        startsAt: new Date(startAt.getTime() + 24 * 60 * 60 * 1000),
        endsAt: new Date(endAt.getTime() + 24 * 60 * 60 * 1000),
      },
    });
    await platformPrisma.enrollment.create({
      data: {
        organizationId,
        classScheduleId: scheduleId,
        classSessionId: bookedSession.id,
        customerProfileId: bookedCustomer.id,
        status: "BOOKED",
      },
    });
    const service = new ClassService(
      new ClassRepository(createTenantDb(organizationId)),
      { requireDelete: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.deleteSession(
        {
          organizationId,
          userId: "staff_test",
          role: "ADMIN",
          permissions: ["classes.delete"],
        },
        bookedSession.id,
      ),
    ).rejects.toThrow("Cannot delete session with enrollments");

    const persisted = await platformPrisma.classSession.findUnique({
      where: { id: bookedSession.id },
    });
    expect(persisted?.deletedAt).toBeNull();
  });

  it("calendar reads do not invent class sessions or change private-class settings", async () => {
    const unmaterialized = await platformPrisma.classSchedule.create({
      data: {
        organizationId,
        name: "Unmaterialized private class",
        classType: "PRIVATE_CLASS",
        isPrivate: true,
        maxCapacity: 4,
        startAt,
        endAt,
      },
    });
    const service = new ClassService(
      new ClassRepository(createTenantDb(organizationId)),
      { requireRead: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      {} as never,
    );

    const calendar = await service.getCalendarSchedule(
      {
        organizationId,
        userId: "staff_test",
        role: "ADMIN",
        permissions: ["classes.read"],
      },
      { timeframe: "upcoming", classScheduleId: unmaterialized.id },
    );

    const [sessionCount, persisted] = await Promise.all([
      platformPrisma.classSession.count({
        where: { organizationId, classScheduleId: unmaterialized.id },
      }),
      platformPrisma.classSchedule.findUnique({
        where: { id: unmaterialized.id },
      }),
    ]);
    expect(calendar).toEqual([]);
    expect(sessionCount).toBe(0);
    expect(persisted?.classType).toBe("PRIVATE_CLASS");
    expect(persisted?.maxCapacity).toBe(4);
  });
});
