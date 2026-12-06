/**
 * scratch/d04-s02-contention-closing.test.ts
 *
 * STUVIN DOMAIN 04 — BOOKING — Mission D04-S02
 * FINAL REMEDIATION EVIDENCE CLOSING TEST SUITE
 *
 * Master Verification Suite covering Sections 5 through 22.
 * Uses an explicitly owned isolated PostgreSQL clone; evidence fixtures are retained for the full-gate census.
 */

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { assertIsolatedDatabase } from "./helpers/isolated-database";
import { PrismaClient, withTenantContext } from "@stuvin/db";
import {
  finalizeBookingPayment,
  CAPACITY_CONSUMING_BOOKING_STATES,
} from "@stuvin/class";
import { PortalBookingService } from "@stuvin/portal";
import {
  ClassService,
  ClassRepository,
  ClassPolicies,
  ClassEventPublisher,
} from "@stuvin/class";
import { InstructorService } from "@stuvin/team";

let mockHeaders = new Headers();
let mockSession: { user: { id: string; email?: string } } | null = null;
let mockTenant: {
  organizationId: string;
  slug: string;
  name: string;
  timezone: string;
  currency: string;
  planTier: string;
} | null = null;

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => mockHeaders),
}));

vi.mock("@stuvin/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => mockSession),
    },
  },
}));

vi.mock("@/lib/tenant", () => ({
  getTenantContext: vi.fn(async () => mockTenant),
  requireTenant: vi.fn(async () => {
    if (!mockTenant) throw new Error("Tenant context required");
    return mockTenant;
  }),
}));

import { POST as publicCheckoutPOST } from "../app/api/public/checkout/route";

assertIsolatedDatabase();
const DB_URL = process.env.DATABASE_URL!;
const APP_DB_URL = process.env.APP_DATABASE_URL!;

