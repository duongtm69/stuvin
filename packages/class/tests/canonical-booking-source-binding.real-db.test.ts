import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { platformPrisma, prisma, withTenantContext } from "@stuvin/db";
import { finalizeBookingPayment } from "../src/canonical-booking.ts";
import { drainedTest } from "./helpers/drained-test.ts";
import { requireIsolatedClassDatabase } from "./helpers/isolated-class-db.ts";

const suffix = randomUUID().replaceAll("-", "");
const organizationId = `org_checkout_binding_${suffix}`;
const foreignOrganizationId = `org_checkout_binding_foreign_${suffix}`;
const organizationIds = [organizationId, foreignOrganizationId];
const userId = `checkout_binding_user_${suffix}`;
const customerId = `checkout_binding_customer_${suffix}`;
const foreignCustomerId = `checkout_binding_foreign_customer_${suffix}`;
const scheduleId = `checkout_binding_schedule_${suffix}`;
const foreignScheduleId = `checkout_binding_foreign_schedule_${suffix}`;
const validInvoiceId = `checkout_binding_invoice_${suffix}`;
const foreignInvoiceId = `checkout_binding_foreign_invoice_${suffix}`;
const kinds = ["valid", "missing", "foreign"] as const;
type Kind = (typeof kinds)[number];
const sessionId = (kind: Kind) => `checkout_binding_session_${kind}_${suffix}`;
const checkoutId = (kind: Kind) => `checkout_binding_checkout_${kind}_${suffix}`;
const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);

