import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, describe, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma, PrismaClient, createTenantDb, withTenantContext } from "@stuvin/db";
import { AllocationService, InvoiceRepository } from "@stuvin/finance";
import { getUserPermissions } from "@stuvin/auth";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
import { GET } from "../app/api/classes/tuition/route";
import { GET as invoiceQuote, POST as invoiceCollect } from "../app/api/finance/invoices/[id]/confirm-payment/route";
import { POST as allocateRoute } from "../app/api/payment-plans/[id]/allocate/route";
import { drainedTest } from "./helpers/drained-test";
import {
  GET as quoteCollection,
  POST as collectPayment,
} from "../app/api/classes/tuition/[id]/collect/route";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Tuition roster uses actual invoices, payments and installment proofs under tenant RLS",
  () => {
    const { it, drain } = drainedTest();
    const fixture = customerFixture(),
      foreign = customerFixture(),
      f = fixture.state,
      db = f.db;
    const scope = { organizationId: f.organizationId };
    let baseEnrollment = "";
    let staffCookie = "";
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL!,
    });
    const fault = `tuition_money_fault_${randomUUID().replaceAll("-", "")}`;
    async function dropFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    const roleId = `tuition_roster_${f.organizationId}`;
    async function role(permissions: string[]) {
      await db.organization.update({
        where: { id: f.organizationId },
        data: {
          settings: {
            customRoles: [
              { id: roleId, name: "STUVIN Tuition Reader", permissions },
            ],
          },
        },
      });
    }
    async function read(query = "", organizationId = f.organizationId) {
      const headers = new Headers({
        cookie: f.cookie,
        "x-org-id": organizationId,
      });
      return context.run(headers, () =>
        GET(
          new NextRequest(`http://localhost:4000/api/classes/tuition${query}`, {
            headers,
          }),
        ),
      );
    }
    async function enrollment(
      amount: string | null = "100",
      currency: string | null = "USD",
    ) {
      return db.enrollment.create({
        data: {
          ...scope,
          customerProfileId: f.customerId,
          classScheduleId: f.scheduleId,
          status: "ACTIVE",
          enrollmentFeeAmountSnapshot: amount,
          enrollmentFeeCurrencySnapshot: currency,
        },
      });
    }
    async function invoice(
      enrollmentId: string,
      amount = "100",
      currency = "USD",
      status: "PENDING" | "PAID" | "REFUNDED" | "CANCELLED" = "PENDING",
    ) {
      return db.invoice.create({
        data: {
          ...scope,
          customerProfileId: f.customerId,
          sourceType: "ENROLLMENT",
          sourceId: enrollmentId,
          sourceKey: `enrollment:${enrollmentId}:activation`,
          amount,
          currency,
          description: "STUVIN Tuition Proof Fixture",
          pricingSourceType: "CLASS_SCHEDULE",
          pricingSourceId: f.scheduleId,
          paymentCode: `STV${randomUUID()}`,
          status,
        },
      });
    }
    async function payment(invoiceId: string, amount: string, extra = {}) {
      return db.payment.create({
        data: {
          ...scope,
          invoiceId,
          amount,
          provider: "MANUAL",
          externalTransactionId: randomUUID(),
          receivedAt: new Date("2026-10-18T01:02:03Z"),
          ...extra,
        },
      });
    }
    async function cleanup() {
      await dropFault();
      await owner.$transaction(async tx => {
        await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
        await tx.$executeRaw`DELETE FROM public.tuition_refund_return_compensations WHERE "organizationId" = ${f.organizationId}`;
        await tx.$executeRaw`DELETE FROM public.tuition_refund_return_resolutions WHERE "organizationId" = ${f.organizationId}`;
        await tx.$executeRaw`DELETE FROM public.refund_returns WHERE "organizationId" = ${f.organizationId}`;
      });
      await db.auditLogBusiness.deleteMany({ where: scope });
      await db.outboxEvent.deleteMany({ where: scope });
      await db.paymentTransaction.deleteMany({ where: scope });
      await db.refund.deleteMany({ where: scope });
      await db.tuitionLedgerEntry.deleteMany({ where: scope });
      await db.paymentAllocation.deleteMany({ where: scope });
      await db.paymentPlanInstallment.deleteMany({ where: scope });
      await db.paymentPlan.deleteMany({ where: scope });
      await db.payment.deleteMany({ where: scope });
      await db.invoice.deleteMany({ where: scope });
      await db.creditLedgerEntry.deleteMany({ where: scope });
      await db.enrollment.deleteMany({
        where: { ...scope, id: { not: baseEnrollment } },
      });
      await db.enrollment.update({
        where: { id: baseEnrollment },
        data: {
          status: "BOOKED",
          enrollmentFeeAmountSnapshot: null,
          enrollmentFeeCurrencySnapshot: null,
          entitlementId: null,
        },
      });
      await db.entitlement.deleteMany({ where: scope });
      await db.offering.deleteMany({ where: scope });
    }
    beforeAll(async () => {
      await fixture.setup();
      await foreign.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      baseEnrollment = (await db.enrollment.findFirstOrThrow({ where: scope }))
        .id;
      await db.membership.create({
        data: {
          ...scope,
          userId: f.userId,
          role: "ADMIN",
          customRoleId: roleId,
        },
      });
      await db.membership.create({
        data: {
          ...scope,
          userId: f.staffId,
          role: "ADMIN",
          customRoleId: roleId,
        },
      });
      const token = randomUUID();
      await db.session.create({
        data: {
          userId: f.staffId,
          token,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
      staffCookie = `better-auth.session_token=${token}.${encodeURIComponent(createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(token).digest("base64"))}`;
    }, 30000);
    beforeEach(async () => {
      await drain();
      await cleanup();
      await role(["finance.read"]);
    });
    async function returnedRefundFixture(full: boolean) {
      const enrolled = await enrollment(), bill = await invoice(enrolled.id, '100', 'USD', full ? 'REFUNDED' : 'PAID');
      const account = `acct_${randomUUID().replaceAll('-', '')}`, intent = `pi_${randomUUID()}`, amount = full ? '100' : '40';
      const captured = await payment(bill.id, '100', { provider: 'STRIPE', externalTransactionId: `${account}:${intent}`,
        metadata: { stripeAccountId: account, providerPaymentIntentId: intent } });
      const refund = await db.refund.create({ data: { ...scope, paymentId: captured.id, provider: 'STRIPE', amount, currency: 'USD', status: 'SUCCEEDED',
        providerRefundId: `re_${randomUUID()}`, idempotencyKey: randomUUID(), metadata: { stripeAccountId: account } } });
      await payment(bill.id, `-${amount}`, { provider: 'STRIPE', externalTransactionId: `${account}:refund:${refund.providerRefundId}`,
        metadata: { stripeAccountId: account, originalPaymentId: captured.id, refundId: refund.id, currency: 'USD' } });
      const originalProof = `txn_debit_${refund.id}`, returnProof = `txn_return_${refund.id}`;
      const refundReturn = await db.refundReturn.create({ data: { ...scope, refundId: refund.id, provider: 'STRIPE', amount, currency: 'USD',
        providerAccountId: account, livemode: false, providerRefundId: refund.providerRefundId!, providerEventId: `evt_${refund.id}`,
        providerOriginalBalanceTransactionId: originalProof, providerBalanceTransactionId: returnProof,
        balanceAmount: amount, balanceCurrency: 'USD', providerCreatedAt: new Date(), proofHash: 'a'.repeat(64), evidence: {
          kind: 'STRIPE_REFUND_RETURN_V1', paymentIntentId: intent, refundStatus: 'failed', originalBalanceTransactionId: originalProof,
          returnBalanceTransactionId: returnProof,
        } } });
      await withTenantContext(f.organizationId, tx => tx.$queryRaw`SELECT public.stuvin_process_tuition_refund_return(${f.organizationId}, ${refundReturn.id})`);
      return enrolled.id;
    }
    it('uses returned cash once in tuition even with a paired legacy Stripe correction', async () => {
      const id = await returnedRefundFixture(false), response = await read();
      expect(response.status).toBe(200);
      const row = (await response.json()).data.find((item: { id: string }) => item.id === id);
      expect(row).toMatchObject({ collectedAmount: '100.0000', refundedAmount: '0.0000', outstandingAmount: '0.0000', status: 'PAID' });
    });
    it('requires a commercial decision after money returns on a fully refunded tuition invoice', async () => {
      const id = await returnedRefundFixture(true), response = await read();
      expect(response.status).toBe(200);
      const row = (await response.json()).data.find((item: { id: string }) => item.id === id);
      expect(row).toMatchObject({ collectedAmount: '100.0000', refundedAmount: '0.0000', status: 'REVIEW_REQUIRED' });
      expect(row.reviewReasons).toContain('REFUND_RETURN_COMMERCIAL_REVIEW_REQUIRED');
    });
    afterAll(async () => {
      await drain();
      await cleanup();
      await fixture.cleanup();
      await foreign.cleanup();
      await owner.$disconnect();
    }, 30000);

    it("never converts attendance, missing pricing or current class price into payment proof", async () => {
      await db.enrollment.update({
        where: { id: baseEnrollment },
        data: { status: "ATTENDED" },
      });
      const response = await read();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect((await response.json()).data[0]).toMatchObject({
        status: "REVIEW_REQUIRED",
        billedAmount: null,
        collectedAmount: null,
        lastPaidAt: null,
        nextBillingDate: null,
        reviewReasons: ["PRICING_SNAPSHOT_MISSING"],
      });
    });
    it("preserves a zero snapshot and distinguishes unbilled pricing from cash settlement", async () => {
      const free = await enrollment("0", "VND"),
        unbilled = await enrollment("73.1200", "USD");
      const data = (await (await read()).json()).data;
      expect(data.find((i: { id: string }) => i.id === free.id)).toMatchObject({
        status: "NO_CHARGE",
        billedAmount: "0.0000",
        outstandingAmount: "0.0000",
        currency: "VND",
        nextBillingDate: null,
      });
      expect(
        data.find((i: { id: string }) => i.id === unbilled.id),
      ).toMatchObject({
        status: "UNBILLED",
        billedAmount: "73.1200",
        outstandingAmount: null,
        collectedAmount: null,
        canCollect: false,
      });
    });
    it("binds each enrollment to its own invoice and ignores a newer unrelated purchase for the same customer", async () => {
      const first = await enrollment(),
        second = await enrollment();
      const paid = await invoice(first.id, "100", "USD", "PAID");
      await payment(paid.id, "100");
      const unpaid = await invoice(second.id, "200", "USD");
      await db.invoice.create({
        data: {
          ...unpaid,
          id: randomUUID(),
          sourceType: "MANUAL",
          sourceId: f.customerId,
          sourceKey: `product:${randomUUID()}`,
          status: "PAID",
          paymentCode: `STV${randomUUID()}`,
        },
      });
      const data = (await (await read()).json()).data;
      expect(data.find((i: { id: string }) => i.id === first.id)).toMatchObject(
        {
          invoiceId: paid.id,
          status: "PAID",
          billedAmount: "100.0000",
          collectedAmount: "100.0000",
          outstandingAmount: "0.0000",
          lastPaidAt: "2026-10-18T01:02:03.000Z",
        },
      );
      expect(
        data.find((i: { id: string }) => i.id === second.id),
      ).toMatchObject({
        invoiceId: unpaid.id,
        status: "PENDING",
        outstandingAmount: "200.0000",
        nextBillingDate: null,
      });
    });
    it("reports actual partial collection and only a real dueAt can make it overdue", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id, "999.9900");
      await payment(inv.id, "123.4500");
      let item = (await (await read("?status=PARTIALLY_PAID")).json()).data[0];
      expect(item).toMatchObject({
        status: "PARTIALLY_PAID",
        billedAmount: "999.9900",
        collectedAmount: "123.4500",
        outstandingAmount: "876.5400",
        nextBillingDate: null,
      });
      await db.invoice.update({
        where: { id: inv.id },
        data: { dueAt: new Date("2026-01-01T00:00:00Z") },
      });
      item = (await (await read("?status=OVERDUE")).json()).data[0];
      expect(item).toMatchObject({
        status: "OVERDUE",
        nextBillingDate: "2026-01-01T00:00:00.000Z",
        outstandingAmount: "876.5400",
      });
    });
    it("does exact Decimal arithmetic per currency and applies pagination after all filtered KPI rows", async () => {
      await db.enrollment.createMany({
        data: Array.from({ length: 205 }, (_, index) => ({
          ...scope,
          id: `tuition_page_${f.organizationId}_${String(index).padStart(3, "0")}`,
          customerProfileId: f.customerId,
          classScheduleId: f.scheduleId,
          status: "ACTIVE",
          enrollmentFeeAmountSnapshot: "0",
          enrollmentFeeCurrencySnapshot: "VND",
        })),
      });
      const usd = await enrollment(),
        eur = await enrollment();
      await invoice(usd.id, "900719925474099.1200", "USD");
      await invoice(eur.id, "11.1100", "EUR");
      const response = await read("?page=2&pageSize=100");
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.total).toBe(208);
      expect(body.data).toHaveLength(100);
      expect(body.kpis.byCurrency).toEqual([
        {
          currency: "EUR",
          billedAmount: "11.1100",
          collectedAmount: "0.0000",
          refundedAmount: "0.0000",
          outstandingAmount: "11.1100",
          reconciledCount: 1,
          outstandingUnresolvedCount: 0,
        },
        {
          currency: "USD",
          billedAmount: "900719925474099.1200",
          collectedAmount: "0.0000",
          refundedAmount: "0.0000",
          outstandingAmount: "900719925474099.1200",
          reconciledCount: 1,
          outstandingUnresolvedCount: 0,
        },
        {
          currency: "VND",
          billedAmount: "0.0000",
          collectedAmount: "0.0000",
          refundedAmount: "0.0000",
          outstandingAmount: "0.0000",
          reconciledCount: 205,
          outstandingUnresolvedCount: 0,
        },
      ]);
      expect(
        await (await read("?status=NO_CHARGE&pageSize=100&page=3")).json(),
      ).toMatchObject({
        total: 205,
        data: expect.any(Array),
        kpis: { reviewCount: 0 },
      });
      expect(await (await read("?search=does-not-exist")).json()).toMatchObject(
        { total: 0, data: [], kpis: { byCurrency: [] } },
      );
    });
    it("requires review for multiple invoices, a mismatched canonical key and a PAID flag unsupported by money", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id, "100", "USD", "PAID");
      let item = (
        await (await read("?status=REVIEW_REQUIRED")).json()
      ).data.find((i: { id: string }) => i.id === enr.id);
      expect(item.reviewReasons).toContain(
        "PAID_INVOICE_WITH_UNSETTLED_BALANCE",
      );
      expect(item.outstandingAmount).toBeNull();
      await db.invoice.update({
        where: { id: inv.id },
        data: { sourceId: "wrong-enrollment" },
      });
      item = (await (await read()).json()).data.find(
        (i: { id: string }) => i.id === enr.id,
      );
      expect(item.reviewReasons).toContain(
        "INVOICE_ENROLLMENT_BINDING_CONFLICT",
      );
      await db.invoice.update({
        where: { id: inv.id },
        data: { sourceId: enr.id },
      });
      await db.invoice.create({
        data: {
          ...inv,
          id: randomUUID(),
          sourceKey: `enrollment:${enr.id}`,
          paymentCode: `STV${randomUUID()}`,
        },
      });
      item = (await (await read()).json()).data.find(
        (i: { id: string }) => i.id === enr.id,
      );
      expect(item.reviewReasons).toEqual(["MULTIPLE_ENROLLMENT_INVOICES"]);
    });
    it("keeps cancellations separate from attendance and reports refunds from matching negative payments", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id, "100", "USD", "REFUNDED");
      const paid = await payment(inv.id, "100", { status: "REFUNDED" });
      await payment(inv.id, "-100", {
        status: "REFUNDED",
        metadata: { refundOf: paid.id },
      });
      const item = (await (await read("?status=REFUNDED")).json()).data[0];
      expect(item).toMatchObject({
        status: "REFUNDED",
        collectedAmount: "100.0000",
        refundedAmount: "100.0000",
        canCollect: false,
      });
      await db.enrollment.update({
        where: { id: baseEnrollment },
        data: { status: "CANCELLED_BY_STUDIO" },
      });
      expect(
        (await (await read("?status=CANCELLED")).json()).data[0],
      ).toMatchObject({
        id: baseEnrollment,
        status: "CANCELLED",
        billedAmount: null,
        canCollect: false,
      });
    });
    it("does not double-count direct payments and their installment allocations", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id);
      const paid = await payment(inv.id, "40");
      const plan = await db.paymentPlan.create({
        data: {
          ...scope,
          invoiceId: inv.id,
          customerProfileId: f.customerId,
          status: "ACTIVE",
          totalAmount: "100",
        },
      });
      const inst = await db.paymentPlanInstallment.create({
        data: {
          ...scope,
          planId: plan.id,
          installmentNumber: 1,
          amount: "100",
          remainingAmount: "60",
          status: "PARTIALLY_PAID",
          dueAt: new Date("2026-01-01T00:00:00Z"),
        },
      });
      await db.paymentAllocation.create({
        data: {
          ...scope,
          paymentId: paid.id,
          invoiceId: inv.id,
          installmentId: inst.id,
          amount: "40",
          idempotencyKey: randomUUID(),
        },
      });
      const body = await (await read("?status=OVERDUE")).json();
      expect(body.data[0]).toMatchObject({
        invoiceId: inv.id,
        paymentPlanId: plan.id,
        status: "OVERDUE",
        collectedAmount: "40.0000",
        outstandingAmount: "60.0000",
      });
      expect(body.kpis.byCurrency[0]).toMatchObject({
        collectedAmount: "40.0000",
        outstandingAmount: "60.0000",
      });
      await db.paymentPlanInstallment.update({
        where: { id: inst.id },
        data: { remainingAmount: "1" },
      });
      expect(
        (await (await read()).json()).data.find(
          (i: { id: string }) => i.id === enr.id,
        ).reviewReasons,
      ).toContain("INSTALLMENT_ALLOCATION_BALANCE_CONFLICT");
    });
    it("applies a same-currency shared payment once through its allocation and rejects unproven foreign currency", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id);
      const origin = await db.invoice.create({
        data: {
          ...inv,
          id: randomUUID(),
          sourceType: "MANUAL",
          sourceId: "payer-credit",
          sourceKey: randomUUID(),
          paymentCode: `STV${randomUUID()}`,
        },
      });
      const paid = await payment(origin.id, "200");
      await db.paymentAllocation.create({
        data: {
          ...scope,
          paymentId: paid.id,
          invoiceId: inv.id,
          amount: "30.0100",
          idempotencyKey: randomUUID(),
        },
      });
      let item = (await (await read()).json()).data.find(
        (i: { id: string }) => i.id === enr.id,
      );
      expect(item).toMatchObject({
        collectedAmount: "30.0100",
        outstandingAmount: "69.9900",
        status: "PARTIALLY_PAID",
      });
      await db.invoice.update({
        where: { id: origin.id },
        data: { currency: "EUR" },
      });
      item = (await (await read()).json()).data.find(
        (i: { id: string }) => i.id === enr.id,
      );
      expect(item.status).toBe("REVIEW_REQUIRED");
      expect(item.reviewReasons).toContain("ALLOCATION_CURRENCY_UNPROVEN");
    });
    it("requires actual credit debit lineage before reporting a credit-backed booking as covered", async () => {
      const offering = await db.offering.create({
        data: { ...scope, name: "STUVIN Credit Fixture", type: "CREDIT_PACK" },
      });
      const entitlement = await db.entitlement.create({
        data: {
          ...scope,
          customerId: f.customerId,
          offeringId: offering.id,
          status: "ACTIVE",
          remainingCredits: 3,
          initialCredits: 4,
        },
      });
      await db.enrollment.update({
        where: { id: baseEnrollment },
        data: { entitlementId: entitlement.id },
      });
      expect((await (await read()).json()).data[0].status).toBe(
        "REVIEW_REQUIRED",
      );
      await db.creditLedgerEntry.create({
        data: {
          ...scope,
          customerId: f.customerId,
          entitlementId: entitlement.id,
          type: "CREDIT_CONSUMED",
          amount: -1,
          balanceAfter: 3,
          sourceType: "CLASS_BOOKING",
          sourceId: baseEnrollment,
          idempotencyKey: randomUUID(),
        },
      });
      expect((await (await read()).json()).data[0]).toMatchObject({
        status: "COVERED",
        billedAmount: null,
        canCollect: false,
      });
      await db.creditLedgerEntry.create({
        data: {
          ...scope,
          customerId: f.customerId,
          entitlementId: entitlement.id,
          type: "CREDIT_RESTORED",
          amount: 1,
          balanceAfter: 4,
          sourceType: "BOOKING_CANCELLATION",
          sourceId: baseEnrollment,
          idempotencyKey: randomUUID(),
        },
      });
      expect((await (await read()).json()).data[0].status).toBe(
        "REVIEW_REQUIRED",
      );
    });
    async function cashRequest(
      id: string,
      body?: unknown,
      organizationId = f.organizationId,
      origin = "http://localhost:4000",
      cookie = f.cookie,
    ) {
      const headers = new Headers({
        cookie,
        "x-org-id": organizationId,
        origin,
        "content-type": "application/json",
      });
      const req = new NextRequest(
        `http://localhost:4000/api/classes/tuition/${id}/collect`,
        {
          headers,
          ...(body === undefined
            ? {}
            : { method: "POST", body: JSON.stringify(body) }),
        },
      );
      return context.run(headers, () =>
        body === undefined
          ? quoteCollection(req, { params: Promise.resolve({ id }) })
          : collectPayment(req, { params: Promise.resolve({ id }) }),
      );
    }
    async function intent(id: string, amount?: string) {
      const quote = await cashRequest(id);
      expect(quote.status).toBe(200);
      const body = await quote.json();
      return {
        invoiceId: body.invoiceId,
        amount: amount ?? body.maximumAmount,
        currency: body.currency,
        quoteHash: body.quoteHash,
        commandKey: randomUUID(),
        confirmed: true,
        paymentMethod: "CASH",
      };
    }
    it("records a partial cash payment atomically and replays the same command after lost acknowledgement without changing attendance", async () => {
      await role(["finance.read", "finance.write"]);
      const enr = await enrollment(),
        inv = await invoice(enr.id);
      await db.enrollment.update({
        where: { id: enr.id },
        data: { status: "ATTENDED" },
      });
      const command = await intent(enr.id, "30.1200");
      const responses = await Promise.all([
        cashRequest(enr.id, command),
        cashRequest(enr.id, command),
        cashRequest(enr.id, command),
      ]);
      expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
      const bodies = await Promise.all(responses.map((r) => r.json()));
      expect(new Set(bodies.map((b) => b.paymentId)).size).toBe(1);
      expect(bodies[0]).toMatchObject({
        success: true,
        amount: "30.1200",
        currency: "USD",
        invoiceId: inv.id,
      });
      expect(await db.payment.count({ where: scope })).toBe(1);
      expect(await db.paymentTransaction.count({ where: scope })).toBe(1);
      expect(
        await db.auditLogBusiness.count({
          where: { ...scope, action: "TUITION_PAYMENT_RECORDED" },
        }),
      ).toBe(1);
      expect(await db.outboxEvent.count({ where: scope })).toBe(1);
      expect(
        (await db.enrollment.findUniqueOrThrow({ where: { id: enr.id } }))
          .status,
      ).toBe("ATTENDED");
      expect(
        (await (await read()).json()).data.find(
          (i: { id: string }) => i.id === enr.id,
        ),
      ).toMatchObject({
        status: "PARTIALLY_PAID",
        collectedAmount: "30.1200",
        outstandingAmount: "69.8800",
        canSendReceipt: true,
      });
      expect(
        (
          await cashRequest(enr.id, {
            ...command,
            paymentMethod: "BANK_TRANSFER_MANUAL",
          })
        ).status,
      ).toBe(409);
      expect(
        (await cashRequest(enr.id, { ...command, amount: "31" })).status,
      ).toBe(409);
      const rest = await intent(enr.id);
      rest.paymentMethod = "BANK_TRANSFER_MANUAL";
      expect((await cashRequest(enr.id, rest)).status).toBe(200);
      expect(
        (await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status,
      ).toBe("PAID");
      expect(
        (await db.enrollment.findUniqueOrThrow({ where: { id: enr.id } }))
          .status,
      ).toBe("ATTENDED");
      expect(await db.payment.count({ where: scope })).toBe(2);
    });
    it("allows only one of two different commands quoted against the same balance", async () => {
      await role(["finance.write"]);
      const enr = await enrollment();
      await invoice(enr.id);
      const first = await intent(enr.id, "80"),
        second = { ...first, commandKey: randomUUID() };
      const responses = await Promise.all([
        cashRequest(enr.id, first),
        cashRequest(
          enr.id,
          second,
          f.organizationId,
          "http://localhost:4000",
          staffCookie,
        ),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await db.payment.count({ where: scope })).toBe(1);
      expect(
        (await db.payment.findFirstOrThrow({ where: scope })).amount.toFixed(4),
      ).toBe("80.0000");
    });
    it("refuses stale pricing, currency mismatch, oversized collection and cancellation after quote", async () => {
      await role(["finance.write"]);
      const enr = await enrollment();
      const inv = await invoice(enr.id);
      const command = await intent(enr.id);
      expect(
        (await cashRequest(enr.id, { ...command, currency: "VND" })).status,
      ).toBe(409);
      expect(
        (await cashRequest(enr.id, { ...command, amount: "101" })).status,
      ).toBe(409);
      await db.invoice.update({
        where: { id: inv.id },
        data: { amount: "150" },
      });
      expect((await cashRequest(enr.id, command)).status).toBe(409);
      const fresh = await intent(enr.id);
      await db.enrollment.update({
        where: { id: enr.id },
        data: { status: "CANCELLED_BY_STUDIO" },
      });
      expect((await cashRequest(enr.id, fresh)).status).toBe(409);
      expect(await db.payment.count({ where: scope })).toBe(0);
    });
    it("allocates exact Decimal cash across installments in the same transaction", async () => {
      await role(["finance.read", "finance.write"]);
      const enr = await enrollment();
      const inv = await invoice(enr.id, "100.0200");
      const plan = await db.paymentPlan.create({
        data: {
          ...scope,
          invoiceId: inv.id,
          customerProfileId: f.customerId,
          status: "ACTIVE",
          totalAmount: "100.0200",
        },
      });
      await db.paymentPlanInstallment.createMany({
        data: [1, 2].map((installmentNumber) => ({
          ...scope,
          planId: plan.id,
          installmentNumber,
          amount: "50.0100",
          remainingAmount: "50.0100",
          dueAt: new Date(`2026-0${installmentNumber}-01T00:00:00Z`),
        })),
      });
      expect(
        (await cashRequest(enr.id, await intent(enr.id, "60.0200"))).status,
      ).toBe(200);
      const [schedule, allocationCount, ledgerCount, roster] =
        await Promise.all([
          db.paymentPlanInstallment.findMany({
            where: { ...scope, planId: plan.id },
            orderBy: { installmentNumber: "asc" },
          }),
          db.paymentAllocation.count({ where: scope }),
          db.tuitionLedgerEntry.count({ where: scope }),
          read().then((response) => response.json()),
        ]);
      expect(schedule.map((i) => i.remainingAmount.toFixed(4))).toEqual([
        "0.0000",
        "40.0000",
      ]);
      expect(allocationCount).toBe(2);
      expect(ledgerCount).toBe(2);
      expect(
        roster.data.find((i: { id: string }) => i.id === enr.id),
      ).toMatchObject({
        outstandingAmount: "40.0000",
        collectedAmount: "60.0200",
        status: "OVERDUE",
        reviewReasons: [],
      });
      expect((await cashRequest(enr.id, await intent(enr.id))).status).toBe(
        200,
      );
      const [finalPlan, finalInvoice, finalEnrollment] = await Promise.all([
        db.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } }),
        db.invoice.findUniqueOrThrow({ where: { id: inv.id } }),
        db.enrollment.findUniqueOrThrow({ where: { id: enr.id } }),
      ]);
      expect(finalPlan.status).toBe("COMPLETED");
      expect(finalInvoice.status).toBe("PAID");
      expect(finalEnrollment.status).toBe("ACTIVE");
    });
    it("requires actual finance.write, trusted Origin and explicit amount/method/confirmation; missing snapshot never creates an invoice", async () => {
      expect((await cashRequest(baseEnrollment)).status).toBe(403);
      await role(["finance.write"]);
      expect((await cashRequest(baseEnrollment)).status).toBe(409);
      expect(
        (await cashRequest(baseEnrollment, { paymentMethod: "CASH" })).status,
      ).toBe(400);
      const enr = await enrollment(),
        inv = await invoice(enr.id);
      const command = await intent(enr.id);
      expect(
        (
          await cashRequest(
            enr.id,
            command,
            f.organizationId,
            "https://attacker.example.invalid",
          )
        ).status,
      ).toBe(403);
      expect(
        (await cashRequest(enr.id, command, foreign.state.organizationId))
          .status,
      ).toBe(403);
      const invalidResponses = await Promise.all(
        [
          { confirmed: false },
          { amount: "-1" },
          { amount: "0" },
          { amount: "1.00001" },
          { paymentMethod: "CARD" },
        ].map((patch) => cashRequest(enr.id, { ...command, ...patch })),
      );
      expect(invalidResponses.map((response) => response.status)).toEqual([
        400, 400, 400, 400, 400,
      ]);
      await role(["finance.read"]);
      expect((await cashRequest(enr.id, command)).status).toBe(403);
      expect(await db.payment.count({ where: scope })).toBe(0);
      expect(await db.invoice.count({ where: scope })).toBe(1);
      expect(
        (await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status,
      ).toBe("PENDING");
    });
    it("rolls back Payment, raw fact, allocation, invoice and outbox if the business audit fails, then safely retries the same intent", async () => {
      await role(["finance.write"]);
      const enr = await enrollment();
      const inv = await invoice(enr.id);
      const command = await intent(enr.id);
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN IF NEW."organizationId"='${f.organizationId}' AND NEW.action='TUITION_PAYMENT_RECORDED' THEN RAISE EXCEPTION 'tuition_payment_audit_fault'; END IF; RETURN NEW; END $body$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      try {
        expect((await cashRequest(enr.id, command)).status).toBe(500);
        expect(await db.payment.count({ where: scope })).toBe(0);
        expect(await db.paymentTransaction.count({ where: scope })).toBe(0);
        expect(await db.paymentAllocation.count({ where: scope })).toBe(0);
        expect(await db.auditLogBusiness.count({ where: scope })).toBe(0);
        expect(await db.outboxEvent.count({ where: scope })).toBe(0);
        expect(
          (await db.invoice.findUniqueOrThrow({ where: { id: inv.id } }))
            .status,
        ).toBe("PENDING");
      } finally {
        await dropFault();
      }
      expect((await cashRequest(enr.id, command)).status).toBe(200);
      expect(await db.payment.count({ where: scope })).toBe(1);
    });
    it("serializes the existing AllocationService on the app role so the same payment cannot fund installments twice or race a new cash collection", async () => {
      await role(["finance.read", "finance.write"]);
      const enr = await enrollment(),
        inv = await invoice(enr.id),
        paid = await payment(inv.id, "20.0100");
      const plan = await db.paymentPlan.create({
        data: {
          ...scope,
          invoiceId: inv.id,
          customerProfileId: f.customerId,
          status: "ACTIVE",
          totalAmount: "100",
        },
      });
      const installment = await db.paymentPlanInstallment.create({
        data: {
          ...scope,
          planId: plan.id,
          installmentNumber: 1,
          amount: "100",
          remainingAmount: "100",
          dueAt: new Date("2026-01-01T00:00:00Z"),
        },
      });
      const service = new AllocationService(createTenantDb(f.organizationId));
      const ctx = {
        organizationId: f.organizationId,
        userId: f.userId,
        role: "ADMIN",
        permissions: await getUserPermissions(f.userId, f.organizationId),
      };
      const results = await Promise.allSettled([
        service.allocatePayment(ctx, {
          paymentId: paid.id,
          amount: 20.01,
          idempotencyKeyPrefix: randomUUID(),
        }),
        service.allocatePayment(ctx, {
          paymentId: paid.id,
          amount: 20.01,
          idempotencyKeyPrefix: randomUUID(),
        }),
      ]);
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        results.filter((result) => result.status === "rejected"),
      ).toHaveLength(1);
      expect(
        (
          await db.paymentPlanInstallment.findUniqueOrThrow({
            where: { id: installment.id },
          })
        ).remainingAmount.toFixed(4),
      ).toBe("79.9900");
      const command = await intent(enr.id, "10.0100");
      const race = await Promise.allSettled([
        service.allocatePayment(ctx, {
          paymentId: paid.id,
          amount: 20.01,
          idempotencyKeyPrefix: randomUUID(),
        }),
        cashRequest(enr.id, command),
      ]);
      expect(race[0]!.status).toBe("rejected");
      expect(race[1]!.status).toBe("fulfilled");
      if (race[1]!.status === "fulfilled")
        expect(race[1]!.value.status).toBe(200);
      const [finalInstallment, allocationCount, roster] = await Promise.all([
        db.paymentPlanInstallment.findUniqueOrThrow({
          where: { id: installment.id },
        }),
        db.paymentAllocation.count({ where: scope }),
        read().then((response) => response.json()),
      ]);
      expect(finalInstallment.remainingAmount.toFixed(4)).toBe("69.9800");
      expect(allocationCount).toBe(2);
      expect(
        roster.data.find((i: { id: string }) => i.id === enr.id),
      ).toMatchObject({
        collectedAmount: "30.0200",
        outstandingAmount: "69.9800",
        reviewReasons: [],
      });
    });
    it("counts completed refund cash once across matching legacy and additive proof while leaving reopened debt unresolved", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id, "100", "USD", "REFUNDED");
      const paid = await payment(inv.id, "100", { status: "REFUNDED" });
      await payment(inv.id, "-100", {
        status: "REFUNDED",
        metadata: { refundOf: paid.id },
      });
      await db.refund.create({
        data: {
          ...scope,
          paymentId: paid.id,
          amount: "100",
          currency: "USD",
          status: "SUCCEEDED",
          provider: "MANUAL",
          idempotencyKey: randomUUID(),
        },
      });
      const body = await (await read("?status=REFUNDED")).json();
      expect(body.data[0]).toMatchObject({
        refundedAmount: "100.0000",
        collectedAmount: "100.0000",
        outstandingAmount: null,
        status: "REFUNDED",
        reviewReasons: [],
      });
      expect(body.kpis.byCurrency[0]).toMatchObject({
        collectedAmount: "100.0000",
        refundedAmount: "100.0000",
        outstandingAmount: "0.0000",
        outstandingUnresolvedCount: 1,
      });
    });
    it("preserves invalid historic fractional pricing for review and rejects new cash below the currency minor unit", async () => {
      const enr = await enrollment(),
        inv = await invoice(enr.id, "123.4567");
      const item = (await (await read()).json()).data.find(
        (i: { id: string }) => i.id === enr.id,
      );
      expect(item).toMatchObject({
        billedAmount: "123.4567",
        status: "REVIEW_REQUIRED",
        canCollect: false,
      });
      expect(item.reviewReasons).toContain("INVOICE_PRICE_PRECISION_INVALID");
      await role(["finance.write"]);
      expect((await cashRequest(enr.id)).status).toBe(409);
      await db.invoice.update({
        where: { id: inv.id },
        data: { amount: "100" },
      });
      const command = await intent(enr.id);
      expect(
        (await cashRequest(enr.id, { ...command, amount: "0.0001" })).status,
      ).toBe(400);
      await db.invoice.update({
        where: { id: inv.id },
        data: { currency: "VND" },
      });
      const vnd = await intent(enr.id);
      expect(
        (await cashRequest(enr.id, { ...vnd, amount: "0.5" })).status,
      ).toBe(400);
      expect(await db.payment.count({ where: scope })).toBe(0);
    });
    for (const state of [
      "BOOKED",
      "ACTIVE",
      "ATTENDED",
      "NO_SHOW",
      "COMPLETED",
      "WAITLISTED",
      "CANCELLED_BY_STUDIO",
    ] as const) {
      it(`keeps late Finance settlement from overwriting ${state} enrollment history`, async () => {
        await role(["finance.write"]);
        const enr = await enrollment(),
          inv = await invoice(enr.id);
        const before = new Date("2026-01-01T00:00:00Z"),
          receivedAt = new Date("2026-10-20T01:02:03Z");
        await db.enrollment.update({
          where: { id: enr.id },
          data: { status: state, activatedAt: before },
        });
        const result = await new InvoiceRepository(
          createTenantDb(f.organizationId),
        ).confirmPaymentAtomic(inv.id, {
          organizationId: f.organizationId,
          amount: "100",
          provider: "MANUAL",
          externalTransactionId: `late-payment-fixture:${randomUUID()}`,
          receivedAt,
          metadata: { confirmedBy: f.userId },
        });
        expect(result?.invoice.status).toBe("PAID");
        const stored = await db.enrollment.findUniqueOrThrow({
          where: { id: enr.id },
        });
        expect(stored.status).toBe(state === "BOOKED" ? "ACTIVE" : state);
        expect(stored.activatedAt).toEqual(
          state === "BOOKED" ? receivedAt : before,
        );
        expect(await db.payment.count({ where: scope })).toBe(1);
      });
    }
    it("settles an actual late payment without restoring a deleted enrollment and preserves Decimal/currency in the outbox", async () => {
      await role(["finance.write"]);
      const enr = await enrollment(),
        inv = await invoice(enr.id, "900719925474099.12");
      const deletedAt = new Date();
      await db.enrollment.update({
        where: { id: enr.id },
        data: { status: "BOOKED", deletedAt },
      });
      try {
        const result = await new InvoiceRepository(
          createTenantDb(f.organizationId),
        ).confirmPaymentAtomic(inv.id, {
          organizationId: f.organizationId,
          amount: "900719925474099.12",
          provider: "MANUAL",
          externalTransactionId: `late-payment-fixture:${randomUUID()}`,
          receivedAt: new Date(),
        });
        expect(result?.payment.amount.toFixed(4)).toBe("900719925474099.1200");
        expect(
          await db.enrollment.findUnique({ where: { id: enr.id } }),
        ).toMatchObject({ deletedAt, status: "BOOKED", activatedAt: null });
        expect(
          await db.outboxEvent.findFirst({
            where: { ...scope, eventType: "PAYMENT_CONFIRMED" },
          }),
        ).toMatchObject({
          payload: expect.objectContaining({
            amount: "900719925474099.12",
            currency: "USD",
          }),
        });
      } finally {
        await db.enrollment.update({
          where: { id: enr.id },
          data: { deletedAt: null },
        });
      }
    });
    it("rejects invalid filters and limits, revoked finance permission and cross-tenant reads", async () => {
      for (const query of [
        "?page=0",
        "?pageSize=101",
        "?status=ATTENDED",
        "?unknown=1",
      ])
        expect((await read(query)).status).toBe(400);
      expect((await read("", foreign.state.organizationId)).status).toBe(403);
      await role(["class.read"]);
      expect((await read()).status).toBe(403);
      const headers = new Headers({
        cookie: f.cookie,
        "x-org-id": f.organizationId,
        origin: "http://localhost:4000",
        "content-type": "application/json",
      });
      const req = new NextRequest(
        "http://localhost:4000/api/payment-plans/missing/allocate",
        {
          headers,
          method: "POST",
          body: JSON.stringify({ paymentId: "missing", amount: 1 }),
        },
      );
      expect(
        (
          await context.run(headers, () =>
            allocateRoute(req, { params: Promise.resolve({ id: "missing" }) }),
          )
        ).status,
      ).toBe(403);
    });
    it("uses the invoice drawer protocol with actual session/RBAC and canonical tuition receipts without changing attendance", async () => {
      await role(["finance.read", "finance.write"]);
      const enr = await enrollment(), inv = await invoice(enr.id);
      await db.enrollment.update({ where: { id: enr.id }, data: { status: "ATTENDED" } });
      const headers = new Headers({ cookie: f.cookie, "x-org-id": f.organizationId, origin: "http://localhost:4000", "content-type": "application/json" });
      const url = `http://localhost:4000/api/finance/invoices/${inv.id}/confirm-payment`;
      const quoted = await context.run(headers, () => invoiceQuote(new NextRequest(url, { headers }), { params: Promise.resolve({ id: inv.id }) }));
      expect(quoted.status).toBe(200);
      const value = await quoted.json(), commandKey = randomUUID();
      headers.set("idempotency-key", commandKey);
      const payload = { amount: "100", currency: "USD", paymentMethod: "CASH", quoteHash: value.quoteHash, commandKey, confirmed: true };
      const send = () => context.run(headers, () => invoiceCollect(new NextRequest(url, { headers, method: "POST", body: JSON.stringify(payload) }), { params: Promise.resolve({ id: inv.id }) }));
      const first = await send(); expect(first.status).toBe(200);
      const receipt = await first.json(); expect(receipt.invoice.status).toBe("PAID");
      const retry = await send(); expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({ replayed: true, payment: { id: receipt.payment.id } });
      expect((await db.enrollment.findUniqueOrThrow({ where: { id: enr.id } })).status).toBe("ATTENDED");
      expect(await db.payment.count({ where: { ...scope, invoiceId: inv.id } })).toBe(1);
      expect(await db.paymentTransaction.findFirstOrThrow({ where: { ...scope, invoiceId: inv.id } })).toMatchObject({ externalTransactionId: receipt.payment.externalTransactionId });
      expect(await db.auditLogBusiness.count({ where: { ...scope, entityId: receipt.payment.id, action: "TUITION_PAYMENT_RECORDED" } })).toBe(1);
    });

  },
);