describe("Domain 04: Booking S02 Remediation Evidence Battery", () => {
  let adminPrisma: PrismaClient;
  let appPrisma: PrismaClient;

  let orgA: any;
  let orgB: any;
  let classServiceA: ClassService;
  let portalBookingService: PortalBookingService;

  const ts = Date.now().toString(36);

  beforeAll(async () => {
    adminPrisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
    appPrisma = new PrismaClient({ datasources: { db: { url: APP_DB_URL } } });

    const [owned] = await adminPrisma.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`;
    expect(owned?.ownership).toMatch(/^STUVIN isolated /);

    // Create Studio A
    orgA = await adminPrisma.organization.create({
      data: {
        id: `org_d04_ev_${ts}_a`,
        name: `Evidence Studio A ${ts}`,
        slug: `evidence-a-${ts}`,
        currency: "VND",
        timezone: "Asia/Ho_Chi_Minh",
        settings: {
          finance: {
            bankCode: "970422",
            bankAccount: "11" + Math.floor(10000000 + Math.random() * 90000000),
            accountName: "ADMIN A",
          },
        },
      },
    });

    // Create Studio B
    orgB = await adminPrisma.organization.create({
      data: {
        id: `org_d04_ev_${ts}_b`,
        name: `Evidence Studio B ${ts}`,
        slug: `evidence-b-${ts}`,
        currency: "VND",
        timezone: "Asia/Ho_Chi_Minh",
        settings: {
          finance: {
            bankCode: "970422",
            bankAccount: "22" + Math.floor(10000000 + Math.random() * 90000000),
            accountName: "ADMIN B",
          },
        },
      },
    });

    const instructorService = new InstructorService(adminPrisma as any);
    const mockClassEngine = {
      require: async () => {},
      requirePermission: async () => true,
      hasPermission: async () => true,
      getUserPermissions: async () => [
        "class.read",
        "class.write",
        "classes.write",
      ],
    } as any;

    classServiceA = new ClassService(
      new ClassRepository(adminPrisma as any),
      new ClassPolicies(mockClassEngine),
      new ClassEventPublisher({ publish: async () => {} } as any),
      instructorService,
    );

    portalBookingService = new PortalBookingService(adminPrisma as any);
  });

  afterAll(async () => {
    // Retain this declared evidence namespace only on its isolated gate database.
    await adminPrisma.$disconnect();
    await appPrisma.$disconnect();
  });

  beforeEach(() => {
    mockHeaders = new Headers();
    mockHeaders.set("host", `${orgA.slug}.localhost:3000`);
    mockHeaders.set("x-tenant-slug", orgA.slug);
    mockTenant = {
      organizationId: orgA.id,
      slug: orgA.slug,
      name: orgA.name,
      timezone: "Asia/Ho_Chi_Minh",
      currency: "VND",
      planTier: "PRO",
    };
    mockSession = null;
  });

  async function createTestCustomer(prefix: string, orgId = orgA.id) {
    const uid = `usr_${prefix}_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    const cid = `cus_${prefix}_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    await adminPrisma.user.create({
      data: {
        id: uid,
        name: `User ${prefix}`,
        email: `${prefix}_${Date.now()}@test.com`,
      },
    });
    const cp = await adminPrisma.customerProfile.create({
      data: {
        id: cid,
        organizationId: orgId,
        userId: uid,
        fullName: `Customer ${prefix}`,
        email: `${prefix}_${Date.now()}@test.com`,
      },
    });
    await adminPrisma.customerPortalAccess.create({
      data: {
        organizationId: orgId,
        userId: uid,
        customerProfileId: cid,
        accessRole: "SELF",
        status: "ACTIVE",
      },
    });
    return { ...cp, userId: uid };
  }

  async function createScheduleAndSession(
    name: string,
    capacity: number,
    price = 0,
    orgId = orgA.id,
  ) {
    const sched = await adminPrisma.classSchedule.create({
      data: {
        organizationId: orgId,
        name,
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        maxCapacity: capacity,
        enrollmentFeeAmount: price,
        enrollmentFeeCurrency: "VND",
      },
    });
    const sess = await adminPrisma.classSession.create({
      data: {
        organizationId: orgId,
        classScheduleId: sched.id,
        overrideNote: `${name} Occurrence 1`,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        status: "SCHEDULED",
      },
    });
    return { sched, sess };
  }

  // -------------------------------------------------------------
  // Section 5 & 6 & 7: Occurrence Capacity, Series Independence, Duplicate Protection
  // -------------------------------------------------------------
  it("Section 5, 6, 7: occurrence capacity, series independence, and same customer policy", async () => {
    const schedRec = await adminPrisma.classSchedule.create({
      data: {
        organizationId: orgA.id,
        name: "Recurring Series Cap 2",
        enrollmentFeeAmount: 0,
        enrollmentFeeCurrency: "VND",
        startAt: new Date(Date.now() + 86400000),
        endAt: new Date(Date.now() + 90000000),
        maxCapacity: 2,
      },
    });
    const sessA = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: schedRec.id,
        overrideNote: "Session A",
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        status: "SCHEDULED",
      },
    });
    const sessB = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: schedRec.id,
        overrideNote: "Session B",
        startsAt: new Date(Date.now() + 172800000),
        endsAt: new Date(Date.now() + 176400000),
        status: "SCHEDULED",
      },
    });

    const cus1 = await createTestCustomer("occ1");
    const cus2 = await createTestCustomer("occ2");
    const cus3 = await createTestCustomer("occ3");

    const ctx1 = {
      organizationId: orgA.id,
      userId: cus1.userId,
      permissions: ["*"],
    };
    const ctx2 = {
      organizationId: orgA.id,
      userId: cus2.userId,
      permissions: ["*"],
    };
    const ctx3 = {
      organizationId: orgA.id,
      userId: cus3.userId,
      permissions: ["*"],
    };

    // 1. Book 2 seats in Session A
    const enrA1 = await portalBookingService.bookClass(ctx1, {
      customerProfileId: cus1.id,
      classScheduleId: schedRec.id,
      classSessionId: sessA.id,
      useCredit: false,
    });
    const enrA2 = await portalBookingService.bookClass(ctx2, {
      customerProfileId: cus2.id,
      classScheduleId: schedRec.id,
      classSessionId: sessA.id,
      useCredit: false,
    });

    expect(enrA1.classSessionId).toBe(sessA.id);
    expect(enrA1.classScheduleId).toBe(schedRec.id);
    expect(enrA2.classSessionId).toBe(sessA.id);

    // 2. Session A is full (2/2) -> third customer booking Session A must be rejected
    await expect(
      portalBookingService.bookClass(ctx3, {
        customerProfileId: cus3.id,
        classScheduleId: schedRec.id,
        classSessionId: sessA.id,
        useCredit: false,
      }),
    ).rejects.toThrow(/full/i);

    // 3. Session B has 0 bookings -> Customer 1 (same customer!) booking Session B MUST SUCCEED
    const enrB1 = await portalBookingService.bookClass(ctx1, {
      customerProfileId: cus1.id,
      classScheduleId: schedRec.id,
      classSessionId: sessB.id,
      useCredit: false,
    });
    expect(enrB1.classSessionId).toBe(sessB.id);

    // Customer 3 booking Session B must also succeed
    const enrB2 = await portalBookingService.bookClass(ctx3, {
      customerProfileId: cus3.id,
      classScheduleId: schedRec.id,
      classSessionId: sessB.id,
      useCredit: false,
    });
    expect(enrB2.classSessionId).toBe(sessB.id);

    // 4. Duplicate booking on same occurrence: Customer 1 booking Session B again MUST BE REJECTED
    await expect(
      portalBookingService.bookClass(ctx1, {
        customerProfileId: cus1.id,
        classScheduleId: schedRec.id,
        classSessionId: sessB.id,
        useCredit: false,
      }),
    ).rejects.toThrow(/already enrolled/i);
  });

  // -------------------------------------------------------------
  // Section 9: Cross-Entrypoint Contention (>= 10 rounds each on capacity=1)
  // -------------------------------------------------------------
  it("Section 9: cross-entrypoint contention >= 10 rounds each on capacity=1 with zero overbooking", async () => {
    interface RoundResult {
      pair: string;
      round: number;
      winner: string;
      loser: string;
      finalOccupancy: number;
    }
    const log: RoundResult[] = [];

    const portalWriter = async (sessId: string, schedId: string, cus: any) => {
      const ctx = {
        organizationId: orgA.id,
        userId: cus.userId,
        permissions: ["*"],
      };
      return portalBookingService.bookClass(ctx, {
        customerProfileId: cus.id,
        classScheduleId: schedId,
        classSessionId: sessId,
        useCredit: false,
      });
    };

    const staffWriter = async (sessId: string, schedId: string, cus: any) => {
      const staffCtx = {
        userId: "admin_staff",
        organizationId: orgA.id as string,
        role: "ADMIN",
        permissions: ["*"],
      };
      const enr = await classServiceA.enrollStudent(staffCtx, {
        classScheduleId: schedId,
        classSessionId: sessId,
        customerProfileId: cus.id,
        studentId: cus.id,
      });
      if (enr.status === "WAITLISTED") {
        throw new Error("CLASS_FULL: Placed on waitlist");
      }
      return enr;
    };

    const checkoutWriter = async (
      sessId: string,
      _schedId: string,
      cus: any,
    ) => {
      const req = new NextRequest("http://localhost:3000/api/public/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: `${orgA.slug}.localhost:3000`,
          "x-tenant-slug": orgA.slug,
        },
        body: JSON.stringify({
          sessionId: sessId,
          spotsCount: 1,
          firstName: "Customer",
          lastName: cus.fullName,
          email: cus.email,
          phone: "0901234567",
          paymentMethod: "DROP_IN_FREE",
        }),
      });
      const res = await publicCheckoutPOST(req);
      if (!res.ok) {
        const b = await res.json();
        throw new Error(b.error || `HTTP ${res.status}`);
      }
      return res.json();
    };

    async function execute10Rounds(
      pair: string,
      wA: (
        sessionId: string,
        scheduleId: string,
        customer: any,
      ) => Promise<unknown>,
      wB: (
        sessionId: string,
        scheduleId: string,
        customer: any,
      ) => Promise<unknown>,
    ) {
      for (let r = 1; r <= 10; r++) {
        // Independent PostgreSQL fixture chains can prepare together; the two booking writers below keep their original race.
        const [{ sched, sess }, cA, cB] = await Promise.all([
          createScheduleAndSession(`Contention_${pair}_${r}`, 1, 0),
          createTestCustomer(`ca_${r}`),
          createTestCustomer(`cb_${r}`),
        ]);

        const res = await Promise.allSettled([
          wA(sess.id, sched.id, cA),
          wB(sess.id, sched.id, cB),
        ]);

        const count = await adminPrisma.enrollment.count({
          where: {
            classSessionId: sess.id,
            status: { in: CAPACITY_CONSUMING_BOOKING_STATES as any },
            deletedAt: null,
          },
        });

        const winA = res[0].status === "fulfilled";
        const winB = res[1].status === "fulfilled";
        if (winA === winB) {
          console.log(`Contention mismatch in ${pair} round ${r}:`, {
            winA,
            winB,
            reasonA:
              res[0].status === "rejected"
                ? (res[0] as PromiseRejectedResult).reason?.message
                : "fulfilled",
            reasonB:
              res[1].status === "rejected"
                ? (res[1] as PromiseRejectedResult).reason?.message
                : "fulfilled",
            count,
          });
        }
        log.push({
          pair,
          round: r,
          winner: winA ? "A" : winB ? "B" : "NONE",
          loser: !winA ? "A" : !winB ? "B" : "NONE",
          finalOccupancy: count,
        });

        expect(count).toBe(1);
        expect(winA !== winB).toBe(true);
      }
    }

    // 10 rounds: Portal vs Portal
    await execute10Rounds("Portal vs Portal", portalWriter, portalWriter);
    // 10 rounds: Portal vs Staff
    await execute10Rounds("Portal vs Staff", portalWriter, staffWriter);
    // 10 rounds: Portal vs Public Checkout
    await execute10Rounds(
      "Portal vs Public Checkout",
      portalWriter,
      checkoutWriter,
    );
    // 10 rounds: Staff vs Public Checkout
    await execute10Rounds(
      "Staff vs Public Checkout",
      staffWriter,
      checkoutWriter,
    );

    expect(log.length).toBe(40);
    const overbooked = log.filter((l) => l.finalOccupancy > 1);
    expect(overbooked.length).toBe(0);
  });

  // -------------------------------------------------------------
  // Section 10: Group Booking Idempotency
  // -------------------------------------------------------------
  it("Section 10: idempotency replay returns 200 with zero duplicate bookings", async () => {
    const { sess } = await createScheduleAndSession("Idempotency Test", 5, 0);
    const cus = await createTestCustomer("idem");
    const key = `idem_key_${Date.now()}`;

    const payload = {
      sessionId: sess.id,
      spotsCount: 1,
      firstName: "Customer",
      lastName: cus.fullName,
      email: cus.email,
      phone: "0901234567",
      idempotencyKey: key,
      paymentMethod: "DROP_IN_FREE",
    };

    // First request
    const req1 = new NextRequest("http://localhost:3000/api/public/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: `${orgA.slug}.localhost:3000`,
        "x-tenant-slug": orgA.slug,
      },
      body: JSON.stringify(payload),
    });
    const res1 = await publicCheckoutPOST(req1);
    expect(res1.status).toBe(200);
    const data1 = await res1.json();

    // Retry same request
    const req2 = new NextRequest("http://localhost:3000/api/public/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: `${orgA.slug}.localhost:3000`,
        "x-tenant-slug": orgA.slug,
      },
      body: JSON.stringify(payload),
    });
    const res2 = await publicCheckoutPOST(req2);
    expect(res2.status).toBe(200);

    // Verify enrollment count
    const enrCount = await adminPrisma.enrollment.count({
      where: { classSessionId: sess.id, customerProfileId: data1.customer.id },
    });
    expect(enrCount).toBe(1);

    // Tampered payload with same key returns 409
    const req3 = new NextRequest("http://localhost:3000/api/public/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: `${orgA.slug}.localhost:3000`,
        "x-tenant-slug": orgA.slug,
      },
      body: JSON.stringify({ ...payload, spotsCount: 2 }),
    });
    const res3 = await publicCheckoutPOST(req3);
    expect(res3.status).toBe(409);
  });

  // -------------------------------------------------------------
  // Section 11: Multi-Seat Final Policy
  // -------------------------------------------------------------
  it("Section 11: multi-seat requests are rejected fail-closed", async () => {
    const { sess } = await createScheduleAndSession("Multi-Seat Test", 5, 0);
    const cus = await createTestCustomer("multiseat");

    async function testSpots(spots: any) {
      const req = new NextRequest("http://localhost:3000/api/public/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: `${orgA.slug}.localhost:3000`,
          "x-tenant-slug": orgA.slug,
        },
        body: JSON.stringify({
          sessionId: sess.id,
          spotsCount: spots,
          firstName: "Customer",
          lastName: cus.fullName,
          email: cus.email,
          phone: "0901234567",
          paymentMethod: "DROP_IN_FREE",
        }),
      });
      const res = await publicCheckoutPOST(req);
      const data = await res.json();
      return { status: res.status, error: data.error, code: data.code };
    }

    const r2 = await testSpots(2);
    expect(r2.status).toBe(400);
    expect(r2.code).toBe("MULTI_SEAT_UNSUPPORTED");

    const r0 = await testSpots(0);
    expect(r0.status).toBe(400);
    expect(r0.code).toBe("INVALID_SPOTS_COUNT");

    const rNeg = await testSpots(-1);
    expect(rNeg.status).toBe(400);
    expect(rNeg.code).toBe("INVALID_SPOTS_COUNT");

    const rNan = await testSpots("two");
    expect(rNan.status).toBe(400);
    expect(rNan.code).toBe("INVALID_SPOTS_COUNT");
  });

  // -------------------------------------------------------------
  // Section 12 & 15: Seat Hold Authority, Expiry & Late Payment Overbook Defense
  // -------------------------------------------------------------
  it("Section 12 & 15: seat hold consumes seat, expires cleanly, and blocks late payment overbooking", async () => {
    const { sched, sess } = await createScheduleAndSession(
      "Hold Test",
      1,
      150000,
    );
    const cusA = await createTestCustomer("hold_a");
    const cusB = await createTestCustomer("hold_b");

    // Customer A starts paid checkout
    const reqA = new NextRequest("http://localhost:3000/api/public/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: `${orgA.slug}.localhost:3000`,
        "x-tenant-slug": orgA.slug,
      },
      body: JSON.stringify({
        sessionId: sess.id,
        spotsCount: 1,
        firstName: "Cust",
        lastName: "A",
        email: cusA.email,
        phone: "0901234567",
        paymentMethod: "VIETQR",
      }),
    });
    const resA = await publicCheckoutPOST(reqA);
    const dataA = await resA.json();
    expect(resA.status).toBe(200);

    const checkoutSessionA = await adminPrisma.onlineCheckoutSession.findFirst({
      where: { invoiceId: dataA.invoiceId },
    });
    expect(checkoutSessionA).toBeDefined();
    expect(checkoutSessionA!.status).toBe("HELD");

    // Verify before settlement: confirmed booking count = 0, held count = 1
    const confirmedCountBefore = await adminPrisma.enrollment.count({
      where: {
        classSessionId: sess.id,
        status: { in: CAPACITY_CONSUMING_BOOKING_STATES as any },
      },
    });
    expect(confirmedCountBefore).toBe(0);

    // Customer B attempts checkout while hold is active -> rejected CLASS_FULL
    const reqB = new NextRequest("http://localhost:3000/api/public/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: `${orgA.slug}.localhost:3000`,
        "x-tenant-slug": orgA.slug,
      },
      body: JSON.stringify({
        sessionId: sess.id,
        spotsCount: 1,
        firstName: "Cust",
        lastName: "B",
        email: cusB.email,
        phone: "0901234568",
        paymentMethod: "DROP_IN_FREE",
      }),
    });
    const resB = await publicCheckoutPOST(reqB);
    expect(resB.status).toBe(400);
    const dataB = await resB.json();
    expect(dataB.error).toContain("đầy chỗ");

    // Force expire Customer A hold
    await adminPrisma.onlineCheckoutSession.updateMany({
      where: { id: checkoutSessionA!.id },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });

    // Customer B tries again after Customer A hold expired -> now succeeds taking the last seat!
    const ctxB = {
      organizationId: orgA.id,
      userId: cusB.userId,
      permissions: ["*"],
    };
    const packB = await adminPrisma.offering.create({
      data: {
        organizationId: orgA.id,
        name: "STUVIN Hold Contention Credit Pack",
        type: "CREDIT_PACK",
        status: "ACTIVE",
      },
    });
    const entitlementB = await adminPrisma.entitlement.create({
      data: {
        organizationId: orgA.id,
        customerId: cusB.id,
        offeringId: packB.id,
        status: "ACTIVE",
        initialCredits: 1,
        remainingCredits: 1,
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 7 * 86400000),
      },
    });
    const bookingB = await portalBookingService.bookClass(ctxB, {
      customerProfileId: cusB.id,
      classScheduleId: sched.id,
      classSessionId: sess.id,
      useCredit: true,
    });
    expect(bookingB.status).toBe("ACTIVE");
    expect(
      (
        await adminPrisma.entitlement.findUniqueOrThrow({
          where: { id: entitlementB.id },
        })
      ).remainingCredits,
    ).toBe(0);
    expect(
      await adminPrisma.creditLedgerEntry.count({
        where: {
          organizationId: orgA.id,
          entitlementId: entitlementB.id,
          amount: -1,
        },
      }),
    ).toBe(1);

    // Customer A payment succeeds LATE -> finalizeBookingPayment MUST PREVENT OVERBOOKING
    const lateFinalize = await adminPrisma.$transaction(async (tx) => {
      return finalizeBookingPayment(tx, {
        organizationId: orgA.id,
        checkoutSessionId: checkoutSessionA!.id,
        providerReference: `pay_late_${Date.now()}`,
      });
    });

    expect(lateFinalize.success).toBe(false);
    expect(lateFinalize.overbookedPrevented).toBe(true);

    // Total active enrollments on session must remain exactly 1
    const totalEnr = await adminPrisma.enrollment.count({
      where: {
        classSessionId: sess.id,
        status: { in: CAPACITY_CONSUMING_BOOKING_STATES as any },
        deletedAt: null,
      },
    });
    expect(totalEnr).toBe(1);
  });

  // -------------------------------------------------------------
  // Section 16 & 17: Credit Restoration & Cancellation Audit Trail
  // -------------------------------------------------------------
  it("Section 16 & 17: credit restoration strictly customer-scoped, non-destructive cancellation", async () => {
    const { sched, sess } = await createScheduleAndSession(
      "Credit Cancel Test",
      5,
    );
    const cusA = await createTestCustomer("cred_cus_a");
    const cusB = await createTestCustomer("cred_cus_b");

    const offering = await adminPrisma.offering.create({
      data: {
        id: `off_cred_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        organizationId: orgA.id,
        name: "10-Class Pack",
        type: "CREDIT_PACK",
        status: "ACTIVE",
      },
    });

    const entA = await adminPrisma.entitlement.create({
      data: {
        organizationId: orgA.id,
        customerId: cusA.id,
        offeringId: offering.id,
        status: "ACTIVE",
        initialCredits: 10,
        remainingCredits: 10,
      },
    });

    const entB = await adminPrisma.entitlement.create({
      data: {
        organizationId: orgA.id,
        customerId: cusB.id,
        offeringId: offering.id,
        status: "ACTIVE",
        initialCredits: 10,
        remainingCredits: 9, // already used 1
      },
    });

    // Customer B has a booking on sess
    const bookingB = await adminPrisma.enrollment.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: sched.id,
        classSessionId: sess.id,
        customerProfileId: cusB.id,
        status: "ACTIVE",
        enrolledAt: new Date(),
      },
    });

    // Create debit ledger for B on sched
    await adminPrisma.creditLedgerEntry.create({
      data: {
        organizationId: orgA.id,
        customerId: cusB.id,
        entitlementId: entB.id,
        type: "CREDIT_CONSUMED",
        amount: -1,
        balanceAfter: 9,
        sourceType: "CLASS_BOOKING",
        sourceId: bookingB.id,
        idempotencyKey: `debit_b_${Date.now()}`,
      },
    });

    const ctxB = {
      organizationId: orgA.id,
      userId: cusB.userId,
      permissions: ["*"],
    };

    // Cancel B
    await portalBookingService.cancelBooking(ctxB, {
      customerProfileId: cusB.id,
      bookingType: "CLASS_ENROLLMENT",
      bookingId: bookingB.id,
      reason: "User request",
    });

    // Verify credits restored to B (from 9 -> 10)
    const freshEntB = await adminPrisma.entitlement.findUnique({
      where: { id: entB.id },
    });
    expect(freshEntB!.remainingCredits).toBe(10);

    // Customer A entitlement must remain 10 (untouched)
    const freshEntA = await adminPrisma.entitlement.findUnique({
      where: { id: entA.id },
    });
    expect(freshEntA!.remainingCredits).toBe(10);

    // History preserved: deletedAt IS NULL, cancelledAt is set
    const cancelledEnr = await adminPrisma.enrollment.findUnique({
      where: { id: bookingB.id },
    });
    expect(cancelledEnr!.deletedAt).toBeNull();
    expect(cancelledEnr!.cancelledAt).not.toBeNull();
    expect(cancelledEnr!.status).toBe("CANCELLED_EARLY");

    // Attempting duplicate cancel is idempotent no-op and does NOT increment credits again
    await portalBookingService.cancelBooking(ctxB, {
      customerProfileId: cusB.id,
      bookingType: "CLASS_ENROLLMENT",
      bookingId: bookingB.id,
    });
    const entAfterSecondCancel = await adminPrisma.entitlement.findUnique({
      where: { id: entB.id },
    });
    expect(entAfterSecondCancel!.remainingCredits).toBe(10); // STILL 10, not 11!
  });

  // -------------------------------------------------------------
  // Section 18 & 19: Waitlist Authority & Concurrency
  // -------------------------------------------------------------
  it("Section 18 & 19: waitlist promotion concurrency prevents overbooking", async () => {
    const { sched, sess } = await createScheduleAndSession("Waitlist Test", 1);
    const cusA = await createTestCustomer("wl_a");
    const cusB = await createTestCustomer("wl_b");
    const cusC = await createTestCustomer("wl_c");
    const waitlistOffering = await adminPrisma.offering.create({
      data: {
        organizationId: orgA.id,
        name: `Waitlist credit pack ${ts}`,
        type: "CREDIT_PACK",
        status: "ACTIVE",
      },
    });
    const waitlistCredits = await Promise.all(
      [cusB, cusC].map((customer) =>
        adminPrisma.entitlement.create({
          data: {
            organizationId: orgA.id,
            customerId: customer.id,
            offeringId: waitlistOffering.id,
            status: "ACTIVE",
            initialCredits: 1,
            remainingCredits: 1,
            validUntil: new Date(sess.endsAt.getTime() + 24 * 60 * 60 * 1000),
          },
        }),
      ),
    );

    const staffCtx = {
      userId: "admin_staff",
      organizationId: orgA.id as string,
      role: "ADMIN",
      permissions: ["*"],
    };

    // Fill seat with A
    await classServiceA.enrollStudent(staffCtx, {
      classScheduleId: sched.id,
      classSessionId: sess.id,
      customerProfileId: cusA.id,
      studentId: cusA.id,
    });

    // Add B and C to waitlist
    const waitlistB = await adminPrisma.enrollment.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: sched.id,
        classSessionId: sess.id,
        customerProfileId: cusB.id,
        status: "WAITLISTED",
        enrolledAt: new Date(),
      },
    });
    const waitlistC = await adminPrisma.enrollment.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: sched.id,
        classSessionId: sess.id,
        customerProfileId: cusC.id,
        status: "WAITLISTED",
        enrolledAt: new Date(Date.now() + 1000),
      },
    });

    // While full, promoting B must fail
    await expect(
      classServiceA.promoteWaitlistStudent(staffCtx, {
        enrollmentId: waitlistB.id,
      }),
    ).rejects.toThrow(/full/i);

    // Free 1 seat by cancelling A
    const enrA = await adminPrisma.enrollment.findFirst({
      where: { classSessionId: sess.id, customerProfileId: cusA.id },
    });
    await adminPrisma.enrollment.update({
      where: { id: enrA!.id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });

    // Simultaneous promotion of B and C
    const promRes = await Promise.allSettled([
      classServiceA.promoteWaitlistStudent(staffCtx, {
        enrollmentId: waitlistB.id,
      }),
      classServiceA.promoteWaitlistStudent(staffCtx, {
        enrollmentId: waitlistC.id,
      }),
    ]);

    const successCount = promRes.filter((r) => r.status === "fulfilled").length;
    expect(successCount).toBe(1);

    const creditsAfter = await adminPrisma.entitlement.findMany({
      where: { id: { in: waitlistCredits.map((credit) => credit.id) } },
    });
    expect(
      creditsAfter.reduce(
        (total, credit) => total + (credit.remainingCredits ?? 0),
        0,
      ),
    ).toBe(1);

    const totalActive = await adminPrisma.enrollment.count({
      where: {
        classSessionId: sess.id,
        status: { in: CAPACITY_CONSUMING_BOOKING_STATES as any },
        deletedAt: null,
      },
    });
    expect(totalActive).toBe(1);
  });

  // -------------------------------------------------------------
  // Section 20: Session Bookability
  // -------------------------------------------------------------
  it("Section 20: booking into cancelled or completed session is rejected", async () => {
    const { sched } = await createScheduleAndSession("Bookability Test", 5);
    const cus = await createTestCustomer("bookable_cus");
    const ctx = {
      organizationId: orgA.id,
      userId: cus.userId,
      permissions: ["*"],
    };

    const sessCancelled = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: sched.id,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        status: "CANCELLED",
      },
    });

    const sessCompleted = await adminPrisma.classSession.create({
      data: {
        organizationId: orgA.id,
        classScheduleId: sched.id,
        startsAt: new Date(Date.now() - 90000000),
        endsAt: new Date(Date.now() - 86400000),
        status: "COMPLETED",
      },
    });

    await expect(
      portalBookingService.bookClass(ctx, {
        customerProfileId: cus.id,
        classScheduleId: sched.id,
        classSessionId: sessCancelled.id,
        useCredit: false,
      }),
    ).rejects.toThrow(/cancelled/i);

    await expect(
      portalBookingService.bookClass(ctx, {
        customerProfileId: cus.id,
        classScheduleId: sched.id,
        classSessionId: sessCompleted.id,
        useCredit: false,
      }),
    ).rejects.toThrow(/completed|past/i);
  });

  // -------------------------------------------------------------
  // Section 22: Cross-Tenant / RLS
  // -------------------------------------------------------------
  it("Section 22: cross-tenant session and customer isolation enforced", async () => {
    const { sess: sessB } = await createScheduleAndSession(
      "Studio B Session",
      5,
      100000,
      orgB.id,
    );
    const cusA = await createTestCustomer("tenant_a_cus", orgA.id);
    const ctxA = {
      organizationId: orgA.id,
      userId: cusA.userId,
      permissions: ["*"],
    };

    // Attempt to book Studio B session using Studio A tenant context
    await expect(
      portalBookingService.bookClass(ctxA, {
        customerProfileId: cusA.id,
        classScheduleId: sessB.classScheduleId!,
        classSessionId: sessB.id,
        useCredit: false,
      }),
    ).rejects.toThrow(/NOT_FOUND/i);

    // Direct database RLS check using appPrisma (stuvin_app role)
    await expect(
      withTenantContext(orgA.id, async (tx) => {
        return tx.enrollment.findMany({
          where: { organizationId: orgB.id },
        });
      }),
    ).resolves.toEqual([]);
  });
});