describe("checkout invoice source binding (real PostgreSQL)", () => {
  const { it, track, drain } = drainedTest();

  beforeAll(() => track((async () => {
    requireIsolatedClassDatabase();
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
      { current_user: "stuvin_app" },
    ]);
    // Commit the complete, explicitly funded fixture graph together. A setup
    // failure cannot leave a paid invoice without its declared payment facts.
    await platformPrisma.$transaction([
      platformPrisma.organization.createMany({ data: organizationIds.map((id, index) => ({
        id,
        name: `Checkout binding studio ${index}`,
        slug: `checkout-binding-${index}-${suffix}`,
      })) }),
      platformPrisma.user.create({ data: {
        id: userId,
        name: "Checkout binding customer",
        email: `checkout-binding-${suffix}@example.test`,
      } }),
      platformPrisma.customerProfile.createMany({ data: [
        { id: customerId, organizationId, fullName: "Checkout customer", userId },
        { id: foreignCustomerId, organizationId: foreignOrganizationId, fullName: "Other studio customer" },
      ] }),
      platformPrisma.classSchedule.createMany({ data: [
        { id: scheduleId, organizationId },
        { id: foreignScheduleId, organizationId: foreignOrganizationId },
      ].map((schedule) => ({
        ...schedule,
        name: "Private Class with three places",
        classType: "PRIVATE_CLASS" as const, isPrivate: true, maxCapacity: 3,
        startAt: startsAt, endAt: endsAt,
        enrollmentFeeAmount: "9999", enrollmentFeeCurrency: "VND",
      })) }),
      platformPrisma.classSession.createMany({ data: kinds.map((kind, index) => ({
        id: sessionId(kind), organizationId, classScheduleId: scheduleId,
        startsAt: new Date(startsAt.getTime() + index * 86400000),
        endsAt: new Date(endsAt.getTime() + index * 86400000),
      })) }),
      platformPrisma.invoice.createMany({ data: [
        { id: validInvoiceId, organizationId, customerProfileId: customerId },
        { id: foreignInvoiceId, organizationId: foreignOrganizationId, customerProfileId: foreignCustomerId },
      ].map((invoice) => ({
        ...invoice,
        sourceType: "ENROLLMENT" as const,
        sourceId: invoice.organizationId === organizationId ? scheduleId : foreignScheduleId,
        sourceKey: `checkout-binding:${invoice.id}`,
        amount: "100.02", currency: "USD",
        description: "Declared manual settlement fixture for invoice binding",
        pricingSourceType: "CLASS_SCHEDULE", pricingSourceId: invoice.organizationId === organizationId ? scheduleId : foreignScheduleId,
        status: "PAID" as const, paidAt: new Date(),
        paymentCode: `STV${invoice.id}`,
      })) }),
      platformPrisma.payment.createMany({ data: [
        { invoiceId: validInvoiceId, organizationId },
        { invoiceId: foreignInvoiceId, organizationId: foreignOrganizationId },
      ].map((payment) => ({
        ...payment, amount: "100.02", provider: "MANUAL" as const,
        externalTransactionId: `checkout-binding:${payment.invoiceId}`,
        receivedAt: new Date(),
        metadata: { purpose: "isolated real-database regression fixture", settlement: "declared manual payment" },
      })) }),
      platformPrisma.paymentTransaction.createMany({ data: [
        { invoiceId: validInvoiceId, organizationId },
        { invoiceId: foreignInvoiceId, organizationId: foreignOrganizationId },
      ].map((payment) => ({
        ...payment, amount: "100.02", currency: "USD", provider: "MANUAL" as const,
        externalTransactionId: `checkout-binding:${payment.invoiceId}`,
        outcome: "EXACT" as const, receivedAt: new Date(),
        rawPayload: { purpose: "isolated regression fixture", settlement: "declared manual payment" },
      })) }),
      platformPrisma.onlineCheckoutSession.createMany({ data: kinds.map((kind) => ({
        id: checkoutId(kind), organizationId, userId, customerProfileId: customerId,
        sessionType: "CLASS_ENROLLMENT" as const, status: "HELD" as const,
        classScheduleId: scheduleId, classSessionId: sessionId(kind),
        invoiceId: kind === "valid" ? validInvoiceId : kind === "foreign" ? foreignInvoiceId : `missing_invoice_${suffix}`,
        itemSnapshot: { classScheduleId: scheduleId, classSessionId: sessionId(kind), totalAmount: "100.02", currency: "USD" },
        totalAmount: "100.02", currency: "USD",
        holdExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })) }),
    ]);
  })()));

  afterAll(async () => {
    await drain();
    requireIsolatedClassDatabase();
    const where = { organizationId: { in: organizationIds } };
    await platformPrisma.$transaction([
      platformPrisma.onlineCheckoutSession.deleteMany({ where }),
      platformPrisma.enrollment.deleteMany({ where }),
      platformPrisma.paymentTransaction.deleteMany({ where }),
      platformPrisma.payment.deleteMany({ where }),
      platformPrisma.invoice.deleteMany({ where }),
      platformPrisma.classSession.deleteMany({ where }),
      platformPrisma.classSchedule.deleteMany({ where }),
      platformPrisma.customerProfile.deleteMany({ where }),
      platformPrisma.organization.deleteMany({ where: { id: { in: organizationIds } } }),
      platformPrisma.user.deleteMany({ where: { id: userId } }),
    ]);
  });

  const finalize = (kind: Kind) => withTenantContext(organizationId, (tx) =>
    finalizeBookingPayment(tx, { organizationId, checkoutSessionId: checkoutId(kind) }), prisma);

  it("binds the paid invoice to one enrollment and replays without changing frozen money", async () => {
    const result = await finalize("valid");
    expect(result.success).toBe(true);
    expect(result.enrollment?.status).toBe("ACTIVE");
    expect(result.enrollment?.enrollmentFeeAmountSnapshot?.toString()).toBe("100.02");
    expect(result.enrollment?.enrollmentFeeCurrencySnapshot).toBe("USD");
    expect((await finalize("valid")).enrollment?.id).toBe(result.enrollment?.id);
    const invoice = await platformPrisma.invoice.findUniqueOrThrow({ where: { id: validInvoiceId } });
    expect(invoice.sourceId).toBe(result.enrollment?.id);
    expect(invoice.amount.toString()).toBe("100.02");
    expect(invoice.currency).toBe("USD");
    expect(invoice.status).toBe("PAID");
    expect(await platformPrisma.enrollment.count({ where: { organizationId, classSessionId: sessionId("valid") } })).toBe(1);
    expect((await platformPrisma.onlineCheckoutSession.findUniqueOrThrow({ where: { id: checkoutId("valid") } })).status).toBe("COMPLETED");
    expect(await platformPrisma.payment.count({ where: { invoiceId: validInvoiceId } })).toBe(1);
    expect(await platformPrisma.paymentTransaction.count({ where: { invoiceId: validInvoiceId } })).toBe(1);
  });

  for (const kind of ["missing", "foreign"] as const) {
    it(`rolls back the enrollment and completion when the invoice is ${kind}`, async () => {
      await expect.soft(finalize(kind)).rejects.toThrow();
      expect.soft(await platformPrisma.enrollment.count({ where: { organizationId, classSessionId: sessionId(kind) } })).toBe(0);
      expect.soft((await platformPrisma.onlineCheckoutSession.findUniqueOrThrow({ where: { id: checkoutId(kind) } })).status).toBe("HELD");
      if (kind === "foreign") {
        const invoice = await platformPrisma.invoice.findUniqueOrThrow({ where: { id: foreignInvoiceId } });
        expect(invoice.organizationId).toBe(foreignOrganizationId);
        expect(invoice.sourceId).toBe(foreignScheduleId);
        expect(invoice.amount.toString()).toBe("100.02");
        expect(invoice.status).toBe("PAID");
      }
    });
  }
});
