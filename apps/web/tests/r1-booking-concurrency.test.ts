/**
 * apps/web/tests/r1-booking-concurrency.test.ts
 *
 * Booking Concurrency & Advisory Lock Adversarial Test Suite
 *
 * Requirements (GAP-003 / R1-8 to R1-13):
 * 1. Last-slot race condition: 2 concurrent bookings for 1 remaining capacity slot.
 *    Exactly ONE succeeds, the other fails with capacity error. Total confirmed = 1.
 * 2. One-credit race condition: 2 concurrent bookings using 1 remaining credit.
 *    Exactly ONE succeeds, credit decremented to 0, second rejected with INSUFFICIENT_CREDIT.
 *    Balance NEVER goes negative.
 * 3. Idempotency: Replaying with identical key returns cached result; replaying with
 *    conflicting payload raises IdempotencyConflictError.
 * 4. Double cancellation: Concurrent cancellations of the same booking restore credit
 *    EXACTLY ONCE, never creating phantom credits.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@stuvin/db";
import {
  PortalBookingService,
  PortalConcurrencyError,
  PortalDomainError,
  IdempotencyConflictError,
  type TenantContext,
} from "@stuvin/portal";

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  "postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev";

describe("R1-8 to R1-13 Customer Booking Concurrency Suite (GAP-003)", () => {
  let adminClient: PrismaClient;
  const service = new PortalBookingService();

  const orgId = `org_bk_${Date.now()}`;
  const user1Id = `usr_bk1_${Date.now()}`;
  const user2Id = `usr_bk2_${Date.now()}`;

  let customer1Id: string;
  let customer2Id: string;
  let offeringId: string;
  let teacherId: string;

  const ctx1: TenantContext = {
    organizationId: orgId,
    userId: user1Id,
    permissions: [
      "customer_portal.access",
      "customer_booking.create",
      "customer_booking.cancel",
    ],
  };

  const ctx2: TenantContext = {
    organizationId: orgId,
    userId: user2Id,
    permissions: [
      "customer_portal.access",
      "customer_booking.create",
      "customer_booking.cancel",
    ],
  };

  beforeAll(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    });

    // 1. Organization & Workspace
    await adminClient.organization.create({
      data: {
        id: orgId,
        name: "Concurrency Test Studio",
        slug: `concurrency-studio-${Date.now()}`,
      },
    });

    // 2. Users
    await adminClient.user.createMany({
      data: [
        {
          id: user1Id,
          email: `c1_${Date.now()}@test.com`,
          name: "Customer One",
        },
        {
          id: user2Id,
          email: `c2_${Date.now()}@test.com`,
          name: "Customer Two",
        },
      ],
    });

    // 3. Customer Profiles & Students
    const cp1 = await adminClient.customerProfile.create({
      data: {
        organizationId: orgId,
        userId: user1Id,
        fullName: "Customer One",
        email: `c1_${Date.now()}@test.com`,
        status: "ACTIVE",
      },
    });
    customer1Id = cp1.id;

    const cp2 = await adminClient.customerProfile.create({
      data: {
        organizationId: orgId,
        userId: user2Id,
        fullName: "Customer Two",
        email: `c2_${Date.now()}@test.com`,
        status: "ACTIVE",
      },
    });
    customer2Id = cp2.id;

    // 4. CustomerPortalAccess
    await adminClient.customerPortalAccess.createMany({
      data: [
        {
          organizationId: orgId,
          userId: user1Id,
          customerProfileId: customer1Id,
          accessRole: "SELF",
          status: "ACTIVE",
        },
        {
          organizationId: orgId,
          userId: user2Id,
          customerProfileId: customer2Id,
          accessRole: "SELF",
          status: "ACTIVE",
        },
      ],
    });

    // 5. Offering
    const offering = await adminClient.offering.create({
      data: {
        organizationId: orgId,
        name: "Concurrency Yoga Class",
        type: "CLASS",
        status: "ACTIVE",
      },
    });
    offeringId = offering.id;

    // 6. Staff & Instructor
    const staff = await adminClient.staffProfile.create({
      data: {
        organizationId: orgId,
        fullName: "Master Instructor",
      },
    });
    const instructor = await adminClient.instructorProfile.create({
      data: {
        organizationId: orgId,
        staffProfileId: staff.id,
        fullName: "Master Instructor",
        status: "ACTIVE",
      },
    });
    teacherId = instructor.id;
  });

  afterAll(async () => {
    // Cleanup
    await adminClient.outboxEvent
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.creditLedgerEntry
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.entitlement
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.enrollment
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.classSchedule
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.instructorProfile
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.staffProfile
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.offering
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.customerPortalAccess
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.customerProfile
      .deleteMany({ where: { organizationId: orgId } })
      .catch(() => {});
    await adminClient.user
      .deleteMany({ where: { id: { in: [user1Id, user2Id] } } })
      .catch(() => {});
    await adminClient.organization
      .deleteMany({ where: { id: orgId } })
      .catch(() => {});
    await adminClient.$disconnect();
  });

  it("1. Last-Slot Race Condition: 2 concurrent bookings for 1 seat strictly admits exactly 1", async () => {
    // Create class schedule with maxCapacity = 1
    const schedule = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: orgId,
        offeringId,
        instructorProfileId: teacherId,
        name: "Single Slot Yoga",
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        maxCapacity: 1,
        status: "SCHEDULED",
      },
    });

    // Fire 2 concurrent bookings with allowWaitlist = false
    const results = await Promise.allSettled([
      service.bookClass(ctx1, {
        customerProfileId: customer1Id,
        classScheduleId: schedule.id,
        useCredit: false,
        allowWaitlist: false,
      }),
      service.bookClass(ctx2, {
        customerProfileId: customer2Id,
        classScheduleId: schedule.id,
        useCredit: false,
        allowWaitlist: false,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Rejected one must fail with concurrency/capacity error
    const rejectionReason = (rejected[0] as PromiseRejectedResult).reason;
    expect(rejectionReason).toBeInstanceOf(PortalConcurrencyError);
    expect(rejectionReason.message).toMatch(/full/i);

    // DB verification: total active enrollments strictly = 1
    const dbEnrollments = await adminClient.enrollment.findMany({
      where: {
        organizationId: orgId,
        classScheduleId: schedule.id,
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    expect(dbEnrollments).toHaveLength(1);
  });

  it("2. One-Credit Race Condition: 2 concurrent bookings for 1 credit never creates negative balance", async () => {
    // Entitlement with remainingCredits = 1
    const ent = await adminClient.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customer1Id,
        offeringId,
        status: "ACTIVE",
        initialCredits: 1,
        remainingCredits: 1,
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86400000 * 30),
      },
    });

    // 2 separate class schedules with plenty of capacity
    const [schedA, schedB] = await Promise.all([
      adminClient.classSchedule.create({
        data: {
          enrollmentFeeAmount: 0,
          enrollmentFeeCurrency: "VND",
          organizationId: orgId,
          offeringId,
          instructorProfileId: teacherId,
          name: "Class A (Morning)",
          startAt: new Date(Date.now() + 86400000 * 2),
          endAt: new Date(Date.now() + 86400000 * 2 + 3600000),
          maxCapacity: 10,
          status: "SCHEDULED",
        },
      }),
      adminClient.classSchedule.create({
        data: {
          enrollmentFeeAmount: 0,
          enrollmentFeeCurrency: "VND",
          organizationId: orgId,
          offeringId,
          instructorProfileId: teacherId,
          name: "Class B (Evening)",
          startAt: new Date(Date.now() + 86400000 * 3),
          endAt: new Date(Date.now() + 86400000 * 3 + 3600000),
          maxCapacity: 10,
          status: "SCHEDULED",
        },
      }),
    ]);

    // Fire 2 concurrent bookings from Customer 1 using credit
    const results = await Promise.allSettled([
      service.bookClass(ctx1, {
        customerProfileId: customer1Id,
        classScheduleId: schedA.id,
        useCredit: true,
      }),
      service.bookClass(ctx1, {
        customerProfileId: customer1Id,
        classScheduleId: schedB.id,
        useCredit: true,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const rejectionReason = (rejected[0] as PromiseRejectedResult).reason;
    expect(rejectionReason).toBeInstanceOf(PortalDomainError);
    expect(["INSUFFICIENT_CREDIT", "PORTAL_CONCURRENCY_CONFLICT"]).toContain(
      rejectionReason.code,
    );

    // Verify DB entitlement: remainingCredits is strictly 0 (not -1!)
    const freshEnt = await adminClient.entitlement.findUnique({
      where: { id: ent.id },
    });
    expect(freshEnt?.remainingCredits).toBe(0);

    // Verify CreditLedgerEntry: exactly 1 debit entry
    const debits = await adminClient.creditLedgerEntry.findMany({
      where: {
        organizationId: orgId,
        entitlementId: ent.id,
        type: "CREDIT_CONSUMED",
      },
    });
    expect(debits).toHaveLength(1);
    expect(debits[0]!.amount).toBe(-1);
    expect(debits[0]!.balanceAfter).toBe(0);
  });

  it("3. Idempotency Conflict & Replay Protection", async () => {
    const schedule = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: orgId,
        offeringId,
        instructorProfileId: teacherId,
        name: "Idempotency Test Class",
        startAt: new Date(Date.now() + 86400000 * 4),
        endAt: new Date(Date.now() + 86400000 * 4 + 3600000),
        maxCapacity: 5,
        status: "SCHEDULED",
      },
    });

    const altSchedule = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: orgId,
        offeringId,
        instructorProfileId: teacherId,
        name: "Conflicting Class",
        startAt: new Date(Date.now() + 86400000 * 5),
        endAt: new Date(Date.now() + 86400000 * 5 + 3600000),
        maxCapacity: 5,
        status: "SCHEDULED",
      },
    });

    const idemKey = `idemp_test_${Date.now()}`;

    // 1st call: Succeeds
    const firstBooking = await service.bookClass(ctx2, {
      customerProfileId: customer2Id,
      classScheduleId: schedule.id,
      useCredit: false,
      idempotencyKey: idemKey,
    });
    expect(firstBooking).toBeDefined();
    expect(firstBooking.id).toBeDefined();

    // 2nd call with identical payload & key: Returns cached enrollment
    const replayedBooking = await service.bookClass(ctx2, {
      customerProfileId: customer2Id,
      classScheduleId: schedule.id,
      useCredit: false,
      idempotencyKey: idemKey,
    });
    expect(replayedBooking.id).toBe(firstBooking.id);

    // 3rd call with same key but DIFFERENT payload (different schedule): Throws IdempotencyConflictError
    await expect(
      service.bookClass(ctx2, {
        customerProfileId: customer2Id,
        classScheduleId: altSchedule.id, // Conflict!
        useCredit: false,
        idempotencyKey: idemKey,
      }),
    ).rejects.toThrow(IdempotencyConflictError);
  });

  it("4. Double Cancellation Protection: Concurrent cancellations restore credit exactly once", async () => {
    // Give customer 1 credit
    const ent = await adminClient.entitlement.create({
      data: {
        organizationId: orgId,
        customerId: customer1Id,
        offeringId,
        status: "ACTIVE",
        initialCredits: 1,
        remainingCredits: 1,
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86400000 * 30),
      },
    });

    const schedule = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: orgId,
        offeringId,
        instructorProfileId: teacherId,
        name: "Cancellation Test Class",
        startAt: new Date(Date.now() + 86400000 * 6),
        endAt: new Date(Date.now() + 86400000 * 6 + 3600000),
        maxCapacity: 5,
        status: "SCHEDULED",
      },
    });

    // Book the class, consuming the 1 credit
    const enrollment = await service.bookClass(ctx1, {
      customerProfileId: customer1Id,
      classScheduleId: schedule.id,
      useCredit: true,
    });

    // Verify balance dropped to 0
    const midEnt = await adminClient.entitlement.findUnique({
      where: { id: ent.id },
    });
    expect(midEnt?.remainingCredits).toBe(0);

    // Fire 2 concurrent cancellations for the exact same booking
    const cancelResults = await Promise.allSettled([
      service.cancelBooking(ctx1, {
        customerProfileId: customer1Id,
        bookingType: "CLASS_ENROLLMENT",
        bookingId: enrollment.id,
      }),
      service.cancelBooking(ctx1, {
        customerProfileId: customer1Id,
        bookingType: "CLASS_ENROLLMENT",
        bookingId: enrollment.id,
      }),
    ]);

    // Both should settle cleanly without crash
    expect(cancelResults[0].status).toBe("fulfilled");
    expect(cancelResults[1].status).toBe("fulfilled");

    // Entitlement credit balance MUST be restored to exactly 1 (NOT 2 phantom credits!)
    const postEnt = await adminClient.entitlement.findUnique({
      where: { id: ent.id },
    });
    expect(postEnt?.remainingCredits).toBe(1);

    // CreditLedgerEntry MUST contain exactly 1 CREDIT_RESTORED entry for this enrollment
    const restores = await adminClient.creditLedgerEntry.findMany({
      where: {
        organizationId: orgId,
        customerId: customer1Id,
        type: "CREDIT_RESTORED",
        idempotencyKey: `cle_cxl_${enrollment.id}`,
      },
    });
    expect(restores).toHaveLength(1);
    expect(restores[0]!.amount).toBe(1);
    expect(restores[0]!.balanceAfter).toBe(1);
  });

  it("5. 10-Way Last-Slot Race Condition: 10 concurrent bookings for 1 seat strictly admits exactly 1, 9 fail with concurrency error", async () => {
    const testUsers = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const u = await adminClient.user.create({
          data: {
            email: `race10_${Date.now()}_${i}@test.com`,
            name: `Race User ${i}`,
          },
        });
        const cp = await adminClient.customerProfile.create({
          data: {
            organizationId: orgId,
            userId: u.id,
            fullName: `Race User ${i}`,
            status: "ACTIVE",
          },
        });
        await adminClient.customerPortalAccess.create({
          data: {
            organizationId: orgId,
            userId: u.id,
            customerProfileId: cp.id,
            accessRole: "SELF",
            status: "ACTIVE",
          },
        });
        const ctx: TenantContext = {
          organizationId: orgId,
          userId: u.id,
          permissions: ["customer_portal.access", "customer_booking.create"],
        };
        return { user: u, profile: cp, ctx };
      }),
    );

    const schedule = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: orgId,
        offeringId,
        instructorProfileId: teacherId,
        name: "10-Way Single Slot Class",
        startAt: new Date(Date.now() + 86400000 * 7),
        endAt: new Date(Date.now() + 86400000 * 7 + 3600000),
        maxCapacity: 1,
        status: "SCHEDULED",
      },
    });

    const results = await Promise.allSettled(
      testUsers.map(({ profile, ctx }) =>
        service.bookClass(ctx, {
          customerProfileId: profile.id,
          classScheduleId: schedule.id,
          useCredit: false,
          allowWaitlist: false,
        }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    for (const rej of rejected) {
      const reason = (rej as PromiseRejectedResult).reason;
      expect(reason).toBeInstanceOf(PortalConcurrencyError);
      expect(reason.message).toMatch(/full/i);
    }

    const dbEnrollments = await adminClient.enrollment.findMany({
      where: {
        organizationId: orgId,
        classScheduleId: schedule.id,
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    expect(dbEnrollments).toHaveLength(1);
  });
});
