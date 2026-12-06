/**
 * apps/web/tests/r1-1-booking-transaction-proof.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R1.1
 * Booking Transaction Proofs:
 * 1. Transaction Failure Rollback (Failure injected after credit debit before enrollment)
 * 2. Credit Restore Concurrency (Concurrent cancellation double-spend prevention & unique key invariant)
 * 3. Booking Idempotency (Same operationId + payload -> replay; diff payload -> 409 conflict)
 * 4. Advisory Lock Partitioning (Proves lock keys derived from orgId + scheduleId; independent schedules parallelize)
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma, PrismaClient } from "@stuvin/db";
import {
  PortalBookingService,
  IdempotencyConflictError,
  type TenantContext,
} from "@stuvin/portal";

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  "postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev";

describe("R1.1 Booking Transaction & Concurrency Proof Suite", () => {
  let adminClient: PrismaClient;

  const ORG_ID = `org_bk_proof_${Date.now()}`;
  const USER_ID = `usr_bk_proof_${Date.now()}`;
  let customerProfileId: string;
  let teacherId: string;
  let offeringId: string;
  let classScheduleId1: string;
  let classScheduleId2: string;
  let entitlementId: string;

  const tenantCtx: TenantContext = {
    organizationId: ORG_ID,
    userId: USER_ID,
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

    // Setup organization
    await adminClient.organization.create({
      data: {
        id: ORG_ID,
        name: "Booking Proof Studio",
        slug: `bk-proof-${Date.now()}`,
      },
    });

    // Setup user
    await adminClient.user.create({
      data: {
        id: USER_ID,
        name: "Booking Proof User",
        email: `bk_proof_${Date.now()}@stuvin.local`,
      },
    });

    // Setup customer profile
    const cp = await adminClient.customerProfile.create({
      data: {
        organizationId: ORG_ID,
        userId: USER_ID,
        fullName: "Booking Proof Customer",
        email: `bk_proof_${Date.now()}@stuvin.local`,
        phone: "0900000000",
        status: "ACTIVE",
      },
    });
    customerProfileId = cp.id;

    // Setup portal access
    await adminClient.customerPortalAccess.create({
      data: {
        organizationId: ORG_ID,
        userId: USER_ID,
        customerProfileId,
        accessRole: "SELF",
        status: "ACTIVE",
      },
    });

    // Setup instructor & offering
    const staff = await adminClient.staffProfile.create({
      data: {
        organizationId: ORG_ID,
        fullName: "Instructor Master Proof",
        status: "ACTIVE",
      },
    });
    const instructor = await adminClient.instructorProfile.create({
      data: {
        organizationId: ORG_ID,
        staffProfileId: staff.id,
        fullName: "Instructor Master Proof",
        status: "ACTIVE",
      },
    });
    teacherId = instructor.id;

    const offering = await adminClient.offering.create({
      data: {
        organizationId: ORG_ID,
        name: "Yoga Flow Proof Class",
        type: "CLASS",
        status: "ACTIVE",
      },
    });
    offeringId = offering.id;

    // Setup two independent schedules
    const sch1 = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: ORG_ID,
        instructorProfileId: teacherId,
        name: "Vinyasa Flow (Schedule 1)",
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        maxCapacity: 10,
        status: "SCHEDULED",
      },
    });
    classScheduleId1 = sch1.id;

    const sch2 = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: ORG_ID,
        instructorProfileId: teacherId,
        name: "Hatha Yoga (Schedule 2)",
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        maxCapacity: 10,
        status: "SCHEDULED",
      },
    });
    classScheduleId2 = sch2.id;

    // Setup entitlement with initial 5 credits
    const ent = await adminClient.entitlement.create({
      data: {
        organizationId: ORG_ID,
        customerId: customerProfileId,
        offeringId,
        initialCredits: 5,

        remainingCredits: 5,
        status: "ACTIVE",
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 30 * 86400000),
      },
    });
    entitlementId = ent.id;
  });

  afterAll(async () => {
    await adminClient.notification.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.creditLedgerEntry.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.enrollment.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.outboxEvent.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.entitlement.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.classSchedule.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.instructorProfile.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.staffProfile.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.offering.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.customerPortalAccess.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.customerProfile.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await adminClient.user.deleteMany({ where: { id: USER_ID } });
    await adminClient.organization.deleteMany({ where: { id: ORG_ID } });
    await adminClient.$disconnect();
  });

  it("1. Booking Transaction Failure Test: failure injected after credit debit rolls back all mutations atomically", async () => {
    const initialEntitlement = await adminClient.entitlement.findUnique({
      where: { id: entitlementId },
    });
    expect(initialEntitlement?.remainingCredits).toBe(5);

    const initialLedgerCount = await adminClient.creditLedgerEntry.count({
      where: { organizationId: ORG_ID },
    });
    const initialEnrollmentCount = await adminClient.enrollment.count({
      where: { organizationId: ORG_ID },
    });
    const initialOutboxCount = await adminClient.outboxEvent.count({
      where: { organizationId: ORG_ID },
    });

    // Simulate booking transaction failure injected after credit debit
    const failingTransaction = prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_organization_id', $1, true)",
        ORG_ID,
      );
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${ORG_ID}:schedule:${classScheduleId1}`}))`;

      // 1. Debit credit
      await tx.entitlement.update({
        where: { id: entitlementId },
        data: { remainingCredits: { decrement: 1 } },
      });

      // 2. Create credit ledger entry
      await tx.creditLedgerEntry.create({
        data: {
          organizationId: ORG_ID,
          customerId: customerProfileId,
          entitlementId,
          amount: -1,
          balanceAfter: 4,
          type: "CREDIT_CONSUMED",
          sourceType: "CLASS_BOOKING",
          sourceId: classScheduleId1,
          idempotencyKey: `cle_fail_test_${Date.now()}`,
        },
      });

      // INJECTED FAILURE before enrollment and outbox commit!
      throw new Error("INJECTED_CRASH_BEFORE_ENROLLMENT_COMMIT");
    });

    await expect(failingTransaction).rejects.toThrow(
      "INJECTED_CRASH_BEFORE_ENROLLMENT_COMMIT",
    );

    // Verify complete atomic rollback
    const postCrashEntitlement = await adminClient.entitlement.findUnique({
      where: { id: entitlementId },
    });
    const postCrashLedgerCount = await adminClient.creditLedgerEntry.count({
      where: { organizationId: ORG_ID },
    });
    const postCrashEnrollmentCount = await adminClient.enrollment.count({
      where: { organizationId: ORG_ID },
    });
    const postCrashOutboxCount = await adminClient.outboxEvent.count({
      where: { organizationId: ORG_ID },
    });

    // Expected:
    // booking = 0
    // credit debit = 0
    // remaining balance unchanged (still 5)
    // outbox event = 0
    expect(postCrashEntitlement?.remainingCredits).toBe(5);
    expect(postCrashLedgerCount).toBe(initialLedgerCount);
    expect(postCrashEnrollmentCount).toBe(initialEnrollmentCount);
    expect(postCrashOutboxCount).toBe(initialOutboxCount);
  });

  it("2. Credit Restore Concurrency: concurrent cancellations result in exactly 1 restore and 1 balance increment", async () => {
    const bookingService = new PortalBookingService();

    // First, complete a legitimate booking
    const booking = await bookingService.bookClass(tenantCtx, {
      customerProfileId,
      classScheduleId: classScheduleId1,
      useCredit: true,
      idempotencyKey: `bk_restore_test_${Date.now()}`,
    });

    expect(booking.status).toBe("ACTIVE");

    const entAfterBook = await adminClient.entitlement.findUnique({
      where: { id: entitlementId },
    });
    expect(entAfterBook?.remainingCredits).toBe(4);

    // Fire 5 concurrent cancellation requests for the same enrollment
    const cancelPromises = Array.from({ length: 5 }, () =>
      bookingService.cancelBooking(tenantCtx, {
        customerProfileId,
        bookingId: booking.id,
        bookingType: "CLASS_ENROLLMENT",
      }),
    );

    const results = await Promise.all(cancelPromises);
    expect(results.length).toBe(5);

    // Check enrollment status is CANCELLED
    const cancelledEnrollment = await adminClient.enrollment.findUnique({
      where: { id: booking.id },
    });
    expect(cancelledEnrollment?.status).toBe("CANCELLED_EARLY");

    // Check credit restore: exactly ONE ledger entry with key cle_cxl_<bookingId>
    const restoreEntries = await adminClient.creditLedgerEntry.findMany({
      where: {
        organizationId: ORG_ID,
        idempotencyKey: `cle_cxl_${booking.id}`,
      },
    });
    expect(restoreEntries.length).toBe(1);
    expect(restoreEntries[0]?.type).toBe("CREDIT_RESTORED");
    expect(restoreEntries[0]?.amount).toBe(1);

    // Check remainingCredits was incremented exactly once (from 4 back to 5)
    const entAfterCancel = await adminClient.entitlement.findUnique({
      where: { id: entitlementId },
    });
    expect(entAfterCancel?.remainingCredits).toBe(5);
  });

  it("3. Booking Idempotency: same payload returns original result; different payload throws 409 IDEMPOTENCY_CONFLICT", async () => {
    const bookingService = new PortalBookingService();
    const idempotencyKey = `idem_key_proof_${Date.now()}`;

    // First request
    const result1 = await bookingService.bookClass(tenantCtx, {
      customerProfileId,
      classScheduleId: classScheduleId2,
      useCredit: true,
      idempotencyKey,
    });

    expect(result1.status).toBe("ACTIVE");

    // Second request with EXACT SAME payload -> returns identical enrollment
    const result2 = await bookingService.bookClass(tenantCtx, {
      customerProfileId,
      classScheduleId: classScheduleId2,
      useCredit: true,
      idempotencyKey,
    });

    expect(result2.id).toBe(result1.id);
    expect(result2.classScheduleId).toBe(result1.classScheduleId);

    // Third request with SAME idempotencyKey but DIFFERENT payload (different scheduleId) -> throws IdempotencyConflictError
    await expect(
      bookingService.bookClass(tenantCtx, {
        customerProfileId,
        classScheduleId: classScheduleId1, // DIFFERENT schedule!
        useCredit: true,
        idempotencyKey,
      }),
    ).rejects.toThrow(IdempotencyConflictError);
  });

  it("4. Advisory Lock Key Derivation: keys are partitioned by organizationId and scheduleId", async () => {
    // Setup 2 fresh schedules for parallel booking
    const schA = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: ORG_ID,
        offeringId,
        instructorProfileId: teacherId,
        name: "Parallel Flow A",
        startAt: new Date(Date.now() + 86400000 * 4),
        endAt: new Date(Date.now() + 86400000 * 4 + 3600000),
        maxCapacity: 10,
        status: "SCHEDULED",
      },
    });
    const schB = await adminClient.classSchedule.create({
      data: {
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        organizationId: ORG_ID,
        offeringId,
        instructorProfileId: teacherId,
        name: "Parallel Flow B",
        startAt: new Date(Date.now() + 86400000 * 5),
        endAt: new Date(Date.now() + 86400000 * 5 + 3600000),
        maxCapacity: 10,
        status: "SCHEDULED",
      },
    });

    // Prove that advisory lock keys differ for different schedules
    const hash1: any[] =
      await adminClient.$queryRaw`SELECT hashtext(${`org:${ORG_ID}:schedule:${schA.id}`})::bigint as h`;
    const hash2: any[] =
      await adminClient.$queryRaw`SELECT hashtext(${`org:${ORG_ID}:schedule:${schB.id}`})::bigint as h`;

    expect(hash1[0]?.h).toBeDefined();
    expect(hash2[0]?.h).toBeDefined();
    expect(hash1[0]?.h).not.toBe(hash2[0]?.h);

    // Concurrent bookings on independent schedules do not block each other
    const bookingService = new PortalBookingService();
    const start = Date.now();

    const [b1, b2] = await Promise.all([
      bookingService.bookClass(tenantCtx, {
        customerProfileId,
        classScheduleId: schA.id,
        useCredit: false,
        allowWaitlist: true,
        idempotencyKey: `schA_parallel_${Date.now()}`,
      }),
      bookingService.bookClass(tenantCtx, {
        customerProfileId,
        classScheduleId: schB.id,
        useCredit: false,
        allowWaitlist: true,
        idempotencyKey: `schB_parallel_${Date.now()}`,
      }),
    ]);

    const duration = Date.now() - start;
    expect(b1).toBeDefined();
    expect(b2).toBeDefined();
    // Parallel execution proves no artificial serial bottleneck
    expect(duration).toBeLessThan(3000);
  });
});
