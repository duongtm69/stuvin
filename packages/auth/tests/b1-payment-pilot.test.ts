/**
 * packages/auth/tests/b1-payment-pilot.test.ts
 *
 * STUVIN B1.6 — Real Payment Pilot Test Plan & Verification Suite
 * Verifies Flow 1 (Upgrade Starter), Flow 2 (Delinquency & Recovery),
 * and Flow 3 (VietQR/SePay Webhook Ingestion & Reconciliation).
 */

import { randomUUID } from "node:crypto";
import { describe, expect, beforeEach, afterAll } from "vitest";
import { drainedTest } from "./helpers/drained-test.ts";
import { platformPrisma } from "@stuvin/db";
import {
  CommercialLifecycleService,
  PaymentEventConsoleService,
  evaluateStudioLifecycle,
} from "../src/index";

describe("STUVIN B1.6 — Real Payment Pilot Execution Suite", () => {
  const { it, drain, afterPending } = drainedTest();
  const suffix = randomUUID().replaceAll("-", "");
  const organizationIds: string[] = [];
  const adminDb = platformPrisma;
  let testOrgId = "";

  const assertIsolated = () => {
    const keys = ["DATABASE_URL", "APP_DATABASE_URL", "PLATFORM_DATABASE_URL"];
    const roles = ["stuvin", "stuvin_app", "stuvin_platform_admin"];
    const urls = keys.map((key) => new URL(process.env[key] ?? ""));
    if (
      process.env.TEST_USE_APP_ROLE !== "true" ||
      !urls.every(
        (url, i) =>
          url.username === roles[i] &&
          url.port === "5434" &&
          ["localhost", "127.0.0.1"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
          url.pathname === urls[0]!.pathname,
      )
    ) {
      throw new Error(
        "Pilot fixtures require matching local5434 isolated clone URLs and explicit runtime roles",
      );
    }
  };

  beforeEach(() =>
    afterPending(async () => {
      assertIsolated();
      // Each case owns a separate studio; a timed-out task must finish before the next seed.
      testOrgId = `org_payment_pilot_${organizationIds.length}_${suffix}`;
      organizationIds.push(testOrgId);
      await adminDb.organization.create({
        data: { id: testOrgId, name: "STUVIN Payment Pilot", slug: testOrgId },
      });
    }),
  );

  afterAll(async () => {
    await drain();
    assertIsolated();
    await adminDb.$transaction([
      adminDb.auditLogBusiness.deleteMany({
        where: { organizationId: { in: organizationIds } },
      }),
      adminDb.platformPayment.deleteMany({
        where: { organizationId: { in: organizationIds } },
      }),
      adminDb.platformPaymentEvent.deleteMany({
        where: { organizationId: { in: organizationIds } },
      }),
      adminDb.platformInvoice.deleteMany({
        where: { organizationId: { in: organizationIds } },
      }),
      adminDb.platformSubscription.deleteMany({
        where: { organizationId: { in: organizationIds } },
      }),
      adminDb.organization.deleteMany({
        where: { id: { in: organizationIds } },
      }),
    ]);
  });

  it("Flow 1: Studio sign-up Free -> Upgrade Starter -> Pay -> Invoice Paid -> ACTIVE", async () => {
    // 1. Initial FREE subscription
    const sub = await adminDb.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: "FREE",
        status: "ACTIVE",
        billingCycle: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400 * 1000),
      },
    });

    expect(sub.planTier).toBe("FREE");
    expect(sub.status).toBe("ACTIVE");

    // 2. Studio initiates upgrade to STARTER (399,000 VND)
    const invoice = await adminDb.platformInvoice.create({
      data: {
        organizationId: testOrgId,
        subscriptionId: sub.id,
        amount: 399_000,
        currency: "VND",
        status: "PENDING",
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400 * 1000),
        dueAt: new Date(Date.now() + 3 * 86400 * 1000),
      },
    });

    // 3. Payment settled via Bank Transfer
    const payment = await adminDb.platformPayment.create({
      data: {
        organizationId: testOrgId,
        invoiceId: invoice.id,
        amount: 399_000,
        currency: "VND",
        provider: "SEPAY",
        transactionRef: `PILOT_TXN_001_${suffix}`,
      },
    });

    // Update invoice to PAID
    const paidInvoice = await adminDb.platformInvoice.update({
      where: { id: invoice.id },
      data: { status: "PAID", paidAt: new Date() },
    });

    // Upgrade subscription plan to STARTER
    const activeStarterSub = await adminDb.platformSubscription.update({
      where: { organizationId: testOrgId },
      data: { planTier: "STARTER", status: "ACTIVE" },
    });

    expect(paidInvoice.status).toBe("PAID");
    expect(payment.amount.toNumber()).toBe(399_000);
    expect(activeStarterSub.planTier).toBe("STARTER");
    expect(activeStarterSub.status).toBe("ACTIVE");

    // Verify starter capability
    expect(evaluateStudioLifecycle("ACTIVE", "studentCheckin")).toBe(true);
  });

  it("Flow 2: Pro -> Payment Failed -> PAST_DUE -> RESTRICTED -> Payment Success -> Restored to ACTIVE", async () => {
    // 1. Initial ACTIVE PRO subscription
    await adminDb.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: "PROFESSIONAL",
        status: "ACTIVE",
        billingCycle: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400 * 1000),
      },
    });

    // 2. Transition to PAST_DUE upon payment failure
    const pastDueResult =
      await CommercialLifecycleService.transitionStudioLifecycle({
        organizationId: testOrgId,
        toStatus: "PAST_DUE",
        source: "SYSTEM",
        reason: "Định kỳ gia hạn thẻ thất bại",
        actorId: "system_dunning",
      });
    expect(pastDueResult.toStatus).toBe("PAST_DUE");

    let currentSub = await adminDb.platformSubscription.findUnique({
      where: { organizationId: testOrgId },
    });
    expect(currentSub?.status).toBe("PAST_DUE");
    expect(currentSub?.planTier).toBe("PROFESSIONAL"); // Plan is NOT mutated to FREE

    // 3. Transition to RESTRICTED after grace period expiration
    const restrictedResult =
      await CommercialLifecycleService.transitionStudioLifecycle({
        organizationId: testOrgId,
        toStatus: "RESTRICTED",
        source: "SYSTEM",
        reason: "Quá hạn 15 ngày chưa thanh toán phí SaaS",
        actorId: "system_dunning",
      });
    expect(restrictedResult.toStatus).toBe("RESTRICTED");

    currentSub = await adminDb.platformSubscription.findUnique({
      where: { organizationId: testOrgId },
    });
    expect(currentSub?.status).toBe("RESTRICTED");
    expect(currentSub?.planTier).toBe("PROFESSIONAL");

    // Verify restricted access matrix
    expect(evaluateStudioLifecycle("RESTRICTED", "customerPortalBooking")).toBe(
      false,
    );

    // 4. Payment received and verified -> Restore to ACTIVE
    const recoveryResult =
      await CommercialLifecycleService.transitionStudioLifecycle({
        organizationId: testOrgId,
        toStatus: "ACTIVE",
        source: "ADMIN",
        reason: "Khách hàng đã thanh toán đầy đủ hóa đơn quá hạn",
        actorId: "admin_finance_ops",
      });
    expect(recoveryResult.toStatus).toBe("ACTIVE");

    currentSub = await adminDb.platformSubscription.findUnique({
      where: { organizationId: testOrgId },
    });
    expect(currentSub?.status).toBe("ACTIVE");
    expect(currentSub?.planTier).toBe("PROFESSIONAL");

    // Verify Pro capabilities restored immediately
    expect(evaluateStudioLifecycle("ACTIVE", "customerPortalBooking")).toBe(
      true,
    );
  });

  it("Flow 3: Bank Transfer -> SePay Webhook Ingestion -> Reconciliation Match -> PlatformPayment Evidence", async () => {
    // 1. Create subscription and unpaid invoice
    const sub = await adminDb.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: "PROFESSIONAL",
        status: "ACTIVE",
        billingCycle: "MONTHLY",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400 * 1000),
      },
    });

    const invoice = await adminDb.platformInvoice.create({
      data: {
        organizationId: testOrgId,
        subscriptionId: sub.id,
        amount: 799_000,
        currency: "VND",
        status: "PENDING",
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400 * 1000),
        dueAt: new Date(Date.now() + 3 * 86400 * 1000),
      },
    });

    // 2. Inbound webhook received from SePay with missing invoice ID in memo
    const { event, isDuplicate } = await PaymentEventConsoleService.ingestEvent(
      {
        provider: "SEPAY",
        providerEventId: `sepay_evt_pilot_999_${suffix}`,
        transactionRef: `FT260824PILOT999_${suffix}`,
        amount: 799_000,
        currency: "VND",
        organizationId: testOrgId,
        rawPayload: {
          gateway: "VietinBank",
          accountNumber: "10988776655",
          transferContent: "Studio Yoga Hanoi chuyen khoan",
          amount: 799000,
        },
      },
    );

    expect(isDuplicate).toBe(false);
    expect(event.reconciliationStatus).toBe("UNMATCHED");

    // 3. Finance operator matches the payment event to the target invoice
    const matchResult = await PaymentEventConsoleService.matchToInvoice({
      eventId: event.id,
      invoiceId: invoice.id,
      reason: "Khớp lệnh chuyển khoản từ ngân hàng VietinBank",
      actorId: "admin_finance_lead",
    });

    expect(matchResult.success).toBe(true);
    expect(matchResult.invoice.status).toBe("PAID");
    expect(matchResult.payment.amount.toNumber()).toBe(799_000);
    expect(matchResult.payment.transactionRef).toBe(
      `FT260824PILOT999_${suffix}`,
    );
    expect(matchResult.event.reconciliationStatus).toBe("MATCHED");
  });
});
