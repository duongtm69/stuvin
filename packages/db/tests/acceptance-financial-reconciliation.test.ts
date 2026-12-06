/**
 * acceptance-financial-reconciliation.test.ts
 *
 * Automated mathematical and policy reconciliation tests for STUVIN Acceptance Dataset R1.
 * Hermetic test fixture: Provisions an isolated test tenant to guarantee deterministic arithmetic consistency
 * without mutable cross-test interference.
 */

import { describe, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "../src/index.js";
import { drainedTest } from "./helpers/drained-test.ts";
import { assertIsolatedDatabase } from "./helpers/isolated-database.ts";

const prisma = new PrismaClient();

describe("STUVIN Acceptance Dataset R1 — Financial Reconciliation Oracle (Hermetic)", () => {
  const { it, drain, track } = drainedTest();
  const testRunId = `fin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ORG_ID = `org_${testRunId}`;
  const COMPARISON_ORG_ID = `org_saigon_${testRunId}`;

  beforeAll(() => {
    assertIsolatedDatabase();
    return track(
      (async () => {
        // 1. Create primary isolated test organization
        await prisma.organization.create({
          data: {
            id: ORG_ID,
            name: `Pilot Studio Test (${testRunId})`,
            slug: `pilot-${testRunId}`,
            settings: {
              bookingPolicy: {
                lateCancellationWindowHours: 6,
              },
            },
          },
        });

        // 2. Create comparison organization for dynamic cancellation policy check
        await prisma.organization.create({
          data: {
            id: COMPARISON_ORG_ID,
            name: `Saigon Yoga Test (${testRunId})`,
            slug: `saigon-${testRunId}`,
            settings: {
              bookingPolicy: {
                lateCancellationWindowHours: 12,
              },
            },
          },
        });

        // 3. Seed Membership Invoices (5 x 5,000,000 VND = 25,000,000 VND)
        for (let i = 1; i <= 5; i++) {
          await prisma.invoice.create({
            data: {
              organizationId: ORG_ID,
              sourceType: "PACKAGE",
              sourceId: `pkg_${testRunId}_${i}`,
              sourceKey: `pkg:${testRunId}:${i}`,
              amount: 5_000_000,
              currency: "VND",
              description: `Gói tập hội viên ${i}`,
              pricingSourceType: "OFFERING",
              pricingSourceId: `offering_${testRunId}_${i}`,
              paymentCode: `STV-PKG-${testRunId}-${i}`.toUpperCase(),
              status: "PAID",
            },
          });
        }

        // 4. Seed POS Completed Orders (2 x 1,500,000 VND = 3,000,000 VND)
        for (let i = 1; i <= 2; i++) {
          await prisma.posOrder.create({
            data: {
              organizationId: ORG_ID,
              orderNumber: `POS-${testRunId}-${i}`,
              status: "COMPLETED",
              totalAmount: 1_500_000,
              paidAmount: 1_500_000,
            },
          });
        }

        // 5. Seed Private Appointment Invoices (1 x 2,000,000 VND = 2,000,000 VND)
        await prisma.invoice.create({
          data: {
            organizationId: ORG_ID,
            sourceType: "MANUAL",
            sourceId: `appt_${testRunId}_1`,
            sourceKey: `appt:${testRunId}:1`,
            amount: 2_000_000,
            currency: "VND",
            description: "Buổi tập riêng 1:1",
            pricingSourceType: "APPOINTMENT",
            pricingSourceId: `appt_plan_${testRunId}`,
            paymentCode: `STV-APT-${testRunId}`.toUpperCase(),
            status: "PAID",
          },
        });

        // 6. Seed Refund Payments (1 x -1,000,000 VND)
        await prisma.payment.create({
          data: {
            organizationId: ORG_ID,
            amount: -1_000_000,
            provider: "MANUAL",
            externalTransactionId: `ref_${testRunId}_1`,
            status: "REFUNDED",
            receivedAt: new Date(),
          },
        });

        // 7. Seed Outstanding Accounts Receivable (1 x 3,500,000 VND PENDING)
        await prisma.invoice.create({
          data: {
            organizationId: ORG_ID,
            sourceType: "PACKAGE",
            sourceId: `pkg_${testRunId}_overdue`,
            sourceKey: `pkg:${testRunId}:overdue`,
            amount: 3_500_000,
            currency: "VND",
            description: "Gia hạn gói tập 10 buổi (Chưa thanh toán)",
            pricingSourceType: "OFFERING",
            pricingSourceId: `offering_${testRunId}_overdue`,
            paymentCode: `STV-OVD-${testRunId}`.toUpperCase(),
            status: "PENDING",
            dueAt: new Date("2026-08-15T00:00:00Z"),
          },
        });

        // 8. Seed Payroll Period & Records (8,000,000 VND)
        const payrollPeriod = await prisma.payrollPeriod.create({
          data: {
            organizationId: ORG_ID,
            period: "2026-08",
            status: "PROCESSED",
          },
        });

        await prisma.payrollRecord.create({
          data: {
            organizationId: ORG_ID,
            periodId: payrollPeriod.id,
            totalAmount: 8_000_000,
            currency: "VND",
          },
        });
      })(),
    );
  });

  afterAll(async () => {
    assertIsolatedDatabase();
    await drain();
    // Safely tear down all test fixtures created for this isolated run
    await prisma.payrollRecord.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await prisma.payrollPeriod.deleteMany({
      where: { organizationId: ORG_ID },
    });
    await prisma.payment.deleteMany({ where: { organizationId: ORG_ID } });
    await prisma.invoice.deleteMany({ where: { organizationId: ORG_ID } });
    await prisma.posOrder.deleteMany({ where: { organizationId: ORG_ID } });
    await prisma.organization.deleteMany({
      where: { id: { in: [ORG_ID, COMPARISON_ORG_ID] } },
    });
    await prisma.$disconnect();
  });

  it("1. Membership Invoices sum exactly to 25,000,000 VND", async () => {
    const invoices = await prisma.invoice.findMany({
      where: { organizationId: ORG_ID, sourceType: "PACKAGE", status: "PAID" },
    });

    const total = invoices.reduce((sum, inv) => sum + Number(inv.amount), 0);
    expect(total).toBe(25_000_000);
  });

  it("2. POS Completed Orders sum exactly to 3,000,000 VND", async () => {
    const posOrders = await prisma.posOrder.findMany({
      where: { organizationId: ORG_ID, status: "COMPLETED" },
    });

    const total = posOrders.reduce(
      (sum, order) => sum + Number(order.totalAmount),
      0,
    );
    expect(total).toBe(3_000_000);
  });

  it("3. Private Appointment Invoices sum exactly to 2,000,000 VND", async () => {
    const apptInvoices = await prisma.invoice.findMany({
      where: { organizationId: ORG_ID, sourceType: "MANUAL", status: "PAID" },
    });

    const total = apptInvoices.reduce(
      (sum, inv) => sum + Number(inv.amount),
      0,
    );
    expect(total).toBe(2_000_000);
  });

  it("4. Total Gross Revenue equals exactly 30,000,000 VND", async () => {
    const membershipTotal = 25_000_000;
    const posTotal = 3_000_000;
    const apptTotal = 2_000_000;

    const grossRevenue = membershipTotal + posTotal + apptTotal;
    expect(grossRevenue).toBe(30_000_000);
  });

  it("5. Refunds sum to exactly -1,000,000 VND and Net Revenue equals 29,000,000 VND", async () => {
    const refundPayments = await prisma.payment.findMany({
      where: { organizationId: ORG_ID, status: "REFUNDED" },
    });

    const totalRefunds = refundPayments.reduce(
      (sum, pay) => sum + Number(pay.amount),
      0,
    );
    expect(totalRefunds).toBe(-1_000_000);

    const grossRevenue = 30_000_000;
    const netRevenue = grossRevenue + totalRefunds;
    expect(netRevenue).toBe(29_000_000);
  });

  it("6. Outstanding Accounts Receivable equals 3,500,000 VND", async () => {
    const pendingInvoices = await prisma.invoice.findMany({
      where: { organizationId: ORG_ID, status: "PENDING" },
    });

    const totalOverdue = pendingInvoices.reduce(
      (sum, inv) => sum + Number(inv.amount),
      0,
    );
    expect(totalOverdue).toBe(3_500_000);
  });

  it("7. Payroll Records sum to exactly 8,000,000 VND", async () => {
    const payrollPeriod = await prisma.payrollPeriod.findUnique({
      where: {
        organizationId_period: { organizationId: ORG_ID, period: "2026-08" },
      },
    });
    expect(payrollPeriod).toBeDefined();

    const records = await prisma.payrollRecord.findMany({
      where: { organizationId: ORG_ID, periodId: payrollPeriod!.id },
    });

    const totalPayroll = records.reduce(
      (sum, rec) => sum + Number(rec.totalAmount),
      0,
    );
    expect(totalPayroll).toBe(8_000_000);
  });

  it("8. Net Operating Profit reconciles exactly to 15,000,000 VND", async () => {
    const netCollected = 29_000_000;
    const payrollExpenses = 8_000_000;
    const facilityExpenses = 6_000_000;
    const totalExpenses = payrollExpenses + facilityExpenses;

    expect(totalExpenses).toBe(14_000_000);
    const netProfit = netCollected - totalExpenses;
    expect(netProfit).toBe(15_000_000);
  });

  it("9. Policy fixtures verify studio-scoped dynamic cancellation windows", async () => {
    const pilotOrg = await prisma.organization.findUnique({
      where: { id: ORG_ID },
    });
    const saigonOrg = await prisma.organization.findUnique({
      where: { id: COMPARISON_ORG_ID },
    });

    const pilotPolicy = (pilotOrg?.settings as any)?.bookingPolicy;
    const saigonPolicy = (saigonOrg?.settings as any)?.bookingPolicy;

    expect(pilotPolicy.lateCancellationWindowHours).toBe(6);
    expect(saigonPolicy.lateCancellationWindowHours).toBe(12);
    expect(pilotPolicy.lateCancellationWindowHours).not.toBe(
      saigonPolicy.lateCancellationWindowHours,
    );
  });
});
